// Task ordering for the Tasks tile. "date" keeps the default date grouping; the
// others render a flat, sorted list. Pinned tasks have their group above any of them.

import { Priority, type OverduePlace, type Todo } from "@xyzlog/core";

export type TodoSort = "date" | "added-desc" | "added-asc" | "priority" | "due-asc" | "due-desc";

export const TODO_SORTS: TodoSort[] = ["date", "due-asc", "due-desc", "priority", "added-desc", "added-asc"];
export const OVERDUE_PLACES: OverduePlace[] = ["top", "today", "last"];

/** Highest → Lowest, with "no priority" last. */
const PRIO_RANK: Record<Priority, number> = {
	[Priority.Highest]: 0,
	[Priority.High]: 1,
	[Priority.Low]: 3,
	[Priority.Lowest]: 4,
	[Priority.None]: 5,
};

/** The order in words, as the menus say it (the widget's too: SortActivity.kt). */
export function sortLabel(s: TodoSort, lang: "it" | "en"): string {
	const it = lang === "it";
	switch (s) {
		case "added-desc":
			return it ? "Aggiunte di recente per prime" : "Newest added first";
		case "added-asc":
			return it ? "Aggiunte da più tempo per prime" : "Oldest added first";
		case "priority":
			return it ? "Priorità più alta per prima" : "Highest priority first";
		case "due-asc":
			return it ? "Scadenza più vicina per prima" : "Nearest due date first";
		case "due-desc":
			return it ? "Scadenza più lontana per prima" : "Furthest due date first";
		default:
			return it ? "Raggruppate per data" : "Grouped by date";
	}
}

export function overdueLabel(p: OverduePlace, lang: "it" | "en"): string {
	const it = lang === "it";
	if (p === "top") return it ? "In ritardo sopra tutto" : "Overdue above everything";
	if (p === "last") return it ? "In ritardo dopo oggi e le prossime" : "Overdue after today and upcoming";
	return it ? "In ritardo insieme a oggi" : "Overdue together with today";
}

const dueKey = (t: Todo) => t.due ?? "9999-99-99";

/** Comparator for a flat sort (not used for "date"). Ties break by insertion order. */
export function sortComparator(s: TodoSort): (a: Todo, b: Todo) => number {
	switch (s) {
		case "added-desc":
			return (a, b) => b.lineNo - a.lineNo;
		case "added-asc":
			return (a, b) => a.lineNo - b.lineNo;
		case "priority":
			return (a, b) => PRIO_RANK[a.priority] - PRIO_RANK[b.priority] || a.lineNo - b.lineNo;
		case "due-asc":
			return (a, b) => dueKey(a).localeCompare(dueKey(b)) || a.lineNo - b.lineNo;
		case "due-desc":
			return (a, b) => {
				// undated always last, regardless of direction
				if (!a.due && !b.due) return a.lineNo - b.lineNo;
				if (!a.due) return 1;
				if (!b.due) return -1;
				return b.due.localeCompare(a.due) || a.lineNo - b.lineNo;
			};
		default:
			return (a, b) => a.lineNo - b.lineNo;
	}
}
