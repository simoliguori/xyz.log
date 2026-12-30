package dev.simol.xyzlog

import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.TaskPriority
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Test

/** Same cases as packages/core/test/outline.test.ts. */
class OutlineTest {
    private val doc = listOf(
        "## a", "- [ ] one", "\tnote", "- [ ] books 🔼", "\tabout books", "\t- [ ] ada", "\t\t- [ ] deep", "", "## b", "- [ ] kim",
    ).joinToString("\n")
    private val day = LocalDate.of(2026, 12, 30)
    private fun shape(md: String) = MarkdownParser.parseTodos(md).joinToString(" ") { ">".repeat(it.depth) + it.text + if (it.done) "*" else "" }

    @Test fun `ticking a task ticks its subtasks and reopening brings them back`() {
        val done = MarkdownParser.toggleTodoBlock(doc, "- [ ] books 🔼", day)
        assertEquals("one books* >ada* >>deep* kim", shape(done))
        assertEquals(doc, MarkdownParser.toggleTodoBlock(done, "- [x] books 🔼 ✅ 2026-12-30", day))
        val old = doc.replace("\t- [ ] ada", "\t- [x] ada ✅ 2026-01-01")
        assertEquals(old, MarkdownParser.toggleTodoBlock(MarkdownParser.toggleTodoBlock(old, "- [ ] books 🔼", day), "- [x] books 🔼 ✅ 2026-12-30", day))
    }

    @Test fun `deleting takes description and subtasks along`() =
        assertEquals("## a\n- [ ] one\n\tnote\n\n## b\n- [ ] kim", MarkdownParser.removeTodoBlock(doc, "- [ ] books 🔼"))

    @Test fun `medium reads as no priority`() = assertEquals(TaskPriority.NONE, MarkdownParser.parseTodos(doc)[1].priority)

    @Test fun `branches join subtasks to their task and only to theirs`() {
        val all = MarkdownParser.parseTodos("- [ ] a\n\t- [ ] b\n\t\t- [ ] c\n\t- [ ] d\n- [ ] e\n\t- [ ] f")
        fun show(list: List<dev.simol.xyzlog.data.Todo>) = MarkdownParser.branches(all, list)
            .joinToString(" ") { b -> "${b.level}" + b.open.joinToString("") { if (it) "|" else "." } + if (b.parent) "+" else "" }
        assertEquals("0+ 1|+ 2|. 1. 0+ 1.", show(all))
        assertEquals("0+ 1. 0", show(listOf(all[0], all[2], all[5])))
    }

    private val pins = listOf("- [ ] late 📅 2026-12-01", "- [ ] car 📌 ⏫ 📅 2027-01-03", "\tpapers", "\t- [ ] tyres", "- [ ] plain", "- [ ] first 📌 📅 2026-12-31", "- [x] old 📌 ✅ 2026-12-29").joinToString("\n")
    private val car = "- [ ] car 📌 ⏫ 📅 2027-01-03"

    @Test fun `pinned tasks come out of the other groups, subtasks with them`() {
        val (pinned, rest) = MarkdownParser.splitPinned(MarkdownParser.parseTodos(pins))
        assertEquals(listOf("first", "car", "tyres"), pinned.map { it.text })
        assertEquals(listOf("late", "plain"), MarkdownParser.groupTodos(rest, day, MarkdownParser.Overdue.TOP).flatMap { it.second }.map { it.text })
    }

    @Test fun `what is coming can stand above the missed ones`() {
        val all = MarkdownParser.parseTodos("- [ ] old 📅 2026-12-01\n- [ ] whenever\n- [ ] far 📅 2027-05-01\n- [ ] now 📅 $day")
        fun order(p: MarkdownParser.Overdue) = MarkdownParser.groupTodos(all, day, p).flatMap { it.second }.joinToString(" ") { it.text }
        assertEquals("now far old whenever", order(MarkdownParser.Overdue.LAST))
        assertEquals("now old far whenever", order(MarkdownParser.Overdue.TODAY))
        assertEquals("old now far whenever", order(MarkdownParser.Overdue.TOP))
    }

    @Test fun `the pin stays when the task is edited, and comes off`() {
        val t = MarkdownParser.parseTodoLine(car)!!
        assertEquals("- [ ] bike 📌 ⏫ 📅 2027-01-03", MarkdownParser.updateTodoLine(t, "bike", t.priority, t.due, t.time))
        assertEquals("- [ ] car ⏫ 📅 2027-01-03", MarkdownParser.updateTodoLine(t, "car", t.priority, t.due, t.time, pinned = false))
    }

    @Test fun `pinned tasks keep the order they were put in`() {
        val md = "- [ ] a 📌2 📅 2026-12-30\n- [ ] b 📌3 ⏫\n- [ ] c 📌1\n- [ ] new 📌"
        val pinned = MarkdownParser.splitPinned(MarkdownParser.parseTodos(md)).first
        assertEquals(listOf("new", "c", "a", "b"), pinned.map { it.text })
        val b = pinned.last()
        assertEquals("- [ ] bb 📌3 ⏫", MarkdownParser.updateTodoLine(b, "bb", b.priority, b.due, b.time))
    }

    @Test fun `a description is written, changed and taken away`() {
        fun desc(c: String) = MarkdownParser.parseTodos(c).first { it.text == "car" }.description
        val two = MarkdownParser.setDescription(pins, car, "papers\n\n  and keys ")
        assertEquals("papers\nand keys", desc(two))
        assertEquals(null, desc(MarkdownParser.setDescription(two, car, " ")))
        assertEquals(1, MarkdownParser.parseTodos(MarkdownParser.setDescription(two, car, "")).first { it.text == "tyres" }.depth)
    }

    @Test fun `tasks go under another and come out again`() {
        val into = MarkdownParser.moveTodoBlock(doc, "- [ ] kim", "- [ ] books 🔼")
        assertEquals("one books >ada >>deep >kim", shape(into))
        assertEquals("one books >ada >>deep kim", shape(MarkdownParser.liftTodoBlock(into, "\t- [ ] kim")))
        assertEquals(doc, MarkdownParser.moveTodoBlock(doc, "- [ ] books 🔼", "\t- [ ] ada"))
        assertEquals("one >sub books >ada >>deep kim", shape(MarkdownParser.addSubtasks(doc, "- [ ] one", listOf("- [ ] sub"))))
    }
}
