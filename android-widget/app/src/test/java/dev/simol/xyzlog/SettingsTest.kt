package dev.simol.xyzlog

import dev.simol.xyzlog.data.MarkdownParser.parseSettings
import dev.simol.xyzlog.data.MarkdownParser.setSetting
import dev.simol.xyzlog.data.VaultRepository
import org.junit.Assert.assertEquals
import org.junit.Test

/** Same cases as packages/core/test/settings.test.ts. */
class SettingsTest {
    private val doc = "---\nlink: 0123456789abcdef\nhabits:\n  - id: read\n    name: Read\ncategories:\n  - icon: nf-book\n    name: mind\n---\n\n# Habits \$& \$1\n"

    @Test fun `written next to the link, the rest stays as it is`() {
        val md = setSetting(setSetting(setSetting(doc, "dayEnd", "04:00"), "todoSort", "due-asc"), "overdue", "last")
        assertEquals(doc.replace("habits:", "dayEnd: \"04:00\"\ntodoSort: due-asc\noverdue: last\nhabits:"), md)
        assertEquals(mapOf("dayEnd" to "04:00", "todoSort" to "due-asc", "overdue" to "last"), parseSettings(md))
        assertEquals(md, setSetting(md, "dayEnd", "04:00"))
        assertEquals(md.replace("04:00", "00:00"), setSetting(md, "dayEnd", "00:00"))
        val data = VaultRepository.buildData(md, "", "")
        assertEquals(1, data.habits.size)
        assertEquals("04:00", data.settings["dayEnd"])
    }

    @Test fun `what isn't a setting, or isn't valid, is not one`() {
        assertEquals(emptyMap<String, String>(), parseSettings(doc))
        assertEquals(mapOf("overdueNewest" to "false"), parseSettings("---\ndayEnd: soon\nlang: fr\noverdueNewest: false\n---\n"))
        assertEquals(emptyMap<String, String>(), parseSettings(doc.replace("name: Read", "lang: it")))
    }

    @Test fun `a file that is empty or not all here is never written`() {
        assertEquals("", setSetting("", "lang", "it"))
        assertEquals("---\nhabits:\n  - id: re", setSetting("---\nhabits:\n  - id: re", "lang", "it"))
        assertEquals("---\nlang: it\n---\n# Habits\n", setSetting("# Habits\n", "lang", "it"))
    }
}
