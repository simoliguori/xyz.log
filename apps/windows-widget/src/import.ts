import { PRIORITY_EMOJI, Priority, todayISO } from "@xyzlog/core";

/**
 * CSV importers for the desktop widget — TickTick and Todoist backup exports are
 * parsed into `Todo.md` markdown (grouped by list/section), matching the format the
 * core parser reads back. Kept out of the shared core so it stays dependency-light.
 */

export type ImportService = "ticktick" | "todoist";

export interface ImportedTask {
	list: string;
	section: string | null;
	title: string;
	tags: string[];
	content: string;
	due: string | null;
	time: string | null;
	priority: Priority;
	done: boolean;
	doneDate: string | null;
	/** stable id from the source export, so subtasks can point at their parent */
	id?: string;
	/** id of the parent task (TickTick `parentId` / Todoist indent); nests the task */
	parentId?: string;
}

/** Minimal RFC-4180 CSV reader: handles quoted fields, escaped quotes and newlines. */
export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let inQuotes = false;
	const src = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (inQuotes) {
			if (c === '"') {
				if (src[i + 1] === '"') {
					field += '"';
					i++;
				} else {
					inQuotes = false;
				}
			} else {
				field += c;
			}
		} else if (c === '"') {
			inQuotes = true;
		} else if (c === ",") {
			row.push(field);
			field = "";
		} else if (c === "\n") {
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else {
			field += c;
		}
	}
	if (field.length > 0 || row.length > 0) {
		row.push(field);
		rows.push(row);
	}
	return rows;
}

/** Extract `YYYY-MM-DD` and `HH:mm` from an ISO-ish datetime (TickTick / Todoist). */
function splitDateTime(raw: string, allDay = false): { date: string | null; time: string | null } {
	const m = raw.trim().match(/(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}):(\d{2}))?/);
	if (!m) return { date: null, time: null };
	const hh = m[2] ? m[2].padStart(2, "0") : null;
	const time = !allDay && hh && !(hh === "00" && m[3] === "00") ? `${hh}:${m[3]}` : null;
	return { date: m[1], time };
}

/* ----------------------------- TickTick ----------------------------- */

/** TickTick priority (0/1/3/5) → our Priority enum. */
function mapTickTickPriority(raw: string): Priority {
	switch (raw.trim()) {
		case "5":
			return Priority.High;
		case "3":
			return Priority.Medium;
		case "1":
			return Priority.Low;
		default:
			return Priority.None;
	}
}

export function parseTickTick(csv: string): ImportedTask[] {
	const rows = parseCsv(csv);
	const headerIdx = rows.findIndex(
		(r) => r[0]?.trim() === "Folder Name" || (r.includes("Title") && r.includes("Due Date"))
	);
	if (headerIdx < 0) return [];
	const header = rows[headerIdx].map((h) => h.trim());
	const col = (name: string) => header.indexOf(name);
	const iList = col("List Name");
	const iTitle = col("Title");
	const iTags = col("Tags");
	const iContent = col("Content");
	const iDue = col("Due Date");
	const iPrio = col("Priority");
	const iStatus = col("Status");
	const iDone = col("Completed Time");
	const iAllDay = col("Is All Day");
	// TickTick exports a per-task `taskId` and, for subtasks, the `parentId` of the
	// task they hang under — so we can nest them instead of flattening everything.
	const iTaskId = col("taskId");
	const iParent = col("parentId");

	const tasks: ImportedTask[] = [];
	for (let i = headerIdx + 1; i < rows.length; i++) {
		const r = rows[i];
		const title = (r[iTitle] ?? "").trim();
		if (!title) continue;
		const allDay = (r[iAllDay] ?? "").trim().toLowerCase() === "true";
		const { date: due, time } = splitDateTime(r[iDue] ?? "", allDay);
		const doneRaw = splitDateTime(r[iDone] ?? "", true).date;
		const done = (r[iStatus] ?? "").trim() === "2";
		tasks.push({
			list: (r[iList] ?? "").trim() || "Inbox",
			section: null,
			title,
			tags: (r[iTags] ?? "")
				.split(/[,\s]+/)
				.map((s) => s.trim())
				.filter(Boolean),
			content: (r[iContent] ?? "").trim(),
			due,
			time,
			priority: mapTickTickPriority(r[iPrio] ?? ""),
			done,
			doneDate: done ? doneRaw ?? todayISO() : null,
			id: iTaskId >= 0 ? (r[iTaskId] ?? "").trim() || undefined : undefined,
			parentId: iParent >= 0 ? (r[iParent] ?? "").trim() || undefined : undefined,
		});
	}
	return tasks;
}

/* ------------------------------ Todoist ----------------------------- */

/** Todoist CSV priority (4=P1 … 1=P4) → our Priority enum. */
function mapTodoistPriority(raw: string): Priority {
	switch (raw.trim()) {
		case "4":
			return Priority.Highest;
		case "3":
			return Priority.High;
		case "2":
			return Priority.Medium;
		default:
			return Priority.None;
	}
}

/**
 * Todoist exports one CSV per project (Project → ⋮ → Export as CSV). Columns:
 * TYPE, CONTENT, DESCRIPTION, PRIORITY, INDENT, …, DATE, … — `TYPE` is "task",
 * "section" or "note". The project name isn't in the file, so everything lands under
 * a single "Todoist" list, sub-grouped by section.
 */
export function parseTodoist(csv: string): ImportedTask[] {
	const rows = parseCsv(csv);
	const headerIdx = rows.findIndex((r) => r.map((c) => c.trim().toUpperCase()).includes("TYPE") && r.map((c) => c.trim().toUpperCase()).includes("CONTENT"));
	if (headerIdx < 0) return [];
	const header = rows[headerIdx].map((h) => h.trim().toUpperCase());
	const col = (name: string) => header.indexOf(name);
	const iType = col("TYPE");
	const iContent = col("CONTENT");
	const iDesc = col("DESCRIPTION");
	const iPrio = col("PRIORITY");
	const iDate = col("DATE");
	const iIndent = col("INDENT");

	const tasks: ImportedTask[] = [];
	let section: string | null = null;
	// Todoist marks subtasks with a deeper `INDENT` (1 = top level). Track the last
	// task seen at each shallower level so a child can point at its parent.
	const stack: { indent: number; id: string }[] = [];
	let seq = 0;
	for (let i = headerIdx + 1; i < rows.length; i++) {
		const r = rows[i];
		const type = (r[iType] ?? "").trim().toLowerCase();
		const content = (r[iContent] ?? "").trim();
		if (type === "section") {
			section = content || null;
			stack.length = 0;
			continue;
		}
		if (type !== "task") continue;
		if (!content) continue;
		const { date: due, time } = splitDateTime(r[iDate] ?? "");
		// Todoist markdown links `[text](url)` and raw @labels; keep text, lift #tags.
		const tags = (content.match(/(?:^|\s)#([\w/-]+)/g) || []).map((t) => t.trim().replace(/^#/, ""));
		const title = content.replace(/(?:^|\s)#[\w/-]+/g, "").replace(/\s{2,}/g, " ").trim() || content;
		const indent = iIndent >= 0 ? parseInt((r[iIndent] ?? "1").trim(), 10) || 1 : 1;
		const id = `td${seq++}`;
		while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
		const parentId = stack.length ? stack[stack.length - 1].id : undefined;
		stack.push({ indent, id });
		tasks.push({
			list: "Todoist",
			section,
			title,
			tags,
			content: (iDesc >= 0 ? r[iDesc] ?? "" : "").trim(),
			due,
			time,
			priority: mapTodoistPriority(r[iPrio] ?? ""),
			done: false,
			doneDate: null,
			id,
			parentId,
		});
	}
	return tasks;
}

/* ---------------------------- serialize ----------------------------- */

/** Serialize parsed tasks into `Todo.md` markdown, grouped by list then section.
   Subtasks nest under their parent as tab-indented checkboxes (Obsidian renders
   the hierarchy; our own parser lists them right below the parent). */
export function tasksToMarkdown(tasks: ImportedTask[]): string {
	// index by id so children can find their parent; split roots from children
	const byId = new Map<string, ImportedTask>();
	for (const t of tasks) if (t.id) byId.set(t.id, t);
	const childrenOf = new Map<string, ImportedTask[]>();
	const roots: ImportedTask[] = [];
	for (const t of tasks) {
		const parent = t.parentId && byId.has(t.parentId) ? t.parentId : null;
		if (parent) {
			if (!childrenOf.has(parent)) childrenOf.set(parent, []);
			childrenOf.get(parent)!.push(t);
		} else {
			roots.push(t);
		}
	}

	// one task, its description and (recursively) its subtasks, tab-indented by depth
	const emit = (t: ImportedTask, depth: number): string[] => {
		const pad = "\t".repeat(depth);
		const box = t.done ? "x" : " ";
		const tags = t.tags.map((tg) => (tg.startsWith("#") ? tg : `#${tg}`)).join(" ");
		let line = `${pad}- [${box}] ${t.title}`;
		if (tags) line += ` ${tags}`;
		if (t.priority !== Priority.None) line += ` ${PRIORITY_EMOJI[t.priority]}`;
		if (t.due) line += ` 📅 ${t.due}`;
		if (t.time) line += ` ⏰ ${t.time}`;
		if (t.done && t.doneDate) line += ` ✅ ${t.doneDate}`;
		const out = [line];
		if (t.content) {
			for (const descLine of t.content.split(/\n/)) {
				if (descLine.trim()) out.push(`${pad}\t${descLine.trim()}`);
			}
		}
		for (const child of childrenOf.get(t.id ?? "") ?? []) {
			out.push(...emit(child, depth + 1));
		}
		return out;
	};

	// group roots by list, then by section (null section first)
	const byList = new Map<string, ImportedTask[]>();
	for (const t of roots) {
		if (!byList.has(t.list)) byList.set(t.list, []);
		byList.get(t.list)!.push(t);
	}
	const out: string[] = [];
	for (const [list, items] of byList) {
		out.push("", `## ${list}`, "");
		const bySection = new Map<string, ImportedTask[]>();
		for (const t of items) {
			const key = t.section ?? "";
			if (!bySection.has(key)) bySection.set(key, []);
			bySection.get(key)!.push(t);
		}
		for (const [section, secItems] of bySection) {
			if (section) out.push(`### ${section}`, "");
			for (const t of secItems) out.push(...emit(t, 0));
			out.push("");
		}
	}
	return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function parseImport(service: ImportService, csv: string): ImportedTask[] {
	return service === "ticktick" ? parseTickTick(csv) : parseTodoist(csv);
}

/** Where to export from, shown as a link in the import screen. */
export const IMPORT_INFO: Record<ImportService, { label: string; url: string }> = {
	ticktick: { label: "TickTick", url: "https://ticktick.com/webapp/#p/inbox/tasks?modalType=settings" },
	todoist: { label: "Todoist", url: "https://todoist.com/app" },
};
