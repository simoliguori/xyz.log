package dev.simol.xyzlog

import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.widget.Fold
import dev.simol.xyzlog.widget.Row
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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

    private fun task(text: String, group: String = "g", depth: Int = 0) =
        Row.Task(MarkdownParser.parseTodoLine("- [ ] $text")!!.copy(depth = depth), false, "", false, group)
    private fun tasks(s: String, group: String = "g") = s.map { task("$it", group) }
    private fun moveRows(key: String, a: List<Row>, b: List<Row>, most: Int = 9, height: (Row) -> Float = { 10f }): List<Pair<Row, Fold.Step?>> {
        Fold.steps(key, a, false, most, height)
        return Fold.steps(key, b, true, most, height)
    }

    @Test fun aTaskIsAdded() {
        val s = moveRows("6", tasks("ab"), tasks("axb"))
        assertNull(s[0].second)
        assertEquals(10f, s[1].second!!.room)
        assertEquals(-10f, s[2].second!!.slide)
    }

    @Test fun aTaskGoesDownTheList() {
        val s = moveRows("7", tasks("abcd"), tasks("bcad"))
        // it leaves by the side from above the ones that come up, and comes back below them
        assertEquals(listOf(10f, 10f), s.take(2).map { it.second!!.slide })
        assertEquals("a", (s[0].second!!.gone.single() as Row.Task).todo.text)
        assertTrue(s[0].second!!.aside)
        assertTrue(s[2].second!!.back)
        assertNull(s[3].second)
    }

    @Test fun aTaskGoesToAnotherGroup() {
        fun h(t: String) = Row.Heading(t, 1, group = t)
        val s = moveRows("8", listOf(h("p")) + tasks("a", "p") + h("q") + tasks("bc", "q"), listOf(h("p")) + tasks("ac", "p") + h("q") + tasks("b", "q"))
        assertNull(s[0].second)
        assertNull(s[1].second)
        assertTrue(s[2].second!!.back)
        assertEquals(listOf(-10f, -10f), s.subList(3, 5).map { it.second!!.slide })
        // it was the last: what it leaves is below everything
        assertEquals(Row.End, s[5].first)
        assertTrue(s[5].second!!.aside)
        assertEquals(-10f, s[5].second!!.goneSlide)
    }

    @Test fun whatIsDeletedDoesNotLeaveByTheSide() {
        val s = moveRows("12", tasks("abc"), tasks("bc"))
        assertFalse(s[0].second!!.aside)
        assertFalse(s.any { it.second!!.back })
    }

    @Test fun anotherNameIsTheSameTask() {
        val s = moveRows("9", tasks("abc"), tasks("axc"))
        assertEquals(listOf(null, null, null), s.map { it.second })
    }

    @Test fun aRowThatGetsTallerPushesTheOthers() {
        Fold.steps("10", tasks("ab"), false, 9) { 10f }
        // the pinned task that was the last of its box no longer has the box's edge under it
        val b = tasks("ab").mapIndexed { i, r -> if (i == 0) r.copy(pin = Row.Pin.MIDDLE) else r }
        val s = Fold.steps("10", b, true, 9) { if (it.pin == Row.Pin.MIDDLE) 14f else 10f }
        assertNull(s[0].second)
        assertEquals(-4f, s[1].second!!.slide)
    }

    @Test fun nothingNewNothingMoves() =
        assertEquals(listOf(null, null, null), moveRows("11", tasks("abc"), tasks("abc")).map { it.second })
}
