package dev.simol.xyzlog.update

import android.app.AlertDialog
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.SystemClock
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import dev.simol.xyzlog.BuildConfig
import dev.simol.xyzlog.R
import dev.simol.xyzlog.widget.Widgets
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Self-update from GitHub releases, mirroring the desktop updater (updater.ts): when the app
 * comes on screen, ask GitHub if a newer APK exists and, with the user's OK, download it and
 * open the installer. Each release has a `latest-android.json` next to the APK.
 */
object Updater {
    private const val LATEST_JSON =
        "https://github.com/simoliguori/xyz.log/releases/latest/download/latest-android.json"

    /** The app is left and come back to for days: looking only when it starts would miss most releases. */
    private const val EVERY = 6 * 60 * 60 * 1000L

    private data class Release(val versionCode: Int, val versionName: String, val apkUrl: String)

    // all of these are only touched on the main thread
    private var checking = false
    /** when GitHub last answered; 0 = not yet */
    private var checkedAt = 0L
    /** the version already offered: "Later" is for as long as the app is open */
    private var offered = 0
    /** downloaded while the app wasn't on screen, when Android doesn't let it open the installer */
    private var ready: File? = null

    /** The app is on screen: install what is waiting, or look if it is time to. */
    fun onResume(activity: ComponentActivity) {
        ready?.let {
            ready = null
            return install(activity, it)
        }
        if (checking || (checkedAt != 0L && SystemClock.elapsedRealtime() - checkedAt < EVERY)) return
        checking = true
        CoroutineScope(Dispatchers.IO).launch {
            // offline: null, and the next time the app is opened it looks again
            val rel = runCatching { fetchLatest() }.getOrNull()
            withContext(Dispatchers.Main) {
                checking = false
                if (rel == null) return@withContext
                if (rel.versionCode <= BuildConfig.VERSION_CODE || rel.versionCode == offered) {
                    checkedAt = SystemClock.elapsedRealtime()
                    return@withContext
                }
                // left meanwhile: ask when it is back
                if (!onScreen(activity)) return@withContext
                checkedAt = SystemClock.elapsedRealtime()
                offered = rel.versionCode
                prompt(activity, rel)
            }
        }
    }

    private fun onScreen(activity: ComponentActivity) = activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)

    private fun fetchLatest(): Release {
        val conn = (URL(LATEST_JSON).openConnection() as HttpURLConnection).apply {
            connectTimeout = 8000
            readTimeout = 8000
            requestMethod = "GET"
            instanceFollowRedirects = true
        }
        conn.inputStream.use { stream ->
            val json = JSONObject(stream.readBytes().toString(Charsets.UTF_8))
            return Release(
                versionCode = json.getInt("versionCode"),
                versionName = json.getString("versionName"),
                apkUrl = json.getString("apkUrl"),
            )
        }
    }

    private fun prompt(activity: ComponentActivity, rel: Release) {
        val t = texts(activity)
        AlertDialog.Builder(activity, R.style.Theme_Xyzlog_Dialog)
            .setTitle(t("Update xyz.log", "Aggiorna xyz.log"))
            .setMessage(
                t(
                    "xyz.log ${rel.versionName} is available (you have ${BuildConfig.VERSION_NAME}).\n\nDownload and install it now?",
                    "È uscita xyz.log ${rel.versionName} (hai la ${BuildConfig.VERSION_NAME}).\n\nLa scarico e la installo ora?",
                )
            )
            .setPositiveButton(t("Update", "Aggiorna")) { _, _ -> download(activity, rel) }
            .setNegativeButton(t("Later", "Più tardi"), null)
            .show()
    }

    private fun download(activity: ComponentActivity, rel: Release) {
        val app = activity.applicationContext
        val t = texts(app)
        val dir = File(app.getExternalFilesDir(null), "updates").apply { mkdirs() }
        // the ones of past updates are of no use any more
        dir.listFiles()?.forEach { it.delete() }
        val file = File(dir, "xyzlog-${rel.versionCode}.apk")

        val dm = app.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        val request = DownloadManager.Request(Uri.parse(rel.apkUrl))
            .setTitle("xyz.log ${rel.versionName}")
            .setDestinationUri(Uri.fromFile(file))
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
        val downloadId = dm.enqueue(request)
        toast(app, t("Downloading xyz.log ${rel.versionName}…", "Scarico xyz.log ${rel.versionName}…"))

        val receiver = object : BroadcastReceiver() {
            override fun onReceive(c: Context, i: Intent) {
                if (i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != downloadId) return
                app.unregisterReceiver(this)
                val done = dm.query(DownloadManager.Query().setFilterById(downloadId)).use {
                    it.moveToFirst() &&
                        it.getInt(it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL
                }
                when {
                    !done -> {
                        // the user said yes: they have to know that nothing happened
                        toast(app, t("The update didn't work. I'll try again later.", "L'aggiornamento non è riuscito. Riprovo più tardi."))
                        offered = 0
                    }
                    onScreen(activity) -> install(activity, file)
                    else -> ready = file
                }
            }
        }
        // sent by the download manager, which is another app
        ContextCompat.registerReceiver(app, receiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), ContextCompat.RECEIVER_EXPORTED)
    }

    private fun install(context: Context, file: File) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(intent) }
            .onFailure { toast(context, texts(context)("Couldn't open the installer", "Non riesco ad aprire l'installazione")) }
    }

    /** (English, Italian) to the one of the settings. */
    private fun texts(context: Context): (String, String) -> String = Widgets.config(context)::t

    private fun toast(context: Context, msg: String) =
        Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
}
