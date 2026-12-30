import { Priority } from "./types";

export type Lang = "en" | "it";

let LANG: Lang = "en";
export function setLang(l: Lang): void {
	LANG = l === "it" ? "it" : "en";
}
export function getLang(): Lang {
	return LANG;
}
export function locale(): string {
	return LANG === "it" ? "it-IT" : "en-GB";
}

/** Static strings: key → { en, it }. */
const S = {
	habits: { en: "Habits", it: "Abitudini" },
	todos: { en: "Tasks", it: "Task" },
	tasks: { en: "Tasks", it: "Task" },
	history: { en: "History", it: "Cronologia" },
	today: { en: "Today", it: "Oggi" },
	dueToday: { en: "today", it: "oggi" },
	newHabit: { en: "New habit…", it: "Nuova abitudine…" },
	newTask: { en: "New task…", it: "Nuova attività…" },
	priority: { en: "priority", it: "priorità" },
	add: { en: "Add", it: "Aggiungi" },
	noHabits: { en: "No habits yet. Add one above.", it: "Nessuna abitudine. Aggiungila qui sopra." },
	noHabitsShort: { en: "No habits.", it: "Nessuna abitudine." },
	allDone: { en: "All done ✨", it: "Tutto fatto ✨" },
	pinned: { en: "Pinned", it: "Fissate" },
	pinTask: { en: "Pin to top", it: "Fissa in alto" },
	unpinTask: { en: "Unpin", it: "Togli dalle fissate" },
	description: { en: "Description…", it: "Descrizione…" },
	overdue: { en: "Overdue", it: "In ritardo" },
	next7: { en: "Next 7 days", it: "Prossimi 7 giorni" },
	later: { en: "Later", it: "Più avanti" },
	noDate: { en: "No date", it: "Senza data" },
	renameCategory: { en: "Rename category", it: "Rinomina categoria" },
	changeIcon: { en: "Change icon", it: "Cambia icona" },
	dragToReorder: { en: "Drag to reorder", it: "Trascina per riordinare" },
	attachMedia: { en: "Attach media…", it: "Allega media…" },
	removeMedia: { en: "Remove", it: "Rimuovi" },
	chooseIcon: { en: "Choose an icon (optional)", it: "Scegli un'icona (opzionale)" },
	searchIcon: { en: "Search an icon…", it: "Cerca un'icona…" },
	none: { en: "None", it: "Nessuna" },
	reopen: { en: "Reopen", it: "Riapri" },
	complete: { en: "Complete", it: "Completa" },
	delete: { en: "Delete", it: "Elimina" },
	settings: { en: "Settings", it: "Impostazioni" },
	editTask: { en: "Edit task", it: "Modifica attività" },
	save: { en: "Save", it: "Salva" },
	cancel: { en: "Cancel", it: "Annulla" },
	clickToRename: { en: "Click to rename", it: "Clicca per rinominare" },
	category: { en: "Category", it: "Categoria" },
	noCategory: { en: "No category", it: "Nessuna categoria" },
	hideSettings: { en: "Hide settings", it: "Nascondi impostazioni" },
	perDay: { en: "Times per day", it: "Volte al giorno" },
	freeCount: { en: "Free count (unlimited)", it: "Conteggio libero (infinito)" },
	cadence: { en: "Every N days", it: "Ogni N giorni" },
	reminders: { en: "Reminders", it: "Promemoria" },
	dayBefore: { en: "Day before", it: "Giorno prima" },
	dayAfter: { en: "Day after", it: "Giorno dopo" },
	yesterday: { en: "Yesterday", it: "Ieri" },
	backToToday: { en: "Back to today", it: "Torna a oggi" },
	addReminder: { en: "Add a reminder", it: "Aggiungi promemoria" },
	dueDate: { en: "Due date", it: "Scadenza" },
	inbox: { en: "Inbox", it: "Inbox" },
	// priorities
	prioHighest: { en: "highest", it: "massima" },
	prioHigh: { en: "high", it: "alta" },
	prioNone: { en: "none", it: "nessuna" },
	prioLow: { en: "low", it: "bassa" },
	prioLowest: { en: "lowest", it: "minima" },
	// settings
	setFolderName: { en: "Data folder", it: "Cartella dei dati" },
	setFolderDesc: {
		en: "Vault folder containing Habits.md, Habit Log.md and Todo.md.",
		it: "Cartella del vault che contiene Habits.md, Habit Log.md e Todo.md.",
	},
	setHeatmapName: { en: "Heatmap weeks", it: "Settimane nella heatmap" },
	setHeatmapDesc: {
		en: "How many weeks of history to show when a habit is expanded (52 ≈ GitHub).",
		it: "Quante settimane di cronologia mostrare quando espandi un'abitudine (52 ≈ come GitHub).",
	},
	setLangName: { en: "Language", it: "Lingua" },
	setLangDesc: { en: "Interface language.", it: "Lingua dell'interfaccia." },
	setOverdueName: { en: "Overdue tasks", it: "Attività in ritardo" },
	setOverdueDesc: { en: "Where they are in the task list.", it: "Dove stanno nella lista." },
	overdueTop: { en: "Above everything", it: "Sopra tutto" },
	overdueToday: { en: "Together with today", it: "Insieme a oggi" },
	overdueLast: { en: "After today and upcoming", it: "Dopo oggi e le prossime" },
	setOverdueNewestName: { en: "Latest overdue first", it: "In ritardo: prima le recenti" },
	setOverdueNewestDesc: {
		en: "Among the overdue tasks, the ones missed last come first.",
		it: "Tra le attività in ritardo, prima quelle scadute da poco.",
	},
	setDayEndName: { en: "End of day", it: "Fine giornata" },
	setDayEndDesc: {
		en: "The after-midnight time the day ends for habits and bad habits, as HH:mm (00:00 = midnight). A habit ticked before this time still counts for the previous day.",
		it: "L'orario dopo mezzanotte in cui finisce il giorno per abitudini e vizi, come HH:mm (00:00 = mezzanotte). Un'abitudine segnata prima di quest'ora conta ancora per il giorno precedente.",
	},
	credit: { en: "credits: eccerobot.xyz", it: "credits: eccerobot.xyz" },
	// import TickTick
	setImportName: { en: "Import from TickTick", it: "Importa da TickTick" },
	setImportDesc: {
		en: "Bring your TickTick tasks into Todo.md from a backup CSV.",
		it: "Porta le tue attività TickTick in Todo.md da un backup CSV.",
	},
	importButton: { en: "Choose CSV…", it: "Scegli CSV…" },
	importTickTickTitle: { en: "Import from TickTick", it: "Importa da TickTick" },
	importGet: { en: "1 · Download the backup", it: "1 · Scarica il backup" },
	importWhere: { en: "Where to find it, in TickTick's help →", it: "Dove si trova, dalla guida di TickTick →" },
	importHere: { en: "2 · Import it here", it: "2 · Importalo qui" },
	importOnlyNew: { en: "Tasks that are already in xyz.log are not added twice.", it: "Le attività che sono già in xyz.log non vengono aggiunte due volte." },
	importRest: { en: "3 · Finish by hand", it: "3 · Completa a mano" },
	importNotes: { en: "Notes", it: "Note" },
	importAction: { en: "Import", it: "Importa" },
	importNothing: {
		en: "No tasks found. Make sure it's a TickTick backup CSV.",
		it: "Nessuna attività trovata. Assicurati che sia un backup CSV di TickTick.",
	},
	// commands / ribbon
	openTracker: { en: "Open xyz.log", it: "Apri xyz.log" },
	insertBlock: { en: "Insert xyz.log block", it: "Inserisci blocco xyz.log" },
	// export tasks from a note
	exportTasks: { en: "Export tasks into xyz.log", it: "Esporta le task in xyz.log" },
	addToTasks: { en: "Add to tasks", it: "Aggiungi ai task" },
	exportNone: { en: "No open tasks to export here.", it: "Nessuna task aperta da esportare qui." },
	exportUpToDate: {
		en: "These tasks are already in xyz.log.",
		it: "Queste task sono già in xyz.log.",
	},
	openNote: { en: "Open the note", it: "Apri la nota" },
	// the screen that follows Obsidian Sync
	syncNow: { en: "Sync now", it: "Sincronizza ora" },
	syncBack: { en: "Back to xyz.log", it: "Torna a xyz.log" },
	syncClose: { en: "Close", it: "Chiudi" },
	syncStarting: { en: "Starting…", it: "Avvio…" },
	syncConnecting: { en: "Connecting to Obsidian Sync…", it: "Connessione a Obsidian Sync…" },
	syncIndexing: { en: "Obsidian is going through the vault", it: "Obsidian sta rileggendo il vault" },
	syncChecking: { en: "Looking for changes…", it: "Cerco le modifiche…" },
	syncSending: { en: "Sending your changes…", it: "Invio le tue modifiche…" },
	syncDone: { en: "Everything is up to date", it: "Tutto aggiornato" },
	syncPaused: { en: "Obsidian Sync is paused", it: "Obsidian Sync è in pausa" },
	syncResume: { en: "Resume", it: "Riprendi" },
	syncError: { en: "Obsidian Sync couldn't finish", it: "Obsidian Sync non ce l'ha fatta" },
	syncNoAnswer: { en: "No answer from the server. Is the phone online?", it: "Il server non risponde. Il telefono è online?" },
	syncRetry: { en: "Try again", it: "Riprova" },
	syncOff: { en: "Obsidian Sync isn't on in this vault", it: "Obsidian Sync non è attivo in questo vault" },
	syncOffHint: { en: "Turn it on in Obsidian: Settings → Core plugins → Sync, then choose the remote vault.", it: "Attivalo in Obsidian: Impostazioni → Plugin principali → Sync, poi scegli il vault remoto." },
} as const;

export function t(key: keyof typeof S): string {
	return S[key][LANG];
}

const PRIO_KEY: Record<Priority, keyof typeof S> = {
	[Priority.Highest]: "prioHighest",
	[Priority.High]: "prioHigh",
	[Priority.None]: "prioNone",
	[Priority.Low]: "prioLow",
	[Priority.Lowest]: "prioLowest",
};
export function prioLabel(p: Priority): string {
	return t(PRIO_KEY[p]);
}

/** Parameterized strings. */
export const tf = {
	syncReceiving: (n: number) => (LANG === "it" ? (n === 1 ? "Ricevo 1 file…" : `Ricevo ${n} file…`) : n === 1 ? "Receiving 1 file…" : `Receiving ${n} files…`),
	iconsCount: (n: number) => (LANG === "it" ? `${n} icone` : `${n} icons`),
	heatmapCaption: (done: number, weeks: number) =>
		LANG === "it"
			? `${done} completamenti nelle ultime ${weeks} settimane`
			: `${done} completions in the last ${weeks} weeks`,
	completed: (n: number) => (LANG === "it" ? `Completate (${n})` : `Completed (${n})`),
	markToday: (name: string) =>
		LANG === "it" ? `Segna ${name} per oggi` : `Mark ${name} for today`,
	decrementNamed: (name: string) =>
		LANG === "it" ? `Togli un conteggio a ${name}` : `Remove one from ${name}`,
	deleteNamed: (name: string) => (LANG === "it" ? `Elimina ${name}` : `Delete ${name}`),
	iconOf: (name: string) => (LANG === "it" ? `Icona di ${name}` : `Icon of ${name}`),
	deleteHabitConfirm: (name: string) =>
		LANG === "it"
			? `Eliminare l'abitudine "${name}"? La cronologia in Habit Log resta intatta.`
			: `Delete habit "${name}"? Its history in Habit Log is kept.`,
	habitNotFound: (id: string, path: string) =>
		LANG === "it"
			? `Abitudine "${id}" non trovata in ${path}.`
			: `Habit "${id}" not found in ${path}.`,
	importFound: (tasks: number, lists: number) =>
		LANG === "it"
			? `Trovate ${tasks} attività in ${lists} liste.`
			: `Found ${tasks} tasks across ${lists} lists.`,
	exported: (n: number, note: string) =>
		LANG === "it"
			? `${n === 1 ? "1 task esportata" : `${n} task esportate`} da "${note}" in xyz.log.`
			: `Exported ${n === 1 ? "1 task" : `${n} tasks`} from "${note}" into xyz.log.`,
	importDone: (n: number) =>
		LANG === "it" ? `Importate ${n} attività da TickTick.` : `Imported ${n} tasks from TickTick.`,
};
