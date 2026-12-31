package dev.simol.xyzlog.web

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.TrackerStore
import dev.simol.xyzlog.data.VaultRepository
import dev.simol.xyzlog.link.LinkService
import dev.simol.xyzlog.notify.NotificationScheduler
import dev.simol.xyzlog.notify.Notifications
import dev.simol.xyzlog.widget.WidgetSettingsActivity
import dev.simol.xyzlog.widget.WidgetSound
import dev.simol.xyzlog.widget.Widgets
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/** The Activity hosting the WebView; the bridge calls back for the one thing that
    needs an Activity — launching the SAF folder picker. */
interface WebBridgeHost {
    fun pickVaultFolder()
}

/**
 * `window.XyzAndroid` — the native half of the shared web UI's `Backend` interface.
 *
 * The full app runs the exact same web UI as the Windows widget inside a WebView.
 * Each JS call carries a request id; the work runs off the UI thread and the result
 * is handed back by invoking `window.__xyzResolve` / `__xyzReject` in the page.
 * Native events (vault changed, reminder fired) are pushed with `window.__xyzEmit`.
 *
 * The web side parses and mutates the markdown itself (shared TS core), so this
 * bridge only reads/writes whole files, resolves the data folder, serves media and
 * schedules notifications — it never parses tracker content.
 */
class WebBridge(
    private val context: Context,
    private val webView: WebView,
    private val host: WebBridgeHost,
) {
    private val repo = VaultRepository(context)
    private val prefs = Prefs(context)
    private val io = Executors.newCachedThreadPool()
    private var pendingPick: String? = null

    /** where to open: asked for by the widget, taken by the page once */
    @Volatile var openOn = ""

    /** The UI's sounds (`tones.ts`), see [WidgetSound]. */
    @JavascriptInterface
    fun playTone(name: String) = WidgetSound.play(context, name)

    @JavascriptInterface
    fun call(reqId: String, method: String, argsJson: String) {
        io.execute {
            try {
                dispatch(reqId, method, JSONArray(argsJson))
            } catch (e: Exception) {
                reject(reqId, e.message ?: "error")
            }
        }
    }

    private fun dispatch(reqId: String, method: String, args: JSONArray) {
        when (method) {
            "readFiles" -> {
                // memory is what the last tap or sync left; the disk is re-read right after
                // and pushed as `files-changed` if it differs
                if (TrackerStore.raw(context, "habits").isEmpty()) TrackerStore.reload(context)
                else TrackerStore.reloadAsync(context)
                val o = JSONObject()
                for (k in TrackerStore.KEYS) o.put(k, TrackerStore.raw(context, k))
                resolveRaw(reqId, o.toString())
            }
            "writeFile" -> {
                val base = if (args.isNull(2)) null else args.getString(2)
                resolveStr(reqId, TrackerStore.save(context, args.getString(0), args.getString(1), base))
            }
            "attachMedia" -> {
                val bytes = Base64.decode(args.getString(1), Base64.DEFAULT)
                resolveStr(reqId, repo.attachMedia(args.getString(0), bytes))
            }
            "mediaSrc" -> resolveStr(reqId, repo.mediaSrc(args.getString(0)))
            "getConfig" -> {
                val json = prefs.webConfig
                when {
                    json != null -> resolveRaw(reqId, json)
                    // already linked in a previous (native) version but no web config
                    // yet: go straight to the data instead of re-showing onboarding,
                    // carrying over the settings the native app had stored
                    prefs.treeUri != null -> resolveRaw(
                        reqId,
                        JSONObject()
                            .put("folder", prefs.folder.ifEmpty { "(vault root)" })
                            .put("dayEnd", prefs.dayEnd)
                            .put("notifications", prefs.notificationsEnabled)
                            .toString(),
                    )
                    else -> resolveNull(reqId)
                }
            }
            "setConfig" -> {
                val cfg = args.getJSONObject(0)
                prefs.webConfig = cfg.toString()
                // mirror the few settings the native widget / scheduler also read
                prefs.dayEnd = cfg.optString("dayEnd", "00:00")
                prefs.notificationsEnabled = cfg.optBoolean("notifications", true)
                NotificationScheduler.scheduleNext(context)
                Widgets.refreshAll(context)
                resolveNull(reqId)
            }
            "pickFolder" -> {
                // resolved later, once the SAF tree picker returns (resolveFolderPick)
                pendingPick = reqId
                host.pickVaultFolder()
            }
            "locateDataFolder" -> {
                val rel = repo.locateDataFolderPublic()
                if (rel == null) resolveRaw(reqId, "null")
                else resolveStr(reqId, if (rel.isEmpty()) "(vault root)" else rel)
            }
            "createDataFolder", "createDataFolderInVault" ->
                resolveStr(reqId, repo.createDataFolderPublic())
            "syncReminders" -> {
                val arr = args.optJSONArray(0) ?: JSONArray()
                if (arr.length() == 0) NotificationScheduler.cancel(context)
                else NotificationScheduler.scheduleNext(context)
                resolveNull(reqId)
            }
            "vaultReachable" -> resolveRaw(reqId, TrackerStore.reachable.toString())
            "linkStatus" -> resolveRaw(reqId, LinkService.status(context).toString())
            "linkEnable" -> {
                LinkService.setEnabled(context, args.getBoolean(0))
                resolveRaw(reqId, LinkService.status(context).toString())
            }
            "pairWith" -> {
                LinkService.pair(context, args.getString(0))
                resolveNull(reqId)
            }
            "leaveVault" -> {
                TrackerStore.flush()
                repo.leaveVault()
                TrackerStore.reset(context)
                TrackerStore.reload(context)
                resolveStr(reqId, VaultRepository.DATA_FOLDER)
            }
            "joinVault" -> {
                repo.joinVault { k, content -> TrackerStore.save(context, k, content, null) }
                TrackerStore.reload(context)
                resolveNull(reqId)
            }
            "openPage" -> resolveStr(reqId, openOn.also { openOn = "" })
            "widgetSettings" -> {
                // over the home screen, not over the app: the widgets themselves show each change.
                // The launcher draws them again only once it has been in front: the app steps back,
                // and the sheet opens a moment later. Android lets an app that is no longer in sight
                // do that only just after one of its screens closed: the first, unseen, is for this.
                val sheet = Intent(context, WidgetSettingsActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
                context.startActivity(Intent(sheet).putExtra(WidgetSettingsActivity.UNSEEN, true))
                webView.postDelayed({ (context as? Activity)?.moveTaskToBack(true) }, 60)
                webView.postDelayed({ context.startActivity(sheet) }, 700)
                resolveNull(reqId)
            }
            "obsidianSync" -> {
                // the vault by its name, when the linked folder is the vault itself; else the last one used
                val vault = repo.vaultName()
                // the time tells one request from the next, if Obsidian starts before the plugin can answer
                openExternal(Uri.parse("obsidian://xyzlog-sync?t=" + System.currentTimeMillis() + if (vault == null) "" else "&vault=" + Uri.encode(vault)))
                resolveNull(reqId)
            }
            "notify" -> {
                Notifications.show(context, NOTIFY_ID, args.getString(0), args.getString(1))
                resolveNull(reqId)
            }
            "obsidianAccent" -> {
                val a = repo.obsidianAccent()
                if (a == null) resolveRaw(reqId, "null") else resolveStr(reqId, a)
            }
            "openNote" -> {
                openExternal(Uri.parse("obsidian://open?file=" + Uri.encode(args.getString(0))))
                resolveNull(reqId)
            }
            "openUrl" -> {
                openExternal(Uri.parse(args.getString(0)))
                resolveNull(reqId)
            }
            else -> resolveNull(reqId)
        }
    }

    /** Called by the host Activity once the SAF tree picker returns (uri) or is
        cancelled (null). Persisting the tree permission happens in the Activity. */
    fun resolveFolderPick(uri: String?) {
        val reqId = pendingPick ?: return
        pendingPick = null
        if (uri == null) resolveRaw(reqId, "null") else resolveStr(reqId, uri)
    }

    private fun openExternal(uri: Uri) {
        webView.post {
            runCatching {
                context.startActivity(
                    Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            }
        }
    }

    /* ---- settle a pending JS call ---- */
    private fun resolveNull(reqId: String) = eval("window.__xyzResolve&&window.__xyzResolve(${q(reqId)},null)")
    private fun resolveStr(reqId: String, s: String) = eval("window.__xyzResolve&&window.__xyzResolve(${q(reqId)},${q(s)})")
    private fun resolveRaw(reqId: String, jsValue: String) = eval("window.__xyzResolve&&window.__xyzResolve(${q(reqId)},$jsValue)")
    private fun reject(reqId: String, msg: String) = eval("window.__xyzReject&&window.__xyzReject(${q(reqId)},${q(msg)})")

    private fun q(s: String): String = JSONObject.quote(s)

    private fun eval(js: String) {
        webView.post { webView.evaluateJavascript(js, null) }
    }

    companion object {
        private const val NOTIFY_ID = 7020
    }
}
