import {
	appendEvent,
	countToday,
	dayEndMinutes,
	Habit,
	HabitLog,
	lastEventTs,
	logicalToday,
	parseBadHabits,
	parseLastEvents,
	parseLog,
	removeLastEvent,
} from "@xyzlog/core";
import { createBackend, type Backend } from "./backend";
import { clear, el } from "./dom";
import { lucideSvg } from "./icons";
import type { AppConfig } from "./layout";

/**
 * The docked "bad habits" strip: a thin always-on panel that sits under the main
 * widget and shows *all* bad habits side by side — each a glass cell with today's
 * count (click +1 / −1) and a live "time since last" timer. When the window is
 * narrower than its content the row scrolls horizontally rather than squashing.
 *
 * It is its own frontend entry (strip.html) sharing the core parser and the Tauri
 * backend with the main window, so a +1 here lands in the same `Habit Log.md` and
 * the main window picks it up through the file watcher.
 */
class Strip {
	private backend: Backend = createBackend();
	private config!: AppConfig;
	private root: HTMLElement;
	private logText = "";
	private bad: Habit[] = [];
	private log: HabitLog = new Map();
	private lastEvent = new Map<string, string>();
	/** per-habit timer <span>, refreshed once a second without a re-render */
	private timers = new Map<string, HTMLElement>();

	constructor(root: HTMLElement) {
		this.root = root;
	}

	async init(): Promise<void> {
		this.config = await this.backend.getConfig();
		this.applyTheme();
		this.backend.onFilesChanged(() => void this.reload());
		await this.reload();
		// one ticker drives every "time since last" counter
		window.setInterval(() => this.tick(), 1000);
	}

	private async reload(): Promise<void> {
		const files = await this.backend.readFiles();
		this.logText = files.log;
		this.bad = parseBadHabits(files.habits);
		this.log = parseLog(files.log);
		this.lastEvent = parseLastEvents(files.log);
		this.render();
	}

	private applyTheme(): void {
		const r = document.documentElement;
		r.style.setProperty("--xl-accent", this.config.accent);
		r.style.setProperty("--xl-opacity", String(this.config.opacity / 100));
		document.documentElement.lang = this.config.lang;
	}

	/** logical "today" for bad habits, honouring the custom end-of-day time */
	private today(): string {
		return logicalToday(dayEndMinutes(this.config.dayEnd));
	}

	private async bump(id: string, delta: 1 | -1): Promise<void> {
		const today = this.today();
		const next =
			delta > 0
				? appendEvent(this.logText, today, id, nowHHMM())
				: removeLastEvent(this.logText, today, id);
		if (next === this.logText) return;
		this.logText = next;
		await this.backend.writeFile("log", next);
		this.log = parseLog(next);
		this.lastEvent = parseLastEvents(next);
		this.render();
	}

	private render(): void {
		clear(this.root);
		this.timers.clear();
		if (!this.bad.length) {
			this.root.appendChild(el("div", { cls: "xl-bhstrip-empty", text: "No bad habits" }));
			return;
		}
		const today = this.today();
		const row = el("div", { cls: "xl-bhstrip-row" });
		for (const h of this.bad) {
			const count = countToday(this.log, h.id, today);
			const over = h.limit > 0 && count > h.limit;

			const glyph = h.icon ? lucideSvg(h.icon, 18) : null;
			const icon = glyph
				? el("span", { cls: "xl-bhstrip-ico", html: glyph })
				: el("span", { cls: "xl-bhstrip-ico", text: h.emoji || h.name.slice(0, 1) });

			const timer = el("span", { cls: "xl-bhstrip-timer", text: sinceLabel(lastEventTs(this.lastEvent, h.id)) });
			this.timers.set(h.id, timer);

			const minus = el("button", { cls: "xl-bhstrip-btn", text: "−", attr: { title: "−1", "aria-label": `${h.name} minus one` } });
			minus.addEventListener("click", () => void this.bump(h.id, -1));
			const plus = el("button", { cls: "xl-bhstrip-btn xl-bhstrip-btn-plus", text: "+", attr: { title: "+1", "aria-label": `${h.name} plus one` } });
			plus.addEventListener("click", () => void this.bump(h.id, 1));

			const cell = el("div", { cls: `xl-bhstrip-cell${over ? " is-over" : ""}` }, [
				el("div", { cls: "xl-bhstrip-head" }, [icon, el("span", { cls: "xl-bhstrip-name", text: h.name })]),
				timer,
				el("div", { cls: "xl-bhstrip-count-row" }, [
					minus,
					el("span", { cls: "xl-bhstrip-count", text: h.limit > 0 ? `${count} / ${h.limit}` : String(count) }),
					plus,
				]),
			]);
			row.appendChild(cell);
		}
		this.root.appendChild(row);
	}

	/** refresh just the timer labels — no DOM rebuild, so it's cheap at 1 Hz */
	private tick(): void {
		for (const [id, span] of this.timers) {
			span.textContent = sinceLabel(lastEventTs(this.lastEvent, id));
		}
	}
}

/** "HH:mm" for the current local time (bad-habit events carry a time). */
function nowHHMM(): string {
	const d = new Date();
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * "time since last", counting up like the user's home-screen tile: total hours
 * (can exceed 24), then minutes and seconds — e.g. `113:13:22`. Null = never.
 */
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

const root = document.getElementById("strip");
if (root) void new Strip(root).init();
