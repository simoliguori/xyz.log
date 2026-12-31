import { App, TFile, normalizePath } from "obsidian";
import {
	addHabitToFrontmatter,
	addSourceTasks,
	appendLine,
	extractNoteTasks,
	isLogOf,
	logLine,
	orderPins,
	parseCategories,
	parseHabits,
	parseLog,
	parseSettings,
	parseTodos,
	removeHabitFromFrontmatter,
	reorderHabitsInFrontmatter,
	replaceLine,
	serializeTodo,
	setCategoryIconInFrontmatter,
	setCategoryNameInFrontmatter,
	setHabitFieldsInFrontmatter,
	serializeTimeList,
	setHabitIconInFrontmatter,
	setSettings,
	SharedSettings,
	slugifyHabitId,
	todayISO,
	toggleLog,
	updateTodoLine,
} from "./parser";
import { removeTodoBlock, setDescription, toggleTodoBlock } from "./outline";
import { Category, Habit, HabitLog, Priority, Todo } from "./types";

const HABITS_TEMPLATE = `---
habits:
  - id: example
    name: Example
    emoji: "✨"
---

# Habits

Define your habits in the frontmatter above (see docs/DATA_FORMAT.md).
`;

const LOG_TEMPLATE = `# Habit history

`;

const TODO_TEMPLATE = `# Todo

- [ ] My first task 📅 ${todayISO()}
`;

export interface TrackerData {
	habits: Habit[];
	categories: Category[];
	log: HabitLog;
	todos: Todo[];
	/** the settings shared with the apps */
	settings: SharedSettings;
}

export class Store {
	constructor(private app: App, private getFolder: () => string) {}

	get habitsPath(): string {
		return normalizePath(`${this.getFolder()}/Habits.md`);
	}
	get logPath(): string {
		return normalizePath(`${this.getFolder()}/Habit Log.md`);
	}
	get todoPath(): string {
		return normalizePath(`${this.getFolder()}/Todo.md`);
	}

	isTrackedPath(path: string): boolean {
		return [this.habitsPath, this.logPath, this.todoPath].includes(path);
	}

	private async ensureFile(path: string, template: string): Promise<TFile> {
		const existing = this.app.vault.getFileByPath(path);
		if (existing) return existing;
		const folder = path.substring(0, path.lastIndexOf("/"));
		if (folder && !this.app.vault.getFolderByPath(folder)) {
			await this.app.vault.createFolder(folder);
		}
		return this.app.vault.create(path, template);
	}

	async ensureFiles(): Promise<void> {
		await this.ensureFile(this.habitsPath, HABITS_TEMPLATE);
		await this.ensureFile(this.logPath, LOG_TEMPLATE);
		await this.ensureFile(this.todoPath, TODO_TEMPLATE);
	}

	async readAll(): Promise<TrackerData> {
		await this.ensureFiles();
		const read = async (path: string) => {
			const f = this.app.vault.getFileByPath(path);
			return f ? this.app.vault.cachedRead(f) : "";
		};
		const habitsContent = await read(this.habitsPath);
		return {
			habits: parseHabits(habitsContent),
			categories: parseCategories(habitsContent),
			log: parseLog(await read(this.logPath)),
			todos: parseTodos(await read(this.todoPath)),
			settings: parseSettings(habitsContent),
		};
	}

	/** Only the shared settings, without making the files if there are none. */
	async readSettings(): Promise<SharedSettings> {
		const f = this.app.vault.getFileByPath(this.habitsPath);
		return f ? parseSettings(await this.app.vault.cachedRead(f)) : {};
	}

	private async process(path: string, fn: (data: string) => string) {
		const f = this.app.vault.getFileByPath(path);
		if (!f) return;
		await this.app.vault.process(f, fn);
	}

	async toggleHabit(habitId: string, date: string): Promise<void> {
		await this.process(this.logPath, (data) => toggleLog(data, date, habitId));
	}

	async toggleTodo(todo: Todo): Promise<void> {
		await this.process(this.todoPath, (data) =>
			toggleTodoBlock(data, todo.raw, todayISO())
		);
	}

	/** Update a task's fields (text, priority, date, time). */
	async updateTodo(
		todo: Todo,
		fields: { text?: string; priority?: Priority; due?: string | null; time?: string | null; pinned?: boolean; description?: string }
	): Promise<void> {
		await this.process(this.todoPath, (data) => {
			const text = fields.description;
			const next = text === undefined || text === (todo.description ?? "") ? data : setDescription(data, todo.raw, text);
			return replaceLine(next, todo.raw, () => updateTodoLine(todo, fields));
		});
	}

	/** The pinned tasks as they were put in order, by their lines. */
	async orderPins(lines: string[]): Promise<void> {
		await this.process(this.todoPath, (data) => orderPins(data, lines));
	}

	async deleteTodo(todo: Todo): Promise<void> {
		await this.process(this.todoPath, (data) =>
			removeTodoBlock(data, todo.raw)
		);
	}

	async addTodo(
		text: string,
		priority: Priority,
		due: string | null
	): Promise<void> {
		await this.process(this.todoPath, (data) =>
			appendLine(data, serializeTodo(text, priority, due))
		);
	}

	/** Append a markdown block (a TickTick import), made from what Todo.md holds, to it. */
	async appendTodoMarkdown(make: (existing: string) => string): Promise<void> {
		await this.ensureFiles();
		await this.process(this.todoPath, (data) => {
			const markdown = make(data);
			return markdown ? `${data.trimEnd()}\n\n${markdown}`.trim() + "\n" : data;
		});
	}

	/**
	 * Copy the open tasks of a note (optionally only lines `from`..`to`) into
	 * its own `## [[Note]]` section of Todo.md. `found` = open tasks in the
	 * note, `added` = the ones that weren't in xyz.log yet.
	 */
	async exportNoteTasks(
		file: TFile,
		from?: number,
		to?: number
	): Promise<{ found: number; added: number }> {
		const blocks = extractNoteTasks(await this.app.vault.read(file), from, to);
		let added = 0;
		if (blocks.length) {
			await this.ensureFiles();
			await this.process(this.todoPath, (data) => {
				const res = addSourceTasks(data, file.path, blocks);
				added = res.added;
				return res.content;
			});
		}
		return { found: blocks.length, added };
	}

	/** Create a new habit, generating a unique slug id from the name. */
	async addHabit(name: string, emoji: string, icon: string): Promise<void> {
		await this.ensureFiles();
		await this.process(this.habitsPath, (data) => {
			const existing = parseHabits(data);
			const base = slugifyHabitId(name);
			let id = base;
			let n = 2;
			while (existing.some((h) => h.id === id)) id = `${base}-${n++}`;
			return addHabitToFrontmatter(data, { id, name, emoji, icon });
		});
	}

	/** Settings that the apps on the other devices follow too. */
	async shareSettings(settings: SharedSettings): Promise<void> {
		await this.process(this.habitsPath, (data) => setSettings(data, settings));
	}

	async deleteHabit(id: string): Promise<void> {
		await this.process(this.habitsPath, (data) =>
			removeHabitFromFrontmatter(data, id)
		);
	}

	async setHabitIcon(id: string, iconName: string): Promise<void> {
		await this.process(this.habitsPath, (data) =>
			setHabitIconInFrontmatter(data, id, iconName)
		);
	}

	async setCategoryName(icon: string, name: string): Promise<void> {
		await this.process(this.habitsPath, (data) =>
			setCategoryNameInFrontmatter(data, icon, name)
		);
	}

	/** Change a category's icon (reassigns every member habit from oldIcon). */
	async setCategoryIcon(oldIcon: string, newIcon: string): Promise<void> {
		await this.process(this.habitsPath, (data) =>
			setCategoryIconInFrontmatter(data, oldIcon, newIcon)
		);
	}

	/** Persist a new habit order (list of habit ids); also reorders categories. */
	async reorderHabits(orderedIds: string[]): Promise<void> {
		await this.process(this.habitsPath, (data) =>
			reorderHabitsInFrontmatter(data, orderedIds)
		);
	}

	async setHabitFields(
		id: string,
		fields: Record<string, string | number>
	): Promise<void> {
		await this.process(this.habitsPath, (data) =>
			setHabitFieldsInFrontmatter(data, id, fields)
		);
	}

	/** Set the reminder times (empty list = remove the field). */
	async setHabitReminders(id: string, times: string[]): Promise<void> {
		const value = times.length ? serializeTimeList(times) : "";
		await this.process(this.habitsPath, (data) =>
			setHabitFieldsInFrontmatter(data, id, { reminders: value })
		);
	}

	/** Add a completion (countable habits: several times on the same day). */
	async incrementHabit(habitId: string, date: string): Promise<void> {
		await this.process(this.logPath, (data) => appendLine(data, logLine(date, habitId)));
	}

	/** Back to none for that day (a goal of several times a day starts over). */
	async clearHabit(habitId: string, date: string): Promise<void> {
		await this.process(this.logPath, (data) => data.split(/\r?\n/).filter((l) => !isLogOf(l, date, habitId)).join("\n"));
	}

	/** Remove a single completion for (date, habit). */
	async decrementHabit(habitId: string, date: string): Promise<void> {
		await this.process(this.logPath, (data) => {
			const lines = data.split(/\r?\n/);
			const idx = lines.findIndex((l) => isLogOf(l, date, habitId));
			if (idx >= 0) lines.splice(idx, 1);
			return lines.join("\n");
		});
	}
}
