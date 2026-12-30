package dev.simol.xyzlog.data

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters

/**
 * Quick add in plain words: "pay rent tomorrow 9am !high" gives text, date, time and priority,
 * plus where each was found, to highlight it while typing. English and Italian.
 * Twin of `apps/windows-widget/src/quickadd.ts`: change both.
 */
object QuickAdd {
    data class Result(
        /** what is left once the recognised words are taken out */
        val text: String,
        val due: LocalDate?,
        val time: String?,
        val priority: TaskPriority?,
        /** the recognised words, as ranges of the original string */
        val spans: List<IntRange>,
    )

    // whole weekday names only: the short forms collide with ordinary words
    private val WEEKDAYS = listOf(
        "monday lunedi lunedì", "tuesday martedi martedì", "wednesday mercoledi mercoledì", "thursday giovedi giovedì",
        "friday venerdi venerdì", "saturday sabato", "sunday domenica",
    ).flatMapIndexed { i, names -> names.split(' ').map { it to DayOfWeek.of(i + 1) } }.toMap()
    private val MONTHS = listOf(
        "january jan gennaio gen", "february feb febbraio", "march marzo", "april apr aprile", "may maggio mag",
        "june jun giugno giu", "july jul luglio lug", "august aug agosto ago", "september sep sept settembre set",
        "october oct ottobre ott", "november nov novembre", "december dec dicembre dic",
    ).flatMapIndexed { i, names -> names.split(' ').map { it to i + 1 } }.toMap()
    private val PRIORITIES = mapOf(
        TaskPriority.HIGHEST to "highest massima urgent urgente", TaskPriority.HIGH to "high alta",
        TaskPriority.LOW to "low bassa", TaskPriority.LOWEST to "lowest minima",
    ).flatMap { (p, names) -> names.split(' ').map { it to p } }.toMap()

    private class State(val today: LocalDate) {
        var due: LocalDate? = null
        var time: String? = null
        var priority: TaskPriority? = null
        var evening = false
    }

    /** [read] returns false when the words turn out not to mean anything (day 45, hour 30). */
    private class Matcher(words: String, val done: (State) -> Boolean, val read: (List<String>, State) -> Boolean) {
        val regex = Regex("(?<=^|\\s)$words(?=\\s|$)", RegexOption.IGNORE_CASE)
    }

    private fun date(words: String, read: (List<String>, LocalDate) -> LocalDate?) = Matcher(words, { it.due != null }) { m, st ->
        read(m, st.today)?.also { st.due = it } != null
    }
    /** groups: hour, minutes, am/pm */
    private fun time(words: String) = Matcher(words, { it.time != null }) { m, st ->
        val h = m[1].toInt().let {
            if (m[3].isEmpty()) it else if (m[3].startsWith("p", true)) (if (it < 12) it + 12 else it) else if (it == 12) 0 else it
        }
        val min = m[2].ifEmpty { "0" }.toInt()
        (h <= 23 && min <= 59).also { if (it) st.time = "%02d:%02d".format(h, min) }
    }
    private fun priority(words: String, of: (String) -> TaskPriority?) = Matcher(words, { false }) { m, st ->
        st.priority = of(m[1].lowercase()); true
    }

    private fun day(y: Int, m: Int, d: Int) = runCatching { LocalDate.of(y, m, d) }.getOrNull()
    /** a day without its year is the next one to come */
    private fun nextDay(today: LocalDate, m: Int, d: Int) = day(today.year, m, d)?.let { if (it < today) day(today.year + 1, m, d) else it }

    private val weekday = WEEKDAYS.keys.joinToString("|", "(", ")")
    private val month = MONTHS.keys.joinToString("|", "(", ")")

    private val MATCHERS = listOf(
        priority("(!{2,3})") { if (it.length == 3) TaskPriority.HIGHEST else TaskPriority.HIGH },
        priority("!(${PRIORITIES.keys.joinToString("|")})") { PRIORITIES[it] },
        time("(?:at|alle(?: ore)?|ore|h)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?"),
        time("(\\d{1,2}):(\\d{2})\\s*(am|pm)?"),
        time("(\\d{1,2})()\\s*(am|pm)"),
        date("(today|oggi)") { _, t -> t },
        date("(tomorrow|domani)") { _, t -> t.plusDays(1) },
        Matcher("(tonight|stasera|stanotte)", { it.due != null }) { _, st -> st.due = st.today; st.evening = true; true },
        date("(?:in|tra|fra)\\s+(\\d{1,3})\\s*(days?|giorni|weeks?|settimane?|settimana)") { m, t ->
            t.plusDays(m[1].toLong() * if (Regex("week|settiman", RegexOption.IGNORE_CASE) in m[2]) 7 else 1)
        },
        date("(next week|prossima settimana)") { _, t -> t.plusDays(7) },
        date("(?:next|prossimo|prossima)\\s+$weekday") { m, t -> t.with(TemporalAdjusters.next(WEEKDAYS.getValue(m[1].lowercase()))) },
        date(weekday) { m, t -> t.with(TemporalAdjusters.nextOrSame(WEEKDAYS.getValue(m[1].lowercase()))) },
        date("(\\d{4})-(\\d{1,2})-(\\d{1,2})") { m, _ -> day(m[1].toInt(), m[2].toInt(), m[3].toInt()) },
        date("(\\d{1,2})[/.](\\d{1,2})(?:[/.](\\d{2,4}))?") { m, t ->
            val (d, mo) = m[1].toInt() to m[2].toInt()
            if (m[3].isEmpty()) nextDay(t, mo, d) else day(m[3].toInt().let { if (it < 100) it + 2000 else it }, mo, d)
        },
        date("(\\d{1,2})\\s+$month") { m, t -> nextDay(t, MONTHS.getValue(m[2].lowercase()), m[1].toInt()) },
        date("$month\\s+(\\d{1,2})") { m, t -> nextDay(t, MONTHS.getValue(m[1].lowercase()), m[2].toInt()) },
    )

    fun analyze(raw: String, today: LocalDate = LocalDate.now()): Result {
        val st = State(today)
        val spans = mutableListOf<IntRange>()
        for (matcher in MATCHERS) {
            if (matcher.done(st)) continue
            val m = matcher.regex.find(raw) ?: continue
            if (spans.any { m.range.first <= it.last && m.range.last >= it.first }) continue
            if (matcher.read(m.groupValues, st)) spans += m.range
        }
        if (st.evening && st.time == null) st.time = "20:00"
        spans.sortBy { it.first }
        val text = StringBuilder(raw).apply { spans.asReversed().forEach { delete(it.first, it.last + 1) } }
        return Result(text.replace(Regex("\\s{2,}"), " ").trim(), st.due, st.time, st.priority, spans)
    }
}
