import {
	addHabitToFrontmatter,
	appendEvent,
	appendLine,
	collectReminders,
	countToday,
	dayEndMinutes,
	lastEventTs,
	logicalToday,
	logLine,
	parseBadHabits,
	parseCategories,
	parseHabits,
	parseLastEvents,
	parseLog,
	parseTodos,
	Priority,
	removeHabitFromFrontmatter,
	removeLastEvent,
	reorderHabitsInFrontmatter,
	replaceLine,
	serializeTimeList,
	serializeTodo,
	setCategoryIconInFrontmatter,
	setCategoryNameInFrontmatter,
	setHabitFieldsInFrontmatter,
	slugifyHabitId,
	todayISO,
	toggleLog,
	toggleTodoLine,
	Todo,
	TrackerData,
	updateTodoLine,
} from "@xyzlog/core";
import { createBackend, type Backend, type FileKey, type VaultFiles } from "./backend";
import { dateField, datePlaceholder, timeButton, DATE_FORMATS } from "./datefmt";
import { clear, el } from "./dom";
import { openContextMenu } from "./ctxmenu";
import { playBad, playBadUndo } from "./sfx";
import { NF_ICONS } from "./nficons";
import { iconHtml } from "./icons";
import { IMPORT_INFO, type ImportService, parseImport, tasksToMarkdown } from "./import";
import { NF, PRIO_PICK } from "./nf";
import { reorderTodoFile, insertTodoLine } from "./reorder";
import { sortComparator, type TodoSort } from "./sort";
import { NOTIF_SOUNDS, playNotifSound } from "./sounds";
import { COLS, MAX_H, newTile, Tile, TILE_META, TileType, uid, type AppConfig, type TabLayout } from "./layout";
import { renderTileBody, extractMedia, isImagePath, mediaEmbed, type RenderCtx, type Store } from "./render";

/** "HH:mm" for the current local time (bad-habit events carry a time). */
function nowHHMM(): string {
	const d = new Date();
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** "time since last", counting up: hours (can exceed 24), minutes, seconds —
    e.g. `113:13:22`. Null = never. */
function sinceLabel(ts: string | null): string {
	if (!ts) return "—";
	const then = new Date(ts).getTime();
	if (Number.isNaN(then)) return "—";
	let sec = Math.max(0, Math.floor((Date.now() - then) / 1000));
	const h = Math.floor(sec / 3600);
	sec -= h * 3600;
	const m = Math.floor(sec / 60);
	const s = sec - m * 60;
	return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Brand mark (the "xyz" glyph in its box), used docked in the header and in the
   onboarding. Its ids are suffixed `-m` so they can't clash with the boot splash
   copy (index.html), which lives in the same document at launch. */
const LOGO_SVG = `<svg class="xl-logo-svg" viewBox="40 40 160 160" aria-hidden="true">
	<defs>
		<clipPath id="xlbox-m"><rect x="48" y="48" width="144" height="144" rx="1.5"/></clipPath>
		<clipPath id="xlshape-m">
			<polygon points="77.73,65 162.27,65 205.73,47 34.27,47"/>
			<polygon points="34.27,193 205.73,193 162.27,175 77.73,175"/>
			<polygon points="162.27,65 34.27,193 77.73,175 205.73,47"/>
			<polygon points="34.27,47 113.64,126.36 126.36,113.64 77.73,65"/>
			<polygon points="113.64,126.36 162.27,175 205.73,193 126.36,113.64"/>
		</clipPath>
		<linearGradient id="xlsheen-m" x1="0" y1="0" x2="1" y2="1">
			<stop offset="0" stop-color="#ffffff" stop-opacity="0.42"/>
			<stop offset="0.38" stop-color="#ffffff" stop-opacity="0.07"/>
			<stop offset="0.62" stop-color="#000000" stop-opacity="0.06"/>
			<stop offset="1" stop-color="#000000" stop-opacity="0.44"/>
		</linearGradient>
		<linearGradient id="xlbslash-m" gradientUnits="userSpaceOnUse" x1="56" y1="56" x2="184" y2="184">
			<stop offset="0" stop-color="#a0a3d7"/><stop offset="1" stop-color="#5e639e"/>
		</linearGradient>
		<linearGradient id="xldiag-m" gradientUnits="userSpaceOnUse" x1="184" y1="56" x2="56" y2="184">
			<stop offset="0" stop-color="#767ebf"/><stop offset="0.5" stop-color="#6e76b9"/><stop offset="1" stop-color="#626aae"/>
		</linearGradient>
		<filter id="xldrop-m" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="0" stdDeviation="1.8" flood-color="#000000" flood-opacity="0.33"/></filter>
	</defs>
	<g clip-path="url(#xlbox-m)">
		<g clip-path="url(#xlshape-m)">
			<g filter="url(#xldrop-m)">
				<polygon points="77.73,65 162.27,65 205.73,47 34.27,47" fill="#6e76b9" stroke="#6e76b9" stroke-width="2.5" stroke-linejoin="round"/>
				<polygon points="34.27,193 205.73,193 162.27,175 77.73,175" fill="#6e76b9" stroke="#6e76b9" stroke-width="2.5" stroke-linejoin="round"/>
			</g>
			<g filter="url(#xldrop-m)">
				<polygon points="34.27,47 113.64,126.36 162.27,175 205.73,193 126.36,113.64 77.73,65" fill="url(#xlbslash-m)" stroke="url(#xlbslash-m)" stroke-width="2.5" stroke-linejoin="round"/>
			</g>
			<g filter="url(#xldrop-m)">
				<polygon points="162.27,65 34.27,193 77.73,175 205.73,47" fill="url(#xldiag-m)" stroke="url(#xldiag-m)" stroke-width="2.5" stroke-linejoin="round"/>
			</g>
		</g>
		<rect x="48" y="48" width="144" height="144" fill="url(#xlsheen-m)" clip-path="url(#xlshape-m)"/>
	</g>
</svg>`;

/** When the module started running — used to keep the boot splash on screen for a
   minimum time so the logo motion-graphic always reads as a clean "split second". */
const BOOT_T0 = performance.now();

class App {
	private backend: Backend = createBackend();
	private config!: AppConfig;
	private files: VaultFiles = { habits: "", log: "", todo: "" };
	private data: TrackerData = { habits: [], categories: [], log: new Map(), todos: [], badHabits: [], lastEvent: new Map() };
	private activeTab = 0;
	/** when true the body shows the bad-habits stats view instead of the tile grid */
	private badView = false;
	/** the centered add/edit bad-habits manager popup (opened from the strip or stats) */
	private badManager = false;
	/** transient icon flash after a bad-habit bump, consumed by the next render */
	private flash: { id: string; kind: "add" | "remove" } | null = null;
	/** per-render bad-habit "time since last" spans, ticked once a second */
	private badTimers = new Map<string, HTMLElement>();
	private edit = false;
	private showSettings = false;
	private intro = true;
	private docked = false;
	private logoOnly = true;
	private slideDir = 0;
	private brand: HTMLElement | null = null;
	private obsAccent: string | null = null;
	private winAccent: string | null = null;
	private expanded = new Set<string>();
	private settingsOpen = new Set<string>();
	private collapsedGroups = new Set<string>();
	private editing: Todo | null = null;
	private iconPicker: { current: string; onChoose: (icon: string) => void } | null = null;
	private importing: ImportService | null = null;
	/** true while the window is held at the fixed onboarding size */
	private onboardSized = false;
	private root: HTMLElement;

	constructor(root: HTMLElement) {
		this.root = root;
	}

	async init(): Promise<void> {
		this.config = await this.backend.getConfig();
		// the first view was renamed Today → Overview; migrate an existing config once
		let tabsMigrated = false;
		for (const t of this.config.tabs) {
			if (t.name === "Today") {
				t.name = "Overview";
				tabsMigrated = true;
			}
		}
		// keep the Tasks tab before the Habits tab in the top bar (idempotent)
		{
			const ti = this.config.tabs.findIndex((t) => t.name === "Tasks");
			const hi = this.config.tabs.findIndex((t) => t.name === "Habits");
			if (ti > -1 && hi > -1 && ti > hi) {
				const [tasksTab] = this.config.tabs.splice(ti, 1);
				this.config.tabs.splice(hi, 0, tasksTab);
				tabsMigrated = true;
			}
		}
		if (tabsMigrated) this.saveConfig();
		this.activeTab = Math.max(0, Math.min(this.config.activeTab ?? 0, this.config.tabs.length - 1));
		// Mobile drops the modular Overview: a fixed set of full-screen, single-purpose
		// tabs (Tasks, Habits) plus the Bad-habits view, swiped between one at a time.
		if (this.backend.platform === "android") {
			this.config.tabs = [
				{ id: uid(), name: "Tasks", tiles: [{ id: uid(), type: "todos", w: COLS, h: 6 }] },
				{ id: uid(), name: "Habits", tiles: [{ id: uid(), type: "habits", w: COLS, h: 6 }] },
			];
			this.activeTab = Math.min(this.activeTab, this.config.tabs.length - 1);
		}
		this.applyTheme();
		document.body.classList.toggle("xl-android", this.backend.platform === "android");
		this.setupAutoHide();
		this.backend.onFilesChanged(() => void this.onExternalChange());
		this.backend.onReminderFired(() => playNotifSound(this.config.notifSound));
		// the docked strip (a separate window) can ask us to open the manager popup
		// over the main widget, or quick-add a bad habit it typed in its hover bar
		this.backend.onOpenBadManager(() => {
			this.badManager = true;
			this.render();
		});
		this.backend.onQuickAddBad((name) => {
			const v = name.trim();
			if (v) this.store.addBadHabit(v);
		});
		// data ready BEFORE the first draw: no blank screen
		await this.loadData();
		await this.refreshAccent();
		this.ensureBrand();
		this.render();
		this.finishBoot();
		// one 1 Hz ticker refreshes every bad-habit "time since last" label in place
		window.setInterval(() => this.tickBadTimers(), 1000);
		// check GitHub for a newer release (Windows native build only)
		if (this.backend.platform === "tauri") {
			void import("./updater").then((m) => m.checkForUpdate());
		}
	}

	private ensureBrand(): void {
		if (this.brand) return;
		this.brand = el("div", { cls: "xl-brand", html: LOGO_SVG });
		document.body.appendChild(this.brand);
	}

	/** The top bar (logo + tabs + buttons) disappears when the cursor isn't
	   vicino al bordo superiore, e ricompare passandoci sopra. */
	private setupAutoHide(): void {
		// touch (Android): there's no cursor to hover the top edge, so the bar stays
		// put — the CSS keeps it in the normal flow instead of hover-revealing it.
		if (this.backend.platform === "android") {
			document.body.classList.add("xl-reveal");
			return;
		}
		window.addEventListener("mousemove", (e) => {
			document.body.classList.toggle("xl-reveal", e.clientY < 46);
		});
		// stays visible for a moment on launch, then hides
		document.body.classList.add("xl-reveal");
		window.setTimeout(() => document.body.classList.remove("xl-reveal"), 2600);
	}

	/** The inline boot splash (index.html) has been showing the logo motion-graphic
	   since the first frame. Keep it up for a clean split-second, then fade it out to
	   reveal the app behind; the content's entrance animation plays as it dissolves. */
	private finishBoot(): void {
		const boot = document.getElementById("xl-boot");
		const logo = boot?.querySelector<HTMLElement>(".b-logo");
		const word = boot?.querySelector<HTMLElement>(".b-word");
		// keep the splash up long enough to finish "writing" the mark (~1260ms)
		const MIN = 1500;
		const wait = boot ? Math.max(0, MIN - (performance.now() - BOOT_T0)) : 0;
		window.setTimeout(() => {
			// draw the real (docked) UI behind the splash; the content enters while
			// the lockup flies to the corner
			this.docked = true;
			this.logoOnly = false;
			this.render();
			window.setTimeout(() => {
				this.intro = false;
				this.root.classList.remove("xl-intro");
			}, 1100);

			const brand = this.brand;
			if (!boot || !logo || !brand) {
				boot?.remove();
				return;
			}
			// Snap the docked brand mark to its final spot WITHOUT animating (and keep
			// it invisible) so we can measure the true target and it never ghosts at
			// the destination during the flight.
			brand.style.transition = "none";
			brand.style.opacity = "0";
			void brand.offsetWidth; // reflow
			const from = logo.getBoundingClientRect();
			const to = brand.getBoundingClientRect();
			const scale = to.width / from.width;
			const dx = to.left + to.width / 2 - (from.left + from.width / 2);
			const dy = to.top + to.height / 2 - (from.top + from.height / 2);

			// FLIP: fly the whole splash logo from where it is up to the docked mark —
			// no centre snap. The wordmark fades out in place; the dark veil dissolves.
			logo.style.transformOrigin = "center center";
			const flight = logo.animate(
				[
					{ transform: "translate(0px, 0px) scale(1)" },
					{ transform: `translate(${dx}px, ${dy}px) scale(${scale})` },
				],
				{ duration: 760, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }
			);
			word?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: "ease", fill: "forwards" });
			boot.style.transition = "background-color 0.55s ease";
			boot.style.background = "transparent";

			let done = false;
			const handOff = () => {
				if (done) return;
				done = true;
				brand.style.transition = ""; // back under CSS control
				brand.style.opacity = ""; // visible, docked
				boot.remove();
			};
			flight.addEventListener("finish", handOff, { once: true });
			window.setTimeout(handOff, 900); // safety net
		}, wait);
	}

	private async loadData(): Promise<void> {
		this.files = await this.backend.readFiles();
		this.parse();
		void this.backend.syncReminders(collectReminders(this.data));
	}

	private async reload(): Promise<void> {
		await this.loadData();
		this.render();
	}

	private parse(): void {
		this.data = {
			habits: parseHabits(this.files.habits),
			categories: parseCategories(this.files.habits),
			log: parseLog(this.files.log),
			todos: parseTodos(this.files.todo),
			badHabits: parseBadHabits(this.files.habits),
			lastEvent: parseLastEvents(this.files.log),
		};
	}

	/** effective accent, following the chosen source (falls back to the custom color) */
	private effectiveAccent(): string {
		if (this.config.accentSource === "obsidian") return this.obsAccent ?? this.config.accent;
		if (this.config.accentSource === "windows") return this.winAccent ?? this.config.accent;
		return this.config.accent;
	}

	/** fetch the accent from the chosen source (Obsidian / Windows), then re-theme */
	private async refreshAccent(): Promise<void> {
		if (this.config.accentSource === "obsidian") {
			this.obsAccent = await this.backend.obsidianAccent();
		} else if (this.config.accentSource === "windows") {
			this.winAccent = await this.backend.windowsAccent();
		}
		this.applyTheme();
	}

	private applyTheme(): void {
		const r = document.documentElement;
		r.style.setProperty("--xl-accent", this.effectiveAccent());
		r.style.setProperty("--xl-opacity", String(this.config.opacity / 100));
		document.documentElement.lang = this.config.lang;
	}

	/* ---------- scrittura (store) ---------- */

	/** Pending vault writes, coalesced per file to the latest content. */
	private writeQueue: Partial<Record<FileKey, string>> = {};
	/** True while flushWrites is draining the queue (one write in flight). */
	private writing = false;
	private syncTimer = 0;

	private async mutate(which: FileKey, content: string): Promise<void> {
		// Optimistic: apply the edit in memory and repaint NOW, so the tap registers
		// instantly. The vault write (the Obsidian "sync") is deferred to the
		// background via the write queue and reconciled when it lands.
		this.files[which] = content;
		this.parse();
		void this.backend.syncReminders(collectReminders(this.data));
		this.render();
		this.writeQueue[which] = content;
		void this.flushWrites();
	}

	/** Drain queued vault writes one file at a time, coalescing rapid taps into the
	   latest content per file. On failure, re-read from disk to reconcile the UI. */
	private async flushWrites(): Promise<void> {
		if (this.writing) return;
		this.writing = true;
		this.setSyncing(true);
		let failed = false;
		try {
			while (Object.keys(this.writeQueue).length > 0) {
				const batch = this.writeQueue;
				this.writeQueue = {};
				for (const key of Object.keys(batch) as FileKey[]) {
					await this.backend.writeFile(key, batch[key]!);
				}
			}
		} catch (e) {
			failed = true;
			console.error("vault sync failed", e);
		} finally {
			this.writing = false;
			this.setSyncing(false, failed);
			if (failed) await this.reload(); // pull disk truth back into the UI
		}
	}

	/** Thin, delayed sync pip: only reveals if a write is slow enough to notice, and
	   flashes on failure — fast local writes stay invisible. */
	private setSyncing(on: boolean, failed = false): void {
		window.clearTimeout(this.syncTimer);
		const body = document.body;
		if (on) {
			this.syncTimer = window.setTimeout(() => body.classList.add("xl-syncing"), 350);
		} else {
			body.classList.remove("xl-syncing");
			if (failed) {
				body.classList.add("xl-sync-failed");
				this.syncTimer = window.setTimeout(() => body.classList.remove("xl-sync-failed"), 2600);
			}
		}
	}

	/** The vault changed on disk. Our own writes echo back here too, so only act on a
	   REAL external edit (content differs from our in-memory copy), and never while
	   our own writes are still in flight — then memory is ahead of disk and reading
	   it back would revert the optimistic update. */
	private async onExternalChange(): Promise<void> {
		if (this.writing || Object.keys(this.writeQueue).length > 0) return;
		const fresh = await this.backend.readFiles();
		const keys: FileKey[] = ["habits", "log", "todo"];
		if (!keys.some((k) => fresh[k] !== this.files[k])) return; // our own echo
		this.files = fresh;
		this.parse();
		void this.backend.syncReminders(collectReminders(this.data));
		this.render();
	}

	private store: Store = {
		toggleHabit: (id, date) => void this.mutate("log", toggleLog(this.files.log, date, id)),
		incrementHabit: (id, date) => void this.mutate("log", appendLine(this.files.log, logLine(date, id))),
		decrementHabit: (id, date) => {
			const lines = this.files.log.split(/\r?\n/);
			const idx = lines.findIndex((l) => l.trim() === logLine(date, id));
			if (idx >= 0) {
				lines.splice(idx, 1);
				void this.mutate("log", lines.join("\n"));
			}
		},
		toggleTodo: (todo) =>
			void this.mutate("todo", replaceLine(this.files.todo, todo.raw, (l) => toggleTodoLine(l, todayISO()))),
		deleteTodo: (todo) => void this.mutate("todo", replaceLine(this.files.todo, todo.raw, () => null)),
		updateTodo: (todo, fields) =>
			void this.mutate("todo", replaceLine(this.files.todo, todo.raw, () => updateTodoLine(todo, fields))),
		addTodo: (text, prio, due, time) =>
			void this.mutate("todo", appendLine(this.files.todo, serializeTodo(text, prio, due, time))),
		addTodoSorted: (text, prio, due, time, sort) => {
			const line = serializeTodo(text, prio, due, time);
			const open = this.data.todos.filter((t) => !t.done && !t.source);
			const maxLine = open.reduce((m, t) => Math.max(m, t.lineNo), 0);
			const fake = { lineNo: maxLine + 1, priority: prio, due } as unknown as Todo;
			const cmp = sortComparator(sort);
			const target = [...open].sort((a, b) => a.lineNo - b.lineNo).find((t) => cmp(fake, t) < 0);
			void this.mutate("todo", insertTodoLine(this.files.todo, line, target ? target.lineNo : null));
		},
		reorderTodos: (orderedLineNos) => {
			const open = this.data.todos.filter((t) => !t.done && !t.source);
			const movable = open.map((t) => t.lineNo).sort((a, b) => a - b);
			void this.mutate("todo", reorderTodoFile(this.files.todo, movable, orderedLineNos));
		},
		addHabit: (name, icon) => {
			const existing = parseHabits(this.files.habits);
			const base = slugifyHabitId(name);
			let id = base;
			let n = 2;
			while (existing.some((h) => h.id === id)) id = `${base}-${n++}`;
			void this.mutate("habits", addHabitToFrontmatter(this.files.habits, { id, name, icon }));
		},
		deleteHabit: (id) => void this.mutate("habits", removeHabitFromFrontmatter(this.files.habits, id)),
		setHabitFields: (id, fields) => void this.mutate("habits", setHabitFieldsInFrontmatter(this.files.habits, id, fields)),
		setHabitReminders: (id, times) =>
			void this.mutate(
				"habits",
				setHabitFieldsInFrontmatter(this.files.habits, id, { reminders: times.length ? serializeTimeList(times) : "" })
			),
		addBadHabit: (name, icon) => {
			const existing = parseBadHabits(this.files.habits);
			const base = slugifyHabitId(name);
			let id = base;
			let n = 2;
			while (existing.some((h) => h.id === id)) id = `${base}-${n++}`;
			void this.mutate("habits", addHabitToFrontmatter(this.files.habits, { id, name, icon }, "badhabits"));
		},
		deleteBadHabit: (id) => void this.mutate("habits", removeHabitFromFrontmatter(this.files.habits, id, "badhabits")),
		setBadHabitFields: (id, fields) =>
			void this.mutate("habits", setHabitFieldsInFrontmatter(this.files.habits, id, fields, "badhabits")),
		bumpBad: (id, delta) => {
			const today = this.habitToday();
			const next =
				delta > 0
					? appendEvent(this.files.log, today, id, nowHHMM())
					: removeLastEvent(this.files.log, today, id);
			if (next === this.files.log) return;
			// a dull descending buzz when you slip (+1), a bright little chime when you
			// take one back (−1) — mirror on Android's native widget sfx too
			if (delta > 0) playBad();
			else playBadUndo();
			this.flash = { id, kind: delta > 0 ? "add" : "remove" };
			void this.mutate("log", next);
		},
		toggleBadStrip: () => void this.toggleBadStrip(),
		setCategoryName: (icon, name) => void this.mutate("habits", setCategoryNameInFrontmatter(this.files.habits, icon, name)),
		setCategoryIcon: (oldIcon, newIcon) => void this.mutate("habits", setCategoryIconInFrontmatter(this.files.habits, oldIcon, newIcon)),
		reorderHabits: (orderedIds) => void this.mutate("habits", reorderHabitsInFrontmatter(this.files.habits, orderedIds)),
	};

	/** logical "today" for habits, honouring the custom end-of-day time */
	private habitToday(): string {
		return logicalToday(dayEndMinutes(this.config.dayEnd));
	}

	private ctx(): RenderCtx {
		return {
			data: this.data,
			today: todayISO(),
			habitToday: this.habitToday(),
			lang: this.config.lang,
			dateFormat: this.config.dateFormat,
			sort: this.config.todoSort,
			draggable: this.config.todoDraggable,
			overdueTop: this.config.overdueTop,
			badStripShown: this.config.badStrip.show,
			setTodoSort: (s) => this.setTodoSort(s),
			setTodoDraggable: (on) => this.setTodoDraggable(on),
			setOverdueTop: (on) => this.setOverdueTop(on),
			store: this.store,
			expanded: this.expanded,
			settingsOpen: this.settingsOpen,
			collapsedGroups: this.collapsedGroups,
			heatmapWeeks: 52,
			rerender: () => this.render(),
			editTodo: (todo) => {
				this.editing = todo;
				this.render();
			},
			pickIcon: (current, onChoose) => {
				this.iconPicker = { current, onChoose };
				this.render();
			},
			openNote: (source) => void this.backend.openNote(source),
			attachMedia: (name, bytes) => this.backend.attachMedia(name, bytes),
			mediaSrc: (rel) => this.backend.mediaSrc(rel),
		};
	}

	private tab(): TabLayout {
		return this.config.tabs[this.activeTab] ?? this.config.tabs[0];
	}

	private saveConfig(): void {
		void this.backend.setConfig(this.config);
	}

	private setTodoSort(s: TodoSort): void {
		this.config.todoSort = s;
		this.saveConfig();
		if (this.config.todoDraggable && s !== "date") this.seedTodoOrder(s);
		else this.render();
	}

	private setOverdueTop(on: boolean): void {
		this.config.overdueTop = on;
		this.saveConfig();
		this.render();
	}

	private setDayEnd(value: string): void {
		this.config.dayEnd = /^\d{1,2}:\d{2}$/.test(value) ? value : "00:00";
		this.saveConfig();
		this.render();
	}

	/** Show/hide the bad-habits dock anchored under the Overview (persisted). */
	private toggleBadStrip(): void {
		this.config.badStrip.show = !this.config.badStrip.show;
		this.saveConfig();
		this.render();
	}

	/* ---------------- Overview: resizable tiles + anchored bad-habits dock ------ */

	/** The desktop Overview body: the tab's tiles laid out in a row with draggable
	    splitters (resize Tasks ↔ Habits), and — when enabled — the bad-habits panel
	    docked at the bottom-right, itself resizable (height + width). */
	private overviewBody(tiles: Tile[]): HTMLElement {
		const wrap = el("div", { cls: "xl-ov" });
		const top = el("div", { cls: "xl-ov-top" });
		tiles.forEach((tile, i) => {
			const pane = el("div", { cls: "xl-ov-pane" });
			pane.style.flexGrow = String(tile.fw ?? tile.w ?? 1);
			pane.style.flexBasis = "0";
			const body = el("div", { cls: "xl-tile-body" });
			renderTileBody(body, tile.type, tile.habitId, this.ctx());
			pane.appendChild(body);
			top.appendChild(pane);
			if (i < tiles.length - 1) top.appendChild(this.ovSplitH(tiles, i));
		});
		wrap.appendChild(top);

		if (this.config.badStrip.show) {
			// the dock sizes to the chips (content height) and sits right under the cards
			// — no fixed-height strip, so no wasted space below the bad-habits.
			const dock = el("div", { cls: "xl-ov-dock" });
			const spacer = el("div", { cls: "xl-ov-dock-spacer" });
			spacer.style.flexGrow = String(Math.max(0, 1 - this.config.badStrip.width));
			spacer.style.flexBasis = "0";
			const split = this.ovDockSplitW();
			const panel = el("div", { cls: "xl-ov-dock-panel", attr: { "data-side": this.config.badStrip.side } });
			panel.style.flexGrow = String(this.config.badStrip.width);
			panel.style.flexBasis = "0";
			// grip: drag it to re-anchor the dock to the left or right side
			const grip = el("div", { cls: "xl-ov-dock-grip", attr: { title: this.config.lang === "it" ? "Trascina per ancorare a sinistra/destra" : "Drag to anchor left/right" } });
			this.attachDockDrag(grip, dock);
			panel.append(grip, this.badPanel());
			if (this.config.badStrip.side === "left") dock.append(panel, split, spacer);
			else dock.append(spacer, split, panel);
			wrap.appendChild(dock);
		}
		this.attachSwipe(wrap);
		return wrap;
	}

	/** The interactive bad-habits panel, reused by the Overview dock and the mobile
	    Bad-habits tab: each habit is a cell with its icon, name, "time since last",
	    today's count / target, left-click (tap) = +1, right-click (long-press) = −1,
	    a red/green flash on the icon, and a red state once the target is reached. */
	private badPanel(showHead = false): HTMLElement {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const android = this.backend.platform === "android";
		this.badTimers.clear();
		const wrap = el("div", { cls: "xl-badpanel" });

		// Desktop: no header/gear — the "Bad habits" button in the top bar opens the
		// editor. The header (with its gear) is kept only for the mobile full view,
		// which has no top-bar editor entry.
		if (showHead) {
			const head = el("div", { cls: "xl-badpanel-head" }, [
				el("span", { cls: "xl-badpanel-title", text: "Bad habits" }),
			]);
			const gear = el("button", { cls: "xl-badpanel-gear", text: "⚙", attr: { title: T("Gestisci", "Manage") } });
			gear.onclick = () => {
				this.badManager = true;
				this.render();
			};
			head.appendChild(gear);
			wrap.appendChild(head);
		}

		const bad = this.data.badHabits;
		if (!bad.length) {
			wrap.appendChild(el("div", { cls: "xl-badpanel-empty", text: T("Nessun vizio — aggiungili dal tasto Bad habits in alto", "No bad habits — add them from the Bad habits button above") }));
			this.flash = null;
			return wrap;
		}

		const today = this.habitToday();
		const grid = el("div", { cls: "xl-badpanel-grid" });
		for (const h of bad) {
			const count = countToday(this.data.log, h.id, today);
			const over = h.limit > 0 && count >= h.limit;
			const flashCls = this.flash && this.flash.id === h.id ? (this.flash.kind === "add" ? " is-flash-add" : " is-flash-remove") : "";
			const glyph = h.icon ? iconHtml(h.icon, 20) : null;
			const icon = glyph
				? el("span", { cls: `xl-bad-ico${over ? " is-over" : ""}${flashCls}`, html: glyph })
				: el("span", { cls: `xl-bad-ico${over ? " is-over" : ""}${flashCls}`, text: h.emoji || h.name.slice(0, 1) });
			const timer = el("span", { cls: "xl-bad-timer", text: sinceLabel(lastEventTs(this.data.lastEvent, h.id)) });
			this.badTimers.set(h.id, timer);
			const countEl = el("span", { cls: "xl-bad-count", text: h.limit > 0 ? `${count} / ${h.limit}` : String(count) });
			// micro-chip: icon · (name + "time since last") · count. The meta column is
			// dropped whole on small sizes (never truncated) via container queries.
			const meta = el("div", { cls: "xl-bad-meta" }, [
				el("span", { cls: "xl-bad-name", text: h.name }),
				timer,
			]);
			const cell = el("div", { cls: `xl-bad-cell${over ? " is-over" : ""}` }, [
				icon,
				meta,
				countEl,
			]);
			if (android) {
				let lp = 0;
				let longFired = false;
				cell.addEventListener("pointerdown", () => {
					longFired = false;
					lp = window.setTimeout(() => {
						longFired = true;
						this.store.bumpBad(h.id, -1);
					}, 450);
				});
				const cancel = () => window.clearTimeout(lp);
				cell.addEventListener("pointerup", () => {
					window.clearTimeout(lp);
					if (!longFired) this.store.bumpBad(h.id, 1);
				});
				cell.addEventListener("pointercancel", cancel);
				cell.addEventListener("pointerleave", cancel);
			} else {
				cell.onclick = () => this.store.bumpBad(h.id, 1);
				cell.oncontextmenu = (e) => {
					e.preventDefault();
					this.store.bumpBad(h.id, -1);
				};
			}
			grid.appendChild(cell);
		}
		wrap.appendChild(grid);
		this.flash = null;
		return wrap;
	}

	/** refresh just the "time since last" labels — no DOM rebuild, cheap at 1 Hz */
	private tickBadTimers(): void {
		for (const [id, span] of this.badTimers) {
			span.textContent = sinceLabel(lastEventTs(this.data.lastEvent, id));
		}
	}

	/** vertical splitter between two Overview panes: drag to shift their widths */
	private ovSplitH(tiles: Tile[], i: number): HTMLElement {
		const sp = el("div", { cls: "xl-ov-split xl-ov-split-v" });
		sp.addEventListener("pointerdown", (e) => {
			e.preventDefault();
			const row = sp.parentElement!;
			const rowW = row.clientWidth || 1;
			const a0 = tiles[i].fw ?? tiles[i].w ?? 1;
			const b0 = tiles[i + 1].fw ?? tiles[i + 1].w ?? 1;
			const total = a0 + b0;
			const startX = e.clientX;
			const paneA = sp.previousElementSibling as HTMLElement;
			const paneB = sp.nextElementSibling as HTMLElement;
			const move = (ev: PointerEvent) => {
				const frac = Math.max(0.15, Math.min(0.85, a0 / total + (ev.clientX - startX) / rowW));
				const a = frac * total;
				tiles[i].fw = a;
				tiles[i + 1].fw = total - a;
				paneA.style.flexGrow = String(a);
				paneB.style.flexGrow = String(total - a);
			};
			const up = () => {
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", up);
				this.saveConfig();
			};
			window.addEventListener("pointermove", move);
			window.addEventListener("pointerup", up);
		});
		return sp;
	}

	/** vertical splitter inside the dock: drag to set the bad-panel width (from the right) */
	private ovDockSplitW(): HTMLElement {
		const sp = el("div", { cls: "xl-ov-split xl-ov-split-v" });
		sp.addEventListener("pointerdown", (e) => {
			e.preventDefault();
			const dock = sp.parentElement!;
			const rowW = dock.clientWidth || 1;
			const startX = e.clientX;
			const w0 = this.config.badStrip.width;
			const spacer = dock.querySelector(".xl-ov-dock-spacer") as HTMLElement;
			const panel = dock.querySelector(".xl-ov-dock-panel") as HTMLElement;
			// anchored right: dragging left grows the panel; anchored left: the reverse
			const sign = this.config.badStrip.side === "left" ? 1 : -1;
			const move = (ev: PointerEvent) => {
				const w = Math.max(0.2, Math.min(1, w0 + sign * (ev.clientX - startX) / rowW));
				this.config.badStrip.width = w;
				spacer.style.flexGrow = String(Math.max(0, 1 - w));
				panel.style.flexGrow = String(w);
			};
			const up = () => {
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", up);
				this.saveConfig();
			};
			window.addEventListener("pointermove", move);
			window.addEventListener("pointerup", up);
		});
		return sp;
	}


	/** Drag the dock's grip across the Overview midpoint to re-anchor the bad-habits
	    dock to the left or right side. */
	private attachDockDrag(handle: HTMLElement, dock: HTMLElement): void {
		handle.addEventListener("pointerdown", (e) => {
			e.preventDefault();
			e.stopPropagation();
			const sideAt = (clientX: number): "left" | "right" => {
				const r = dock.getBoundingClientRect();
				return clientX < r.left + r.width / 2 ? "left" : "right";
			};
			const move = (ev: PointerEvent) => {
				dock.dataset.drop = sideAt(ev.clientX);
			};
			const up = (ev: PointerEvent) => {
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", up);
				delete dock.dataset.drop;
				const side = sideAt(ev.clientX);
				if (this.config.badStrip.side !== side) {
					this.config.badStrip.side = side;
					this.saveConfig();
					this.render();
				}
			};
			window.addEventListener("pointermove", move);
			window.addEventListener("pointerup", up);
		});
	}

	/* ---------------- bad-habits add/edit manager ---------------- */

	/** Shared add/edit list for bad habits (icon · name · daily limit · delete, plus
	   an add row). Used both in Settings and in the centered manager popup. */
	private badHabitManageBody(): HTMLElement {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const wrap = el("div", { cls: "xl-bh-managebody" });

		const bhList = el("div", { cls: "xl-bh-manage" });
		for (const h of this.data.badHabits) {
			const item = el("div", { cls: "xl-bh-item" });
			const ico = el("button", {
				cls: "xl-bh-ico",
				html: h.icon ? iconHtml(h.icon, 16) ?? "" : "",
				attr: { title: T("Cambia icona", "Change icon") },
			});
			if (!h.icon) ico.textContent = "◆";
			ico.onclick = () => {
				this.iconPicker = { current: h.icon ?? "", onChoose: (icon) => this.store.setBadHabitFields(h.id, { icon }) };
				this.render();
			};
			const nm = el("input", { cls: "xl-bh-name", attr: { type: "text", value: h.name } }) as HTMLInputElement;
			nm.onchange = () => {
				const v = nm.value.trim();
				if (v && v !== h.name) this.store.setBadHabitFields(h.id, { name: v });
			};
			const lim = el("input", {
				cls: "xl-bh-limit",
				attr: { type: "number", min: "0", value: String(h.limit || 0), title: T("Limite/giorno (0 = nessuno)", "Per-day limit (0 = none)") },
			}) as HTMLInputElement;
			lim.onchange = () => {
				const n = Math.max(0, parseInt(lim.value || "0", 10) || 0);
				this.store.setBadHabitFields(h.id, { limit: n === 0 ? "" : n });
			};
			const del = el("button", { cls: "xl-bh-del", text: "×", attr: { title: T("Elimina", "Delete") } });
			del.onclick = () => {
				if (confirm(T(`Eliminare "${h.name}"?`, `Delete "${h.name}"?`))) this.store.deleteBadHabit(h.id);
			};
			item.append(ico, nm, lim, del);
			bhList.appendChild(item);
		}
		wrap.appendChild(bhList);

		const bhAdd = el("div", { cls: "xl-bh-add" });
		const bhAddName = el("input", {
			cls: "xl-bh-name",
			attr: { type: "text", placeholder: T("Nuovo vizio…", "New bad habit…") },
		}) as HTMLInputElement;
		const bhAddBtn = el("button", { cls: "xl-set-btn", text: T("Aggiungi", "Add") });
		const doAddBad = () => {
			const v = bhAddName.value.trim();
			if (!v) return;
			this.store.addBadHabit(v);
			bhAddName.value = "";
		};
		bhAddBtn.onclick = doAddBad;
		bhAddName.onkeydown = (e) => {
			if (e.key === "Enter") doAddBad();
		};
		bhAdd.append(bhAddName, bhAddBtn);
		wrap.appendChild(bhAdd);
		return wrap;
	}

	/** Centered add/edit popup over the main widget (opened from the strip's gear,
	   or from the stats view's gear). */
	private badManagerOverlay(): HTMLElement {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const close = () => {
			this.badManager = false;
			this.render();
		};
		const overlay = el("div", { cls: "xl-overlay" });
		overlay.onclick = (e) => {
			if (e.target === overlay) close();
		};
		const panel = el("div", { cls: "xl-badmanage-modal" });
		panel.appendChild(el("div", { cls: "xl-badmanage-title", text: T("Bad habits", "Bad habits") }));
		panel.appendChild(this.badHabitManageBody());
		const closeBtn = el("button", { cls: "xl-set-close", text: T("Chiudi", "Close") });
		closeBtn.onclick = close;
		panel.appendChild(closeBtn);
		overlay.appendChild(panel);
		return overlay;
	}

	private setTodoDraggable(on: boolean): void {
		this.config.todoDraggable = on;
		// a manual order needs a flat list; enabling it from the date view switches
		// to "added (oldest)" = current file order as the starting point
		if (on && this.config.todoSort === "date") this.config.todoSort = "added-asc";
		this.saveConfig();
		if (on && this.config.todoSort !== "date") this.seedTodoOrder(this.config.todoSort);
		else this.render();
	}

	/** Write the current sort order into Todo.md, so draggable starts from it. */
	private seedTodoOrder(sort: TodoSort): void {
		const open = this.data.todos.filter((t) => !t.done && !t.source);
		if (!open.length) {
			this.render();
			return;
		}
		const movable = open.map((t) => t.lineNo).sort((a, b) => a - b);
		const ordered = [...open].sort(sortComparator(sort)).map((t) => t.lineNo);
		void this.mutate("todo", reorderTodoFile(this.files.todo, movable, ordered));
	}

	/* ---------- render ---------- */

	private render(): void {
		// remember where every scroll container is scrolled, so a re-render (e.g.
		// after ticking a habit/task) doesn't jump the view back to the top
		const scroll = this.snapshotScroll();
		// tear down any tile timers (header clock)
		this.root.querySelectorAll(".xl-tile-body").forEach((n) => n.dispatchEvent(new Event("xl-dispose")));
		clear(this.root);
		this.ensureBrand();
		this.brand?.classList.toggle("is-docked", this.docked);
		// "logo alone" phase: empty container, just the logo in the center
		if (this.logoOnly) return;
		this.root.classList.toggle("xl-intro", this.intro);
		if (!this.config.folder) {
			this.root.appendChild(this.onboarding());
			if (this.importing) this.root.appendChild(this.importOverlay(this.importing));
			// first run: size the window snugly to the measured content — no scroll,
			// no dead space — then keep it (the guard runs this once)
			if (!this.onboardSized) {
				this.onboardSized = true;
				requestAnimationFrame(() => {
					const card = this.root.querySelector(".xl-onboard-card") as HTMLElement | null;
					const bar = this.root.querySelector(".xl-onboard-bar") as HTMLElement | null;
					if (!card) return;
					const w = Math.round(card.offsetWidth + 40);
					const h = Math.round(card.offsetHeight + (bar?.offsetHeight ?? 0) + 24);
					void this.backend.setOnboarding(true, w, h);
				});
			}
			return;
		}
		// left onboarding (vault linked): restore the normal resizable widget size
		if (this.onboardSized) {
			this.onboardSized = false;
			void this.backend.setOnboarding(false);
		}
		this.root.appendChild(this.topBar());
		if (this.badView) {
			// mobile Bad-habits tab: the full-screen interactive panel (keep its header,
			// it's the only place to reach the editor on mobile)
			const bv = this.badPanel(true);
			bv.classList.add("xl-badpanel-full");
			this.attachSwipe(bv);
			this.root.appendChild(bv);
		} else {
			if (this.edit) this.root.appendChild(this.addTileBar());
			const t = this.tab();
			// a multi-tile tab (the Overview) uses the resizable split + bad-habits dock;
			// single-tile tabs (and edit mode) keep the plain grid
			if (!this.edit && t.tiles.length >= 2) {
				this.root.appendChild(this.overviewBody(t.tiles));
			} else {
				this.root.appendChild(this.grid());
			}
		}
		if (this.badManager) this.root.appendChild(this.badManagerOverlay());
		if (this.showSettings) this.root.appendChild(this.settingsOverlay());
		if (this.editing) this.root.appendChild(this.taskModal(this.editing));
		if (this.iconPicker) this.root.appendChild(this.iconPickerOverlay());
		if (this.importing) this.root.appendChild(this.importOverlay(this.importing));
		this.restoreScroll(scroll);
	}

	/** Snapshot the scrollTop of every scrolled element, keyed by its structural
	   path from the root. The DOM is rebuilt identically on a tick, so the paths
	   line up and the scroll position survives the re-render. */
	private snapshotScroll(): Array<[string, number]> {
		const out: Array<[string, number]> = [];
		const walk = (node: Element, path: string) => {
			for (let i = 0; i < node.children.length; i++) {
				const child = node.children[i] as HTMLElement;
				const p = `${path}/${i}`;
				if (child.scrollTop > 0) out.push([p, child.scrollTop]);
				walk(child, p);
			}
		};
		walk(this.root, "");
		return out;
	}

	private restoreScroll(snap: Array<[string, number]>): void {
		for (const [path, top] of snap) {
			let node: Element | undefined = this.root;
			for (const seg of path.split("/").filter(Boolean)) {
				node = node?.children[Number(seg)] as Element | undefined;
				if (!node) break;
			}
			if (node) (node as HTMLElement).scrollTop = top;
		}
	}

	/* ---------- lucide icon picker (like Obsidian) ---------- */

	private iconPickerOverlay(): HTMLElement {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const pk = this.iconPicker!;
		const close = () => {
			this.iconPicker = null;
			this.render();
		};
		const overlay = el("div", { cls: "xl-overlay" });
		overlay.onclick = (e) => {
			if (e.target === overlay) close();
		};
		const panel = el("div", { cls: "xl-icon-modal" });
		const top = el("div", { cls: "xl-icon-top" });
		const search = el("input", { cls: "xl-icon-search", attr: { type: "text", placeholder: T("Cerca un'icona…", "Search an icon…") } }) as HTMLInputElement;
		const none = el("button", { cls: "xl-icon-none", text: T("Nessuna", "None") });
		none.onclick = () => {
			pk.onChoose("");
			close();
		};
		top.append(search, none);
		panel.appendChild(top);

		const grid = el("div", { cls: "xl-icon-grid" });
		const draw = (filter: string) => {
			clear(grid);
			const f = filter.trim().toLowerCase();
			for (const ic of NF_ICONS) {
				if (f && !ic.name.includes(f) && !ic.aliases.some((a) => a.includes(f))) continue;
				const b = el("button", {
					cls: "xl-icon-tile xl-nf-tile",
					attr: { title: ic.name },
					text: ic.glyph,
				});
				b.onclick = () => {
					pk.onChoose("nf-" + ic.name);
					close();
				};
				grid.appendChild(b);
			}
		};
		draw("");
		search.oninput = () => draw(search.value);
		panel.appendChild(grid);
		overlay.appendChild(panel);
		requestAnimationFrame(() => search.focus());
		return overlay;
	}

	/* ---------- import from TickTick / Todoist (dedicated screen) ---------- */

	private importSteps(service: ImportService): string[] {
		const it = this.config.lang === "it";
		if (service === "ticktick") {
			return it
				? [
						"Apri TickTick sul web o desktop e vai su Impostazioni → Backup.",
						"Premi «Backup» e scarica il file .csv.",
						"Torna qui e scegli quel file .csv qui sotto.",
					]
				: [
						"Open TickTick (web or desktop) and go to Settings → Backup.",
						"Click “Backup” and download the .csv file.",
						"Come back here and pick that .csv file below.",
					];
		}
		return it
			? [
					"Apri Todoist sul web e seleziona un progetto.",
					"Menu del progetto (⋯) → «Esporta come CSV» e scarica il file.",
					"Torna qui e scegli quel file .csv qui sotto (ripeti per ogni progetto).",
				]
			: [
					"Open Todoist on the web and select a project.",
					"Project menu (⋯) → “Export as CSV” and download the file.",
					"Come back here and pick that .csv file below (repeat per project).",
				];
	}

	private importOverlay(service: ImportService): HTMLElement {
		const T = (i: string, e: string) => (this.config.lang === "it" ? i : e);
		const info = IMPORT_INFO[service];
		const close = () => {
			this.importing = null;
			this.render();
		};
		const overlay = el("div", { cls: "xl-overlay" });
		overlay.onclick = (e) => {
			if (e.target === overlay) close();
		};
		const panel = el("div", { cls: "xl-import-modal" });
		panel.appendChild(el("div", { cls: "xl-import-title", text: T(`Importa da ${info.label}`, `Import from ${info.label}`) }));

		// step-by-step instructions
		const steps = el("ol", { cls: "xl-import-steps" });
		for (const s of this.importSteps(service)) steps.appendChild(el("li", { text: s }));
		panel.appendChild(steps);

		// link to the export page — a button, so it opens in the real browser
		// (a plain <a target=_blank> does nothing inside the Tauri webview)
		const link = el("button", {
			cls: "xl-import-link",
			text: T(`Apri ${info.label} →`, `Open ${info.label} →`),
		});
		link.onclick = () => void this.backend.openUrl(info.url);
		panel.appendChild(link);

		// file picker
		const file = el("input", { cls: "xl-import-file", attr: { type: "file", accept: ".csv,text/csv" } }) as HTMLInputElement;
		panel.appendChild(file);
		const status = el("div", { cls: "xl-import-status" });
		panel.appendChild(status);

		// overwrite / append choice — only relevant once a linked vault turns out to
		// already hold content; built now, shown/hidden by refreshModes()
		let mode: "append" | "overwrite" = "append";
		const warn = el("div", {
			cls: "xl-import-warn",
			text: T(
				"Ci sono già contenuti xyz.log nel vault.",
				"There's already xyz.log content in your vault."
			),
		});
		const modeRow = el("div", { cls: "xl-import-modes" });
		const mk = (val: "append" | "overwrite", label: string) => {
			const b = el("button", { cls: `xl-import-mode ${val === mode ? "is-on" : ""}`, text: label });
			b.onclick = () => {
				mode = val;
				modeRow.querySelectorAll(".xl-import-mode").forEach((n) => n.classList.remove("is-on"));
				b.classList.add("is-on");
			};
			return b;
		};
		modeRow.append(
			mk("append", T("Aggiungi", "Append")),
			mk("overwrite", T("Sovrascrivi le attività", "Overwrite tasks"))
		);
		panel.append(warn, modeRow);

		const hasExisting = () => this.data.todos.length > 0 || this.data.habits.length > 0;
		const refreshModes = () => {
			const show = hasExisting();
			warn.style.display = show ? "" : "none";
			modeRow.style.display = show ? "" : "none";
		};
		refreshModes();

		// actions
		let parsed: ReturnType<typeof parseImport> = [];
		const actions = el("div", { cls: "xl-import-actions" });
		const importBtn = el("button", { cls: "xl-set-btn", text: T("Importa", "Import"), attr: { disabled: "true" } }) as HTMLButtonElement;
		const cancel = el("button", { cls: "xl-import-cancel", text: T("Annulla", "Cancel") });
		cancel.onclick = close;
		actions.append(importBtn, cancel);
		panel.appendChild(actions);

		file.addEventListener("change", async () => {
			const f = file.files?.[0];
			if (!f) return;
			const text = await f.text();
			parsed = parseImport(service, text);
			if (parsed.length === 0) {
				status.textContent = T(
					`Nessuna attività trovata. Assicurati che sia un CSV di ${info.label}.`,
					`No tasks found. Make sure it's a ${info.label} CSV.`
				);
				importBtn.disabled = true;
			} else {
				const lists = new Set(parsed.map((t) => t.list)).size;
				status.textContent = T(
					`Trovate ${parsed.length} attività in ${lists} liste.`,
					`Found ${parsed.length} tasks across ${lists} lists.`
				);
				importBtn.disabled = false;
			}
		});

		importBtn.onclick = async () => {
			if (!parsed.length) return;
			importBtn.disabled = true;
			// first import from onboarding: link the vault (find or create xyz.log),
			// load what's there, and if it already holds content, stop here so the
			// user can choose append/overwrite before anything is written.
			if (!this.config.folder) {
				const vault = await this.backend.pickFolder();
				if (!vault) {
					importBtn.disabled = false;
					return;
				}
				const found = await this.backend.locateDataFolder(vault);
				const path = found ?? (await this.backend.createDataFolderInVault(vault));
				this.config.folder = path;
				this.saveConfig();
				await this.refreshAccent();
				await this.loadData();
				refreshModes();
				if (hasExisting()) {
					status.textContent = T(
						"Vault collegato. Scegli come importare, poi premi di nuovo Importa.",
						"Vault linked. Choose how to import, then press Import again."
					);
					importBtn.disabled = false;
					return;
				}
			}
			await this.runImport(parsed, mode);
		};

		overlay.appendChild(panel);
		return overlay;
	}

	private async runImport(tasks: ReturnType<typeof parseImport>, mode: "append" | "overwrite"): Promise<void> {
		if (!tasks.length) return;
		// defensive: the overlay normally resolves the vault first, but if we got
		// here without one, find or create the xyz.log folder now
		if (!this.config.folder) {
			const vault = await this.backend.pickFolder();
			if (!vault) return;
			const found = await this.backend.locateDataFolder(vault);
			const path = found ?? (await this.backend.createDataFolderInVault(vault));
			await this.setFolder(path);
		}
		const markdown = tasksToMarkdown(tasks);
		const existing = this.files.todo ?? "";
		const next =
			mode === "overwrite" ? `${markdown}\n` : `${existing.replace(/\s*$/, "")}\n\n${markdown}\n`;
		await this.mutate("todo", next);
		this.importing = null;
		this.render();
	}

	/* ---------- task edit popup (glass) ---------- */

	private taskModal(todo: Todo): HTMLElement {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const close = () => {
			this.editing = null;
			this.render();
		};
		const overlay = el("div", { cls: "xl-overlay" });
		overlay.onclick = (e) => {
			if (e.target === overlay) close();
		};
		const panel = el("div", { cls: "xl-task-modal" });
		panel.appendChild(el("div", { cls: "xl-tm-title", text: T("Modifica attività", "Edit task") }));

		// split media embeds out of the text: edit the clean text here, manage the
		// attachments in the gallery below (recombined on save)
		const { clean, paths } = extractMedia(todo.text);
		let media = [...paths];

		const textInput = el("input", { cls: "xl-tm-text", attr: { type: "text", value: clean } }) as HTMLInputElement;
		panel.appendChild(textInput);

		const row = el("div", { cls: "xl-tm-row" });
		const dateInput = dateField(todo.due ?? null, this.config.dateFormat, this.config.lang, "xl-tm-datefield");
		const timeInput = timeButton(todo.time ?? "", this.config.lang);
		// custom priority dropdown — a native <select> can't render the Nerd Font
		// priority glyphs in its <option>s (they fall back to the OS font and show as
		// tofu), so build a styled button + context-menu popup with the coloured glyphs.
		let selPrio: Priority = todo.priority;
		const prioIt = this.config.lang === "it";
		const prio = el("button", { cls: "xl-tm-prio", attr: { type: "button" } });
		const paintPrio = () => {
			clear(prio);
			const c = PRIO_PICK.find((p) => p.value === selPrio) ?? PRIO_PICK.find((p) => p.value === Priority.None)!;
			const g = el("span", { cls: "xl-nf-icon", text: c.glyph });
			g.style.color = c.color;
			prio.append(
				g,
				el("span", { cls: "xl-tm-prio-label", text: prioIt ? c.it : c.en }),
				el("span", { cls: "xl-tm-prio-caret", text: "▾" })
			);
		};
		paintPrio();
		prio.onclick = (e) => {
			e.stopPropagation();
			const r = prio.getBoundingClientRect();
			openContextMenu(
				r.left,
				r.bottom + 4,
				PRIO_PICK.map((c) => ({
					label: prioIt ? c.it : c.en,
					icon: c.glyph,
					iconColor: c.color,
					onClick: () => {
						selPrio = c.value;
						paintPrio();
					},
				}))
			);
		};
		row.append(dateInput.root, timeInput.root, prio);
		panel.appendChild(row);

		// --- media gallery (full-size thumbnails, click to zoom, × to remove) ---
		const fileInput = el("input", { cls: "xl-file-hidden", attr: { type: "file", multiple: "" } }) as HTMLInputElement;
		const gallery = el("div", { cls: "xl-tm-media" });
		const renderGallery = () => {
			clear(gallery);
			for (const p of media) {
				const cell = el("div", { cls: "xl-tm-mcell", attr: { title: p } });
				if (isImagePath(p)) {
					const img = el("img", { cls: "xl-tm-mthumb", attr: { alt: "", loading: "lazy" } }) as HTMLImageElement;
					void this.backend.mediaSrc(p).then((src) => { if (src) img.src = src; });
					img.onclick = () => void this.backend.mediaSrc(p).then((src) => { if (src) this.openLightbox(src, p); });
					cell.appendChild(img);
				} else {
					cell.appendChild(el("span", { cls: "xl-tm-mfile", text: "" }));
					cell.appendChild(el("span", { cls: "xl-tm-mname", text: p.split("/").pop() ?? p }));
				}
				const rm = el("button", { cls: "xl-tm-mrm", text: "×", attr: { type: "button", title: T("Rimuovi", "Remove") } });
				rm.onclick = () => {
					media = media.filter((m) => m !== p);
					renderGallery();
				};
				cell.appendChild(rm);
				gallery.appendChild(cell);
			}
			const add = el("button", { cls: "xl-tm-madd", text: "", attr: { type: "button", title: T("Allega media…", "Attach media…") } });
			add.onclick = () => fileInput.click();
			gallery.appendChild(add);
		};
		fileInput.onchange = async () => {
			for (const f of Array.from(fileInput.files ?? [])) {
				const bytes = Array.from(new Uint8Array(await f.arrayBuffer()));
				const rel = await this.backend.attachMedia(f.name, bytes);
				if (rel) media.push(rel);
			}
			fileInput.value = "";
			renderGallery();
		};
		renderGallery();
		panel.append(gallery, fileInput);

		const actions = el("div", { cls: "xl-tm-actions" });
		const cancel = el("button", { cls: "xl-tm-cancel", text: T("Annulla", "Cancel") });
		cancel.onclick = close;
		const save = el("button", { cls: "xl-tm-save", text: T("Salva", "Save") });
		const commit = () => {
			const base = textInput.value.trim();
			const text = [base, ...media.map(mediaEmbed)].filter(Boolean).join(" ").trim() || todo.text;
			this.store.updateTodo(todo, {
				text,
				priority: selPrio,
				due: dateInput.getIso(),
				time: timeInput.getValue() || null,
			});
			this.editing = null;
			this.render();
		};
		save.onclick = commit;
		textInput.onkeydown = (e) => {
			if (e.key === "Enter") commit();
			if (e.key === "Escape") close();
		};
		actions.append(cancel, save);
		panel.appendChild(actions);
		overlay.appendChild(panel);
		requestAnimationFrame(() => textInput.focus());
		return overlay;
	}

	/** A transient full-screen image viewer (click or Esc to dismiss). */
	private openLightbox(src: string, alt: string): void {
		const ov = el("div", { cls: "xl-lightbox" });
		const dismiss = () => {
			ov.remove();
			window.removeEventListener("keydown", onKey);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") dismiss();
		};
		ov.onclick = dismiss;
		const img = el("img", { cls: "xl-lightbox-img", attr: { src, alt } }) as HTMLImageElement;
		img.onclick = (e) => e.stopPropagation();
		ov.appendChild(img);
		window.addEventListener("keydown", onKey);
		document.body.appendChild(ov);
	}

	/* ---------- window controls (no Windows title bar) ---------- */

	private winButtons(): HTMLElement[] {
		// no OS window frame to drive on Android — the WebView fills the screen
		if (this.backend.platform === "android") return [];
		const min = el("button", { cls: "xl-win-btn", text: "–", attr: { title: this.config.lang === "it" ? "Riduci a icona" : "Minimize" } });
		min.onclick = () => void this.backend.minimizeWindow();
		const close = el("button", { cls: "xl-win-btn xl-win-close", text: "✕", attr: { title: this.config.lang === "it" ? "Chiudi" : "Close" } });
		close.onclick = () => void this.backend.closeWindow();
		return [min, close];
	}

	/* ---------- onboarding ---------- */

	private onboarding(): HTMLElement {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const wrap = el("div", { cls: "xl-onboard" });

		const bar = el("div", { cls: "xl-onboard-bar" });
		const spacer = el("div", { cls: "xl-onboard-barspace" });
		bar.append(spacer, ...this.winButtons());
		wrap.appendChild(bar);

		const card = el("div", { cls: "xl-onboard-card" });
		// no logo here: the intro already shows the logo rising, avoiding the double
		card.appendChild(el("div", { cls: "xl-onboard-title", text: "xyz.log" }));
		card.appendChild(
			el("div", {
				cls: "xl-onboard-sub",
				text: T(
					"Un tracker di abitudini e attività modulare, basato su Obsidian.",
					"A modular, Obsidian-based habit & task tracker."
				),
			})
		);

		const link = el("button", { cls: "xl-onboard-btn", text: T("Collega il vault", "Link your vault") });
		link.onclick = async () => {
			const vault = await this.backend.pickFolder();
			if (!vault) return;
			// detect an existing xyz.log folder anywhere in the vault, otherwise
			// create one inside Obsidian's attachment folder
			const found = await this.backend.locateDataFolder(vault);
			const path = found ?? (await this.backend.createDataFolderInVault(vault));
			await this.setFolder(path);
		};
		card.appendChild(link);
		card.appendChild(
			el("div", {
				cls: "xl-onboard-hint",
				text: T(
					"Seleziona la cartella radice del vault; xyz.log creerà o rileverà una cartella dedicata per i tuoi dati nella cartella degli allegati.",
					"Select the root of your vault; xyz.log will create or detect a relevant folder for storing your data in your attachments folder."
				),
			})
		);

		// import straight from the intro — picks a vault/folder on first write if needed
		card.appendChild(el("div", { cls: "xl-onboard-import-label", text: T("importa da", "import from") }));
		const impRow = el("div", { cls: "xl-onboard-import" });
		const ttb = el("button", { cls: "xl-onboard-import-btn", text: "TickTick" });
		ttb.onclick = () => {
			this.importing = "ticktick";
			this.render();
		};
		const tdb = el("button", { cls: "xl-onboard-import-btn", text: "Todoist" });
		tdb.onclick = () => {
			this.importing = "todoist";
			this.render();
		};
		impRow.append(ttb, tdb);
		card.appendChild(impRow);

		// desktop-only window behaviours (no equivalent on Android)
		if (this.backend.platform !== "android") {
			card.appendChild(
				this.toggleRow(T("Avvia all'accensione", "Start on boot"), this.config.autostart, (on) => {
					this.config.autostart = on;
					this.saveConfig();
					void this.backend.setAutostart(on);
				})
			);
			card.appendChild(
				this.toggleRow(T("Resta sul desktop", "Stay on the desktop"), this.config.pinned, (on) => {
					this.config.pinned = on;
					this.saveConfig();
					void this.backend.setPinned(on);
				})
			);
		}

		card.appendChild(el("div", { cls: "xl-onboard-foot", text: T("Funziona interamente in Markdown, sincronizzato con Obsidian.", "Works entirely in Markdown, synced with Obsidian.") }));
		// scroll wrapper centres the card in the window (margin:auto) and lets it
		// scroll when the content is taller than the window, instead of clipping.
		const scroll = el("div", { cls: "xl-onboard-scroll" });
		scroll.appendChild(card);
		wrap.appendChild(scroll);
		return wrap;
	}

	/** Set the resolved data folder and switch to the app. */
	private async setFolder(path: string): Promise<void> {
		this.config.folder = path;
		this.saveConfig();
		await this.refreshAccent();
		await this.loadData();
		this.render();
	}

	private topBar(): HTMLElement {
		const bar = el("div", { cls: "xl-topbar" });
		// the unifying glass backdrop behind the panes fades in only while the top bar
		// is hovered; otherwise the panes float transparently (desktop aesthetic)
		bar.addEventListener("pointerenter", () => document.body.classList.add("xl-chrome"));
		bar.addEventListener("pointerleave", () => document.body.classList.remove("xl-chrome"));
		// the name leaves space on the left where the intro logo "solidifies"
		bar.appendChild(el("div", { cls: "xl-logo", text: "xyz.log" }));

		const tabs = el("div", { cls: "xl-tabs" });
		this.config.tabs.forEach((t, i) => {
			const tab = el("button", { cls: `xl-tab ${!this.badView && i === this.activeTab ? "is-active" : ""}`, text: t.name });
			tab.onclick = () => {
				const wasBad = this.badView;
				this.badView = false;
				if (i === this.activeTab) {
					if (wasBad) this.render();
					return;
				}
				this.slideDir = i > this.activeTab ? 1 : -1;
				this.activeTab = i;
				this.config.activeTab = i;
				this.saveConfig();
				this.render();
			};
			if (this.edit) {
				tab.ondblclick = () => this.renameTab(i);
				const x = el("span", { cls: "xl-tab-x", text: "×" });
				x.onclick = (e) => {
					e.stopPropagation();
					this.deleteTab(i);
				};
				tab.appendChild(x);
			}
			tabs.appendChild(tab);
		});
		if (this.edit) {
			const addTab = el("button", { cls: "xl-tab xl-tab-add", text: "+" });
			addTab.onclick = () => this.addTab();
			tabs.appendChild(addTab);
		}
		// bad-habits tab. Desktop: the checkbox toggles the anchored dock, the label
		// opens the editor. Mobile: the whole tab switches to the full-screen panel.
		const android = this.backend.platform === "android";
		const badOn = this.config.badStrip.show;
		const badTab = el("button", {
			cls: `xl-tab xl-tab-bad ${this.badView ? "is-active" : ""}`,
			attr: { title: android ? "Bad habits" : this.config.lang === "it" ? "Apri l'editor dei bad habits" : "Open the bad-habits editor" },
		});
		if (!android) {
			const badCheck = el("span", {
				cls: `xl-tab-check ${badOn ? "is-on" : ""}`,
				text: badOn ? "✓" : "",
				attr: { title: this.config.lang === "it" ? "Mostra/nascondi il pannello" : "Show/hide the panel" },
			});
			badCheck.onclick = (e) => {
				e.stopPropagation();
				this.toggleBadStrip();
			};
			badTab.appendChild(badCheck);
		}
		badTab.appendChild(el("span", { text: "Bad habits" }));
		badTab.onclick = () => {
			if (android) {
				if (this.badView) return;
				this.badView = true;
			} else {
				// desktop: open the editor (the dock is toggled by the checkbox)
				this.badManager = true;
			}
			this.render();
		};
		tabs.appendChild(badTab);
		bar.appendChild(tabs);

		const actions = el("div", { cls: "xl-actions" });
		const editBtn = el("button", { cls: `xl-icon-btn ${this.edit ? "is-on" : ""}`, text: this.edit ? "✓" : "✎", attr: { title: this.config.lang === "it" ? "Modifica layout" : "Edit layout" } });
		editBtn.onclick = () => {
			this.edit = !this.edit;
			this.render();
		};
		const gear = el("button", { cls: "xl-icon-btn", text: "⚙", attr: { title: "Setup" } });
		gear.onclick = () => {
			this.showSettings = true;
			this.render();
		};
		// the layout editor is for the modular desktop grid; mobile has fixed tabs
		const chrome = this.backend.platform === "android" ? [gear] : [editBtn, gear];
		actions.append(...chrome, ...this.winButtons());
		bar.appendChild(actions);
		return bar;
	}

	private addTileBar(): HTMLElement {
		const bar = el("div", { cls: "xl-addtile" });
		bar.appendChild(el("span", { cls: "xl-addtile-label", text: this.config.lang === "it" ? "Aggiungi riquadro:" : "Add tile:" }));
		(Object.keys(TILE_META) as TileType[]).forEach((type) => {
			const meta = TILE_META[type];
			const btn = el("button", { cls: "xl-addtile-btn", text: `${meta.icon} ${this.config.lang === "it" ? meta.it : meta.en}` });
			btn.onclick = () => {
				this.tab().tiles.push(newTile(type));
				this.saveConfig();
				this.render();
			};
			bar.appendChild(btn);
		});
		return bar;
	}

	private grid(): HTMLElement {
		const slide = this.slideDir > 0 ? "xl-slide-r" : this.slideDir < 0 ? "xl-slide-l" : "";
		this.slideDir = 0;
		const grid = el("div", { cls: `xl-grid ${this.edit ? "is-edit" : ""} ${slide}` });
		grid.style.gridTemplateColumns = `repeat(${COLS}, 1fr)`;
		const tiles = this.tab().tiles;
		tiles.forEach((tile, i) => grid.appendChild(this.tileEl(tile, i)));
		if (tiles.length === 0) {
			grid.appendChild(el("div", { cls: "xl-empty", text: this.config.lang === "it" ? "Nessun riquadro. Attiva ✎ e aggiungine uno." : "No tiles. Enable ✎ and add one." }));
		}
		this.attachSwipe(grid);
		return grid;
	}

	private tileEl(tile: Tile, index: number): HTMLElement {
		const node = el("div", { cls: "xl-tile" });
		node.style.gridColumn = `span ${Math.min(tile.w, COLS)}`;
		node.style.gridRow = `span ${tile.h}`;

		if (this.edit) {
			node.appendChild(this.tileChrome(tile, index, node));
			node.setAttribute("draggable", "true");
			node.addEventListener("dragstart", (e) => {
				e.dataTransfer?.setData("text/plain", String(index));
				node.classList.add("is-dragging");
			});
			node.addEventListener("dragend", () => node.classList.remove("is-dragging"));
			node.addEventListener("dragover", (e) => e.preventDefault());
			node.addEventListener("drop", (e) => {
				e.preventDefault();
				const from = Number(e.dataTransfer?.getData("text/plain"));
				if (!Number.isNaN(from) && from !== index) this.moveTile(from, index);
			});
		}

		const body = el("div", { cls: "xl-tile-body" });
		renderTileBody(body, tile.type, tile.habitId, this.ctx());
		node.appendChild(body);
		return node;
	}

	private tileChrome(tile: Tile, index: number, node: HTMLElement): HTMLElement {
		const bar = el("div", { cls: "xl-tile-chrome" });
		bar.appendChild(el("span", { cls: "xl-tile-handle", text: "⠿" }));
		const meta = TILE_META[tile.type];
		bar.appendChild(el("span", { cls: "xl-tile-type", text: this.config.lang === "it" ? meta.it : meta.en }));

		if (tile.type === "habit") {
			const sel = el("select", { cls: "xl-tile-habitsel" }) as HTMLSelectElement;
			sel.appendChild(el("option", { text: "—", attr: { value: "" } }));
			for (const h of this.data.habits) {
				const opt = el("option", { text: h.name, attr: { value: h.id } });
				if (h.id === tile.habitId) opt.setAttribute("selected", "");
				sel.appendChild(opt);
			}
			sel.onchange = () => {
				tile.habitId = sel.value || undefined;
				this.saveConfig();
				this.render();
			};
			bar.appendChild(sel);
		}

		const size = el("div", { cls: "xl-tile-size" });
		size.appendChild(this.sizeStepper("W", tile.w, 1, COLS, (v) => { tile.w = v; }));
		size.appendChild(this.sizeStepper("H", tile.h, 1, MAX_H, (v) => { tile.h = v; }));
		bar.appendChild(size);

		const del = el("button", { cls: "xl-tile-del", text: "×" });
		del.onclick = () => {
			this.tab().tiles.splice(index, 1);
			this.saveConfig();
			this.render();
		};
		bar.appendChild(del);

		// maniglia di ridimensionamento ad angolo (trascinamento)
		const handle = el("div", { cls: "xl-resize-handle", text: "⤡" });
		this.pointerResize(handle, node, tile);
		node.appendChild(handle);
		return bar;
	}

	private sizeStepper(label: string, value: number, min: number, max: number, set: (v: number) => void): HTMLElement {
		const wrap = el("div", { cls: "xl-size-step" });
		wrap.appendChild(el("span", { cls: "xl-size-label", text: label }));
		const val = el("span", { cls: "xl-size-val", text: String(value) });
		const minus = el("button", { cls: "xl-step-btn", text: "−" });
		const plus = el("button", { cls: "xl-step-btn", text: "+" });
		minus.onclick = () => {
			const v = Math.max(min, value - 1);
			set(v);
			this.saveConfig();
			this.render();
		};
		plus.onclick = () => {
			const v = Math.min(max, value + 1);
			set(v);
			this.saveConfig();
			this.render();
		};
		wrap.append(minus, val, plus);
		return wrap;
	}

	private pointerResize(handle: HTMLElement, node: HTMLElement, tile: Tile): void {
		handle.addEventListener("pointerdown", (e) => {
			e.preventDefault();
			e.stopPropagation();
			const grid = node.parentElement!;
			const gap = 10;
			const cellW = (grid.clientWidth - gap * (COLS - 1)) / COLS;
			const rowH = 92 + gap;
			const startX = e.clientX;
			const startY = e.clientY;
			const startW = tile.w;
			const startH = tile.h;
			const move = (ev: PointerEvent) => {
				const dw = Math.round((ev.clientX - startX) / (cellW + gap));
				const dh = Math.round((ev.clientY - startY) / rowH);
				const w = Math.max(1, Math.min(COLS, startW + dw));
				const h = Math.max(1, Math.min(MAX_H, startH + dh));
				if (w !== tile.w || h !== tile.h) {
					tile.w = w;
					tile.h = h;
					node.style.gridColumn = `span ${w}`;
					node.style.gridRow = `span ${h}`;
				}
			};
			const up = () => {
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", up);
				this.saveConfig();
				this.render();
			};
			window.addEventListener("pointermove", move);
			window.addEventListener("pointerup", up);
		});
	}

	private moveTile(from: number, to: number): void {
		const tiles = this.tab().tiles;
		const [moved] = tiles.splice(from, 1);
		tiles.splice(to, 0, moved);
		this.saveConfig();
		this.render();
	}

	/* ---------- tabs ---------- */

	private addTab(): void {
		this.config.tabs.push({ id: uid(), name: this.config.lang === "it" ? "Nuova" : "New", tiles: [] });
		this.activeTab = this.config.tabs.length - 1;
		this.saveConfig();
		this.render();
	}

	private renameTab(i: number): void {
		const name = prompt(this.config.lang === "it" ? "Nome della tab:" : "Tab name:", this.config.tabs[i].name);
		if (name && name.trim()) {
			this.config.tabs[i].name = name.trim();
			this.saveConfig();
			this.render();
		}
	}

	private deleteTab(i: number): void {
		if (this.config.tabs.length <= 1) return;
		this.config.tabs.splice(i, 1);
		this.activeTab = Math.max(0, Math.min(this.activeTab, this.config.tabs.length - 1));
		this.saveConfig();
		this.render();
	}

	/* ---------- swipe between tabs (touch / narrow screens) ---------- */

	private attachSwipe(surface: HTMLElement): void {
		let x0 = 0;
		let y0 = 0;
		surface.addEventListener("touchstart", (e) => {
			x0 = e.touches[0].clientX;
			y0 = e.touches[0].clientY;
		}, { passive: true });
		surface.addEventListener("touchend", (e) => {
			const dx = e.changedTouches[0].clientX - x0;
			const dy = e.changedTouches[0].clientY - y0;
			if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
			this.swipeTo(dx < 0 ? 1 : -1);
		}, { passive: true });
	}

	/** Step one tab on a horizontal swipe, across the config tabs followed by the
	    Bad-habits view as a virtual last tab, so every screen is reachable by swipe. */
	private swipeTo(dir: 1 | -1): void {
		const n = this.config.tabs.length;
		const cur = this.badView ? n : this.activeTab;
		const next = cur + dir;
		if (next < 0 || next > n) return;
		this.slideDir = dir;
		if (next === n) {
			this.badView = true;
		} else {
			this.badView = false;
			this.activeTab = next;
			this.config.activeTab = next;
			this.saveConfig();
		}
		this.render();
	}

	/* ---------- settings ---------- */

	private settingsOverlay(): HTMLElement {
		const lang = this.config.lang;
		const T = (it: string, en: string) => (lang === "it" ? it : en);
		const overlay = el("div", { cls: "xl-overlay" });
		overlay.onclick = (e) => {
			if (e.target === overlay) {
				this.showSettings = false;
				this.render();
			}
		};
		const panel = el("div", { cls: "xl-settings" });
		panel.appendChild(el("h2", { cls: "xl-settings-title", text: "Setup" }));

		// data folder
		const folderRow = el("div", { cls: "xl-set-row" });
		folderRow.appendChild(el("span", { cls: "xl-set-label", text: T("Cartella dati", "Data folder") }));
		const folderVal = el("span", { cls: "xl-set-folder", text: this.config.folder || T("(non impostata)", "(not set)") });
		const pick = el("button", { cls: "xl-set-btn", text: T("Scegli…", "Pick…") });
		pick.onclick = async () => {
			const f = await this.backend.pickFolder();
			if (f) {
				this.config.folder = f;
				folderVal.textContent = f;
				this.saveConfig();
				await this.reload();
			}
		};
		folderRow.append(folderVal, pick);
		panel.appendChild(folderRow);

		if (this.config.folder) {
			const unlinkRow = el("div", { cls: "xl-set-row" });
			unlinkRow.appendChild(el("span", { cls: "xl-set-label", text: T("Scollega il vault", "Unlink vault") }));
			const unlink = el("button", { cls: "xl-set-btn xl-set-danger", text: T("Scollega", "Unlink") });
			unlink.onclick = () => {
				this.config.folder = "";
				this.saveConfig();
				this.showSettings = false;
				this.render();
			};
			unlinkRow.appendChild(unlink);
			panel.appendChild(unlinkRow);
		}

		// lingua
		panel.appendChild(
			this.selectRow(T("Lingua", "Language"), [["it", "Italiano"], ["en", "English"]], this.config.lang, (v) => {
				this.config.lang = v as "it" | "en";
				this.applyTheme();
				this.saveConfig();
				this.render();
			})
		);

		// date format
		panel.appendChild(
			this.selectRow(
				T("Formato data", "Date format"),
				DATE_FORMATS.map((f) => [f, datePlaceholder(f)] as [string, string]),
				this.config.dateFormat,
				(v) => {
					this.config.dateFormat = v as typeof this.config.dateFormat;
					this.saveConfig();
					this.render();
				}
			)
		);

		// accent source: Obsidian / Windows / custom color
		panel.appendChild(
			this.selectRow(
				T("Sorgente accent", "Accent source"),
				[
					["obsidian", "Obsidian"],
					["windows", "Windows"],
					["custom", T("Personalizzato", "Custom")],
				],
				this.config.accentSource,
				async (v) => {
					this.config.accentSource = v as typeof this.config.accentSource;
					this.saveConfig();
					await this.refreshAccent();
					this.render();
				}
			)
		);
		if (this.config.accentSource === "custom") {
			const accentRow = el("div", { cls: "xl-set-row" });
			accentRow.appendChild(el("span", { cls: "xl-set-label", text: T("Colore accento", "Accent color") }));
			const color = el("input", { attr: { type: "color", value: this.config.accent } }) as HTMLInputElement;
			color.oninput = () => {
				this.config.accent = color.value;
				this.applyTheme();
			};
			color.onchange = () => this.saveConfig();
			accentRow.appendChild(color);
			panel.appendChild(accentRow);
		}

		// desktop window chrome: background opacity, pin-to-desktop gadget, start on
		// boot — none of these apply to a full-screen Android app
		if (this.backend.platform !== "android") {
			// opacità
			panel.appendChild(
				this.sliderRow(T("Opacità sfondo", "Background opacity"), this.config.opacity, 20, 100, (v) => {
					this.config.opacity = v;
					this.applyTheme();
					void this.backend.setOpacity(v);
				}, () => this.saveConfig())
			);

			// toggles nativi
			panel.appendChild(
				this.toggleRow(T("Fissa sul desktop (gadget)", "Pin to desktop (gadget)"), this.config.pinned, (on) => {
					this.config.pinned = on;
					void this.backend.setPinned(on);
					this.saveConfig();
				})
			);
			panel.appendChild(
				this.toggleRow(T("Avvio all'accensione", "Start on boot"), this.config.autostart, (on) => {
					this.config.autostart = on;
					void this.backend.setAutostart(on);
					this.saveConfig();
				})
			);
		}
		panel.appendChild(
			this.toggleRow(T("Notifiche promemoria", "Reminder notifications"), this.config.notifications, (on) => {
				this.config.notifications = on;
				this.saveConfig();
				if (on) void this.backend.syncReminders(collectReminders(this.data));
				else void this.backend.syncReminders([]);
			})
		);

		// notification sound (with a ▶ preview)
		{
			const soundRow = this.selectRow(
				T("Suono notifica", "Notification sound"),
				NOTIF_SOUNDS.map((s) => [s.id, s.id === "none" ? T("Nessuno", "None") : s.label] as [string, string]),
				this.config.notifSound,
				(v) => {
					this.config.notifSound = v;
					this.saveConfig();
					playNotifSound(v);
				}
			);
			const preview = el("button", { cls: "xl-set-btn xl-set-play", text: NF.play, attr: { title: T("Ascolta", "Preview") } });
			preview.onclick = () => playNotifSound(this.config.notifSound);
			soundRow.appendChild(preview);
			panel.appendChild(soundRow);
		}

		// prova notifica
		// custom end-of-day: the habit/bad-habit day rolls over at this time
		// instead of midnight (e.g. 03:00 → anything before 3am counts as "yesterday")
		const dayEndRow = el("div", { cls: "xl-set-row" });
		dayEndRow.appendChild(el("span", { cls: "xl-set-label", text: T("Fine giornata", "End of day") }));
		const dayEndInput = el("input", {
			cls: "xl-set-input",
			attr: { type: "time", value: this.config.dayEnd || "00:00" },
		}) as HTMLInputElement;
		dayEndInput.onchange = () => this.setDayEnd(dayEndInput.value || "00:00");
		dayEndRow.appendChild(dayEndInput);
		panel.appendChild(dayEndRow);
		panel.appendChild(
			el("div", {
				cls: "xl-set-hint",
				text: T(
					"L'orario dopo mezzanotte in cui il giorno finisce per abitudini e vizi (00:00 = mezzanotte).",
					"The after-midnight time the day ends for habits and bad habits (00:00 = midnight)."
				),
			})
		);

		// Bad habits are managed from their own tab (stats view gear) and the
		// strip's hover bar now, so they no longer clutter Settings.

		// ----- Import -----
		panel.appendChild(el("div", { cls: "xl-set-section", text: T("Importa", "Import") }));
		const importRow = el("div", { cls: "xl-set-row" });
		importRow.appendChild(el("span", { cls: "xl-set-label", text: T("Da un altro servizio", "From another app") }));
		const impButtons = el("div", { cls: "xl-import-btns" });
		const ttBtn = el("button", { cls: "xl-set-btn", text: "TickTick" });
		ttBtn.onclick = () => {
			this.importing = "ticktick";
			this.render();
		};
		const tdBtn = el("button", { cls: "xl-set-btn", text: "Todoist" });
		tdBtn.onclick = () => {
			this.importing = "todoist";
			this.render();
		};
		impButtons.append(ttBtn, tdBtn);
		importRow.appendChild(impButtons);
		panel.appendChild(importRow);

		const testRow = el("div", { cls: "xl-set-row" });
		testRow.appendChild(el("span", { cls: "xl-set-label", text: T("Prova notifica", "Test notification") }));
		const testBtn = el("button", { cls: "xl-set-btn", text: T("Invia", "Send") });
		testBtn.onclick = () => {
			playNotifSound(this.config.notifSound);
			void this.backend.notify("xyz.log", T("Notifica di prova ✓", "Test notification ✓"));
		};
		testRow.appendChild(testBtn);
		panel.appendChild(testRow);

		const mode = el("div", {
			cls: "xl-set-mode",
			text: this.backend.isReal ? T("Modalità app nativa", "Native app mode") : T("Anteprima browser (dati d'esempio)", "Browser preview (sample data)"),
		});
		panel.appendChild(mode);

		const credit = el("div", {
			cls: "xl-set-credit",
			text: "credits: eccerobot.xyz",
		});
		panel.appendChild(credit);

		const close = el("button", { cls: "xl-set-close", text: T("Chiudi", "Close") });
		close.onclick = () => {
			this.showSettings = false;
			this.render();
		};
		panel.appendChild(close);

		overlay.appendChild(panel);
		return overlay;
	}

	private selectRow(label: string, options: [string, string][], value: string, onChange: (v: string) => void): HTMLElement {
		const row = el("div", { cls: "xl-set-row" });
		row.appendChild(el("span", { cls: "xl-set-label", text: label }));
		const sel = el("select", { cls: "xl-set-select" }) as HTMLSelectElement;
		for (const [v, lbl] of options) {
			const opt = el("option", { text: lbl, attr: { value: v } });
			if (v === value) opt.setAttribute("selected", "");
			sel.appendChild(opt);
		}
		sel.onchange = () => onChange(sel.value);
		row.appendChild(sel);
		return row;
	}

	private sliderRow(label: string, value: number, min: number, max: number, onInput: (v: number) => void, onDone: () => void): HTMLElement {
		const row = el("div", { cls: "xl-set-row" });
		row.appendChild(el("span", { cls: "xl-set-label", text: `${label}: ${value}%` }));
		const range = el("input", { attr: { type: "range", min: String(min), max: String(max), value: String(value) } }) as HTMLInputElement;
		range.oninput = () => {
			(row.firstChild as HTMLElement).textContent = `${label}: ${range.value}%`;
			onInput(Number(range.value));
		};
		range.onchange = onDone;
		row.appendChild(range);
		return row;
	}

	private toggleRow(label: string, on: boolean, onChange: (on: boolean) => void): HTMLElement {
		const row = el("div", { cls: "xl-set-row" });
		row.appendChild(el("span", { cls: "xl-set-label", text: label }));
		const tog = el("button", { cls: `xl-toggle ${on ? "is-on" : ""}` }, [el("span", { cls: "xl-toggle-knob" })]);
		tog.onclick = () => {
			const next = !tog.classList.contains("is-on");
			tog.classList.toggle("is-on", next);
			onChange(next);
		};
		row.appendChild(tog);
		return row;
	}
}

const rootEl = document.getElementById("app")!;
const app = new App(rootEl);
void app.init();
