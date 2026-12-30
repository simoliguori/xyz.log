package dev.simol.xyzlog

import dev.simol.xyzlog.data.QuickAdd
import dev.simol.xyzlog.data.TaskPriority
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Test

class QuickAddTest {
    /** a Wednesday */
    private val today = LocalDate.of(2026, 12, 30)

    private fun check(raw: String, text: String, due: String?, time: String? = null, priority: TaskPriority? = null, vararg marked: String) {
        val r = QuickAdd.analyze(raw, today)
        assertEquals(raw, listOf(text, due, time, priority), listOf(r.text, r.due?.toString(), r.time, r.priority))
        if (marked.isNotEmpty()) assertEquals(raw, marked.toList(), r.spans.map { raw.substring(it) })
    }

    @Test fun `plain words become date, time and priority`() {
        check("call mum today", "call mum", "2026-12-30", null, null, "today")
        check("pay rent tomorrow 9am !high", "pay rent", "2026-12-31", "09:00", TaskPriority.HIGH, "tomorrow", "9am", "!high")
        check("Pagare affitto Domani alle 9:30 !!!", "Pagare affitto", "2026-12-31", "09:30", TaskPriority.HIGHEST)
        check("cinema stasera", "cinema", "2026-12-30", "20:00")
        check("dentista venerdì alle ore 15", "dentista", "2027-01-01", "15:00")
        check("gym wednesday", "gym", "2026-12-30")
        check("gym next wednesday", "gym", "2027-01-06")
        check("review tra 2 settimane", "review", "2027-01-13")
        check("report 2027-02-03", "report", "2027-02-03")
        check("lunch 12am", "lunch", null, "00:00")
    }

    @Test fun `a day without a year is still to come`() {
        check("party 3 january", "party", "2027-01-03")
        check("cena 31/12", "cena", "2026-12-31")
        check("cena 3/1/26", "cena", "2026-01-03")
    }

    @Test fun `ordinary text is left alone`() {
        check("todayish plans", "todayish plans", null)
        check("buy 45/99 screws", "buy 45/99 screws", null)
        check("meet at 30", "meet at 30", null)
        check("", "", null)
        check("today", "", "2026-12-30", null, null, "today")
    }
}
