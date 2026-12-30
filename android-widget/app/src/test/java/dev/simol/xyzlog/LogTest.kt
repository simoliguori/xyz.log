package dev.simol.xyzlog

import dev.simol.xyzlog.data.MarkdownParser
import java.time.LocalDate
import java.time.LocalDateTime
import org.junit.Assert.assertEquals
import org.junit.Test

class LogTest {
    private val log = "- [x] 2026-08-21 musica ✅ 2026-12-25 🆔 my3iy3rx\n" +
        "- [x] 2026-12-14 17:55 cigarettes ✅ 2026-12-25 🆔 my3ixixp\n- [x] 2026-08-21 two words\n"

    /** as in core's parser.test.ts */
    @Test
    fun linesAnnotatedByAnotherPluginStillCount() {
        val day = LocalDate.of(2026, 8, 21)
        assertEquals(setOf("musica", "cigarettes"), MarkdownParser.parseLog(log).keys)
        assertEquals(LocalDateTime.of(2026, 12, 14, 17, 55), MarkdownParser.parseLastEvents(log)["cigarettes"])
        assertEquals(null, MarkdownParser.parseLog(MarkdownParser.clearLog(log, day, "musica"))["musica"])
        assertEquals(null, MarkdownParser.parseLog(MarkdownParser.toggleLog(log, day, "musica"))["musica"])
    }
}
