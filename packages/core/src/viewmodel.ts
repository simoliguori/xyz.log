import { addDays, streak } from "./parser";
import { Category, Habit, HabitLog, Priority, Todo, TrackerData } from "./types";

/* Pure, shared view-model: turns raw tracker data into draw-ready structures
   (task groups, habit rows with streak/strip). No DOM dependency: each client
   renders it its own way. */

export type TodoGroupId = "today" | "next7" | "later" | "overdue" | "nodate";

export interface TodoGroup {
	id: TodoGroupId;
	todos: Todo[];
	/** true for the overdue/missed group (alert styling) */
	overdue: boolean;
}

/** Group order: what was missed (when it has its own group), then what is coming; undated last. */

/** Where the missed tasks are: in a group of their own above the others, under today's own tasks,
    or in a group after everything that is still to come. */
export type OverduePlace = "top" | "today" | "last";

const GROUP_ORDER: Record<OverduePlace, TodoGroupId[]> = {
	top: ["overdue", "today", "next7", "later", "nodate"],
	today: ["today", "next7", "later", "nodate"],
	last: ["today", "next7", "later", "overdue", "nodate"],
};

function sortDated(a: Todo, b: Todo): number {
	const d = (a.due ?? "9999").localeCompare(b.due ?? "9999");
	if (d !== 0) return d;
	const t = (a.time ?? "99:99").localeCompare(b.time ?? "99:99");
	if (t !== 0) return t;
	return a.priority - b.priority;
}

/** The open descendants that follow a task in document order (its subtree).
    Subtasks are contiguous after their parent, deeper than it, until the next
    task at the same or a shallower level. */
function openSubtree(todos: Todo[], parent: Todo): Todo[] {
	const i = todos.indexOf(parent);
	if (i < 0) return [];
	const out: Todo[] = [];
	for (let j = i + 1; j < todos.length && todos[j].depth > parent.depth; j++) {
		if (!todos[j].done) out.push(todos[j]);
	}
	return out;
}

/** A top-level task immediately followed by its open subtasks, indented. */
export function withSubtasks(todos: Todo[], top: Todo): Todo[] {
	return [top, ...openSubtree(todos, top)];
}

/** The latest due first; on the same day the last one written. */
const sortLatest = (a: Todo, b: Todo) => (b.due ?? "").localeCompare(a.due ?? "") || b.lineNo - a.lineNo;

/**
 * Group open tasks by due date. The missed ones go to their `place` (under today's, clients show
 * their date in red all the same); with `overdueNewest` the ones missed last come first there.
 */
export function groupTodos(todos: Todo[], today: string, place: OverduePlace = "today", overdueNewest = false): TodoGroup[] {
	const week = addDays(today, 7);
	// tasks exported from a note have their own section (groupTodosBySource)
	const open = todos.filter((t) => t.depth === 0 && !t.done && !t.source);
	const late = open.filter((t) => t.due && t.due < today).sort(overdueNewest ? sortLatest : sortDated);
	const buckets: Record<TodoGroupId, Todo[]> = {
		today: open.filter((t) => t.due === today),
		next7: open.filter((t) => t.due && t.due > today && t.due <= week),
		later: open.filter((t) => t.due && t.due > week),
		overdue: late,
		nodate: open.filter((t) => !t.due),
	};
	const groups: TodoGroup[] = [];
	for (const id of GROUP_ORDER[place]) {
		const list = buckets[id];
		if (list.length === 0 && !(id === "today" && place === "today" && late.length)) continue;
		// "no date": newest on top (reverse insertion order); the other groups by date/time.
		if (id === "nodate") list.sort((a, b) => b.lineNo - a.lineNo);
		else if (id !== "overdue") list.sort(sortDated);
		if (id === "today" && place === "today") list.push(...late);
		groups.push({ id, todos: list.flatMap((t) => withSubtasks(todos, t)), overdue: id === "overdue" });
	}
	return groups;
}

/**
 * The pinned tasks, for the group on top of everything, and the ones left for the other groups.
 * A pinned task takes its subtasks along; a subtask is never pinned by itself. In the order
 * given by hand; one pinned after that comes first. Else by date, then the last one written.
 */
export function splitPinned(todos: Todo[]): { pinned: Todo[]; rest: Todo[] } {
	const tops = todos.filter((t) => t.pinned && t.depth === 0 && !t.done);
	if (!tops.length) return { pinned: [], rest: todos };
	const pinned = tops.sort((a, b) => a.pinOrder - b.pinOrder || sortDated(a, b) || b.lineNo - a.lineNo).flatMap((t) => withSubtasks(todos, t));
	const taken = new Set(pinned);
	return { pinned, rest: todos.filter((t) => !taken.has(t)) };
}

/** Open tasks exported from a note (`## [[Note]]` in Todo.md), one group per note. */
export interface SourceGroup {
	/** vault path of the note (no `.md`), to open it */
	source: string;
	/** the note's title, used as the section heading */
	title: string;
	todos: Todo[];
}

/**
 * Exported tasks, grouped by note: these sections sit above every date group.
 * Latest export first (new sections are appended at the end of the file);
 * inside a section the tasks keep the note's order.
 */
export function groupTodosBySource(todos: Todo[]): SourceGroup[] {
	const groups = new Map<string, SourceGroup>();
	for (const t of todos) {
		if (t.done || !t.source) continue;
		let g = groups.get(t.source);
		if (!g) {
			g = { source: t.source, title: t.list ?? t.source, todos: [] };
			groups.set(t.source, g);
		}
		g.todos.push(t);
	}
	return [...groups.values()].reverse();
}

/** Completed tasks, most recent first (for the "Completed" section). */
export function doneTodos(todos: Todo[], limit = 30): Todo[] {
	return todos
		.filter((t) => t.done)
		.sort((a, b) => (b.doneDate ?? "").localeCompare(a.doneDate ?? ""))
		.slice(0, limit);
}

/** Open tasks grouped by list → section (folder view). */
export interface FolderView {
	list: string;
	/** set when the list holds tasks exported from a note (vault path, no `.md`) */
	source?: string;
	sections: { section: string; todos: Todo[] }[];
}

export function groupTodosByFolder(todos: Todo[], inboxLabel: string): FolderView[] {
	const open = todos.filter((t) => !t.done);
	const lists = new Map<string, Map<string, Todo[]>>();
	for (const td of open) {
		const l = td.list || inboxLabel;
		const s = td.section || "";
		if (!lists.has(l)) lists.set(l, new Map());
		const secs = lists.get(l)!;
		if (!secs.has(s)) secs.set(s, []);
		secs.get(s)!.push(td);
	}
	const out: FolderView[] = [];
	for (const [list, secs] of lists) {
		const sections = [...secs.entries()].map(([section, todos]) => ({ section, todos }));
		const source = sections[0].todos[0].source;
		out.push(source ? { list, source, sections } : { list, sections });
	}
	return out;
}

/* ---------------- Habits ---------------- */

export interface HabitView {
	habit: Habit;
	counts: Map<string, number>;
	doneToday: boolean;
	countToday: number;
	streak: number;
	/** last N days (oldest → today): true when the goal was reached. `today` is the day being
	    shown: `doneToday` and `countToday` are about it, the streak is always up to now */
	last: { date: string; done: boolean; today: boolean }[];
}

export function buildHabitView(
	habit: Habit,
	log: HabitLog,
	today: string,
	day = today,
	lastDays = 7
): HabitView {
	const counts = log.get(habit.id) ?? new Map<string, number>();
	const countToday = counts.get(day) ?? 0;
	const last: HabitView["last"] = [];
	// the strip stays on this week while the shown day is in it, then follows it back
	const end = day < addDays(today, 1 - lastDays) ? day : today;
	for (let i = lastDays - 1; i >= 0; i--) {
		const d = addDays(end, -i);
		last.push({ date: d, done: (counts.get(d) ?? 0) >= habit.goal, today: d === day });
	}
	return {
		habit,
		counts,
		// a daily goal can be reached even by a countable habit; a free count can't
		doneToday: (!habit.countable || habit.goal > 1) && countToday >= habit.goal,
		countToday,
		streak: streak(counts, today, habit.goal, habit.cadence),
		last,
	};
}

/** A habit's category. Its icon is what ties the habits to it, so no two share one. */
export interface CategoryView extends Category {
	/** how many habits are in it */
	count: number;
}

/**
 * The categories there are: the ones with a name (`categories:`), even when still empty, and in
 * files written by hand the icons shared by two habits or more, called like the icon.
 */
export function habitCategories(data: TrackerData): CategoryView[] {
	const count = new Map<string, number>();
	for (const h of data.habits) if (h.icon) count.set(h.icon, (count.get(h.icon) ?? 0) + 1);
	const named = new Map((data.categories ?? []).filter((c) => c.name).map((c) => [c.icon, c.name]));
	// in the order they are shown: habits first, then the empty ones
	return [...new Set([...count.keys(), ...named.keys()])]
		.filter((icon) => named.has(icon) || count.get(icon)! >= 2)
		.map((icon) => ({ icon, name: named.get(icon) ?? icon.replace(/^(lucide|nf)-/, ""), count: count.get(icon) ?? 0 }));
}

/** A habit group: a category or a habit without one. */
export interface HabitGroup {
	/** null: a habit without a category */
	category: { icon: string; name: string } | null;
	habits: HabitView[];
}

/** The habits by category, each where its first habit is. */
export function buildHabitGroups(data: TrackerData, today: string, day = today): HabitGroup[] {
	const categories = new Map(habitCategories(data).map((c) => [c.icon, c]));
	const groups = new Map<string, HabitGroup>();
	for (const habit of data.habits) {
		const category = categories.get(habit.icon) ?? null;
		const key = category ? `c:${category.icon}` : `h:${habit.id}`;
		if (!groups.has(key)) groups.set(key, { category: category && { icon: category.icon, name: category.name }, habits: [] });
		groups.get(key)!.habits.push(buildHabitView(habit, data.log, today, day));
	}
	return [...groups.values()];
}

/* ---------------- Reminders (notifications) ---------------- */

export interface Reminder {
	kind: "habit" | "todo";
	id: string;
	title: string;
	/** "HH:mm" */
	time: string;
	/** todos only: the event date (habit reminders are daily) */
	date?: string;
}

/**
 * Every reminder declared in the data:
 * - habits with `reminders: ["HH:mm", …]` → one per day, per time;
 * - open todos with `📅 date ⏰ time` → one reminder at that day's time.
 * Clients use this list to schedule native notifications.
 */
export function collectReminders(data: TrackerData): Reminder[] {
	const out: Reminder[] = [];
	for (const h of data.habits) {
		for (const time of h.reminders) {
			out.push({ kind: "habit", id: h.id, title: h.name, time });
		}
	}
	for (const t of data.todos) {
		if (!t.done && t.due && t.time) {
			out.push({ kind: "todo", id: t.raw, title: t.text, time: t.time, date: t.due });
		}
	}
	return out;
}

export type { Category, Habit, HabitLog, Priority, Todo, TrackerData };
