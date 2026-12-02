package dev.simol.xyzlog.update

import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.widget.Toast
import androidx.core.content.FileProvider
import dev.simol.xyzlog.BuildConfig
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Self-update from GitHub releases, mirroring the desktop updater (updater.ts):
 * on launch, ask GitHub if a newer APK exists and, with the user's OK, download
 * and launch the installer. CI publishes `latest-android.json` next to the APK.
 */
object Updater {
    private const val LATEST_JSON =
        "https://github.com/simoliguori/xyz.log/releases/latest/download/latest-android.json"

    private data class Release(val versionCode: Int, val versionName: String, val apkUrl: String)

    /** Silent check on launch: prompt only when a newer version is available. */
    fun checkOnLaunch(context: Context) = check(context, announceCurrent = false)

    /** Manual check from settings: also say when already up to date. */
    fun checkManually(context: Context) = check(context, announceCurrent = true)

    private fun check(context: Context, announceCurrent: Boolean) {
        CoroutineScope(Dispatchers.IO).launch {
            val rel = runCatching { fetchLatest() }.getOrNull()
            withContext(Dispatchers.Main) {
                when {
                    rel == null -> if (announceCurrent) toast(context, "Couldn't check for updates")
                    rel.versionCode > BuildConfig.VERSION_CODE -> prompt(context, rel)
                    announceCurrent -> toast(context, "xyz.log is up to date (v${BuildConfig.VERSION_NAME})")
                }
            }
        }
    }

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

    private fun prompt(context: Context, rel: Release) {
        android.app.AlertDialog.Builder(context)
            .setTitle("Update xyz.log")
            .setMessage("xyz.log ${rel.versionName} is available (you have ${BuildConfig.VERSION_NAME}).\n\nDownload and install it now?")
            .setPositiveButton("Update") { _, _ -> download(context, rel) }
            .setNegativeButton("Later", null)
            .show()
    }

    private fun download(context: Context, rel: Release) {
        val app = context.applicationContext
        val dir = File(app.getExternalFilesDir(null), "updates").apply { mkdirs() }
        val file = File(dir, "xyzlog-${rel.versionCode}.apk")
        if (file.exists()) file.delete()

        val dm = app.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        val request = DownloadManager.Request(Uri.parse(rel.apkUrl))
            .setTitle("xyz.log ${rel.versionName}")
            .setDestinationUri(Uri.fromFile(file))
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
        val downloadId = dm.enqueue(request)
        toast(context, "Downloading xyz.log ${rel.versionName}…")

        val receiver = object : BroadcastReceiver() {
            override fun onReceive(c: Context, i: Intent) {
                val id = i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1)
                if (id != downloadId) return
                app.unregisterReceiver(this)
                install(context, file)
            }
        }
        val filter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            app.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            app.registerReceiver(receiver, filter)
        }
    }

    private fun install(context: Context, file: File) {
        if (!file.exists()) {
            toast(context, "Download failed")
            return
        }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { context.startActivity(intent) }
            .onFailure { toast(context, "Couldn't open the installer") }
    }

    private fun toast(context: Context, msg: String) =
        Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
}
