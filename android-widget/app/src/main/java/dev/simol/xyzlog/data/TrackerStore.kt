package dev.simol.xyzlog.data

import android.content.Context
import java.io.File
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * The one place that holds and changes the tracker files on the phone. The app's WebView,
 * the widgets, the reminders and the PC link all go through it.
 *
 * An edit is applied in memory and announced at once (so the widget repaints within the
 * tap), then replayed on the file as it is on disk by a single background thread. If
 * something else changed the file meanwhile, both changes are kept.
 */
object TrackerStore {
    enum class Origin { USER, DISK, LINK }

    private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "xyzlog-vault") }
    private val lock = Any()
    private val queued = AtomicInteger(0)
    private var files: MutableMap<String, String>? = null
    private var parsed: TrackerData? = null

    /** False once the picked folder can't be read any more (vault moved or renamed). */
    @Volatile
    var reachable = true
        private set

    private val listeners = CopyOnWriteArraySet<(Set<String>, Origin) -> Unit>()
    fun addListener(l: (Set<String>, Origin) -> Unit) { listeners.add(l) }
    fun removeListener(l: (Set<String>, Origin) -> Unit) { listeners.remove(l) }

    val KEYS = listOf("habits", "log", "todo")

    private fun cacheFile(context: Context, k: String) = File(context.filesDir, "last-$k.md")

    private fun mem(context: Context): MutableMap<String, String> = files ?: HashMap<String, String>().also { m ->
        for (k in KEYS) m[k] = runCatching { cacheFile(context, k).readText() }.getOrDefault("")
        files = m
    }

    /** Raw text as this device currently knows it (never touches the vault). */
    fun raw(context: Context, k: String): String = synchronized(lock) { mem(context)[k].orEmpty() }

    /** Parsed data as this device currently knows it (never touches the vault). */
    fun data(context: Context): TrackerData = synchronized(lock) {
        parsed ?: mem(context).let { m ->
            VaultRepository.buildData(m["habits"].orEmpty(), m["log"].orEmpty(), m["todo"].orEmpty())
        }.also { parsed = it }
    }

    private fun setMem(context: Context, k: String, content: String): Boolean = synchronized(lock) {
        val m = mem(context)
        if (m[k] == content) return false
        m[k] = content
        parsed = null
        true
    }

    private fun announce(keys: Set<String>, origin: Origin) {
        if (keys.isNotEmpty()) for (l in listeners) runCatching { l(keys, origin) }
    }

    private fun persist(context: Context, k: String) {
        runCatching { cacheFile(context, k).writeText(raw(context, k)) }
    }

    private fun <T> onIo(block: () -> T) = io.submit<T> { block() }

    /**
     * Change one file. [op] runs twice: now, on what is in memory, and then on what is on
     * disk, so it must be a pure function of the content.
     */
    fun edit(context: Context, k: String, op: (String) -> String) {
        val app = context.applicationContext
        // one step, so that taps on different threads can't miss each other
        synchronized(lock) {
            val before = raw(app, k)
            val after = op(before)
            if (after == before) return
            setMem(app, k, after)
            queued.incrementAndGet()
            onIo { store(app, k, before, after, op) }
        }
        announce(setOf(k), Origin.USER)
    }

    private fun store(app: Context, k: String, before: String, after: String, op: (String) -> String) {
        var out: String? = null
        try {
            val repo = VaultRepository(app)
            val disk = repo.readOrNull(k)
            if (disk == null) {
                fail(app)
            } else {
                val next = if (disk == before) after else op(disk)
                if (next != disk && !repo.write(k, next)) fail(app) else out = next
            }
        } finally {
            queued.decrementAndGet()
        }
        if (out != null && settle(app, k, out)) announce(setOf(k), Origin.DISK)
        persist(app, k)
    }

    /** Take over what is on disk, unless taps still waiting to be stored are ahead of it. */
    private fun settle(context: Context, k: String, content: String): Boolean =
        synchronized(lock) { queued.get() == 0 && setMem(context, k, content) }

    /** Wait until the edits made so far are on disk. */
    fun flush() { onIo { }.get() }

    private fun fail(context: Context) {
        if (!reachable) return
        reachable = false
        announce(KEYS.toSet(), Origin.DISK)
    }

    /** The WebView's whole-file save: merged when the disk is no longer at [base]. */
    fun save(context: Context, k: String, content: String, base: String?): String {
        val app = context.applicationContext
        return onIo {
            val repo = VaultRepository(app)
            val disk = repo.readOrNull(k) ?: run { fail(app); error("The vault folder can't be read") }
            val out = if (base != null && disk != base && disk.isNotBlank()) Merge.merge3(base, disk, content) else content
            if (out != disk && !repo.write(k, out)) { fail(app); error("The vault folder can't be written") }
            if (settle(app, k, out)) announce(setOf(k), Origin.USER)
            persist(app, k)
            out
        }.get()
    }

    /** Take the disk's content. Cheap when nothing changed; blocks the calling thread. */
    fun reload(context: Context): Boolean {
        val app = context.applicationContext
        return onIo {
            if (queued.get() > 0) return@onIo true // the pending edits re-read it anyway
            val repo = VaultRepository(app)
            if (!repo.isConfigured()) return@onIo false
            val fresh = repo.readAll()
            val was = reachable
            reachable = fresh != null
            val changed = HashSet<String>()
            fresh?.forEach { (k, c) ->
                // a file caught empty is one being rewritten or still downloading
                if (c.isBlank() && raw(app, k).isNotBlank()) return@forEach
                if (settle(app, k, c)) { changed.add(k); persist(app, k) }
            }
            if (was != reachable) changed.addAll(KEYS)
            announce(changed, Origin.DISK)
            reachable
        }.get()
    }

    fun reloadAsync(context: Context) {
        val app = context.applicationContext
        Thread { runCatching { reload(app) } }.start()
    }

    /**
     * PC link: replace a file, but only if [expected] accepts its current content. On a
     * refusal the memory holds the current content, ready to be sent back.
     */
    fun swap(context: Context, k: String, content: String, expected: (String) -> Boolean): Swap {
        val app = context.applicationContext
        return onIo {
            val repo = VaultRepository(app)
            val disk = repo.readOrNull(k) ?: return@onIo Swap.UNAVAILABLE
            // edits still queued are newer than the disk: they have to land first
            if (queued.get() > 0) return@onIo Swap.STALE
            if (disk != content) {
                if (!expected(disk)) {
                    if (settle(app, k, disk)) announce(setOf(k), Origin.DISK)
                    return@onIo Swap.STALE
                }
                if (!repo.write(k, content)) return@onIo Swap.UNAVAILABLE
            }
            if (settle(app, k, content)) announce(setOf(k), Origin.LINK)
            persist(app, k)
            Swap.DONE
        }.get()
    }

    enum class Swap { DONE, STALE, UNAVAILABLE }

    /** Forget everything (another vault was picked). */
    fun reset(context: Context) {
        synchronized(lock) {
            files = null
            parsed = null
            for (k in KEYS) cacheFile(context, k).delete()
        }
        reachable = true
    }
}
