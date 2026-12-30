/**
 * Import from TickTick: its backup (on its website: Settings → Account → Backup & Import) is a CSV with some lines about itself,
 * then a header that starts with "Folder Name", then a line per task. Used by the app and by
 * the Obsidian plugin. Habits are not in it, and neither are the attached files.
 */
import { parseTodoLine, PRIORITY_EMOJI, todayISO } from "./parser";
import { Priority } from "./types";

/** TickTick's own page on where its backup is. */
export const TICKTICK_HELP = "https://help.ticktick.com/articles/7055781405648748544";

/** The whole move, for someone who has never done it: the same words in the app and in the plugin. */
export function tickTickGuide(lang: "en" | "it"): { get: string[]; pick: string; extra: string; rest: string[] } {
	return lang === "it"
		? {
				get: [
					"Apri ticktick.com nel browser ed entra con il tuo account. L'app di TickTick non basta: il backup si fa solo dal sito.",
					"Tocca la tua foto in alto a sinistra, poi Settings → Account → Backup & Import (Impostazioni, se il sito è in italiano).",
					"Genera il backup. Il browser scarica un file che si chiama «TickTick-backup», con la data, e finisce in .csv: di solito è nella cartella Download.",
				],
				pick: "Scegli quel file. Prima di importare vedi quante attività contiene. Arrivano con liste, sezioni, date e orari, priorità, etichette, descrizioni, checklist, sottoattività e quelle già fatte.",
				extra: "TickTick lascia fuori dal backup due cose, che vanno portate a mano.",
				rest: [
					"Abitudini: ricreale in xyz.log dalla scheda Abitudini. Lo storico riparte da oggi.",
					"File allegati: nelle attività che ne avevano uno trovi il suo nome dopo 🖼. Scaricalo da TickTick e allegalo all'attività.",
					"Promemoria e ripetizioni: controlla le attività che ne avevano.",
					"Confronta oggi e gli scaduti con TickTick. Chiudi quell'account solo quando torna tutto.",
				],
			}
		: {
				get: [
					"Open ticktick.com in a browser and sign in. The TickTick app isn't enough: backups are only made on the website.",
					"Click your picture at the top left, then Settings → Account → Backup & Import.",
					"Generate the backup. Your browser downloads a file called “TickTick-backup” with the date, ending in .csv: it is usually in your Downloads folder.",
				],
				pick: "Pick that file. You see how many tasks it holds before anything is imported. They come with lists, sections, dates and times, priorities, tags, descriptions, checklists, subtasks and the ones already done.",
				extra: "TickTick leaves two things out of its backup, to be moved by hand.",
				rest: [
					"Habits: create them again in xyz.log, in the Habits tab. Their history starts today.",
					"Attached files: tasks that had one show its name after 🖼. Download it from TickTick and attach it to the task.",
					"Reminders and repeats: check the tasks that had them.",
					"Compare today and overdue with TickTick. Close that account only once everything matches.",
				],
			};
}

export interface ImportedTask {
	list: string;
	section: string;
	title: string;
	tags: string[];
	/** its description, a line each */
	notes: string[];
	/** the items of a checklist: subtasks here */
	items: { text: string; done: boolean }[];
	due: string | null;
	time: string | null;
	priority: Priority;
	done: boolean;
	doneDate: string | null;
	id: string;
	parentId: string;
	/** when it was written, to put the newest last as the app does */
	created: string;
	/** its place among its siblings */
	order: number;
}

/** Minimal RFC-4180 reader: quoted fields, doubled quotes, newlines inside fields. */
export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let quoted = false;
	const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (quoted) {
			if (c !== '"') field += c;
			else if (src[i + 1] === '"') {
				field += '"';
				i++;
			} else quoted = false;
		} else if (c === '"') quoted = true;
		else if (c === ",") {
			row.push(field);
			field = "";
		} else if (c === "\n") {
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else field += c;
	}
	if (field || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows;
}

/** An instant of the backup (always in UTC) as the day and hour it is in `zone`. */
function local(raw: string, zone?: string): { date: string; time: string; at: number } | null {
	const at = Date.parse(raw.trim().replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
	if (Number.isNaN(at)) return null;
	const show = (timeZone?: string) =>
		new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(at);
	let text: string;
	try {
		text = show(zone || undefined);
	} catch {
		text = show(); // a zone this system doesn't know
	}
	return { date: text.slice(0, 10), time: text.slice(11, 16), at };
}

/** Its "medium" is no priority here. */
const PRIORITY: Record<string, Priority> = { "5": Priority.High, "1": Priority.Low };
const DAY = 86400000;

export function parseTickTick(csv: string, notesLabel = "Notes"): ImportedTask[] {
	const rows = parseCsv(csv);
	const head = rows.findIndex((r) => r[0]?.trim() === "Folder Name" || (r.includes("Title") && r.includes("Due Date")));
	if (head < 0) return [];
	const names = rows[head].map((h) => h.trim());
	return rows.slice(head + 1).flatMap((r) => {
		const get = (name: string) => (r[names.indexOf(name)] ?? "").trim();
		const title = get("Title").replace(/\s*\n\s*/g, " ");
		if (!title) return [];
		const zone = get("Timezone");
		const allDay = get("Is All Day").toLowerCase() === "true";
		// a whole day is a day of the place it was set in; an hour is an instant, shown as it is here
		const start = local(get("Start Date"), allDay ? zone : undefined);
		const end = local(get("Due Date"), allDay ? zone : undefined);
		// an appointment is due when it begins, not when it is over
		const when = start && end && !allDay && end.at - start.at <= DAY ? start : end ?? start;
		// 0 is open; the others are completed (2) and won't do (-1)
		const done = !["", "0"].includes(get("Status"));
		const lines = get("Content").split("\n").map((l) => l.trim()).filter(Boolean);
		const isItem = (l: string) => /^[▪▫]/.test(l);
		const column = get("Column Name");
		return [{
			list: get("List Name") || "Inbox",
			section: column && column !== "Not Sectioned" ? column : get("Kind") === "NOTE" ? notesLabel : "",
			title,
			tags: get("Tags").split(/[,\s]+/).filter(Boolean),
			// what was attached stays on TickTick: only its name is in the backup
			notes: lines.filter((l) => !isItem(l)).map((l) => l.replace(/!\[[^\]]*\]\([0-9a-f]{16,}\/([^)]+)\)/g, "🖼 TickTick: $1")),
			items: lines.filter(isItem).map((l) => ({ text: l.slice(1).trim(), done: l[0] === "▪" })).filter((x) => x.text),
			due: when?.date ?? null,
			time: when && !allDay && when.time !== "00:00" ? when.time : null,
			priority: PRIORITY[get("Priority")] ?? Priority.None,
			done,
			doneDate: done ? local(get("Completed Time"))?.date ?? todayISO() : null,
			id: get("taskId"),
			parentId: get("parentId"),
			created: get("Created Time"),
			order: Number(get("Order")) || 0,
		}];
	});
}

const norm = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The tasks as `Todo.md` text: a `##` per list, a `###` per section, subtasks and checklists
 * under their task, the newest last. With `existing`, only what isn't in it yet.
 */
export function tasksToMarkdown(tasks: ImportedTask[], existing = ""): { markdown: string; count: number } {
	const ids = new Set(tasks.map((t) => t.id).filter(Boolean));
	const isSub = (t: ImportedTask) => !!t.parentId && t.parentId !== t.id && ids.has(t.parentId);
	const under = (t: ImportedTask) => (t.id ? tasks.filter((s) => isSub(s) && s.parentId === t.id).sort((a, b) => a.order - b.order) : []);
	const have = new Map<string, number>();
	for (const line of existing.split(/\r?\n/)) {
		const t = parseTodoLine(line, 0);
		if (t) have.set(norm(t.text), (have.get(norm(t.text)) ?? 0) + 1);
	}

	let count = 0;
	const emit = (t: ImportedTask, pad: string): string[] => {
		count++;
		let line = `${pad}- [${t.done ? "x" : " "}] ${t.title}`;
		for (const tag of t.tags) line += ` #${tag.replace(/^#/, "")}`;
		if (t.priority !== Priority.None) line += ` ${PRIORITY_EMOJI[t.priority]}`;
		if (t.due) line += ` 📅 ${t.due}`;
		if (t.time) line += ` ⏰ ${t.time}`;
		if (t.doneDate) line += ` ✅ ${t.doneDate}`;
		return [
			line,
			...t.notes.map((n) => `${pad}\t${n}`),
			...t.items.map((x) => `${pad}\t- [${x.done || t.done ? "x" : " "}] ${x.text}${x.done || t.done ? ` ✅ ${t.doneDate ?? todayISO()}` : ""}`),
			...under(t).flatMap((s) => emit(s, `${pad}\t`)),
		];
	};

	const roots = tasks.filter((t) => {
		if (isSub(t)) return false;
		const key = norm(parseTodoLine(`- [ ] ${t.title}`, 0)?.text ?? t.title);
		const left = have.get(key) ?? 0;
		if (left) have.set(key, left - 1);
		return !left;
	});
	const out: string[] = [];
	for (const list of new Set(roots.map((t) => t.list))) {
		out.push(`## ${list}`, "");
		const mine = roots.filter((t) => t.list === list).sort((a, b) => a.created.localeCompare(b.created));
		// what is in no section comes before any of them
		for (const section of new Set(["", ...mine.map((t) => t.section)])) {
			const block = mine.filter((t) => t.section === section);
			if (!block.length) continue;
			if (section) out.push(`### ${section}`, "");
			out.push(...block.flatMap((t) => emit(t, "")), "");
		}
	}
	return { markdown: out.join("\n").trim(), count };
}
