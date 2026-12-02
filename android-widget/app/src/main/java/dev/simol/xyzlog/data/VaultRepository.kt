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

    private fun dataFolder(): DocumentFile? {
        val uri = prefs.treeUri ?: return null
        var dir = DocumentFile.fromTreeUri(context, Uri.parse(uri)) ?: return null
        for (seg in prefs.folder.split('/').filter { it.isNotBlank() }) {
            dir = dir.findFile(seg)?.takeIf { it.isDirectory } ?: return null
        }
        return dir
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
        val habitsContent = readFile(HABITS_FILE) ?: ""
        val logContent = readFile(LOG_FILE) ?: ""
        return TrackerData(
            habits = MarkdownParser.parseHabits(habitsContent),
            categories = MarkdownParser.parseCategories(habitsContent),
            log = MarkdownParser.parseLog(logContent),
            todos = MarkdownParser.parseTodos(readFile(TODO_FILE) ?: ""),
            badHabits = MarkdownParser.parseBadHabits(habitsContent),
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

    companion object {
        const val HABITS_FILE = "Habits.md"
        const val LOG_FILE = "Habit Log.md"
        const val TODO_FILE = "Todo.md"
    }
}
