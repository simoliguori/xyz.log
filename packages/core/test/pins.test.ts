import test from "node:test";
import assert from "node:assert/strict";
import {
	buildHabitGroups, deleteCategoryInFrontmatter, groupTodos, habitCategories, parseCategories, parseHabits, parseTodoLine, parseTodos, setDescription, splitPinned, toggleTodoLine, updateTodoLine, orderPins,
} from "../src";

const doc = ["- [ ] late 📅 2026-12-01", "- [ ] car 📌 ⏫ 📅 2027-01-03", "\tpapers", "\t- [ ] tyres", "- [ ] plain", "- [ ] first 📌 📅 2026-12-31", "- [x] old 📌 ✅ 2026-12-29"].join("\n");

test("pinned tasks come out of the other groups, subtasks with them", () => {
	const { pinned, rest } = splitPinned(parseTodos(doc));
	assert.deepEqual(pinned.map((t) => t.text), ["first", "car", "tyres"]);
	assert.deepEqual(groupTodos(rest, "2026-12-30", "top").map((g) => [g.id, ...g.todos.map((t) => t.text)]), [["overdue", "late"], ["nodate", "plain"]]);
});

test("the pin stays when the task is edited or ticked, and comes off", () => {
	const t = parseTodoLine("- [ ] car 📌 ⏫ 📅 2027-01-03", 0)!;
	assert.equal(t.text, "car");
	assert.equal(updateTodoLine(t, { text: "bike" }), "- [ ] bike 📌 ⏫ 📅 2027-01-03");
	assert.equal(updateTodoLine(t, { pinned: false }), "- [ ] car ⏫ 📅 2027-01-03");
	const done = toggleTodoLine(t.raw, "2026-12-30");
	assert.equal(toggleTodoLine(done, "2026-12-30"), t.raw);
});

test("a description is written, changed and taken away; subtasks stay", () => {
	const raw = "- [ ] car 📌 ⏫ 📅 2027-01-03";
	const desc = (c: string) => parseTodos(c).find((t) => t.text === "car")!.description;
	const two = setDescription(doc, raw, "papers\n\n  and keys ");
	assert.equal(desc(two), "papers\nand keys");
	assert.equal(desc(setDescription(two, raw, " ")), undefined);
	assert.equal(parseTodos(setDescription(two, raw, "")).find((t) => t.text === "tyres")!.depth, 1);
	assert.ok(setDescription(doc, "- [ ] plain", "note").includes("- [ ] plain\n\tnote\n- [ ] first"));
});

const habits = `---
habits:
  - id: a
    name: A
    icon: nf-heart
  - id: b
    name: B
    icon: nf-sun
  - id: c
    name: C
    icon: nf-moon
  - id: d
    name: D
    icon: nf-moon
categories:
  - icon: nf-heart
    name: health
  - icon: nf-book
    name: reading
---
`;
const data = (c: string) => ({ habits: parseHabits(c), categories: parseCategories(c), badHabits: [], todos: [], log: new Map(), lastEvent: new Map() }) as unknown as Parameters<typeof buildHabitGroups>[0];

test("a named category holds even one habit; an icon alone is not a category", () => {
	assert.deepEqual(habitCategories(data(habits)).map((c) => [c.name, c.count]), [["health", 1], ["moon", 2], ["reading", 0]]);
	assert.deepEqual(buildHabitGroups(data(habits), "2026-12-30").map((g) => [g.category?.name ?? null, g.habits.length]), [["health", 1], [null, 1], ["moon", 2]]);
});

test("deleting a category keeps its habits", () => {
	const out = data(deleteCategoryInFrontmatter(habits, "nf-moon"));
	assert.deepEqual(out.habits.map((h) => h.icon), ["nf-heart", "nf-sun", "", ""]);
	assert.deepEqual(habitCategories(out).map((c) => c.name), ["health", "reading"]);
});

test("pinned tasks keep the order they were put in; a new one comes first", () => {
	const md = ["- [ ] a 📌 📅 2026-12-30", "- [ ] b 📌 ⏫", "\tnote", "- [ ] c 📌"].join("\n");
	const order = (c: string) => splitPinned(parseTodos(c)).pinned.map((t) => t.text).join("");
	assert.equal(order(md), "abc");
	const put = orderPins(md, ["- [ ] c 📌", "- [ ] a 📌 📅 2026-12-30", "- [ ] b 📌 ⏫"]);
	assert.equal(put, ["- [ ] a 📌2 📅 2026-12-30", "- [ ] b 📌3 ⏫", "\tnote", "- [ ] c 📌1"].join("\n"));
	assert.equal(order(put), "cab");
	assert.equal(order(put + "\n- [ ] new 📌"), "newcab");
	// again, and the edits keep it
	const c = parseTodos(put).find((t) => t.text === "c")!;
	assert.equal(updateTodoLine(c, { text: "cc" }), "- [ ] cc 📌1");
	assert.equal(updateTodoLine(c, { pinned: false }), "- [ ] c");
	assert.equal(orderPins(put, ["- [ ] a 📌2 📅 2026-12-30"]).split("\n")[0], "- [ ] a 📌1 📅 2026-12-30");
	assert.equal(parseTodoLine("- [ ] 📌 3 cats", 0)!.text, "3 cats");
});
