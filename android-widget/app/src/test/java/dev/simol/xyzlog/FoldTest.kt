package dev.simol.xyzlog

import dev.simol.xyzlog.widget.Fold
import dev.simol.xyzlog.widget.Row
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FoldTest {
    private fun list(s: String) = s.map { Row.Heading("$it", 1) }
    private fun move(key: String, a: String, b: String, most: Int = 5): List<Pair<Row, Fold.Step?>> {
        Fold.steps(key, list(a), false, most) { 10f }
        return Fold.steps(key, list(b), true, most) { 10f }
    }
    private fun List<Row>.text() = joinToString("") { (it as Row.Heading).text }

    @Test fun oneLeaves() {
        val s = move("1", "abcd", "acd")
        assertNull(s[0].second)
        assertEquals(listOf(10f, 10f), s.drop(1).map { it.second!!.slide })
        assertEquals("b", s[1].second!!.gone.text())
        assertEquals("", s[2].second!!.gone.text())
    }

    @Test fun twoApartLeave() {
        val s = move("2", "abcde", "ace")
        assertEquals(listOf(10f, 20f), s.drop(1).map { it.second!!.slide })
        // the second one that leaves goes up by the first
        assertEquals("d", s[2].second!!.gone.text())
        assertEquals(10f, s[2].second!!.goneSlide)
    }

    @Test fun theLastLeaves() {
        val s = move("3", "ab", "a")
        assertEquals(Row.End, s[1].first)
        assertEquals("b", s[1].second!!.gone.text())
    }

    @Test fun someAppear() {
        val s = move("4", "ad", "abcd")
        assertEquals(listOf(0f, 10f), listOf(1, 2).map { s[it].second!!.from })
        assertEquals(20f, s[1].second!!.room)
        assertEquals(-20f, s[3].second!!.slide)
    }

    @Test fun aLongGroupMovesByWhatIsInSight() {
        val s = move("5", "a0123456789b", "ab", most = 3)
        assertEquals(30f, s[1].second!!.slide)
        assertEquals("012", s[1].second!!.gone.text())
    }
}
