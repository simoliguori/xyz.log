package dev.simol.xyzlog.link

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.database.ContentObserver
import android.database.Cursor
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.provider.DocumentsContract
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import dev.simol.xyzlog.MainActivity
import dev.simol.xyzlog.R
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.TrackerStore
import dev.simol.xyzlog.data.VaultRepository
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors

/**
 * Phone side of the direct PC link: it listens, the PC dials in and does all the merging
 * (see `src-tauri/src/link.rs` for the protocol). While it runs it also watches the vault
 * folder, so what Obsidian writes on the phone shows up on the widgets at once.
 */
class LinkService : Service() {
    private lateinit var watcher: Watcher
    private var server: ServerSocket? = null
    private var udp: DatagramSocket? = null
    private var multicast: WifiManager.MulticastLock? = null
    /** null until the vault's key has synced to this phone */
    @Volatile private var secret: Wire.Secret? = null
    private var key: String? = null
    @Volatile private var stopped = false

    private val onChange: (Set<String>, TrackerStore.Origin) -> Unit = { keys, origin ->
        // what came from the PC is not news to it
        if (origin != TrackerStore.Origin.LINK) for (p in peers) p.offer(keys)
        if ("habits" in keys) readKey()
    }

    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val on = intent.action == Intent.ACTION_SCREEN_ON
            holdMulticast(on)
            watcher.active(on)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE_ID, note(), type) else startForeground(NOTE_ID, note())
        running = this
        readKey()
        TrackerStore.addListener(onChange)
        watcher = Watcher(this)
        val on = getSystemService(PowerManager::class.java).isInteractive
        holdMulticast(on)
        watcher.active(on)
        ContextCompat.registerReceiver(
            this, screen,
            IntentFilter(Intent.ACTION_SCREEN_ON).apply { addAction(Intent.ACTION_SCREEN_OFF) },
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
        Thread({ keepTrying { listen() } }, "xyzlog-link").start()
        Thread({ keepTrying { answerDiscovery() } }, "xyzlog-discovery").start()
    }

    @Synchronized
    private fun readKey() {
        val now = Wire.keyOf(TrackerStore.raw(this, "habits"))
        if (now == key) return
        key = now
        secret = now?.let { Wire.Secret(it) }
        for (p in peers) p.close()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int) = START_STICKY

    override fun onDestroy() {
        stopped = true
        running = null
        TrackerStore.removeListener(onChange)
        runCatching { unregisterReceiver(screen) }
        watcher.stop()
        holdMulticast(false)
        runCatching { server?.close() }
        runCatching { udp?.close() }
        for (p in peers) p.close()
        peers.clear()
        statusChanged()
        super.onDestroy()
    }

    /** Some phones drop broadcast packets unless this is held; only useful while awake. */
    private fun holdMulticast(on: Boolean) = runCatching {
        if (on && multicast == null) {
            multicast = applicationContext.getSystemService(WifiManager::class.java)
                .createMulticastLock("xyzlog").apply { setReferenceCounted(false); acquire() }
        } else if (!on) {
            multicast?.release()
            multicast = null
        }
    }

    private fun keepTrying(block: () -> Unit) {
        while (!stopped) {
            runCatching(block).onFailure { if (!stopped) Log.w(TAG, "link: $it") }
            if (!stopped) Thread.sleep(2000)
        }
    }

    private fun listen() {
        val s = ServerSocket().also { server = it }
        s.use {
            s.reuseAddress = true
            s.bind(InetSocketAddress(Wire.PORT))
            while (!stopped) {
                val sock = s.accept()
                val code = pairing
                val key = code ?: secret
                if (key == null || peers.size >= 8) { sock.close(); continue }
                Thread({ Peer(sock, key, code != null).run() }, "xyzlog-peer").start()
            }
        }
    }

    private fun answerDiscovery() {
        val s = DatagramSocket(null).also { udp = it }
        s.use {
            s.reuseAddress = true
            s.bind(InetSocketAddress(Wire.PORT))
            val buf = ByteArray(128)
            while (!stopped) {
                val p = DatagramPacket(buf, buf.size)
                s.receive(p)
                val id = (pairing ?: secret)?.id ?: continue
                if (String(buf, 0, p.length) != "xyzlog? $id") continue
                val reply = "xyzlog! $id".toByteArray()
                s.send(DatagramPacket(reply, reply.size, p.socketAddress))
            }
        }
    }

    private inner class Peer(private val sock: Socket, private val secret: Wire.Secret, private val byCode: Boolean) {
        private val sender = Executors.newSingleThreadExecutor()
        private var conn: Wire.Conn? = null
        /** hash of the last content the PC put here, per file */
        private val applied = HashMap<String, String>()
        @Volatile var name = ""

        fun close() { runCatching { sock.close() } }

        fun offer(keys: Set<String>) {
            if (name.isEmpty() || !TrackerStore.reachable) return
            for (k in keys) post { sendFile(k) }
        }

        private fun post(block: () -> Unit) {
            runCatching { sender.execute { runCatching(block).onFailure { close() } } }
        }

        private fun sendFile(k: String) {
            val b = synchronized(applied) { applied[k].orEmpty() }
            conn?.send(JSONObject().put("t", "file").put("k", k).put("c", TrackerStore.raw(this@LinkService, k)).put("b", b))
        }

        fun run() {
            peers.add(this)
            try {
                // the PC pings every 20 s: a silent minute means it is gone
                sock.soTimeout = 60_000
                val c = Wire.Conn(sock, secret).also { conn = it }
                c.send(JSONObject().put("t", "hello").put("name", Build.MODEL).put("ver", 1))
                while (!stopped) handle(c, c.recv())
            } catch (e: Exception) {
                if (!stopped) Log.i(TAG, "link closed: $e")
            } finally {
                peers.remove(this)
                close()
                sender.shutdown()
                statusChanged()
            }
        }

        private fun handle(c: Wire.Conn, m: JSONObject) {
            when (m.getString("t")) {
                "hello" -> {
                    val pc = m.optString("name", "PC").ifEmpty { "PC" }
                    TrackerStore.reload(this@LinkService)
                    name = pc
                    Prefs(this@LinkService).linkPeer = pc
                    statusChanged()
                    offer(TrackerStore.KEYS.toSet())
                }
                "put" -> {
                    val k = m.getString("k")
                    if (k !in TrackerStore.KEYS) return
                    val content = m.getString("c")
                    val x = m.getString("x")
                    when (TrackerStore.swap(this@LinkService, k, content) { Wire.hash(it) == x }) {
                        TrackerStore.Swap.DONE -> {
                            val h = Wire.hash(content)
                            synchronized(applied) { applied[k] = h }
                            post { c.send(JSONObject().put("t", "ok").put("k", k).put("h", h)) }
                            lastSync = System.currentTimeMillis()
                            statusChanged()
                        }
                        TrackerStore.Swap.STALE -> post { sendFile(k) }
                        TrackerStore.Swap.UNAVAILABLE -> throw IllegalStateException("vault not reachable")
                    }
                }
                "pair" -> {
                    val given = m.getString("key")
                    if (!byCode || given.length < 16 || !given.all { it.isLetterOrDigit() }) return
                    // first the answer: with the new key in place every connection starts over
                    c.send(JSONObject().put("t", "ok").put("k", "pair").put("h", Wire.hash(given)))
                    pairing = null
                    TrackerStore.edit(this@LinkService, "habits") { Wire.withKey(it, given) }
                    statusChanged()
                }
                "ok" -> { lastSync = System.currentTimeMillis(); statusChanged() }
                "ping" -> post { c.send(JSONObject().put("t", "pong")) }
            }
        }
    }

    /**
     * Tells when another app writes in the data folder. The storage provider notifies the
     * cursor of the folder's listing; a slow poll covers providers that don't.
     */
    private class Watcher(private val context: Context) {
        private val thread = HandlerThread("xyzlog-watch").apply { start() }
        private val handler = Handler(thread.looper)
        private var cursor: Cursor? = null
        private var tree: String? = null
        private var on = false

        private val reload = Runnable { TrackerStore.reloadAsync(context) }
        private val poll = object : Runnable {
            override fun run() {
                if (Prefs(context).run { treeUri + folder } != tree) observe()
                reload.run()
                handler.postDelayed(this, POLL_MS)
            }
        }
        private val observer = object : ContentObserver(handler) {
            override fun onChange(selfChange: Boolean) {
                // a save is several events: read once they have settled
                handler.removeCallbacks(reload)
                handler.postDelayed(reload, 60)
                // the listing is stale after a change: ask again to keep being told
                handler.removeCallbacks(rearm)
                handler.postDelayed(rearm, 500)
            }
        }
        private val rearm = Runnable { observe(); reload.run() }

        private fun observe() {
            runCatching {
                val prefs = Prefs(context)
                tree = prefs.treeUri + prefs.folder
                val dir = VaultRepository(context).directUri() ?: return
                val children = DocumentsContract.buildChildDocumentsUriUsingTree(dir, DocumentsContract.getDocumentId(dir))
                val next = context.contentResolver.query(
                    children, arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID), null, null, null,
                )
                next?.registerContentObserver(observer)
                cursor?.close()
                cursor = next
            }
        }

        fun active(value: Boolean) {
            handler.post {
                if (on == value) return@post
                on = value
                handler.removeCallbacks(poll)
                if (value) poll.run()
            }
        }

        fun stop() {
            handler.post { handler.removeCallbacksAndMessages(null); cursor?.close() }
            thread.quitSafely()
        }
    }

    private fun note() = NotificationCompat.Builder(this, CHANNEL)
        .setSmallIcon(R.drawable.ic_launcher_foreground)
        .setContentTitle("Instant sync")
        .setContentText("Keeps the widgets in step with your vault and your PC")
        .setPriority(NotificationCompat.PRIORITY_MIN)
        .setOngoing(true)
        .setSilent(true)
        .setShowWhen(false)
        .setContentIntent(
            PendingIntent.getActivity(this, NOTE_ID, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE),
        )
        .build()
        .also {
            getSystemService(NotificationManager::class.java).createNotificationChannel(
                NotificationChannel(CHANNEL, "Instant sync", NotificationManager.IMPORTANCE_MIN).apply { setShowBadge(false) },
            )
        }

    companion object {
        private const val TAG = "xyzlog"
        private const val CHANNEL = "link"
        private const val NOTE_ID = 7030
        private const val POLL_MS = 15_000L

        @Volatile private var running: LinkService? = null
        @Volatile private var lastSync = 0L
        private val peers = CopyOnWriteArraySet<Peer>()
        /** the PC's code was typed here: until it answers, only that PC is listened to */
        @Volatile private var pairing: Wire.Secret? = null
        @Volatile private var pairFailed = false
        private const val PAIR_MS = 25_000L

        /** Link with the PC that shows [code]. It is the PC that calls: this waits for it. */
        fun pair(context: Context, code: String) {
            setEnabled(context, true)
            val secret = Wire.fromCode(code)
            pairing = secret
            pairFailed = false
            statusChanged()
            Thread({
                Thread.sleep(PAIR_MS)
                if (pairing === secret) { pairing = null; pairFailed = true; statusChanged() }
            }, "xyzlog-pair").start()
        }

        /** Set by the app while it is open, to repaint its settings. */
        @Volatile var onStatus: (() -> Unit)? = null
        private fun statusChanged() { runCatching { onStatus?.invoke() } }

        fun startIfEnabled(context: Context) {
            if (running != null || !Prefs(context).linkEnabled) return
            // Android refuses this from some background states; the next tap, boot or
            // app start tries again
            runCatching { ContextCompat.startForegroundService(context, Intent(context, LinkService::class.java)) }
                .onFailure { Log.i(TAG, "link not started now: $it") }
        }

        fun setEnabled(context: Context, on: Boolean) {
            Prefs(context).linkEnabled = on
            if (on) startIfEnabled(context) else context.stopService(Intent(context, LinkService::class.java))
        }

        fun status(context: Context): JSONObject {
            val prefs = Prefs(context)
            val peer = peers.firstOrNull { it.name.isNotEmpty() }
            return JSONObject()
                .put("enabled", prefs.linkEnabled)
                .put("state", if (!prefs.linkEnabled) "off" else if (peer != null) "connected" else "searching")
                .put("device", peer?.name ?: prefs.linkPeer)
                .put("lastSync", lastSync)
                .put("paired", Wire.keyOf(TrackerStore.raw(context, "habits")) != null)
                .put("pairing", pairing != null)
                .put("pairFailed", pairFailed)
        }
    }
}
