package dev.simol.xyzlog

import dev.simol.xyzlog.data.Merge
import java.io.File
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Test

/** Same cases as the Rust merge (`merge.rs`). */
class MergeTest {
    private val cases = JSONArray(File("../../packages/core/test/fixtures/merge.json").readText())

    @Test
    fun sharedFixtures() {
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val base = if (c.isNull("base")) null else c.getString("base")
            assertEquals(c.getString("name"), c.getString("out"), Merge.merge3(base, c.getString("a"), c.getString("b")))
        }
    }

    @Test
    fun mergingAgainChangesNothing() {
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val out = c.getString("out")
            for (side in listOf("a", "b")) {
                val s = c.getString(side)
                assertEquals(out, Merge.merge3(s, out, s))
                assertEquals(out, Merge.merge3(s, s, out))
            }
        }
    }
}
