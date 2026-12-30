package dev.simol.xyzlog.widget

import dev.simol.xyzlog.data.Habit
import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.MarkdownParser.TodoGroup
import dev.simol.xyzlog.data.Todo
import dev.simol.xyzlog.data.TrackerData
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

/** The app settings the widget has to honour too. */
data class ListConfig(
    val italian: Boolean = false,
    val sort: String = "date",
    val overdue: MarkdownParser.Overdue = MarkdownParser.Overdue.LAST,
    val overdueNewest: Boolean = true,
    /** task groups closed by the user, by key */
    val collapsed: Set<String> = emptySet(),
) {
    fun t(en: String, it: String) = if (italian) it else en
}

/** What a widget list shows, in the PC's order (`render.ts`: renderTodos, renderHabits). */
sealed class Row {
    /** its place on the ground that the pinned tasks share, if it is one of them */
    open val pin: Pin? get() = null
    enum class Pin { ALONE, TOP, MIDDLE, BOTTOM }

    /** the same row in two repaints; see [keyed] for the ones with the same text */
    val key: String get() = when (this) {
        is Heading -> "h/$group/$text"
        is Task -> "t/$group/${todo.depth}/${todo.text}"
        is HabitRow -> "b/${habit.id}"
        is Day -> "day/${day != null}"
        is More -> "more"
        End -> "end"
    }

    /** [group]: the key of the tasks a tap closes or opens; empty for a plain heading */
    data class Heading(
        val text: String, val count: Int, val icon: String = "", val alert: Boolean = false,
        val group: String = "", val closed: Boolean = false, override val pin: Pin? = null,
    ) : Row()
    /** [notes]: its description, one line for each of the first two */
    data class Task(
        val todo: Todo, val done: Boolean, val date: String, val overdue: Boolean, val group: String = "",
        val branch: MarkdownParser.Branch? = null, val notes: List<String> = emptyList(), override val pin: Pin? = null,
    ) : Row()
    data class HabitRow(
        val habit: Habit, val count: Int, val done: Boolean, val streak: Int,
        /** the last week, oldest first; [shown] is the day the box is about, [now] is today, if it is there */
        val days: List<Boolean>, val day: LocalDate, val shown: Int = days.lastIndex, val now: Int = days.lastIndex,
    ) : Row()
    /** The day the habits are about, to go back to an earlier one. Without a day, just its room. */
    data class Day(val day: LocalDate?, val today: LocalDate) : Row()
    data class More(val count: Int) : Row()
    /** nothing: a place for what leaves the bottom of the list */
    data object End : Row()
}

object WidgetModel {
    /** Each row with a key of its own: the second of two alike is another one. */
    fun keyed(list: List<Row>): List<Pair<String, Row>> {
        val seen = HashMap<String, Int>()
        return list.map { r -> "${r.key}#${seen.merge(r.key, 1, Int::plus)}" to r }
    }

    /** Rows travel inside the update: keep it well under the system's size limit. */
    private const val MAX_TASKS = 60

    /** [justDone]: lines ticked a moment ago, still shown (struck) so they can be undone;
        [waiting]: the ones among them that still look open. */
    fun tasks(all: List<Todo>, cfg: ListConfig, today: LocalDate, headings: Boolean, justDone: Set<String>, waiting: Set<String> = emptySet()): List<Row> {
        val todos = all.map { if (it.done && it.raw in justDone) it.copy(done = false) else it }
        val out = mutableListOf<Row>()
        fun rows(list: List<Todo>, key: String = "") {
            val tree = MarkdownParser.branches(todos, list)
            list.mapIndexedTo(out) { i, t ->
                Row.Task(
                    t, t.raw in justDone && t.raw !in waiting, due(t, cfg, today), t.due != null && t.due.isBefore(today), key, tree[i],
                    t.description.orEmpty().lines().map(MarkdownParser::displayText).filter { it.isNotBlank() && it != "…" }.take(2),
                )
            }
        }
        fun group(key: String, title: String, list: List<Todo>, alert: Boolean = false) {
            if (list.isEmpty()) return
            // without its heading a closed group could not be opened again
            val closed = headings && key in cfg.collapsed
            if (headings) out.add(Row.Heading(title, list.size, alert = alert, group = key, closed = closed))
            if (!closed) rows(list, key)
        }
        // what was pinned: on top of everything, in any order, on a ground of its own
        val (pinned, others) = MarkdownParser.splitPinned(todos)
        group("grp:pinned", cfg.t("Pinned", "Fissate"), pinned)
        for (i in out.indices) {
            val pin = when {
                out.size == 1 -> Row.Pin.ALONE
                i == 0 -> Row.Pin.TOP
                i == out.lastIndex -> Row.Pin.BOTTOM
                else -> Row.Pin.MIDDLE
            }
            out[i] = when (val r = out[i]) { is Row.Heading -> r.copy(pin = pin); is Row.Task -> r.copy(pin = pin); else -> r }
        }
        for (g in MarkdownParser.groupBySource(others)) group("src:${g.source}", g.title, g.todos)

        val overdueLabel = cfg.t("Overdue", "In ritardo")
        val byDate = MarkdownParser.groupTodos(others, today, cfg.overdue, cfg.overdueNewest)
        if (cfg.sort == "date") {
            for ((id, list) in byDate) {
                group(
                    "grp:" + id.name.lowercase(),
                    when (id) {
                        TodoGroup.TODAY -> cfg.t("Today", "Oggi")
                        TodoGroup.NEXT7 -> cfg.t("Next 7 days", "Prossimi 7 giorni")
                        TodoGroup.LATER -> cfg.t("Later", "Più avanti")
                        TodoGroup.OVERDUE -> overdueLabel
                        TodoGroup.NODATE -> cfg.t("No date", "Senza data")
                    },
                    list, alert = id == TodoGroup.OVERDUE,
                )
            }
        } else {
            val late = byDate.firstOrNull { it.first == TodoGroup.OVERDUE }?.second.orEmpty()
            if (cfg.overdue == MarkdownParser.Overdue.TOP) group("grp:overdue", overdueLabel, late, alert = true)
            val last = cfg.overdue == MarkdownParser.Overdue.LAST && late.isNotEmpty()
            val rest = sorted(others.filter { !it.done && it.source == null && it !in late && it.depth == 0 }, cfg.sort)
            // by due date, what is overdue comes right after today and the coming days: the undated go below it
            val (undated, dated) = rest.partition { last && cfg.sort.startsWith("due") && it.due == null }
            // subtasks stay with their task
            fun tree(tops: List<Todo>) = tops.flatMap { MarkdownParser.withSubtasks(todos, it) }
            rows(tree(dated))
            if (last) group("grp:overdue", overdueLabel, late, alert = true)
            if (undated.isNotEmpty()) group("grp:nodate", cfg.t("No date", "Senza data"), tree(undated))
        }
        val tasks = out.count { it is Row.Task }
        if (tasks <= MAX_TASKS) return out
        var left = MAX_TASKS
        return out.takeWhile { it !is Row.Task || left-- > 0 } + Row.More(tasks - MAX_TASKS)
    }

    private fun sorted(open: List<Todo>, sort: String): List<Todo> = when (sort) {
        "added-desc" -> open.reversed()
        "priority" -> open.sortedBy { t ->
            // "no priority" last, as on the PC
            if (t.priority.emoji.isEmpty()) 9 else t.priority.ordinal
        }
        "due-asc" -> open.sortedBy { it.due ?: LocalDate.MAX }
        "due-desc" -> open.sortedByDescending { it.due ?: LocalDate.MIN }
        else -> open
    }

    private fun due(t: Todo, cfg: ListConfig, today: LocalDate): String {
        val locale = if (cfg.italian) Locale.ITALIAN else Locale.ENGLISH
        val day = when (t.due) {
            null -> null
            today -> if (t.time != null) null else cfg.t("today", "oggi")
            today.plusDays(1) -> cfg.t("tomorrow", "domani")
            else -> t.due.format(DateTimeFormatter.ofPattern(if (t.due.year == today.year) "d MMM" else "d MMM yy", locale))
        }
        return listOfNotNull(day, t.time).joinToString(" ")
    }

    /** "Today", "Yesterday" or "Sun 27 Dec" */
    fun dayName(day: LocalDate, today: LocalDate, cfg: ListConfig): String = when (day) {
        today -> cfg.t("Today", "Oggi")
        today.minusDays(1) -> cfg.t("Yesterday", "Ieri")
        else -> day.format(DateTimeFormatter.ofPattern("EEE d MMM", if (cfg.italian) Locale.ITALIAN else Locale.ENGLISH))
    }

    /** Habits split in [columns] of whole categories, each about the same height. */
    fun habits(d: TrackerData, today: LocalDate, headings: Boolean, columns: Int, day: LocalDate? = today): List<List<Row>> {
        if (d.habits.isEmpty()) return List(columns) { emptyList() }
        val top = listOfNotNull(day?.let { Row.Day(it, today) })
        val categories = MarkdownParser.habitCategories(d).associate { it.icon to it.name }
        val groups = mutableListOf<List<Row>>()
        val seen = HashSet<String>()
        for (h in d.habits) {
            val name = categories[h.icon]
            if (name == null) {
                groups.add(listOf(habit(h, d, today, day ?: today)))
            } else if (seen.add(h.icon)) {
                val mates = d.habits.filter { it.icon == h.icon }
                val head = if (headings) listOf(Row.Heading(name, mates.size, h.icon)) else emptyList()
                groups.add(head + mates.map { habit(it, d, today, day ?: today) })
            }
        }
        if (columns == 1) return listOf(top + groups.flatten())
        val beside = top.map { Row.Day(null, today) }
        // a single category can't be split between columns by group: cut it in the middle
        if (groups.size == 1) return groups[0].let { listOf(top + it.take((it.size + 1) / 2), beside + it.drop((it.size + 1) / 2)) }
        val total = groups.sumOf { it.size }
        val left = mutableListOf<Row>()
        val right = mutableListOf<Row>()
        for (g in groups) {
            if (right.isEmpty() && (left.isEmpty() || left.size + g.size / 2 < (total + 1) / 2)) left.addAll(g) else right.addAll(g)
        }
        return listOf(top + left, beside + right)
    }

    private fun habit(h: Habit, d: TrackerData, today: LocalDate, day: LocalDate): Row.HabitRow {
        val counts = d.log[h.id] ?: emptyMap()
        // the strip stays on this week while the shown day is in it, then follows it back
        val end = if (day.isBefore(today.minusDays(6))) day else today
        return Row.HabitRow(
            h, counts[day] ?: 0,
            MarkdownParser.doneToday(h, counts, day),
            MarkdownParser.streak(counts, today, h.goal, h.cadence),
            (6 downTo 0).map { (counts[end.minusDays(it.toLong())] ?: 0) >= h.goal },
            day, 6 - ChronoUnit.DAYS.between(day, end).toInt(), if (end == today) 6 else -1,
        )
    }
}
