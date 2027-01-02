import { attachPager, turnPage, type PagerHost } from "./pager";
import {
	addHabitToFrontmatter,
	appendEvent,
	appendLine,
	collectReminders,
	countToday,
	dayEndMinutes,
	lastEventTs,
	logicalToday,
	isLogOf,
	logLine,
	parseBadHabits,
	type OverduePlace,
	orderPins,
	parseCategories,
	parseHabits,
	parseLastEvents,
	parseLog,
	parseTodos,
	parseSettings,
	Priority,
	normalizeTime,
	removeHabitFromFrontmatter,
	removeLastEvent,
	reorderHabitsInFrontmatter,
	replaceLine,
	serializeTimeList,
	serializeTodo,
	setCategoryIconInFrontmatter,
	deleteCategoryInFrontmatter,
	habitCategories,
	setCategoryNameInFrontmatter,
	setDescription,
	setHabitFieldsInFrontmatter,
	setSettings,
	type SharedSettings,
	slugifyHabitId,
	todayISO,
	toggleLog,
	toggleTodoBlock,
	removeTodoBlock,
	moveTodoBlock,
	liftTodoBlock,
	addSubtasks,
	withSubtasks,
	Todo,
	TrackerData,
	updateTodoLine,
	type ImportedTask,
	parseTickTick,
	TICKTICK_HELP,
	tickTickGuide,
	tasksToMarkdown,
} from "@xyzlog/core";
import { createBackend, VIEW, type Backend, type FileKey, type VaultFiles } from "./backend";
import { dateField, datePlaceholder, timeButton, DATE_FORMATS } from "./datefmt";
import { clear, el } from "./dom";
import { motionKind } from "./motion";
import { motionIcon, playMotion } from "./motionicon";
import { closeContextMenu, openContextMenu } from "./ctxmenu";
import { closePicker } from "./pickers";
import { buzz, installPress } from "./press";
import { playBad, playBadUndo } from "./sfx";
import { iconForName, NF_ICONS } from "./nficons";
import { iconHtml, NO_ICON } from "./icons";
import { NF, PRIO_PICK } from "./nf";
import { RowMoves } from "./rowmoves";
import type { TodoSort } from "./sort";
import { NOTIF_SOUNDS, playNotifSound } from "./sounds";
import { COLS, MAX_H, NEUTRAL_ACCENT, newTile, Tile, TILE_META, TileType, uid, type AppConfig, type TabLayout } from "./layout";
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

/** the shared settings nobody has touched: docs/DATA_FORMAT.md */
const UNCHOSEN: Required<SharedSettings> = { dayEnd: "00:00", todoSort: "date", overdue: "last", overdueNewest: "true", dateFormat: "dmy", lang: "en" };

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
	/** when the startup animation began: it stays on for as long as the logo takes to be written */
	private bootAt = 0;
	private logoOnly = true;
	private brand: HTMLElement | null = null;
	private obsAccent: string | null = null;
	private winAccent: string | null = null;
	private expanded = new Set<string>();
	private settingsOpen = new Set<string>();
	private collapsedGroups = new Set<string>();
	private editing: { todo: Todo; nest?: "add" | "under" } | null = null;
	private iconPicker: {
		/** icons that are already a category's: two can't share one */
		taken?: string[];
		onChoose?: (icon: string) => void;
		/** makes something new: the sheet asks for its name too */
		onCreate?: (name: string, icon: string) => void;
		/** what the new thing is; a category unless said otherwise */
		makes?: "bad";
	} | null = null;
	private importing = false;
	/** true while the window is held at the fixed onboarding size */
	private onboardSized = false;
	private root: HTMLElement;
	private moves: RowMoves;

	constructor(root: HTMLElement) {
		window.__xyzBack = () => this.goBack();
		this.root = root;
		this.moves = new RowMoves(root, ".xl-todo-scroll", ".xl-todo", ".xl-collapsing, .xl-leaving");
		// a link in a task or a note opens in the browser: the window itself has nowhere to go
		document.addEventListener("click", (e) => {
			const href = (e.target as Element).closest?.("a.xl-link")?.getAttribute("href") ?? "";
			if (!/^https?:/i.test(href)) return;
			e.preventDefault();
			e.stopPropagation();
			void this.backend.openUrl(href);
		}, true);
	}

	/** The settings on their own, in the window that opens next to the widget. */
	private async initSettings(): Promise<void> {
		this.showSettings = true;
		await this.refreshAccent();
		this.backend.onConfigElsewhere((cfg) => {
			// changed in the widget, or on another device
			const shown = (["lockView", "dayEnd", "dateFormat", "lang"] as const).some((k) => cfg[k] !== this.config[k]);
			this.config = cfg;
			this.applyTheme();
			if (shown) this.render();
		});
		this.backend.onAutostartChanged?.((on) => {
			this.config.autostart = on;
			this.render();
		});
		this.backend.onLinkStatus(() => this.onLink?.());
		document.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && !closePicker()) void this.backend.closeSettings();
		});
		this.render();
	}

	private settingsWindow(): void {
		const down = this.root.querySelector(".xl-settings")?.scrollTop ?? 0;
		clear(this.root);
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const head = el("div", { cls: "xl-setwin-head", attr: { "data-tauri-drag-region": "" } }, [
			el("span", { cls: "xl-setwin-title", text: T("Impostazioni", "Settings"), attr: { "data-tauri-drag-region": "" } }),
		]);
		const close = el("button", { cls: "xl-win-btn", text: "✕", attr: { title: T("Chiudi", "Close") } });
		close.onclick = () => void this.backend.closeSettings();
		head.appendChild(close);
		const panel = this.settingsPanel();
		this.root.append(head, panel);
		panel.scrollTop = down;
	}

	/** What the settings' window changed. The rest of the config is this window's own. */
	private async adoptSettings(cfg: AppConfig): Promise<void> {
		const keys = [
			"folder", "local", "lang", "dateFormat", "accent", "accentSource", "syncAccent", "notifSound", "dayEnd",
			"opacity", "taskGap", "habitGap", "lockView", "bootAnim", "pinned", "autostart", "notifications",
		] as const;
		const changed = new Set<string>(keys.filter((k) => cfg[k] !== this.config[k]));
		if (!changed.size) return;
		for (const k of changed) (this.config as unknown as Record<string, unknown>)[k] = cfg[k as keyof AppConfig];
		if (changed.has("accentSource") || changed.has("folder")) await this.refreshAccent();
		this.applyTheme();
		if (changed.has("folder") && cfg.folder) await this.loadData();
		if (changed.has("notifications")) void this.backend.syncReminders(cfg.notifications ? collectReminders(this.data) : []);
		if (changed.has("lockView")) this.hideBar();
		if (["folder", "lang", "dateFormat", "dayEnd", "lockView"].some((k) => changed.has(k))) this.render();
		this.shareSettings();
	}

	private async openSettings(): Promise<void> {
		if (this.backend.platform !== "android" && (await this.backend.openSettings())) return;
		this.showSettings = true;
		this.render();
	}

	async init(): Promise<void> {
		this.config = await this.backend.getConfig();
		if (VIEW === "settings") return this.initSettings();
		this.collapsedGroups = new Set(this.config.collapsed);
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
		this.backend.onConfigChanged?.(() => void this.adoptOrder());
		this.backend.onOpenPage?.((name) => {
			const i = name === "habits" ? 1 : 0;
			// at the start there is nothing to turn yet
			if (!this.docked) return void (this.activeTab = i);
			if (this.showSettings || this.editing) {
				this.showSettings = false;
				this.editing = null;
				this.render();
			}
			if (this.config.folder) turnPage(this.body, i, this.pages);
		});
		this.backend.onConfigElsewhere((cfg) => void this.adoptSettings(cfg));
		this.backend.onOpenImport(() => {
			this.importing = true;
			this.render();
		});
		this.backend.onAutostartChanged?.((on) => {
			this.config.autostart = on;
			if (this.showSettings) this.render();
		});
		this.backend.onLinkStatus(() => this.showSettings && this.onLink?.());
		if (this.backend.platform === "android") this.setupSyncKey();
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
		// the logo writes itself while there is still a vault to link; after that only if asked for
		const boot = !this.config.folder || this.config.bootAnim;
		if (boot) {
			this.bootAt = performance.now();
			document.documentElement.classList.add("xl-boot");
		}
		// data ready BEFORE the first draw: no blank screen
		await this.loadData();
		await this.refreshAccent();
		if (!boot) {
			document.getElementById("xl-boot")?.remove();
			this.docked = true;
			this.logoOnly = false;
			this.intro = false;
		}
		this.ensureBrand();
		this.render();
		if (boot) this.finishBoot();
		// one 1 Hz ticker refreshes every bad-habit "time since last" label in place
		window.setInterval(() => this.tickBadTimers(), 1000);
		// check GitHub for a newer release (Windows native build only)
		if (this.backend.platform === "tauri") {
			void import("./updater").then((m) => m.watchForUpdates(() => this.config.lang));
		}
	}

	/** Phone, away from the PC: a key that has Obsidian Sync catch up. With the PC on the same
	    network the two talk directly, and there is nothing to press. */
	private setupSyncKey(): void {
		const key = el("button", { cls: "xl-synckey", html: `${iconHtml("lucide-refresh-cw", 17) ?? ""}<span>Sync</span>` });
		key.onclick = () => void this.backend.obsidianSync();
		document.body.appendChild(key);
		let wait = 0;
		// without a vault there is no Obsidian to open
		const show = (on: boolean) => document.body.classList.toggle("xl-away", on && !this.config.local);
		const look = async () => {
			const s = await this.backend.linkStatus();
			window.clearTimeout(wait);
			wait = 0;
			if (s?.state === "connected") return show(false);
			// at the start, and coming back to the app, the PC takes a moment to be found
			wait = window.setTimeout(() => void this.backend.linkStatus().then((n) => show(!!this.config.folder && n?.state !== "connected")), 5000);
		};
		this.backend.onLinkStatus(() => void look());
		document.addEventListener("visibilitychange", () => document.hidden || void look());
		void look();
	}

	private ensureBrand(): void {
		if (this.brand) return;
		this.brand = el("div", { cls: "xl-brand", html: LOGO_SVG });
		document.body.appendChild(this.brand);
	}

	/** The top bar (logo + tabs + buttons) comes up as soon as the mouse gets to the top, and
	   what is under it moves down: its keys can still be reached. It goes five seconds after the
	   mouse has left it. With the view pinned it never comes. */
	private setupAutoHide(): void {
		// touch (Android): there's no cursor to hover the top edge, so the bar stays
		// put — the CSS keeps it in the normal flow instead of hover-revealing it.
		if (this.backend.platform === "android") {
			document.body.classList.add("xl-reveal");
			return;
		}
		const STAYS = 5000;
		/** the strip that calls the bar, and how far past the window's edge a hand may shoot */
		const STRIP = 44;
		const PAST = 48;
		const body = document.body.classList;
		let leaving = 0;
		let opened = 0;
		/** the last time the mouse did something in the page */
		let active = 0;
		const inPage = () => body.contains("xl-mouse");
		const isOpen = () => body.contains("xl-chrome");
		const near = async (past: number) => (await this.backend.mouseNearTop?.(STRIP, past)) ?? false;
		const onKey = () => !!document.querySelector(":is(button, input, select, a, .xl-day, .xl-todo, .xl-habit):hover");
		const stopLeaving = () => {
			window.clearTimeout(leaving);
			leaving = 0;
		};
		const hover = (on: boolean) => {
			stopLeaving();
			if (on) opened = Date.now();
			body.toggle("xl-reveal", on);
			// the glass behind the panes comes and goes with the bar; otherwise they float
			body.toggle("xl-chrome", on);
		};
		this.hideBar = () => hover(false);
		const leave = (after = STAYS) => {
			leaving ||= window.setTimeout(async () => {
				const mine = leaving;
				// still on the window's edge, or about to press something that would move away
				const stays = inPage() ? onKey() && Date.now() - active < 1500 : await near(0);
				if (leaving !== mine) return;
				leaving = 0;
				if (stays) leave(400);
				else hover(false);
			}, after);
		};
		const enter = () => {
			if (!this.config.lockView && !isOpen()) hover(true);
		};
		window.addEventListener("mousemove", (e) => {
			this.dragging = false;
			active = Date.now();
			body.add("xl-mouse");
			if (isOpen()) {
				if (e.clientY >= 46) leave();
				else stopLeaving();
			} else if (e.clientY < STRIP && !e.buttons) enter();
		});
		// a click meant for what was there a moment ago doesn't land on the bar
		window.addEventListener("pointerdown", (e) => {
			active = Date.now();
			if (Date.now() - opened > 250 || !(e.target as Element).closest?.(".xl-topbar")) return;
			e.stopPropagation();
			const swallow = (c: Event) => {
				c.stopPropagation();
				c.preventDefault();
			};
			window.addEventListener("click", swallow, true);
			window.addEventListener("pointerup", () => window.setTimeout(() => window.removeEventListener("click", swallow, true)), { capture: true, once: true });
		}, true);
		document.documentElement.addEventListener("mouseleave", async (e) => {
			body.remove("xl-mouse");
			// while the window is being moved the page gets no mouse events at all
			if (this.dragging) return;
			if (isOpen()) return leave();
			// a quick hand is past the edge before the page has seen it in the strip
			if (e.buttons || !(await near(PAST)) || inPage()) return;
			enter();
			if (isOpen()) leave();
		});
		// it may also come to the edge from above, where the page doesn't see it either
		this.backend.onTopEdge?.((on) => {
			if (on) {
				enter();
				stopLeaving();
			} else if (!inPage() && !this.dragging && isOpen()) leave();
		});
		if (this.config.lockView) return;
		// stays visible for a moment on launch, then hides (unless the mouse is on it)
		body.add("xl-reveal");
		window.setTimeout(() => isOpen() || body.remove("xl-reveal"), 2600);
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
		const wait = boot ? Math.max(0, MIN - (performance.now() - this.bootAt)) : 0;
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
			brand.style.opacity = "0.001"; // not 0: it must be drawn already when its turn comes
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
				// both in one frame: fading the docked mark in left a moment with neither
				brand.style.opacity = "1";
				boot.remove();
				void brand.offsetWidth; // settle first, so no transition starts from here
				brand.style.opacity = "";
				brand.style.transition = ""; // back under CSS control
			};
			flight.addEventListener("finish", handOff, { once: true });
			window.setTimeout(handOff, 900); // safety net
		}, wait);
	}

	private async loadData(): Promise<void> {
		this.files = await this.backend.readFiles();
		this.bases = { ...this.files };
		this.vaultLost = !!this.config.folder && !(await this.backend.vaultReachable());
		this.parse();
		this.shareSettings();
		void this.backend.syncReminders(collectReminders(this.data));
	}

	private async reload(): Promise<void> {
		await this.loadData();
		this.render();
	}

	private parse(): void {
		this.adoptShared();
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
		if (this.config.accentSource === "neutral") return NEUTRAL_ACCENT;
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
		// the phone's widgets follow the app: tell them when the colour turns out different
		if (this.backend.platform === "android" && this.config.accentShown !== this.shownAccent()) this.saveConfig();
	}

	/** the accent for the phone's widgets, which draw "neutral" ("") in their own way */
	private shownAccent(): string {
		return this.config.accentSource === "neutral" ? "" : this.effectiveAccent();
	}

	private applyTheme(): void {
		const r = document.documentElement;
		r.style.setProperty("--xl-accent", this.effectiveAccent());
		r.style.setProperty("--xl-opacity", String(this.config.opacity / 100));
		r.style.setProperty("--task-gap", `${this.config.taskGap}px`);
		r.style.setProperty("--habit-gap", `${this.config.habitGap}px`);
		document.documentElement.lang = this.config.lang;
	}

	/* ---------- scrittura (store) ---------- */

	/** Pending vault writes, coalesced per file to the latest content. */
	private writeQueue: Partial<Record<FileKey, string>> = {};
	/** What each file held on disk when we last read or wrote it: the common ground for
	    merging our edit with one made elsewhere meanwhile. */
	private bases: VaultFiles = { habits: "", log: "", todo: "" };
	/** True while flushWrites is draining the queue (one write in flight). */
	private writing = false;
	/** The vault changed while we were writing: look again when done. */
	private recheck = false;
	/** The linked folder can't be found any more. */
	private vaultLost = false;
	private syncTimer = 0;
	/** the window is being moved by its top bar */
	private dragging = false;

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
					const content = batch[key]!;
					const onDisk = await this.backend.writeFile(key, content, this.bases[key]);
					if (this.writeQueue[key] !== undefined) {
						// another edit, made from `content`, is already waiting
						this.bases[key] = content;
						continue;
					}
					this.bases[key] = onDisk;
					if (onDisk === this.files[key]) continue;
					// it was merged with a change from elsewhere: show that one too
					this.files[key] = onDisk;
					this.parse();
					this.render();
				}
			}
		} catch (e) {
			failed = true;
			console.error("vault sync failed", e);
		} finally {
			this.writing = false;
			this.setSyncing(false, failed);
			if (failed) await this.reload(); // pull disk truth back into the UI
			else if (this.recheck) void this.onExternalChange();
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
		const busy = () => this.writing || Object.keys(this.writeQueue).length > 0;
		this.recheck = busy();
		if (this.recheck) return;
		const fresh = await this.backend.readFiles();
		const lost = !!this.config.folder && !(await this.backend.vaultReachable());
		// an edit made while we were reading is newer than what we read
		this.recheck = busy();
		if (this.recheck) return;
		const keys: FileKey[] = ["habits", "log", "todo"];
		if (lost === this.vaultLost && !keys.some((k) => fresh[k] !== this.files[k])) return; // our own echo
		this.vaultLost = lost;
		this.files = fresh;
		this.bases = { ...fresh };
		this.parse();
		void this.backend.syncReminders(collectReminders(this.data));
		this.render();
	}

	private store: Store = {
		toggleHabit: (id, date) => void this.mutate("log", toggleLog(this.files.log, date, id)),
		incrementHabit: (id, date) => void this.mutate("log", appendLine(this.files.log, logLine(date, id))),
		decrementHabit: (id, date) => {
			const lines = this.files.log.split(/\r?\n/);
			const idx = lines.findIndex((l) => isLogOf(l, date, id));
			if (idx >= 0) {
				lines.splice(idx, 1);
				void this.mutate("log", lines.join("\n"));
			}
		},
		clearHabit: (id, date) => {
			void this.mutate("log", this.files.log.split(/\r?\n/).filter((l) => !isLogOf(l, date, id)).join("\n"));
		},
		toggleTodo: (todo) =>
			void this.mutate("todo", toggleTodoBlock(this.files.todo, todo.raw, todayISO())),
		deleteTodo: (todo) => void this.mutate("todo", removeTodoBlock(this.files.todo, todo.raw)),
		liftTodo: (todo) => void this.mutate("todo", liftTodoBlock(this.files.todo, todo.raw)),
		updateTodo: (todo, fields) =>
			void this.mutate("todo", replaceLine(this.files.todo, todo.raw, () => updateTodoLine(todo, fields))),
		orderPins: (lines) => void this.mutate("todo", orderPins(this.files.todo, lines)),
		addTodo: (text, prio, due, time, pinned) =>
			void this.mutate("todo", appendLine(this.files.todo, serializeTodo(text, prio, due, time, pinned))),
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
			// one typed by name alone (the strip's quick add) gets the icon that suits it
			void this.mutate("habits", addHabitToFrontmatter(this.files.habits, { id, name, icon: icon ?? iconForName(name, NF_ICONS) ?? undefined }, "badhabits"));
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
			playMotion(id, delta);
			buzz(12);
			void this.mutate("log", next);
		},
		toggleBadStrip: () => void this.toggleBadStrip(),
		setCategoryName: (icon, name) => void this.mutate("habits", setCategoryNameInFrontmatter(this.files.habits, icon, name)),
		setCategoryIcon: (oldIcon, newIcon) => void this.mutate("habits", setCategoryIconInFrontmatter(this.files.habits, oldIcon, newIcon)),
		deleteCategory: (icon) => void this.mutate("habits", deleteCategoryInFrontmatter(this.files.habits, icon)),
		reorderHabits: (orderedIds) => void this.mutate("habits", reorderHabitsInFrontmatter(this.files.habits, orderedIds)),
	};

	/** logical "today" for habits, honouring the custom end-of-day time */
	private habitToday(): string {
		return logicalToday(dayEndMinutes(this.config.dayEnd));
	}

	/** the day chosen in the habits, while it isn't today */
	private habitDay: string | null = null;
	private habitDayUntil = 0;
	private habitDayTimer = 0;

	private shownHabitDay(): string {
		const today = this.habitToday();
		if (this.habitDay && (this.habitDay >= today || Date.now() > this.habitDayUntil)) this.habitDay = null;
		return this.habitDay ?? today;
	}

	/** An earlier day goes back to today by itself, five minutes after the last touch: an app
	    that is always open must not have tomorrow's ticks land on yesterday. */
	private keepHabitDay(): void {
		if (!this.habitDay) return;
		const FOR = 5 * 60_000;
		this.habitDayUntil = Date.now() + FOR;
		window.clearTimeout(this.habitDayTimer);
		this.habitDayTimer = window.setTimeout(() => this.render(), FOR + 50);
	}

	private ctx(): RenderCtx {
		return {
			data: this.data,
			today: todayISO(),
			habitToday: this.habitToday(),
			habitDay: this.shownHabitDay(),
			setHabitDay: (day) => {
				this.habitDay = day;
				this.keepHabitDay();
				this.render();
			},
			lang: this.config.lang,
			dateFormat: this.config.dateFormat,
			sort: this.config.todoSort,
			overduePlace: this.overduePlace(),
			overdueNewest: this.config.overdueNewest,
			badStripShown: this.config.badStrip.show,
			setTodoSort: (s) => this.setTodoSort(s),
			setOverduePlace: (place) => this.setOverduePlace(place),
			setOverdueNewest: (on) => this.setOverdueNewest(on),
			store: this.store,
			expanded: this.expanded,
			settingsOpen: this.settingsOpen,
			collapsedGroups: this.collapsedGroups,
			setCollapsed: (key, closed) => {
				if (closed) this.collapsedGroups.add(key);
				else this.collapsedGroups.delete(key);
				this.config.collapsed = [...this.collapsedGroups];
				this.saveConfig();
			},
			order: () => ({ sort: this.config.todoSort, overduePlace: this.overduePlace(), overdueNewest: this.config.overdueNewest }),
			heatmapWeeks: 52,
			rerender: () => this.render(),
			editTodo: (todo, nest) => {
				this.editing = { todo, nest };
				this.render();
			},
			pickIcon: (current, onChoose) => {
				this.iconPicker = { taken: habitCategories(this.data).map((c) => c.icon).filter((i) => i !== current), onChoose };
				this.render();
			},
			newCategory: (done) => {
				this.iconPicker = {
					taken: habitCategories(this.data).map((c) => c.icon),
					onCreate: (name, icon) => {
						void this.mutate("habits", setCategoryNameInFrontmatter(this.files.habits, icon, name));
						done(icon);
					},
				};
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
		this.config.accentShown = this.shownAccent();
		void this.backend.setConfig(this.config);
		this.shareSettings();
	}

	/** The settings that every device has in common, as Habits.md holds them. */
	private sharedSettings(): Required<SharedSettings> {
		const { dayEnd, todoSort, overdueNewest, dateFormat, lang } = this.config;
		return { dayEnd: normalizeTime(dayEnd) ?? "00:00", todoSort, overdue: this.overduePlace(), overdueNewest: String(overdueNewest), dateFormat, lang };
	}

	/** One of them was changed here: the vault takes it to the others. What was never chosen
	    isn't written, or a new device would impose its defaults. */
	private shareSettings(): void {
		if (VIEW === "settings") return;
		const saved = parseSettings(this.files.habits);
		const mine: SharedSettings = this.sharedSettings();
		for (const k of Object.keys(mine) as (keyof SharedSettings)[]) if (saved[k] === undefined && mine[k] === UNCHOSEN[k]) delete mine[k];
		const next = setSettings(this.files.habits, mine);
		if (next !== this.files.habits) void this.mutate("habits", next);
	}

	/** Habits.md has them as they were chosen last, on any device. */
	private adoptShared(): void {
		const mine = this.sharedSettings();
		const saved = parseSettings(this.files.habits);
		if ((Object.keys(saved) as (keyof SharedSettings)[]).every((k) => saved[k] === mine[k])) return;
		const { dayEnd, todoSort, overdue, overdueNewest, dateFormat, lang } = { ...mine, ...saved };
		Object.assign(this.config, {
			dayEnd, todoSort, dateFormat, lang,
			overdueTop: overdue === "top",
			overdueLast: overdue === "last",
			overdueNewest: overdueNewest === "true",
		});
		document.documentElement.lang = this.config.lang;
		void this.backend.setConfig(this.config);
	}

	/** The order of the tasks may have been changed from the widget. */
	private async adoptOrder(): Promise<void> {
		const { todoSort, overdueTop, overdueLast, overdueNewest, collapsed } = await this.backend.getConfig();
		const c = this.config;
		const same = [...collapsed].sort().join() === [...this.collapsedGroups].sort().join();
		if (same && c.todoSort === todoSort && c.overdueTop === overdueTop && c.overdueLast === overdueLast && c.overdueNewest === overdueNewest) return;
		Object.assign(c, { todoSort, overdueTop, overdueLast, overdueNewest, collapsed });
		this.collapsedGroups = new Set(collapsed);
		this.render();
	}

	private setTodoSort(s: TodoSort): void {
		this.config.todoSort = s;
		this.saveConfig();
		this.render();
	}

	private overduePlace(): OverduePlace {
		return this.config.overdueTop ? "top" : this.config.overdueLast ? "last" : "today";
	}

	private setOverduePlace(place: OverduePlace): void {
		this.config.overdueTop = place === "top";
		this.config.overdueLast = place === "last";
		this.saveConfig();
		this.render();
	}

	private setOverdueNewest(on: boolean): void {
		this.config.overdueNewest = on;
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
			const pane = el("div", { cls: "xl-ov-pane", attr: { "data-tile": tile.type } });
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
			// the dock is as tall as its chips and as wide as the cards above it: the chips that
			// don't fit in a row go under the others
			const dock = el("div", { cls: "xl-ov-dock" });
			const panel = el("div", { cls: "xl-ov-dock-panel", attr: { "data-side": this.config.badStrip.side } });
			// grip: drag it to re-anchor the dock to the left or right side
			const grip = el("div", { cls: "xl-ov-dock-grip", attr: { title: this.config.lang === "it" ? "Trascina per ancorare a sinistra/destra" : "Drag to anchor left/right" } });
			this.attachDockDrag(grip, dock);
			// the ground behind the chips, shown with the grip: it says what the grip moves
			const ground = el("div", { cls: "xl-ov-dock-ground" });
			const bad = this.badPanel();
			panel.append(grip, ground, bad);
			this.fitDockGround(panel, bad);
			dock.append(panel);
			wrap.appendChild(dock);
		}
		return wrap;
	}

	/** The interactive bad-habits panel, reused by the Overview dock and the mobile
	    Bad-habits tab: each habit is a cell with its icon, name, "time since last",
	    today's count / target, left-click (tap) = +1, right-click (long-press) = −1,
	    a red/green flash on the icon, and a red state once the target is reached. */
	private badPanel(full = false): HTMLElement {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const android = this.backend.platform === "android";
		this.badTimers.clear();
		const wrap = el("div", { cls: "xl-badpanel" });

		const bad = this.data.badHabits;
		if (!bad.length) {
			wrap.appendChild(el("div", { cls: "xl-badpanel-empty" }, [el("div", { text: T("Cosa vuoi tenere d'occhio?", "What do you want to keep an eye on?") }), this.badHabitChoices()]));
			this.flash = null;
			return wrap;
		}

		const today = this.habitToday();
		const grid = el("div", { cls: "xl-badpanel-grid" });
		for (const h of bad) {
			const count = countToday(this.data.log, h.id, today);
			const over = h.limit > 0 && count >= h.limit;
			const flashCls = this.flash && this.flash.id === h.id ? (this.flash.kind === "add" ? " is-flash-add" : " is-flash-remove") : "";
			const kind = motionKind(h.icon, h.emoji);
			const glyph = h.icon ? iconHtml(h.icon, 20) : null;
			const icon = kind
				? el("span", { cls: `xl-bad-ico is-motion${over ? " is-over" : ""}${flashCls}` }, [motionIcon(h.id, kind, count, 26)])
				: glyph
				? el("span", { cls: `xl-bad-ico${over ? " is-over" : ""}${flashCls}`, html: glyph })
				: el("span", { cls: `xl-bad-ico${over ? " is-over" : ""}${flashCls}` }, [el("span", { text: h.emoji || h.name.slice(0, 1) })]);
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
				this.badGestures(cell, h.id, count > 0);
			} else {
				cell.onclick = () => this.store.bumpBad(h.id, 1);
				cell.oncontextmenu = (e) => {
					e.preventDefault();
					this.store.bumpBad(h.id, -1);
				};
			}
			grid.appendChild(cell);
		}
		if (full) {
			// on the PC the "Bad habits" tab of the top bar opens it
			const manage = el("button", { cls: "xl-badpanel-manage", text: T("Aggiungi o modifica", "Add or edit"), attr: { type: "button" } });
			manage.onclick = () => {
				this.badManager = true;
				this.render();
			};
			grid.appendChild(manage);
		}
		wrap.appendChild(grid);
		this.flash = null;
		return wrap;
	}

	/** Touch: a tap adds one, a swipe to the left takes one back. The row follows the
	    finger and shows "−1"; when there is nothing to take back it barely gives. */
	private badGestures(cell: HTMLElement, id: string, canUndo: boolean): void {
		const COMMIT = 64;
		let start: { x: number; y: number } | null = null;
		let swiping = false;
		let dx = 0;
		const place = (x: number) => {
			cell.style.transform = x ? `translateX(${x}px)` : "";
			cell.classList.toggle("is-undo", canUndo && -x >= COMMIT);
		};
		const release = () => {
			start = null;
			cell.classList.remove("is-swiping");
			place(0);
		};
		cell.addEventListener("pointerdown", (e) => {
			start = { x: e.clientX, y: e.clientY };
			swiping = false;
			dx = 0;
		});
		cell.addEventListener("pointermove", (e) => {
			if (!start) return;
			dx = Math.min(0, e.clientX - start.x);
			if (!swiping && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
				swiping = true;
				cell.classList.add("is-swiping");
			}
			// past the point where it counts the row resists
			const pull = canUndo ? Math.max(dx, -COMMIT) + Math.min(0, dx + COMMIT) * 0.3 : dx * 0.15;
			if (swiping) place(pull);
		});
		cell.addEventListener("pointerup", () => {
			if (!start) return;
			const undo = canUndo && dx <= -COMMIT;
			release();
			if (!swiping) this.store.bumpBad(id, 1);
			// the row slides back first: the change repaints the whole panel
			else if (undo) window.setTimeout(() => this.store.bumpBad(id, -1), 140);
		});
		cell.addEventListener("pointercancel", release);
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

	/** Keep the dock's ground and grip on the group of chips, wherever it is anchored. */
	private fitDockGround(panel: HTMLElement, bad: HTMLElement): void {
		const cells = [...bad.querySelectorAll<HTMLElement>(".xl-bad-cell")];
		const shown = cells.length ? cells : [bad];
		const fit = () => {
			const p = panel.getBoundingClientRect();
			const boxes = shown.map((c) => c.getBoundingClientRect());
			const left = Math.min(...boxes.map((b) => b.left)) - p.left;
			const right = Math.max(...boxes.map((b) => b.right)) - p.left;
			panel.style.setProperty("--chips-x", `${left}px`);
			panel.style.setProperty("--chips-w", `${right - left}px`);
		};
		const watch = new ResizeObserver(fit);
		for (const e of [panel, ...shown]) watch.observe(e);
		// dragging moves the chips to the other side without resizing them
		panel.addEventListener("dockmove", fit);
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
				const side = sideAt(ev.clientX);
				if (dock.dataset.drop === side) return;
				dock.dataset.drop = side;
				handle.parentElement?.dispatchEvent(new Event("dockmove"));
			};
			const up = (ev: PointerEvent) => {
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", up);
				delete dock.dataset.drop;
				handle.parentElement?.dispatchEvent(new Event("dockmove"));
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
				html: iconHtml(h.icon, 16) ?? iconHtml(NO_ICON, 16)!,
				attr: { title: T("Cambia icona", "Change icon") },
			});
			ico.onclick = () => {
				this.iconPicker = { onChoose: (icon) => this.store.setBadHabitFields(h.id, { icon }) };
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

		wrap.appendChild(this.badHabitChoices());
		return wrap;
	}

	/** What can be added: the ones with an animation of their own, until they are there, and any other. */
	private badHabitChoices(): HTMLElement {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const have = new Set(this.data.badHabits.map((h) => motionKind(h.icon, h.emoji)));
		const row = el("div", { cls: "xl-bh-choices" });
		const chip = (icon: string, label: string, onClick: () => void) => {
			const b = el("button", { cls: "xl-bh-choice" }, [el("span", { cls: "xl-bh-choice-ico", html: iconHtml(icon, 17) ?? "" }), el("span", { text: label })]);
			b.onclick = onClick;
			row.appendChild(b);
		};
		const ready: [string, string][] = [["nf-cigarette", T("Sigarette", "Cigarettes")], ["nf-coffee", T("Caffè", "Coffee")], ["nf-pill", T("Pillola", "Pill")]];
		for (const [icon, name] of ready) if (!have.has(motionKind(icon))) chip(icon, name, () => this.store.addBadHabit(name, icon));
		chip("lucide-plus", T("Personalizzato…", "Custom…"), () => {
			this.iconPicker = { makes: "bad", onCreate: (name, icon) => this.store.addBadHabit(name, icon) };
			this.render();
		});
		return row;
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

	/* ---------- render ---------- */

	/** The phone's back key: closes what is open on top. False if nothing was. */
	private goBack(): boolean {
		if (closeContextMenu() || closePicker()) return true;
		const fit = document.querySelector<HTMLElement>(".xl-fit:not(.is-leaving) .xl-fit-done");
		if (fit) return fit.click(), true;
		const top = [...document.querySelectorAll<HTMLElement>(".xl-lightbox, .xl-overlay:not(.is-leaving)")].pop();
		top?.click();
		return !!top;
	}

	private render(): void {
		if (VIEW === "settings") return this.settingsWindow();
		this.renderAsked = this.turning;
		if (this.turning) return;
		// remember where every scroll container is scrolled, so a re-render (e.g.
		// after ticking a habit/task) doesn't jump the view back to the top
		const scroll = this.snapshotScroll();
		this.moves.look(this.files.todo ?? "");
		// tear down any tile timers (header clock)
		this.root.querySelectorAll(".xl-tile-body").forEach((n) => n.dispatchEvent(new Event("xl-dispose")));
		const sheets = [...this.root.querySelectorAll<HTMLElement>(":scope > .xl-overlay")];
		const scrolled = sheets.map((s) => s.firstElementChild?.scrollTop ?? 0);
		clear(this.root);
		this.ensureBrand();
		this.brand?.classList.toggle("is-docked", this.docked);
		// "logo alone" phase: empty container, just the logo in the center
		if (this.logoOnly) return;
		this.root.classList.toggle("xl-intro", this.intro);
		if (!this.config.folder) {
			this.root.appendChild(this.onboarding());
			this.placeSheets(sheets, scrolled);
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
		if (this.vaultLost) this.root.appendChild(this.lostBanner());
		const arranging = this.edit && !this.badView;
		document.body.classList.toggle("xl-arranging", arranging);
		if (arranging) this.root.appendChild(this.addTileBar());
		this.body = this.pageBody();
		this.root.appendChild(this.body);
		this.placeSheets(sheets, scrolled);
		this.restoreScroll(scroll);
		// the rows move as the sheet they were edited in is almost gone
		this.moves.play(document.querySelector(".xl-overlay.is-leaving") ? 160 : 0);
	}

	/** Puts the open sheets in place. Only one that wasn't there comes in with a movement, and one
	   that is gone leaves with it; every other render finds them still. `before`: the last render's. */
	private placeSheets(before: HTMLElement[], scrolled: number[]): void {
		const place = (name: string, sheet: HTMLElement) => {
			sheet.dataset.sheet = name;
			if (before.some((b) => b.dataset.sheet === name)) sheet.classList.add("is-still");
			// one takes the other's place: the screen is dark already
			else if (before.length) sheet.classList.add("is-dimmed");
			this.root.appendChild(sheet);
		};
		const linked = !!this.config.folder;
		if (linked && this.badManager) place("bad", this.badManagerOverlay());
		if (linked && this.showSettings) place("settings", this.settingsOverlay());
		if (linked && this.editing) place("task", this.taskModal(this.editing.todo, this.editing.nest));
		if (linked && this.iconPicker) place("icon", this.iconPickerOverlay());
		if (this.importing) place("import", this.importOverlay());
		if (this.root.querySelector(":scope > .xl-overlay")) return;
		before.forEach((sheet, i) => {
			sheet.classList.remove("is-still", "is-dimmed");
			sheet.classList.add("is-leaving");
			document.body.appendChild(sheet);
			if (sheet.firstElementChild) sheet.firstElementChild.scrollTop = scrolled[i];
			window.setTimeout(() => sheet.remove(), 200);
		});
	}

	/** Snapshot the scrollTop of every scrolled element, keyed by its structural
	   path from the root. The DOM is rebuilt identically on a tick, so the paths
	   line up and the scroll position survives the re-render. */
	private snapshotScroll(from: Element = this.root): Array<[string, number]> {
		const out: Array<[string, number]> = [];
		const walk = (node: Element, path: string) => {
			for (let i = 0; i < node.children.length; i++) {
				const child = node.children[i] as HTMLElement;
				const p = `${path}/${i}`;
				if (child.scrollTop > 0) out.push([p, child.scrollTop]);
				walk(child, p);
			}
		};
		walk(from, "");
		return out;
	}

	private restoreScroll(snap: Array<[string, number]>, from: Element = this.root): void {
		for (const [path, top] of snap) {
			let node: Element | undefined = from;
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
		const create = pk.onCreate;
		const bad = pk.makes === "bad";
		const free = NF_ICONS.filter((ic) => !pk.taken?.includes(`nf-${ic.name}`));
		// the ones with an animation of their own come first
		if (bad) free.sort((a, b) => +!!motionKind(`nf-${b.name}`) - +!!motionKind(`nf-${a.name}`));
		let picked = "";
		let byHand = false;
		const nameInput = el("input", { cls: "xl-icon-search xl-cat-newname", attr: { type: "text", placeholder: bad ? T("Nome, es. dolci", "Name, e.g. sweets") : T("Nome, es. salute", "Name, e.g. health") } }) as HTMLInputElement;
		const preview = el("span", { cls: "xl-cat-preview" });
		const make = el("button", { cls: "xl-set-btn", text: T("Crea", "Create") }) as HTMLButtonElement;
		const search = el("input", { cls: "xl-icon-search", attr: { type: "text", placeholder: T("Cerca un'icona…", "Search an icon…") } }) as HTMLInputElement;
		const top = el("div", { cls: "xl-icon-top" });
		const grid = el("div", { cls: "xl-icon-grid" });
		const mark = () => {
			preview.innerHTML = iconHtml(picked, 18) ?? "";
			grid.querySelectorAll<HTMLElement>(".xl-icon-tile").forEach((t) => t.classList.toggle("is-on", t.dataset.icon === picked));
			make.disabled = !nameInput.value.trim();
		};
		const done = () => {
			const name = nameInput.value.trim();
			if (!name || !create) return;
			// closed first: making it draws the page again
			this.iconPicker = null;
			create(name, picked);
			this.render();
		};
		const draw = (filter: string) => {
			clear(grid);
			const f = filter.trim().toLowerCase();
			for (const ic of free) {
				if (f && !ic.name.includes(f) && !ic.aliases.some((a) => a.includes(f))) continue;
				const b = el("button", { cls: "xl-icon-tile xl-nf-tile", attr: { title: ic.name, "data-icon": `nf-${ic.name}` }, text: ic.glyph });
				b.onclick = () => {
					if (create) {
						picked = `nf-${ic.name}`;
						byHand = true;
						mark();
						return;
					}
					this.iconPicker = null;
					pk.onChoose?.(`nf-${ic.name}`);
					this.render();
				};
				grid.appendChild(b);
			}
			mark();
		};
		if (create) {
			panel.appendChild(el("div", { cls: "xl-tm-title", text: bad ? T("Nuovo bad habit", "New bad habit") : T("Nuova categoria", "New category") }));
			top.append(preview, nameInput);
			nameInput.oninput = () => {
				// until one is chosen by hand, the icon follows the name
				if (!byHand) picked = iconForName(nameInput.value, free) ?? picked;
				mark();
			};
			nameInput.onkeydown = (e) => {
				if (e.key === "Enter") done();
			};
			picked = `nf-${(free.find((ic) => ic.name === (bad ? "fire" : "star")) ?? free[0]).name}`;
		} else {
			const none = el("button", { cls: "xl-icon-none", text: T("Nessuna", "None") });
			none.onclick = () => {
				this.iconPicker = null;
				pk.onChoose?.("");
				this.render();
			};
			// a category always has an icon: it is what its habits are tied to
			top.append(search, ...(pk.taken ? [] : [none]));
		}
		panel.appendChild(top);
		if (create) panel.appendChild(search);
		draw("");
		search.oninput = () => draw(search.value);
		panel.appendChild(grid);
		if (create) {
			const cancel = el("button", { cls: "xl-import-cancel", text: T("Annulla", "Cancel") });
			cancel.onclick = close;
			make.onclick = done;
			panel.appendChild(el("div", { cls: "xl-import-actions" }, [make, cancel]));
		}
		overlay.appendChild(panel);
		if (create) requestAnimationFrame(() => nameInput.focus());
		else if (this.backend.platform !== "android") requestAnimationFrame(() => search.focus());
		return overlay;
	}

	/* ---------- import from TickTick (dedicated screen) ---------- */

	private importOverlay(): HTMLElement {
		const T = (i: string, e: string) => (this.config.lang === "it" ? i : e);
		const close = () => {
			this.importing = false;
			this.render();
		};
		const overlay = el("div", { cls: "xl-overlay" });
		overlay.onclick = (e) => {
			if (e.target === overlay) close();
		};
		const panel = el("div", { cls: "xl-import-modal" });
		panel.appendChild(el("div", { cls: "xl-import-title", text: T("Importa da TickTick", "Import from TickTick") }));

		const guide = tickTickGuide(this.config.lang === "it" ? "it" : "en");
		const heading = (text: string) => panel.appendChild(el("div", { cls: "xl-import-head", text }));
		const steps = (tag: "ol" | "ul", lines: string[]) => {
			const list = el(tag, { cls: "xl-import-steps" });
			for (const line of lines) list.appendChild(el("li", { text: line }));
			panel.appendChild(list);
		};
		heading(T("1 · Scarica il backup", "1 · Download the backup"));
		steps("ol", guide.get);
		const link = el("button", { cls: "xl-import-link", text: T("Dove si trova, dalla guida di TickTick →", "Where to find it, in TickTick's help →") });
		link.onclick = () => void this.backend.openUrl(TICKTICK_HELP);
		panel.appendChild(link);

		heading(T("2 · Importalo qui", "2 · Import it here"));
		panel.appendChild(el("div", { cls: "xl-import-text", text: guide.pick }));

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
			mk("append", T("Aggiungi quelle nuove", "Add the new ones")),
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

		heading(T("3 · Completa a mano", "3 · Finish by hand"));
		panel.appendChild(el("div", { cls: "xl-import-text", text: guide.extra }));
		steps("ul", guide.rest);

		// actions
		let parsed: ImportedTask[] = [];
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
			parsed = parseTickTick(text, T("Note", "Notes"));
			if (parsed.length === 0) {
				status.textContent = T(
					"Nessuna attività trovata. Assicurati che sia un backup di TickTick.",
					"No tasks found. Make sure it's a TickTick backup."
				);
				importBtn.disabled = true;
			} else {
				const lists = new Set(parsed.map((t) => t.list)).size;
				const open = parsed.filter((t) => !t.done).length;
				status.textContent = T(
					`${parsed.length} attività in ${lists} liste, ${open} ancora da fare.`,
					`${parsed.length} tasks in ${lists} lists, ${open} still to do.`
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

	private async runImport(tasks: ImportedTask[], mode: "append" | "overwrite"): Promise<void> {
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
		const existing = this.files.todo ?? "";
		const { markdown } = tasksToMarkdown(tasks, mode === "append" ? existing : "");
		const next =
			mode === "overwrite" ? `${markdown}\n` : `${existing.trimEnd()}\n\n${markdown}`.trim() + "\n";
		await this.mutate("todo", next);
		this.importing = false;
		this.render();
	}

	/* ---------- task edit popup (glass) ---------- */

	private taskModal(todo: Todo, nest?: "add" | "under"): HTMLElement {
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
		const head = el("div", { cls: "xl-tm-head" }, [el("div", { cls: "xl-tm-title", text: T("Modifica attività", "Edit task") })]);
		let pinned = todo.pinned;
		// a subtask goes where its task goes
		if (!todo.done && todo.depth === 0) {
			const pin = el("button", { cls: "xl-tm-key", text: NF.pin, attr: { type: "button" } });
			const paint = () => {
				pin.classList.toggle("is-set", pinned);
				pin.title = pinned ? T("Togli dalle fissate", "Unpin") : T("Fissa in alto", "Pin to top");
				pin.setAttribute("aria-label", pin.title);
				pin.setAttribute("aria-pressed", String(pinned));
			};
			pin.onclick = () => {
				pinned = !pinned;
				paint();
			};
			paint();
			head.appendChild(pin);
		}
		panel.appendChild(head);

		// split media embeds out of the text: edit the clean text here, manage the
		// attachments in the gallery below (recombined on save)
		const { clean, paths } = extractMedia(todo.text);
		let media = [...paths];

		const textInput = el("input", { cls: "xl-tm-text", attr: { type: "text", value: clean } }) as HTMLInputElement;
		panel.appendChild(textInput);
		const notes = el("textarea", { cls: "xl-tm-text xl-tm-notes", attr: { rows: "2", placeholder: T("Descrizione…", "Description…") } }) as HTMLTextAreaElement;
		notes.value = todo.description ?? "";
		// as tall as what is written, then it scrolls
		const fit = () => {
			notes.style.height = "auto";
			notes.style.height = `${notes.scrollHeight + 2}px`;
		};
		notes.oninput = fit;
		requestAnimationFrame(fit);
		panel.appendChild(notes);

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
		const nesting = this.nestingFields(todo, nest);
		panel.appendChild(nesting.root);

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
			const fields = { text, priority: selPrio, due: dateInput.getIso(), time: timeInput.getValue() || null, pinned };
			const line = updateTodoLine(todo, fields);
			let next = replaceLine(this.files.todo, todo.raw, () => line);
			if (notes.value.trim() !== (todo.description ?? "").trim()) next = setDescription(next, line, notes.value);
			void this.mutate("todo", nesting.apply(next, line));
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
		// on the phone the keyboard waits for a tap on the words, as in the widget's sheet
		if (nesting.first) requestAnimationFrame(() => nesting.first!.focus());
		else if (this.backend.platform !== "android") requestAnimationFrame(() => textInput.focus());
		return overlay;
	}

	/** The subtasks of the task being edited, and the task it is under: both saved with the rest. */
	private nestingFields(todo: Todo, nest?: "add" | "under") {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const root = el("div", { cls: "xl-tm-nest" });
		const icon = (name: string) => el("span", { cls: "xl-tm-nest-ico", html: iconHtml(name, 14)! });
		const all = this.data.todos;
		const name = (t: Todo) => extractMedia(t.text).clean.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") || t.text;

		// the task above it
		const before = all.slice(0, all.indexOf(todo)).reverse();
		const was = todo.depth > 0 ? before.find((t) => t.depth < todo.depth) ?? null : null;
		let under: Todo | null = was;
		const pick = el("div", { cls: "xl-tm-pick" });
		const parent = el("button", { cls: "xl-tm-under", attr: { type: "button" } });
		const paintParent = () => {
			clear(parent);
			parent.classList.toggle("is-set", !!under);
			parent.append(icon("corner-down-right"), el("span", { cls: "xl-tm-under-name", text: under ? name(under) : T("Metti sotto un'altra attività", "Put under another task") }));
			if (!under) return;
			const out = el("span", { cls: "xl-tm-under-out", text: "×", attr: { role: "button", title: T("Rendi attività a sé", "Make it a task of its own") } });
			out.onclick = (e) => {
				e.stopPropagation();
				under = null;
				paintParent();
			};
			parent.appendChild(out);
		};
		paintParent();
		const search = el("input", { cls: "xl-tm-text xl-tm-search", attr: { type: "text", placeholder: T("Cerca un'attività…", "Find a task…") } }) as HTMLInputElement;
		const found = el("div", { cls: "xl-tm-found" });
		const own = new Set(withSubtasks(all, todo));
		const fill = () => {
			clear(found);
			const q = search.value.trim().toLowerCase();
			const hits = all.filter((t) => !t.done && !own.has(t) && name(t).toLowerCase().includes(q));
			for (const t of hits.slice(0, 40)) {
				const b = el("button", { cls: "xl-tm-hit", text: name(t), attr: { type: "button" } });
				b.style.paddingLeft = `${10 + t.depth * 12}px`;
				b.onclick = () => {
					under = t;
					paintParent();
					open(false);
				};
				found.appendChild(b);
			}
			if (!hits.length) found.appendChild(el("div", { cls: "xl-tm-none", text: T("Nessuna attività", "No tasks") }));
		};
		const open = (on: boolean) => {
			pick.classList.toggle("is-open", on);
			if (on) fill();
		};
		search.oninput = fill;
		parent.onclick = () => {
			open(!pick.classList.contains("is-open"));
			if (pick.classList.contains("is-open")) search.focus();
		};
		pick.append(search, found);

		// the tasks under it
		const added: string[] = [];
		const subs = el("div", { cls: "xl-tm-subs" });
		const paintSubs = () => {
			clear(subs);
			for (const t of own) {
				if (t === todo) continue;
				const line = el("button", { cls: "xl-tm-sub", attr: { type: "button" } }, [icon("square"), el("span", { text: name(t) })]);
				line.style.marginLeft = `${(t.depth - todo.depth - 1) * 14}px`;
				line.onclick = () => {
					this.editing = { todo: t };
					this.render();
				};
				subs.appendChild(line);
			}
			added.forEach((text, i) => {
				const rm = el("span", { cls: "xl-tm-under-out", text: "×", attr: { role: "button", title: T("Togli", "Remove") } });
				rm.onclick = () => {
					added.splice(i, 1);
					paintSubs();
				};
				subs.appendChild(el("div", { cls: "xl-tm-sub is-new" }, [icon("square"), el("span", { text }), rm]));
			});
		};
		paintSubs();
		const input = el("input", { cls: "xl-tm-subadd", attr: { type: "text", placeholder: T("Aggiungi subtask…", "Add a subtask…") } }) as HTMLInputElement;
		const take = () => {
			const text = input.value.trim();
			if (text) added.push(text);
			input.value = "";
			paintSubs();
			return !!text;
		};
		input.onkeydown = (e) => {
			if (e.key === "Enter" && take()) e.stopPropagation();
		};
		root.append(subs, el("label", { cls: "xl-tm-subrow" }, [icon("plus"), input]), parent, pick);
		if (nest === "under") open(true);

		return {
			root,
			first: nest === "add" ? input : nest === "under" ? search : null,
			apply: (content: string, raw: string): string => {
				take();
				let out = content;
				if (added.length) out = addSubtasks(out, raw, added.map((text) => serializeTodo(text, Priority.None, null)));
				if (under !== was) out = under ? moveTodoBlock(out, raw, under.raw, "into") : liftTodoBlock(out, raw);
				return out;
			},
		};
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
		link.onclick = () => void this.linkVault();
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

		const own = el("button", { cls: "xl-onboard-own", text: T("Usa senza Obsidian", "Use without Obsidian") });
		own.onclick = () => void this.goWithoutVault();
		card.append(own, el("div", { cls: "xl-onboard-hint xl-onboard-ownhint", text: `${this.ownHint()} ${T("Si collegano dalle impostazioni.", "Link them from the settings.")}` }));

		// import straight from the intro — picks a vault/folder on first write if needed
		card.appendChild(el("div", { cls: "xl-onboard-import-label", text: T("importa da", "import from") }));
		const impRow = el("div", { cls: "xl-onboard-import" });
		const ttb = el("button", { cls: "xl-onboard-import-btn", text: "TickTick" });
		ttb.onclick = () => {
			this.importing = true;
			this.render();
		};
		impRow.append(ttb);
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

	/** What there is to know before going without a vault. */
	private ownHint(): string {
		return this.config.lang === "it"
			? "I dati restano nell'app. PC e telefono si sincronizzano solo quando sono sulla stessa rete Wi-Fi."
			: "Your data stays in the app. PC and phone sync only while they are on the same Wi-Fi.";
	}

	/** Pick a vault: its xyz.log folder, wherever it is, or a new one inside Obsidian's
	    attachment folder. What was done without a vault goes into it. */
	private async linkVault(): Promise<void> {
		const vault = await this.backend.pickFolder();
		if (!vault) return;
		const path = (await this.backend.locateDataFolder(vault)) ?? (await this.backend.createDataFolderInVault(vault));
		if (this.config.local) await this.backend.joinVault(path);
		this.config.local = false;
		await this.setFolder(path);
	}

	private async goWithoutVault(): Promise<void> {
		const path = await this.backend.leaveVault();
		this.config.local = true;
		await this.setFolder(path);
	}

	/** Set the resolved data folder and switch to the app. */
	private async setFolder(path: string): Promise<void> {
		this.config.folder = path;
		this.saveConfig();
		await this.refreshAccent();
		await this.loadData();
		this.render();
	}

	/** the bar goes at once (set by setupAutoHide) */
	private hideBar: () => void = () => {};

	private setLockView(on: boolean): void {
		this.config.lockView = on;
		this.saveConfig();
		this.hideBar();
		this.render();
	}

	/** ✎ and ⚙: in the bar, or in the tasks' heading when the view is pinned. */
	private chromeKeys(): HTMLElement[] {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const edit = el("button", { cls: `xl-icon-btn ${this.edit ? "is-on" : ""}`, text: this.edit ? "✓" : "✎", attr: { type: "button", title: T("Modifica layout", "Edit layout") } });
		edit.onclick = () => {
			this.edit = !this.edit;
			this.render();
		};
		const gear = el("button", { cls: "xl-icon-btn", text: "⚙", attr: { type: "button", title: T("Impostazioni", "Settings") } });
		gear.onclick = () => void this.openSettings();
		// the layout editor is for the modular desktop grid; mobile has fixed tabs
		return this.backend.platform === "android" ? [gear] : [edit, gear];
	}

	/** The view is pinned and has no bar: its keys go at the end of the tasks' heading, or of the
	    first one there is. */
	private keysInHeading(page: HTMLElement): void {
		const keys = el("div", { cls: "xl-head-keys" }, this.chromeKeys());
		const title = page.querySelector("[data-tile=todos] .xl-section-title") ?? page.querySelector(".xl-section-title");
		if (title?.parentElement?.classList.contains("xl-section-head")) return title.parentElement.append(keys);
		const head = el("div", { cls: "xl-section-head" });
		if (title) title.replaceWith(head);
		else (page.querySelector(".xl-tile-body") ?? page).prepend(head);
		head.append(title ?? el("span", { cls: "xl-section-title" }), keys);
	}

	private topBar(): HTMLElement {
		const bar = el("div", { cls: "xl-topbar" });
		// Drag the window from the bar. Not with `app-region: drag`: over such a region
		// Windows keeps the mouse to itself and the page believes the pointer has left.
		bar.addEventListener("pointerdown", (e) => {
			if (e.button !== 0 || (e.target as Element).closest("button, input, select")) return;
			this.dragging = true;
			void this.backend.startDrag();
		});
		// the name leaves space on the left where the intro logo "solidifies"
		bar.appendChild(el("div", { cls: "xl-logo", text: "xyz.log" }));

		const tabs = el("div", { cls: "xl-tabs" });
		this.config.tabs.forEach((t, i) => {
			const tab = el("button", { cls: `xl-tab ${!this.badView && i === this.activeTab ? "is-active" : ""}`, text: t.name });
			tab.onclick = () => {
				if (!this.edit) return turnPage(this.body, i, this.pages);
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
			if (android) return turnPage(this.body, this.config.tabs.length, this.pages);
			// desktop: open the editor (the dock is toggled by the checkbox)
			this.badManager = true;
			this.render();
		};
		tabs.appendChild(badTab);
		bar.appendChild(tabs);

		const actions = el("div", { cls: "xl-actions" });
		if (!android) {
			const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
			const on = this.config.lockView;
			const pin = el("button", {
				cls: "xl-tab xl-tab-lock",
				attr: { type: "button", "aria-pressed": String(on), title: T("Resta su questa vista e nascondi questa barra. Si toglie dalle impostazioni (⚙)", "Stay on this view and hide this bar. To undo it, open the settings (⚙)") },
			}, [
				el("span", { cls: `xl-tab-check ${on ? "is-on" : ""}`, text: on ? "✓" : "" }),
				el("span", { text: T("Fissa questa vista", "Pin this view") }),
			]);
			pin.onclick = () => this.setLockView(!this.config.lockView);
			actions.append(pin);
		}
		actions.append(...this.chromeKeys(), ...this.winButtons());
		bar.appendChild(actions);
		return bar;
	}

	private addTileBar(): HTMLElement {
		const bar = el("div", { cls: "xl-addtile" });
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		bar.appendChild(
			el("div", {
				cls: "xl-addtile-hint",
				text: T(
					"Stai modificando il layout di questa vista: trascina i riquadri per spostarli, W e H ne cambiano larghezza e altezza, ✕ li toglie. ✓ in alto per finire.",
					"You are arranging this view: drag the tiles to move them, W and H set their width and height, ✕ removes them. ✓ at the top when you are done."
				),
			})
		);
		bar.appendChild(el("span", { cls: "xl-addtile-label", text: T("Aggiungi:", "Add:") }));
		(Object.keys(TILE_META) as TileType[]).forEach((type) => {
			const meta = TILE_META[type];
			const btn = el("button", { cls: "xl-addtile-btn", html: iconHtml(meta.icon, 13)! });
			btn.appendChild(el("span", { text: this.config.lang === "it" ? meta.it : meta.en }));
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
		const grid = el("div", { cls: `xl-grid ${this.edit ? "is-edit" : ""}` });
		grid.style.gridTemplateColumns = `repeat(${COLS}, 1fr)`;
		const tiles = this.tab().tiles;
		tiles.forEach((tile, i) => grid.appendChild(this.tileEl(tile, i)));
		if (tiles.length === 0) {
			grid.appendChild(el("div", { cls: "xl-empty", text: this.config.lang === "it" ? "Nessun riquadro. Attiva ✎ e aggiungine uno." : "No tiles. Enable ✎ and add one." }));
		}
		return grid;
	}

	private tileEl(tile: Tile, index: number): HTMLElement {
		const node = el("div", { cls: "xl-tile", attr: { "data-tile": tile.type } });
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

	/** The sections one beside the other: `config.tabs`, then on the phone the bad habits. */
	private readonly pages: PagerHost = {
		index: () => (this.badView ? this.config.tabs.length : this.activeTab),
		count: () => this.config.tabs.length + (this.backend.platform === "android" ? 1 : 0),
		build: (i) => {
			const [bad, tab] = [this.badView, this.activeTab];
			this.showPage(i);
			const page = this.pageBody();
			this.badView = bad;
			this.activeTab = tab;
			// where it was left
			requestAnimationFrame(() => this.restoreScroll(this.pageScroll.get(i) ?? [], page));
			return page;
		},
		tabs: () => [...this.root.querySelectorAll<HTMLElement>(".xl-topbar .xl-tab:not(.xl-tab-add)")],
		begin: () => {
			this.turning = true;
			this.pageScroll.set(this.pages.index(), this.snapshotScroll(this.body));
		},
		end: (i, page, changed) => {
			this.turning = false;
			this.body = page;
			if (changed) {
				this.showPage(i);
				this.config.activeTab = this.activeTab;
				this.saveConfig();
			}
			if (this.renderAsked) this.render();
		},
		commit: () => buzz(8),
	};
	/** the page on screen */
	private body!: HTMLElement;
	/** a page is on the move: what would redraw it waits */
	private turning = false;
	private renderAsked = false;
	private readonly pageScroll = new Map<number, Array<[string, number]>>();

	private showPage(i: number): void {
		this.badView = i >= this.config.tabs.length;
		if (!this.badView) this.activeTab = i;
	}

	/** What is under the bar. */
	private pageBody(): HTMLElement {
		const t = this.tab();
		let page: HTMLElement;
		if (this.badView) {
			// the phone's Bad habits tab
			page = this.badPanel(true);
			page.classList.add("xl-badpanel-full");
		} else if (!this.edit && t.tiles.length >= 2) {
			// a multi-tile tab (the Overview) uses the resizable split + bad-habits dock;
			// single-tile tabs (and edit mode) keep the plain grid
			page = this.overviewBody(t.tiles);
		} else page = this.grid();
		if (this.config.lockView && !this.edit && this.backend.platform !== "android") this.keysInHeading(page);
		if (!this.edit) attachPager(page, this.pages);
		return page;
	}

	/* ---------- settings ---------- */

	private settingsOverlay(): HTMLElement {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const overlay = el("div", { cls: "xl-overlay" });
		overlay.onclick = (e) => {
			if (e.target === overlay) {
				this.showSettings = false;
				this.render();
			}
		};
		const panel = this.settingsPanel();
		panel.prepend(el("h2", { cls: "xl-settings-title", text: "Setup" }));
		const close = el("button", { cls: "xl-set-close", text: T("Chiudi", "Close") });
		close.onclick = () => {
			this.showSettings = false;
			this.render();
		};
		panel.appendChild(close);
		overlay.appendChild(panel);
		return overlay;
	}

	private gapRows(moving?: (key: "taskGap" | "habitGap") => void): HTMLElement[] {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const gap = (key: "taskGap" | "habitGap", label: string) =>
			this.sliderRow(label, this.config[key], 0, 12, (v) => {
				this.config[key] = v;
				this.applyTheme();
				this.backend.previewConfig(this.config);
				moving?.(key);
			}, () => this.saveConfig(), " px");
		return [gap("taskGap", T("Spazio tra i task", "Task spacing")), gap("habitGap", T("Spazio tra gli habit", "Habit spacing"))];
	}

	/** Phone: the row spacing in a low panel, with the list in full sight above it. */
	private fitRows(): void {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		this.showSettings = false;
		this.badView = false;
		this.render();
		document.querySelector(".xl-fit")?.remove();
		const show = (key: "taskGap" | "habitGap") => {
			// the list that changes is the one to look at
			const page = key === "taskGap" ? 0 : 1;
			if (this.pages.index() !== page) turnPage(this.body, page, this.pages);
		};
		const bar = el("div", { cls: "xl-fit" }, this.gapRows(show));
		const close = () => {
			bar.classList.add("is-leaving");
			window.setTimeout(() => bar.remove(), 200);
		};
		const reset = el("button", { cls: "xl-set-btn", text: T("Predefinito", "Default") });
		reset.onclick = () => {
			this.config.taskGap = this.config.habitGap = 3;
			this.applyTheme();
			this.saveConfig();
			bar.querySelectorAll(".xl-set-row").forEach((r) => r.remove());
			bar.prepend(...this.gapRows(show));
		};
		const done = el("button", { cls: "xl-set-btn xl-fit-done", text: T("Fatto", "Done") });
		done.onclick = close;
		bar.appendChild(el("div", { cls: "xl-fit-keys" }, [reset, done]));
		document.body.appendChild(bar);
	}

	/** Every setting, in the sheet on the phone and in its own window on the PC. */
	private settingsPanel(): HTMLElement {
		const lang = this.config.lang;
		const T = (it: string, en: string) => (lang === "it" ? it : en);
		const panel = el("div", { cls: "xl-settings" });

		// data folder
		const folderRow = el("div", { cls: "xl-set-row" });
		folderRow.appendChild(el("span", { cls: "xl-set-label", text: T("Cartella dati", "Data folder") }));
		const local = this.config.local;
		const here = this.backend.platform === "android" ? T("su questo telefono", "on this phone") : T("su questo PC", "on this PC");
		const folderVal = el("span", { cls: "xl-set-folder", text: local ? here : this.config.folder || T("(non impostata)", "(not set)") });
		const pick = el("button", { cls: "xl-set-btn", text: T("Scegli…", "Pick…") });
		pick.onclick = async () => {
			const f = await this.pickVault();
			if (f) folderVal.textContent = f;
		};
		folderRow.append(folderVal);
		if (!local) folderRow.append(pick);
		panel.appendChild(folderRow);

		if (this.config.folder && !local) {
			const unlinkRow = el("div", { cls: "xl-set-row" });
			unlinkRow.appendChild(el("span", { cls: "xl-set-label", text: T("Scollega il vault", "Unlink vault") }));
			const unlink = el("button", { cls: "xl-set-btn xl-set-danger", text: T("Scollega", "Unlink") });
			unlink.onclick = () => {
				this.config.folder = "";
				if (VIEW === "settings") {
					void this.backend.setConfig(this.config).then(() => this.backend.closeSettings());
					return;
				}
				this.saveConfig();
				this.showSettings = false;
				this.render();
			};
			unlinkRow.appendChild(unlink);
			panel.appendChild(unlinkRow);
		}

		this.syncRows(panel);

		if (this.config.folder) {
			const own = this.toggleRow(T("Usa senza Obsidian", "Use without Obsidian"), local, (on) => {
				// a choice called off, or one that failed, puts the key back
				void (on ? this.goWithoutVault() : this.linkVault()).catch((e) => console.error("data folder", e)).finally(() => this.render());
			});
			own.classList.add("is-small");
			panel.append(own, el("div", { cls: "xl-set-hint", text: this.ownHint() }));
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
					["neutral", T("Neutro (predefinito)", "Neutral (default)")],
					...(local ? [] : [["obsidian", "Obsidian"] as [string, string]]),
					["windows", "Windows"],
					["custom", T("Personalizzato", "Custom")],
				].filter(([v]) => v !== "windows" || this.backend.platform !== "android") as [string, string][],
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
				this.backend.previewConfig(this.config);
			};
			color.onchange = () => this.saveConfig();
			accentRow.appendChild(color);
			panel.appendChild(accentRow);
		}
		if (this.backend.platform === "android") {
			panel.appendChild(this.widgetRow(T("Impostazioni widget", "Widget settings"), T("Apri", "Open")));
		}

		// how far apart the rows are, each list on its own
		if (this.backend.platform === "android") {
			const row = el("div", { cls: "xl-set-row" });
			const open = el("button", { cls: "xl-set-btn", text: T("Regola", "Adjust") });
			open.onclick = () => this.fitRows();
			row.append(el("span", { cls: "xl-set-label", text: T("Spazio tra le righe", "Row spacing") }), open);
			panel.appendChild(row);
		} else panel.append(...this.gapRows());
		panel.appendChild(
			this.toggleRow(T("Animazione del logo all'avvio", "Logo animation at start"), this.config.bootAnim, (on) => {
				this.config.bootAnim = on;
				this.saveConfig();
			})
		);

		// desktop window chrome: background opacity, pin-to-desktop gadget, start on
		// boot — none of these apply to a full-screen Android app
		if (this.backend.platform !== "android") {
			// opacità
			panel.appendChild(
				this.sliderRow(T("Opacità sfondo", "Background opacity"), this.config.opacity, 20, 100, (v) => {
					this.config.opacity = v;
					this.applyTheme();
					this.backend.previewConfig(this.config);
					void this.backend.setOpacity(v);
				}, () => this.saveConfig())
			);

			panel.appendChild(
				this.toggleRow(T("Fissa la vista, senza barra in alto", "Pin the view, without the top bar"), this.config.lockView, (on) => {
					this.config.lockView = on;
					this.saveConfig();
				})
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
				if (VIEW === "settings") return; // the widget has the tasks, and does it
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
					"L'orario dopo mezzanotte in cui il giorno finisce per abitudini e vizi (00:00 = mezzanotte). Vale su tutti i tuoi dispositivi, come lingua, formato data e ordine delle attività.",
					"The after-midnight time the day ends for habits and bad habits (00:00 = midnight). The same on all your devices, like the language, the date format and the order of the tasks."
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
			if (VIEW === "settings") {
				void this.backend.requestImport().then(() => this.backend.closeSettings());
				return;
			}
			this.importing = true;
			this.render();
		};
		impButtons.append(ttBtn);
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
		return panel;
	}

	/** Pick another vault folder and load it. */
	private async pickVault(): Promise<string | null> {
		const picked = await this.backend.pickFolder();
		if (!picked) return null;
		// Android hands back the vault's root: the data folder is somewhere inside
		const folder =
			this.backend.platform === "android"
				? ((await this.backend.locateDataFolder(picked)) ?? (await this.backend.createDataFolderInVault(picked)))
				: picked;
		this.config.folder = folder;
		this.saveConfig();
		await this.reload();
		return folder;
	}

	/** The linked folder is gone: say so and offer to link it again. */
	private lostBanner(): HTMLElement {
		const it = this.config.lang === "it";
		const btn = el("button", { cls: "xl-set-btn", text: it ? "Ricollega" : "Link again" });
		btn.onclick = () => void this.pickVault();
		return el("div", { cls: "xl-lost", attr: { role: "alert" } }, [
			el("span", { text: it ? "La cartella del vault è stata spostata o rinominata." : "The vault folder was moved or renamed." }),
			btn,
		]);
	}

	/** Settings: how the two devices stay in step. */
	private syncRows(panel: HTMLElement): void {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		const android = this.backend.platform === "android";
		const other = android ? T("PC", "PC") : T("telefono", "phone");
		const { local } = this.config;
		const box = el("div");
		let last = "";
		const paint = async () => {
			const s = await this.backend.linkStatus();
			if (!s) return;
			// the same as before: don't take the field away from who is typing in it
			const now = JSON.stringify({ ...s, lastSync: 0 });
			if (now === last) return;
			last = now;
			clear(box);
			box.appendChild(
				this.toggleRow(T("Sync istantaneo in Wi-Fi", "Instant sync over Wi-Fi"), s.enabled, (on) => {
					void this.backend.linkEnable(on).then(paint);
				})
			);
			const hint = (text: string) => box.appendChild(el("div", { cls: "xl-set-hint", text }));
			if (s.enabled && s.state === "connected") hint(T(`Collegato a ${s.device || other}.`, `Connected to ${s.device || other}.`));
			else if (local)
				hint(
					!s.enabled
						? T("Spento: le modifiche restano su questo dispositivo.", "Off: changes stay on this device.")
						: T(`In cerca del ${other} sulla stessa rete Wi-Fi.`, `Looking for your ${other} on the same Wi-Fi.`)
				);
			else
				hint(
					!s.enabled
						? T("Spento: le modifiche viaggiano solo con il sync del vault.", "Off: changes travel only with the vault's own sync.")
						: T(
								`In cerca del ${other}. Intanto le modifiche viaggiano con il sync del vault.`,
								`Looking for your ${other}. Meanwhile changes travel with the vault's own sync.`
							)
				);
			if (!android) return void this.codeRows(box, s.code ?? "", hint);
			if (!local || (s.enabled && s.state === "connected")) return;

			// a phone without the vault: the PC's key comes with the code the PC shows
			const code = el("input", {
				cls: "xl-set-input xl-pair-in",
				attr: { type: "text", maxlength: "9", placeholder: "ABCD-EFGH", autocapitalize: "characters", autocomplete: "off", spellcheck: "false", "aria-label": T("Codice del PC", "The PC's code") },
			}) as HTMLInputElement;
			const go = el("button", { cls: "xl-set-btn", text: s.pairing ? T("Cerco…", "Looking…") : T("Collega", "Link") }) as HTMLButtonElement;
			go.disabled = !!s.pairing;
			go.onclick = async () => {
				const typed = code.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
				if (typed.length !== 8) return code.focus();
				await this.backend.pairWith(typed);
				code.blur();
				await paint();
			};
			code.onkeydown = (e) => e.key === "Enter" && go.click();
			const row = el("div", { cls: "xl-set-row is-small" });
			row.append(el("span", { cls: "xl-set-label", text: T("Codice del PC", "The PC's code") }), code, go);
			box.appendChild(row);
			hint(
				s.pairing
					? T("Cerco il PC che mostra questo codice…", "Looking for the PC that shows this code…")
					: s.pairFailed
						? T("Nessun PC con questo codice. Controlla che siate sulla stessa rete Wi-Fi e che il codice sia ancora sullo schermo.", "No PC with this code. Check that both are on the same Wi-Fi and that the code is still on the screen.")
						: s.paired
							? T("Il codice serve solo per collegare un altro PC.", "The code is only needed to link another PC.")
							: T("Lo mostra xyz.log sul PC: Impostazioni, Collega un telefono senza Obsidian.", "xyz.log shows it on the PC: Settings, Link a phone without Obsidian.")
			);
		};
		void paint();
		this.onLink = () => void paint();
		panel.appendChild(box);
	}

	/** PC: the code for a phone that doesn't have the vault. */
	private codeRows(box: HTMLElement, code: string, hint: (text: string) => void): void {
		const T = (it: string, en: string) => (this.config.lang === "it" ? it : en);
		if (!this.config.folder) return;
		const row = el("div", { cls: "xl-set-row is-small" });
		const btn = el("button", { cls: "xl-set-btn", text: code ? T("Annulla", "Cancel") : T("Mostra codice", "Show code") });
		btn.onclick = () => void (code ? this.backend.pairStop() : this.backend.pairStart()).then(() => this.onLink?.());
		row.append(el("span", { cls: "xl-set-label", text: T("Collega un telefono senza Obsidian", "Link a phone without Obsidian") }), btn);
		box.appendChild(row);
		if (!code) return;
		box.appendChild(el("div", { cls: "xl-pair-code", text: `${code.slice(0, 4)}-${code.slice(4)}` }));
		hint(
			T(
				"Scrivilo nelle impostazioni di xyz.log sul telefono, sulla stessa rete Wi-Fi. Vale 5 minuti.",
				"Type it in xyz.log's settings on the phone, on the same Wi-Fi. Good for 5 minutes."
			)
		);
	}

	/** Android: a row that opens the options of the home-screen widgets */
	private widgetRow(label: string, action: string): HTMLElement {
		const row = el("div", { cls: "xl-set-row" });
		const btn = el("button", { cls: "xl-set-btn", text: action });
		btn.onclick = () => void this.backend.widgetSettings();
		row.append(el("span", { cls: "xl-set-label", text: label }), btn);
		return row;
	}
	/** repaints the sync rows while Settings is open */
	private onLink: (() => void) | null = null;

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

	private sliderRow(label: string, value: number, min: number, max: number, onInput: (v: number) => void, onDone: () => void, unit = "%"): HTMLElement {
		const row = el("div", { cls: "xl-set-row" });
		row.appendChild(el("span", { cls: "xl-set-label", text: `${label}: ${value}${unit}` }));
		const range = el("input", { attr: { type: "range", min: String(min), max: String(max), value: String(value) } }) as HTMLInputElement;
		const fill = () => range.style.setProperty("--at", `${((Number(range.value) - min) / (max - min)) * 100}%`);
		fill();
		range.oninput = () => {
			fill();
			(row.firstChild as HTMLElement).textContent = `${label}: ${range.value}${unit}`;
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
installPress();
const app = new App(rootEl);
void app.init();
