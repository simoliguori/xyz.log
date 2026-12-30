import { strict as assert } from "node:assert";
import { test } from "node:test";
import { addSubtasks, liftTodoBlock, moveTodoBlock, parseTodos, removeTodoBlock, toggleTodoBlock } from "../src";

const doc = ["## a", "- [ ] one", "\tnote", "- [ ] books 🔼", "\tabout books", "\t- [ ] ada", "\t\t- [ ] deep", "", "## b", "- [ ] kim", "\tdetail", "- [ ] ben"].join("\n");
const shape = (md: string) => parseTodos(md).map((t) => `${t.list}:${">".repeat(t.depth)}${t.text}${t.done ? "*" : ""}${t.description ? `(${t.description})` : ""}`);

test("a task moves with its block, into, before and after another", () => {
	let md = moveTodoBlock(doc, "- [ ] kim", "- [ ] books 🔼", "into");
	md = moveTodoBlock(md, "- [ ] ben", "- [ ] books 🔼", "into");
	assert.deepEqual(shape(md), ["a:one(note)", "a:books(about books)", "a:>ada", "a:>>deep", "a:>kim(detail)", "a:>ben"]);
	md = moveTodoBlock(md, "\t- [ ] ada", "- [ ] one", "before");
	assert.deepEqual(shape(md).slice(0, 4), ["a:ada", "a:>deep", "a:one(note)", "a:books(about books)"]);
	assert.deepEqual(shape(moveTodoBlock(doc, "- [ ] one", "- [ ] books 🔼", "after")), ["a:books(about books)", "a:>ada", "a:>>deep", "a:one(note)", "b:kim(detail)", "b:ben"]);
	// not inside its own subtasks
	assert.equal(moveTodoBlock(doc, "- [ ] books 🔼", "\t- [ ] ada", "into"), doc);
});

test("a subtask comes out right below the task it was under", () => {
	assert.deepEqual(shape(liftTodoBlock(doc, "\t\t- [ ] deep")).slice(0, 4), ["a:one(note)", "a:books(about books)", "a:>ada", "a:deep"]);
	assert.equal(liftTodoBlock(doc, "- [ ] one"), doc);
});

test("ticking a task ticks its subtasks, and reopening brings them back", () => {
	const done = toggleTodoBlock(doc, "- [ ] books 🔼", "2026-12-30");
	assert.deepEqual(shape(done).slice(0, 4), ["a:one(note)", "a:books*(about books)", "a:>ada*", "a:>>deep*"]);
	assert.equal(toggleTodoBlock(done, "- [x] books 🔼 ✅ 2026-12-30", "2026-12-31"), doc);
	// one that was done before stays done
	const old = doc.replace("\t- [ ] ada", "\t- [x] ada ✅ 2026-01-01");
	const both = toggleTodoBlock(old, "- [ ] books 🔼", "2026-12-30");
	assert.equal(toggleTodoBlock(both, "- [x] books 🔼 ✅ 2026-12-30", "2026-12-30"), old);
});

test("deleting takes description and subtasks along, new subtasks go last", () => {
	assert.deepEqual(shape(removeTodoBlock(doc, "- [ ] books 🔼")), ["a:one(note)", "b:kim(detail)", "b:ben"]);
	assert.deepEqual(shape(addSubtasks(doc, "- [ ] books 🔼", ["- [ ] x", "- [ ] y"])).slice(1, 6), ["a:books(about books)", "a:>ada", "a:>>deep", "a:>x", "a:>y"]);
});

test("the medium priority of Obsidian Tasks reads as none", () => {
	assert.equal(parseTodos(doc)[1].text, "books");
	assert.equal(parseTodos(doc)[1].priority, 3);
});
