package dev.simol.xyzlog.data

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import androidx.documentfile.provider.DocumentFile

/**
 * Reads and writes the vault on the phone through the Storage Access Framework.
 * [TrackerStore] is the only caller for the three tracker files.
 */
class VaultRepository(private val context: Context) {

    private val prefs = Prefs(context)

    fun isConfigured(): Boolean = prefs.treeUri != null

    private fun treeRoot(): DocumentFile? =
        prefs.treeUri?.let { DocumentFile.fromTreeUri(context, Uri.parse(it)) }

    private fun dataFolder(): DocumentFile? {
        var dir = treeRoot() ?: return null
        for (seg in prefs.folder.split('/').filter { it.isNotBlank() }) {
            dir = child(dir, seg)?.takeIf { it.isDirectory } ?: return null
        }
        return dir
    }

    /** `findFile` asks for the name of every file in the folder, one at a time. The phone's
        storage names documents by their path, so there the file can be asked for directly. */
    private fun child(dir: DocumentFile, name: String): DocumentFile? {
        if (dir.uri.authority == "com.android.externalstorage.documents") runCatching {
            val id = DocumentsContract.getDocumentId(dir.uri)
            val uri = DocumentsContract.buildDocumentUriUsingTree(dir.uri, if (id.endsWith(":")) id + name else "$id/$name")
            DocumentFile.fromTreeUri(context, uri)?.takeIf { it.uri == uri && it.exists() }?.let { return it }
        }
        return dir.findFile(name)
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

    /* ---------------- the tracker files ---------------- */

    /**
     * Direct URI of a path below the data folder. On the phone's own storage a document's
     * id is its path, so there is no need to walk the tree with a query per folder.
     */
    fun directUri(vararg path: String): Uri? {
        val tree = Uri.parse(prefs.treeUri ?: return null)
        if (tree.authority != "com.android.externalstorage.documents") return null
        val root = DocumentsContract.getTreeDocumentId(tree)
        val rel = (prefs.folder.split('/') + path).filter { it.isNotBlank() }.joinToString("/")
        val id = if (rel.isEmpty()) root else if (root.endsWith(":")) root + rel else "$root/$rel"
        return DocumentsContract.buildDocumentUriUsingTree(tree, id)
    }

    private fun uriOf(k: String): Uri? {
        val name = fileName(k)
        return directUri(name) ?: dataFolder()?.findFile(name)?.uri
    }

    /** A file's text, or null when it can't be read (missing file, moved vault). */
    fun readOrNull(k: String): String? = runCatching {
        context.contentResolver.openInputStream(uriOf(k) ?: return null)?.use { it.readBytes().toString(Charsets.UTF_8) }
    }.getOrNull()

    fun write(k: String, content: String): Boolean = runCatching {
        // "wt" truncates: without it shorter content would leave the old tail behind
        context.contentResolver.openOutputStream(uriOf(k) ?: return false, "wt")
            ?.use { it.write(content.toByteArray(Charsets.UTF_8)) } != null
    }.getOrDefault(false)

    /** All three files, or null when the data folder isn't there any more. */
    fun readAll(): Map<String, String>? {
        var habits = readOrNull("habits")
        if (habits == null && prefs.treeUri != null) {
            // the folder may have been moved inside the vault: look for it once
            val found = runCatching { locateDataFolder() }.getOrNull() ?: return null
            prefs.folder = found
            habits = readOrNull("habits") ?: return null
        }
        return mapOf(
            "habits" to (habits ?: return null),
            "log" to readOrNull("log").orEmpty(),
            "todo" to readOrNull("todo").orEmpty(),
        )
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

    /** The file at a data-folder-relative attachment path. */
    fun mediaFile(rel: String): DocumentFile? {
        val parts = rel.split('/').filter { it.isNotBlank() }
        if (parts.isEmpty()) return null
        return parts.fold(dataFolder()) { dir, name -> dir?.let { child(it, name) } }
    }

    /** A data: URL for a data-folder-relative attachment path (for in-app preview). */
    fun mediaSrc(rel: String): String {
        val file = mediaFile(rel) ?: return ""
        val bytes = context.contentResolver.openInputStream(file.uri)?.use { it.readBytes() } ?: return ""
        val b64 = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
        return "data:${mimeOf(rel)};base64,$b64"
    }

    /** The vault's name, when the linked folder is a whole vault. */
    fun vaultName(): String? = treeRoot()?.takeIf { child(it, ".obsidian") != null }?.name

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
        fun fileName(k: String) = when (k) {
            "habits" -> HABITS_FILE
            "log" -> LOG_FILE
            else -> TODO_FILE
        }

        fun buildData(habitsContent: String, logContent: String, todoContent: String): TrackerData {
            // A bad habit can live under `badhabits:` or under `habits:` with `bad: true`.
            // Either way it belongs only to the bad-habits surfaces.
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

        const val DATA_FOLDER = "xyz.log"
        const val HABITS_FILE = "Habits.md"
        const val LOG_FILE = "Habit Log.md"
        const val TODO_FILE = "Todo.md"
        const val ATTACH_DIR = "attachments"
    }
}
