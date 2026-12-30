import { strict as assert } from "node:assert";
import { test } from "node:test";
import { addDays, parseTodoLine, parseTodos } from "../src/parser";
import { branches } from "../src/outline";
import {
	groupTodos,
	groupTodosBySource,
	collectReminders,
	buildHabitView,
} from "../src/viewmodel";
import { Habit, HabitLog, Todo, TrackerData } from "../src/types";

const today = "2026-10-22";

function todo(line: string): Todo {
	return parseTodoLine(line, 0)!;
}

test("groupTodos: missed tasks sit under today's, or in a group of their own on top", () => {
	const todos = [
		todo("- [ ] Overdue 📅 2026-10-10"),
		todo("- [ ] Today 📅 2026-10-22"),
		todo("- [ ] Tomorrow 📅 2026-10-23"),
		todo("- [ ] No date"),
	];
	const shape = (top: boolean) => groupTodos(todos, today, top ? "top" : "today").map((g) => [g.id, g.todos.map((t) => t.text)]);
	assert.deepEqual(shape(false), [["today", ["Today", "Overdue"]], ["next7", ["Tomorrow"]], ["nodate", ["No date"]]]);
	assert.deepEqual(shape(true), [["overdue", ["Overdue"]], ["today", ["Today"]], ["next7", ["Tomorrow"]], ["nodate", ["No date"]]]);
	// nothing due today: the group is there for the missed ones
	assert.deepEqual(groupTodos(todos.slice(0, 1), today).map((g) => g.id), ["today"]);
});

test("groupTodos sorts dated events by date and time", () => {
	const todos = [
		todo("- [ ] B 📅 2026-11-30 ⏰ 09:00"),
		todo("- [ ] A 📅 2026-10-25 ⏰ 18:00"),
		todo("- [ ] C 📅 2026-10-25 ⏰ 08:00"),
	];
	const groups = groupTodos(todos, today);
	// 25/10 is within the next 7 days; same date → sort by time (C before A)
	const next7 = groups.find((g) => g.id === "next7")!;
	assert.deepEqual(next7.todos.map((t) => t.text), ["C", "A"]);
	// 30/11 is "later"
	const later = groups.find((g) => g.id === "later")!;
	assert.deepEqual(later.todos.map((t) => t.text), ["B"]);
});

test("groupTodos: undated tasks go from newest to oldest", () => {
	const todos = [
		parseTodoLine("- [ ] old", 2)!,
		parseTodoLine("- [ ] mid", 5)!,
		parseTodoLine("- [ ] new", 9)!,
	];
	const nodate = groupTodos(todos, today).find((g) => g.id === "nodate")!;
	assert.deepEqual(nodate.todos.map((t) => t.text), ["new", "mid", "old"]);
});

test("collectReminders gathers habit and event reminders", () => {
	const habit: Habit = {
		id: "vitamins",
		name: "Vitamins",
		emoji: "",
		icon: "",
		cadence: 1,
		start: "",
		duration: 0,
		countable: false,
		goal: 2,
		reminders: ["09:00", "21:00"],
		bad: false,
		limit: 0,
	};
	const data: TrackerData = {
		habits: [habit],
		badHabits: [],
		categories: [],
		log: new Map() as HabitLog,
		todos: [todo("- [ ] Appointment 📅 2026-10-25 ⏰ 15:30")],
		lastEvent: new Map(),
	};
	const rem = collectReminders(data);
	assert.equal(rem.filter((r) => r.kind === "habit").length, 2);
	const ev = rem.find((r) => r.kind === "todo")!;
	assert.equal(ev.time, "15:30");
	assert.equal(ev.date, "2026-10-25");
});

test("buildHabitView computes doneToday with goal and the strip", () => {
	const habit: Habit = {
		id: "vitamins",
		name: "Vitamins",
		emoji: "",
		icon: "",
		cadence: 1,
		start: "",
		duration: 0,
		countable: false,
		goal: 2,
		reminders: [],
		bad: false,
		limit: 0,
	};
	const log: HabitLog = new Map([["vitamins", new Map([[today, 2]])]]);
	const v = buildHabitView(habit, log, today);
	assert.equal(v.countToday, 2);
	assert.equal(v.doneToday, true);
	assert.equal(v.last.length, 7);
	assert.equal(v.last[6].today, true);
	assert.equal(v.last[6].done, true);

	// an earlier day: what was done then, on a strip that stays on this week while it can
	const past = buildHabitView(habit, log, today, addDays(today, -2));
	assert.equal(past.countToday, 0);
	assert.equal(past.doneToday, false);
	assert.equal(past.streak, v.streak);
	assert.equal(past.last[6].date, today);
	assert.deepEqual(past.last.map((d) => d.today), [false, false, false, false, true, false, false]);
	const old = buildHabitView(habit, log, today, addDays(today, -9));
	assert.equal(old.last[6].date, addDays(today, -9));
	assert.equal(old.last[6].today, true);
});

test("exported tasks get their own section, out of the date groups", () => {
	const todos = parseTodos(
		"# Todo\n\n- [ ] Loose 📅 2026-10-10\n\n## [[Notes/Trip]]\n\n- [ ] Book train 📅 2026-10-10\n- [ ] Pack\n\n## [[Shopping]]\n\n- [ ] Milk\n- [x] Bread"
	);
	const groups = groupTodos(todos, today);
	assert.deepEqual(groups.map((g) => [g.id, g.todos.map((t) => t.text)]), [["today", ["Loose"]]]);
	const sources = groupTodosBySource(todos);
	// latest export (end of file) on top; note order inside
	assert.deepEqual(
		sources.map((g) => [g.title, g.source, g.todos.map((t) => t.text)]),
		[
			["Shopping", "Shopping", ["Milk"]],
			["Trip", "Notes/Trip", ["Book train", "Pack"]],
		]
	);
});

test("branches join subtasks to their task, and only to theirs", () => {
	const all = parseTodos(["- [ ] a", "\t- [ ] b", "\t\t- [ ] c", "\t- [ ] d", "- [ ] e", "\t- [ ] f"].join("\n"));
	const show = (list: typeof all) => branches(all, list).map((b) => `${b.level}${b.open.map((o) => (o ? "|" : ".")).join("")}${b.parent ? "+" : ""}`).join(" ");
	assert.equal(show(all), "0+ 1|+ 2|. 1. 0+ 1.");
	// f without e above it, c without b
	assert.equal(show([all[0], all[2], all[5]]), "0+ 1. 0");
});

test("groupTodos: the ones missed last can come first", () => {
	const todos = parseTodos(["- [ ] old 📅 2026-07-01", "- [ ] new 📅 2026-07-08", "- [ ] new too 📅 2026-07-08", "- [ ] now 📅 2026-07-09"].join("\n"));
	const texts = (top: boolean) => groupTodos(todos, "2026-07-09", top ? "top" : "today", true).map((g) => g.todos.map((t) => t.text).join());
	assert.deepEqual(texts(true), ["new too,new,old", "now"]);
	assert.deepEqual(texts(false), ["now,new too,new,old"]);
});

test("groupTodos: today and what is coming can stand above the missed ones", () => {
	const todos = parseTodos(["- [ ] old 📅 2026-07-01", "- [ ] whenever", "- [ ] far 📅 2026-09-01", "- [ ] soon 📅 2026-07-10", "- [ ] now 📅 2026-07-09"].join("\n"));
	assert.deepEqual(groupTodos(todos, "2026-07-09", "last").map((g) => g.todos[0].text), ["now", "soon", "far", "old", "whenever"]);
	assert.deepEqual(groupTodos(todos.slice(0, 1), "2026-07-09", "last").map((g) => g.id), ["overdue"]);
});
