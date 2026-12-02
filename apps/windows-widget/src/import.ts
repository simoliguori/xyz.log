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

	const tasks: ImportedTask[] = [];
	let section: string | null = null;
	for (let i = headerIdx + 1; i < rows.length; i++) {
		const r = rows[i];
		const type = (r[iType] ?? "").trim().toLowerCase();
		const content = (r[iContent] ?? "").trim();
		if (type === "section") {
			section = content || null;
			continue;
		}
		if (type !== "task") continue;
		if (!content) continue;
		const { date: due, time } = splitDateTime(r[iDate] ?? "");
		// Todoist markdown links `[text](url)` and raw @labels; keep text, lift #tags.
		const tags = (content.match(/(?:^|\s)#([\w/-]+)/g) || []).map((t) => t.trim().replace(/^#/, ""));
		const title = content.replace(/(?:^|\s)#[\w/-]+/g, "").replace(/\s{2,}/g, " ").trim() || content;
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
		});
	}
	return tasks;
}

/* ---------------------------- serialize ----------------------------- */

/** Serialize parsed tasks into `Todo.md` markdown, grouped by list then section. */
export function tasksToMarkdown(tasks: ImportedTask[]): string {
	// group by list, then by section (null section first)
	const byList = new Map<string, ImportedTask[]>();
	for (const t of tasks) {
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
			for (const t of secItems) {
				const box = t.done ? "x" : " ";
				const tags = t.tags.map((tg) => (tg.startsWith("#") ? tg : `#${tg}`)).join(" ");
				let line = `- [${box}] ${t.title}`;
				if (tags) line += ` ${tags}`;
				if (t.priority !== Priority.None) line += ` ${PRIORITY_EMOJI[t.priority]}`;
				if (t.due) line += ` 📅 ${t.due}`;
				if (t.time) line += ` ⏰ ${t.time}`;
				if (t.done && t.doneDate) line += ` ✅ ${t.doneDate}`;
				out.push(line);
				if (t.content) {
					for (const descLine of t.content.split(/\n/)) {
						if (descLine.trim()) out.push(`\t${descLine.trim()}`);
					}
				}
			}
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
	ticktick: { label: "TickTick", url: "https://ticktick.com/webapp/#settings/backup" },
	todoist: { label: "Todoist", url: "https://todoist.com/app" },
};
