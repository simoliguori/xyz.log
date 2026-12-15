package dev.simol.xyzlog

import android.annotation.SuppressLint
import android.content.Intent
import android.content.res.AssetManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.notify.NotificationScheduler
import dev.simol.xyzlog.notify.Notifications
import dev.simol.xyzlog.web.WebBridge
import dev.simol.xyzlog.web.WebBridgeHost
import dev.simol.xyzlog.widget.RefreshWorker
import dev.simol.xyzlog.widget.Widgets
import java.io.IOException

/**
 * The full app. It hosts the *same* web UI as the Windows widget inside a WebView,
 * wired to the vault / notifications through [WebBridge]. The home-screen widgets
 * stay native (RemoteViews can't be a WebView).
 */
class MainActivity : ComponentActivity(), WebBridgeHost {

    private lateinit var webView: WebView
    private lateinit var bridge: WebBridge
    private lateinit var folderPicker: ActivityResultLauncher<Uri?>
    private var ready = false

    // system-bar insets (dp) pushed into the web UI as CSS vars; Android WebView
    // doesn't populate CSS env(safe-area-*), so we drive the safe areas ourselves
    private var safeTop = 0
    private var safeBottom = 0
    private var safeLeft = 0
    private var safeRight = 0

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        Notifications.ensureChannel(this)
        RefreshWorker.schedule(this)

        // SAF: the web onboarding "Link your vault" button drives this through the
        // bridge; we persist the tree grant and hand the uri back to the page.
        folderPicker = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
            if (uri != null) {
                contentResolver.takePersistableUriPermission(
                    uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
                )
                Prefs(this).apply {
                    treeUri = uri.toString()
                    folderResolved = false
                }
                bridge.resolveFolderPick(uri.toString())
            } else {
                bridge.resolveFolderPick(null)
            }
        }

        val notifPermission =
            registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            // live reload of the WebView UI from Chrome DevTools on debug builds
            if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        }

        webView = WebView(this).apply {
            setBackgroundColor(BG)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            // the shared UI plays its check / reminder sounds via the Web Audio API
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebUiPathHandler(assets))
            .build()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                if (request.url.host == DOMAIN) return false
                // anything else (an external link) opens in the real browser
                runCatching {
                    startActivity(
                        Intent(Intent.ACTION_VIEW, request.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    )
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                applySafeInsets()
            }
        }

        bridge = WebBridge(this, webView, this)
        webView.addJavascriptInterface(bridge, "XyzAndroid")

        val container = FrameLayout(this).apply { setBackgroundColor(BG) }
        container.addView(webView)
        setContentView(container)

        // The app is laid out edge-to-edge; instead of padding the WebView (which
        // Android does not expose to CSS env(safe-area-*) the way iOS does), push
        // the real system-bar insets into the page as CSS variables so the top bar
        // and content clear the status / gesture bars. Re-applied on every load.
        ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val d = resources.displayMetrics.density
            safeTop = (bars.top / d).toInt()
            safeBottom = (bars.bottom / d).toInt()
            safeLeft = (bars.left / d).toInt()
            safeRight = (bars.right / d).toInt()
            applySafeInsets()
            insets
        }

        webView.loadUrl("https://$DOMAIN/index.html")
        ready = true

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notifPermission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
        }
        NotificationScheduler.scheduleNext(this)
    }

    /** Push the current system-bar insets into the web UI as CSS variables. */
    private fun applySafeInsets() {
        if (!::webView.isInitialized) return
        val js =
            "document.documentElement.style.setProperty('--xl-safe-top','${safeTop}px');" +
                "document.documentElement.style.setProperty('--xl-safe-bottom','${safeBottom}px');" +
                "document.documentElement.style.setProperty('--xl-safe-left','${safeLeft}px');" +
                "document.documentElement.style.setProperty('--xl-safe-right','${safeRight}px')"
        webView.post { webView.evaluateJavascript(js, null) }
    }

    override fun onResume() {
        super.onResume()
        Widgets.refreshAll(this)
        // re-read the vault in case Obsidian Sync changed it while we were away
        if (ready) {
            webView.post {
                webView.evaluateJavascript("window.__xyzEmit&&window.__xyzEmit('files-changed')", null)
            }
        }
    }

    override fun onDestroy() {
        if (::webView.isInitialized) webView.destroy()
        super.onDestroy()
    }

    /* ---- WebBridgeHost ---- */

    override fun pickVaultFolder() {
        runOnUiThread { folderPicker.launch(null) }
    }

    companion object {
        // kept for the widgets' pending intents (opening the app on a given page)
        const val EXTRA_HABIT_ID = "habitId"
        const val EXTRA_TAB = "tab"

        private const val DOMAIN = "appassets.androidplatform.net"
        private const val BG = 0xFF151517.toInt() // matches the web UI's --xl-bg
    }
}

/**
 * Serves the bundled web UI (app/src/main/assets/webui/…) over the asset-loader's
 * https domain. ES modules can't load from file://, so the app is served this way.
 */
private class WebUiPathHandler(
    private val assets: AssetManager,
) : WebViewAssetLoader.PathHandler {
    override fun handle(path: String): WebResourceResponse? {
        val rel = path.trimStart('/').ifEmpty { "index.html" }
            .let { if (it.endsWith("/")) it + "index.html" else it }
        return try {
            WebResourceResponse(mimeFor(rel), "utf-8", assets.open("webui/$rel"))
        } catch (e: IOException) {
            null
        }
    }

    private fun mimeFor(path: String): String = when (path.substringAfterLast('.', "").lowercase()) {
        "html", "htm" -> "text/html"
        "js", "mjs" -> "text/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "gif" -> "image/gif"
        "webp" -> "image/webp"
        "ico" -> "image/x-icon"
        "ttf" -> "font/ttf"
        "otf" -> "font/otf"
        "woff" -> "font/woff"
        "woff2" -> "font/woff2"
        "wasm" -> "application/wasm"
        "mp3" -> "audio/mpeg"
        "wav" -> "audio/wav"
        "ogg" -> "audio/ogg"
        else -> "application/octet-stream"
    }
}
