package dev.simol.xyzlog.data

import android.content.Context
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import java.time.LocalDate
import java.time.LocalTime

/**
 * Reads and writes the three tracker markdown files inside the Obsidian vault
 * sul telefono, tramite Storage Access Framework. Scritture minime (una riga)
 * to reduce conflicts with Obsidian Sync.
 */
class VaultRepository(private val context: Context) {

    private val prefs = Prefs(context)

    fun isConfigured(): Boolean = prefs.treeUri != null

    private fun treeRoot(): DocumentFile? =
        prefs.treeUri?.let { DocumentFile.fromTreeUri(context, Uri.parse(it)) }

    private fun dataFolder(): DocumentFile? {
        var dir = treeRoot() ?: return null
        for (seg in prefs.folder.split('/').filter { it.isNotBlank() }) {
            dir = dir.findFile(seg)?.takeIf { it.isDirectory } ?: return null
        }
        return dir
    }

    /**
     * After the user picks the vault tree, find the xyz.log data folder — or any
     * folder holding `Habits.md` — anywhere in the tree; if none exists, create
     * `xyz.log` with the three seed files. Persists the relative path in
     * `prefs.folder` (empty = the picked root). Mirrors the desktop
     * "locate_data_folder → create_data_folder" behaviour.
     */
    fun resolveOrCreateDataFolder(): String {
        val root = treeRoot() ?: return prefs.folder
        val found = locateDataFolder()
        if (found != null) {
            prefs.folder = found
        } else {
            createSeedFolder(root)
            prefs.folder = DATA_FOLDER
        }
        prefs.folderResolved = true
        return prefs.folder
    }

    /**
     * Locate the data folder, preferring a folder literally named "xyz.log"
     * (shallowest first) so a stray Habits.md elsewhere in the vault can't win.
     * Falls back to the picked root if the user pointed straight at the data
     * folder. Returns a relative path ("" = the picked root), or null if none.
     */
    private fun locateDataFolder(): String? {
        val root = treeRoot() ?: return null
        findNamedFolder(root, DATA_FOLDER)?.let { return it.joinToString("/") }
        if (root.findFile(HABITS_FILE)?.isFile == true) return "" // picked the data folder itself
        return null
    }

    /** Breadth-first search for a sub-folder named [target]; shallowest match wins. */
    private fun findNamedFolder(root: DocumentFile, target: String): List<String>? {
        val queue = ArrayDeque<Pair<DocumentFile, List<String>>>()
        queue.add(root to emptyList())
        var visited = 0
        while (queue.isNotEmpty() && visited < 4000) {
            val (dir, path) = queue.removeFirst()
            if (path.size > 6) continue
            for (child in dir.listFiles()) {
                if (!child.isDirectory) continue
                val name = child.name ?: continue
                if (name.startsWith('.') || name == "node_modules") continue
                if (name.equals(target, true)) return path + name
                queue.add(child to (path + name))
                visited++
            }
        }
        return null
    }

    private fun createSeedFolder(root: DocumentFile) {
        val dir = root.findFile(DATA_FOLDER)?.takeIf { it.isDirectory }
            ?: root.createDirectory(DATA_FOLDER) ?: return
        seed(dir, HABITS_FILE, "---\nhabits:\n---\n\n# Habits\n")
        seed(dir, LOG_FILE, "# Habit history\n\n")
        seed(dir, TODO_FILE, "# Todo\n\n")
    }

    private fun seed(dir: DocumentFile, name: String, content: String) {
        if (dir.findFile(name) != null) return
        val f = dir.createFile("text/markdown", name) ?: return
        // some SAF providers append/alter the extension — force the exact name back
        if (f.name != name) runCatching { f.renameTo(name) }
        context.contentResolver.openOutputStream(f.uri)?.use { it.write(content.toByteArray(Charsets.UTF_8)) }
    }

    private fun readFile(name: String): String? {
        val file = dataFolder()?.findFile(name) ?: return null
        return context.contentResolver.openInputStream(file.uri)
            ?.use { it.readBytes().toString(Charsets.UTF_8) }
    }

    private fun writeFile(name: String, content: String) {
        val file = dataFolder()?.findFile(name) ?: return
        // "wt" truncates the file: without it, shorter content would leave a dirty tail
        context.contentResolver.openOutputStream(file.uri, "wt")
            ?.use { it.write(content.toByteArray(Charsets.UTF_8)) }
    }

    fun readData(): TrackerData {
        // self-heal: if the stored folder no longer resolves to the data files
        // (e.g. the user picked the vault root, or xyz.log moved), re-locate it.
        if (prefs.treeUri != null && dataFolder()?.findFile(HABITS_FILE)?.isFile != true) {
            locateDataFolder()?.let { prefs.folder = it; prefs.folderResolved = true }
        }
        val habitsContent = readFile(HABITS_FILE) ?: ""
        val logContent = readFile(LOG_FILE) ?: ""
        val todoContent = readFile(TODO_FILE) ?: ""
        // cache the freshly-read raw files so the next launch can paint instantly
        // from them while this (slow SAF) read runs again in the background
        prefs.cacheHabits = habitsContent
        prefs.cacheLog = logContent
        prefs.cacheTodo = todoContent
        return buildData(habitsContent, logContent, todoContent)
    }

    /**
     * Parse the three tracker files from the last-read cache, without touching the
     * (slow) Storage Access Framework — used to paint the previous state instantly
     * on launch. Returns null if nothing has been cached yet.
     */
    fun readCachedData(): TrackerData? {
        val habitsContent = prefs.cacheHabits ?: return null
        return buildData(habitsContent, prefs.cacheLog ?: "", prefs.cacheTodo ?: "")
    }

    private fun buildData(habitsContent: String, logContent: String, todoContent: String): TrackerData {
        // A bad habit can live either under the dedicated `badhabits:` key or
        // inline under `habits:` with `bad: true`. Either way it belongs only in
        // the bad-habits widget/page — never mixed into the main habit list — so
        // split them here, once, for every consumer (widgets and the full app).
        val allHabits = MarkdownParser.parseHabits(habitsContent)
        val badFromKey = MarkdownParser.parseBadHabits(habitsContent)
        val knownBadIds = badFromKey.map { it.id }.toSet()
        return TrackerData(
            habits = allHabits.filter { !it.bad },
            categories = MarkdownParser.parseCategories(habitsContent),
            log = MarkdownParser.parseLog(logContent),
            todos = MarkdownParser.parseTodos(todoContent),
            badHabits = badFromKey + allHabits.filter { it.bad && it.id !in knownBadIds },
            lastEvent = MarkdownParser.parseLastEvents(logContent),
        )
    }

    /* ---------------- habits ---------------- */

    fun toggleHabit(habitId: String, date: LocalDate) {
        val content = readFile(LOG_FILE) ?: return
        writeFile(LOG_FILE, MarkdownParser.toggleLog(content, date, habitId))
    }

    fun incrementHabit(habitId: String, date: LocalDate) {
        val content = readFile(LOG_FILE) ?: return
        writeFile(LOG_FILE, MarkdownParser.incrementLog(content, date, habitId))
    }

    fun decrementHabit(habitId: String, date: LocalDate) {
        val content = readFile(LOG_FILE) ?: return
        writeFile(LOG_FILE, MarkdownParser.decrementLog(content, date, habitId))
    }

    fun clearHabit(habitId: String, date: LocalDate) {
        val content = readFile(LOG_FILE) ?: return
        writeFile(LOG_FILE, MarkdownParser.clearLog(content, date, habitId))
    }

    /**
     * Tap on the widget for a counter habit: countable → +1; goal-based → +1
     * up to the goal, then reset (so it can be corrected from the widget too).
     */
    fun tapHabit(habitId: String, date: LocalDate) {
        val habit = readData().habits.find { it.id == habitId } ?: run {
            toggleHabit(habitId, date); return
        }
        val counts = MarkdownParser.parseLog(readFile(LOG_FILE) ?: "")[habitId] ?: emptyMap()
        val countToday = counts[date] ?: 0
        when {
            habit.countable -> incrementHabit(habitId, date)
            countToday >= habit.goal -> clearHabit(habitId, date)
            else -> incrementHabit(habitId, date)
        }
    }

    fun addHabit(name: String) {
        val content = readFile(HABITS_FILE) ?: return
        val existing = MarkdownParser.parseHabits(content).map { it.id }.toSet()
        val base = MarkdownParser.slugifyHabitId(name)
        var id = base
        var n = 2
        while (id in existing) id = "$base-${n++}"
        writeFile(HABITS_FILE, MarkdownParser.addHabitToFrontmatter(content, id, name))
    }

    fun deleteHabit(id: String) {
        val content = readFile(HABITS_FILE) ?: return
        writeFile(HABITS_FILE, MarkdownParser.removeHabitFromFrontmatter(content, id))
    }

    fun setHabitFields(id: String, fields: Map<String, String>) {
        val content = readFile(HABITS_FILE) ?: return
        writeFile(HABITS_FILE, MarkdownParser.setHabitFieldsInFrontmatter(content, id, fields))
    }

    fun setHabitReminders(id: String, times: List<String>) {
        val value = if (times.isEmpty()) "" else MarkdownParser.serializeTimeList(times)
        setHabitFields(id, mapOf("reminders" to value))
    }

    /* ---------------- bad habits ---------------- */

    /** Log one bad-habit occurrence now (timestamped), e.g. a cigarette. */
    fun incrementBad(habitId: String, date: LocalDate = LocalDate.now()) {
        val content = readFile(LOG_FILE) ?: return
        val now = LocalTime.now()
        val time = "%02d:%02d".format(now.hour, now.minute)
        writeFile(LOG_FILE, MarkdownParser.appendEvent(content, date, habitId, time))
    }

    /** Undo the most recent occurrence of a bad habit on a given day. */
    fun decrementBad(habitId: String, date: LocalDate = LocalDate.now()) {
        val content = readFile(LOG_FILE) ?: return
        writeFile(LOG_FILE, MarkdownParser.removeLastEvent(content, date, habitId))
    }

    fun addBadHabit(name: String) {
        val content = readFile(HABITS_FILE) ?: return
        val existing = (MarkdownParser.parseHabits(content) + MarkdownParser.parseBadHabits(content))
            .map { it.id }.toSet()
        val base = MarkdownParser.slugifyHabitId(name)
        var id = base
        var n = 2
        while (id in existing) id = "$base-${n++}"
        writeFile(HABITS_FILE, MarkdownParser.addHabitToFrontmatter(content, id, name, key = "badhabits"))
    }

    fun deleteBadHabit(id: String) {
        val content = readFile(HABITS_FILE) ?: return
        writeFile(HABITS_FILE, MarkdownParser.removeHabitFromFrontmatter(content, id, "badhabits"))
    }

    fun setBadHabitFields(id: String, fields: Map<String, String>) {
        val content = readFile(HABITS_FILE) ?: return
        writeFile(HABITS_FILE, MarkdownParser.setHabitFieldsInFrontmatter(content, id, fields, "badhabits"))
    }

    /* ---------------- tasks ---------------- */

    fun toggleTodo(raw: String) {
        val content = readFile(TODO_FILE) ?: return
        writeFile(TODO_FILE, MarkdownParser.replaceLine(content, raw) {
            MarkdownParser.toggleTodoLine(it, LocalDate.now())
        })
    }

    fun deleteTodo(raw: String) {
        val content = readFile(TODO_FILE) ?: return
        writeFile(TODO_FILE, MarkdownParser.replaceLine(content, raw) { null })
    }

    fun addTodo(text: String, priority: TaskPriority, due: LocalDate?, time: String? = null) {
        val content = readFile(TODO_FILE) ?: return
        writeFile(TODO_FILE, MarkdownParser.appendLine(content, MarkdownParser.serializeTodo(text, priority, due, time)))
    }

    /* ---------------- raw file access (for the WebView UI) ----------------
       The full app now runs the shared web UI inside a WebView; it does all
       parsing and mutation in the TS core and hands us whole files to persist. */

    /** The three tracker files as raw text; also refreshes the instant-paint cache. */
    fun readRawFiles(): Triple<String, String, String> {
        if (prefs.treeUri != null && dataFolder()?.findFile(HABITS_FILE)?.isFile != true) {
            locateDataFolder()?.let { prefs.folder = it; prefs.folderResolved = true }
        }
        val h = readFile(HABITS_FILE) ?: ""
        val l = readFile(LOG_FILE) ?: ""
        val t = readFile(TODO_FILE) ?: ""
        prefs.cacheHabits = h
        prefs.cacheLog = l
        prefs.cacheTodo = t
        return Triple(h, l, t)
    }

    /** Overwrite one tracker file wholesale (the web UI sends the full new text). */
    fun writeRawFile(which: String, content: String) {
        val name = when (which) {
            "habits" -> HABITS_FILE
            "log" -> LOG_FILE
            else -> TODO_FILE
        }
        writeFile(name, content)
    }

    /** Locate the data folder in the picked tree (relative path, or null). */
    fun locateDataFolderPublic(): String? {
        val rel = locateDataFolder() ?: return null
        prefs.folder = rel
        prefs.folderResolved = true
        return rel
    }

    /** Create the xyz.log seed folder at the picked tree root; returns its path. */
    fun createDataFolderPublic(): String {
        val root = treeRoot() ?: return prefs.folder
        createSeedFolder(root)
        prefs.folder = DATA_FOLDER
        prefs.folderResolved = true
        return DATA_FOLDER
    }

    /* ---------------- media ---------------- */

    /** Copy bytes into `<data folder>/attachments/<name>` (deduping) and return the
        path relative to the data folder, to embed in a task. */
    fun attachMedia(name: String, bytes: ByteArray): String {
        val base = dataFolder() ?: return ""
        val dir = base.findFile(ATTACH_DIR)?.takeIf { it.isDirectory }
            ?: base.createDirectory(ATTACH_DIR) ?: return ""
        var fname = name
        var i = 2
        while (dir.findFile(fname) != null) fname = dedupeName(name, i++)
        val f = dir.createFile(mimeOf(name), fname) ?: return ""
        if (f.name != fname) runCatching { f.renameTo(fname) }
        context.contentResolver.openOutputStream(f.uri)?.use { it.write(bytes) }
        return "$ATTACH_DIR/${f.name ?: fname}"
    }

    /** A data: URL for a data-folder-relative attachment path (for in-app preview). */
    fun mediaSrc(rel: String): String {
        var dir = dataFolder() ?: return ""
        val parts = rel.split('/').filter { it.isNotBlank() }
        if (parts.isEmpty()) return ""
        for (seg in parts.dropLast(1)) {
            dir = dir.findFile(seg)?.takeIf { it.isDirectory } ?: return ""
        }
        val file = dir.findFile(parts.last()) ?: return ""
        val bytes = context.contentResolver.openInputStream(file.uri)?.use { it.readBytes() } ?: return ""
        val b64 = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
        return "data:${mimeOf(rel)};base64,$b64"
    }

    /** Obsidian's configured accent (#rrggbb) from .obsidian/appearance.json, or null. */
    fun obsidianAccent(): String? {
        val root = treeRoot() ?: return null
        val obs = root.findFile(".obsidian")?.takeIf { it.isDirectory } ?: return null
        val file = obs.findFile("appearance.json")?.takeIf { it.isFile } ?: return null
        val text = context.contentResolver.openInputStream(file.uri)
            ?.use { it.readBytes().toString(Charsets.UTF_8) } ?: return null
        val accent = runCatching { org.json.JSONObject(text).optString("accentColor", "") }.getOrNull() ?: return null
        return accent.trim().takeIf { it.startsWith("#") && (it.length == 4 || it.length == 7) }
    }

    private fun dedupeName(name: String, i: Int): String {
        val dot = name.lastIndexOf('.')
        return if (dot > 0) "${name.substring(0, dot)}-$i${name.substring(dot)}" else "$name-$i"
    }

    private fun mimeOf(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "gif" -> "image/gif"
        "webp" -> "image/webp"
        "svg" -> "image/svg+xml"
        "bmp" -> "image/bmp"
        "avif" -> "image/avif"
        "mp4" -> "video/mp4"
        "webm" -> "video/webm"
        "mov" -> "video/quicktime"
        "mp3" -> "audio/mpeg"
        "wav" -> "audio/wav"
        "ogg" -> "audio/ogg"
        "pdf" -> "application/pdf"
        else -> "application/octet-stream"
    }

    companion object {
        const val DATA_FOLDER = "xyz.log"
        const val HABITS_FILE = "Habits.md"
        const val LOG_FILE = "Habit Log.md"
        const val TODO_FILE = "Todo.md"
        const val ATTACH_DIR = "attachments"
    }
}
