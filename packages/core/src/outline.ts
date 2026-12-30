/* Tasks nest by indentation: a task's block is its line, its description and its subtasks,
   everything written deeper right below it. Ticking, deleting and moving work on whole blocks.
   Twins: obsidian-plugin/src/outline.ts (a copy) and MarkdownParser.kt. */

import { indentDepth, parseTodoLine, toggleTodoLine } from "./parser";
import type { Todo } from "./types";

const indentOf = (line: string) => line.match(/^\s*/)![0];

/** Where the block that starts at line `start` ends (exclusive). */
export function blockEnd(lines: string[], start: number): number {
	const own = indentOf(lines[start]);
	let i = start + 1;
	for (; i < lines.length && lines[i].trim(); i++) {
		const ws = indentOf(lines[i]);
		if (indentDepth(ws) <= indentDepth(own) && !(ws.length > own.length && !parseTodoLine(lines[i], i))) break;
	}
	return i;
}

function onBlock(content: string, raw: string, fn: (lines: string[], start: number, end: number) => void): string {
	const lines = content.split(/\r?\n/);
	const start = lines.indexOf(raw);
	if (start < 0) return content;
	fn(lines, start, blockEnd(lines, start));
	return lines.join("\n");
}

/** Tick a task, and with it the subtasks still open; reopening it brings back those of that day. */
export function toggleTodoBlock(content: string, raw: string, today: string): string {
	return onBlock(content, raw, (lines, start, end) => {
		const was = parseTodoLine(raw, 0);
		if (!was) return;
		lines[start] = toggleTodoLine(raw, today);
		for (let i = start + 1; i < end; i++) {
			const t = parseTodoLine(lines[i], i);
			if (t && t.done === was.done && (!was.done || t.doneDate === was.doneDate)) lines[i] = toggleTodoLine(lines[i], today);
		}
	});
}

/** Delete a task with its description and its subtasks. */
export function removeTodoBlock(content: string, raw: string): string {
	return onBlock(content, raw, (lines, start, end) => void lines.splice(start, end - start));
}

/** Write a task's description, the indented lines right below it; empty takes it away. */
export function setDescription(content: string, raw: string, text: string): string {
	return onBlock(content, raw, (lines, start, end) => {
		let stop = start + 1;
		while (stop < end && !parseTodoLine(lines[stop], stop)) stop++;
		// a blank line would end the description
		const next = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
		const pad = stop > start + 1 ? indentOf(lines[start + 1]) : `${indentOf(raw)}\t`;
		lines.splice(start + 1, stop - start - 1, ...next.map((l) => pad + l));
	});
}

/** Write new tasks (`- [ ] …` lines) as the last subtasks of `parent`. */
export function addSubtasks(content: string, parent: string, tasks: string[]): string {
	return onBlock(content, parent, (lines, _start, end) => void lines.splice(end, 0, ...tasks.map((t) => `${indentOf(parent)}\t${t}`)));
}

/** Move a task with all its block next to `target`, or inside it as its last subtask. */
export function moveTodoBlock(content: string, raw: string, target: string, where: "before" | "after" | "into"): string {
	const lines = content.split(/\r?\n/);
	const start = lines.indexOf(raw);
	const to = lines.indexOf(target);
	if (start < 0 || to < 0) return content;
	const end = blockEnd(lines, start);
	if (to >= start && to < end) return content; // not next to itself, nor inside its own subtasks
	const own = indentOf(raw).length;
	const pad = indentOf(target) + (where === "into" ? "\t" : "");
	const block = lines.splice(start, end - start).map((l) => pad + l.slice(own));
	const at = to > start ? to - (end - start) : to;
	lines.splice(where === "before" ? at : blockEnd(lines, at), 0, ...block);
	return lines.join("\n");
}

/** Make a subtask a task of its own, right below the one it was under. */
export function liftTodoBlock(content: string, raw: string): string {
	const lines = content.split(/\r?\n/);
	let top = lines.indexOf(raw);
	while (top > 0 && indentOf(lines[top])) top--;
	return top < 0 || lines[top] === raw ? content : moveTodoBlock(content, raw, lines[top], "after");
}

/** How a task hangs in a list: how deep, whether the line at each level above goes on below it,
    and whether a subtask of its own follows. */
export interface Branch {
	level: number;
	open: boolean[];
	parent: boolean;
}

/** The branches that join subtasks to their tasks in `shown`, a part of `all` in any order:
    a subtask whose task isn't right above it stands on its own. */
export function branches(all: Todo[], shown: Todo[]): Branch[] {
	const above = new Map<Todo, Todo | null>();
	const path: Todo[] = [];
	for (const t of all) {
		while (path.length && path[path.length - 1].depth >= t.depth) path.pop();
		above.set(t, path[path.length - 1] ?? null);
		path.push(t);
	}
	const stack: Todo[] = [];
	const levels = shown.map((t) => {
		const parents = new Set<Todo>();
		for (let p = above.get(t); p; p = above.get(p)) parents.add(p);
		while (stack.length && !parents.has(stack[stack.length - 1])) stack.pop();
		stack.push(t);
		return stack.length - 1;
	});
	return levels.map((level, i) => {
		const open: boolean[] = [];
		for (let at = 0; at < level; at++) {
			let j = i + 1;
			while (j < levels.length && levels[j] > at + 1) j++;
			open.push(levels[j] === at + 1);
		}
		return { level, open, parent: levels[i + 1] === level + 1 };
	});
}
