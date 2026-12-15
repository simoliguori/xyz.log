import type { Reminder } from "@xyzlog/core";
import type { AppConfig, TabLayout } from "./layout";
import { defaultBadStrip, defaultTabs } from "./layout";

/** The three tracker files as raw text: parsing happens in the core, on the
   frontend side, so the logic stays single and shared. */
export interface VaultFiles {
	habits: string;
	log: string;
	todo: string;
}

export type FileKey = "habits" | "log" | "todo";

export interface Backend {
	readFiles(): Promise<VaultFiles>;
	writeFile(which: FileKey, content: string): Promise<void>;
	/** copy picked bytes into the vault's `attachments/` folder; returns the
	   vault-relative path (e.g. "attachments/photo.png") to embed in a task/note */
	attachMedia(name: string, bytes: number[]): Promise<string>;
	/** a displayable URL (data: or asset) for a vault-relative attachment path */
	mediaSrc(rel: string): Promise<string>;
	getConfig(): Promise<AppConfig>;
	setConfig(cfg: AppConfig): Promise<void>;
	pickFolder(): Promise<string | null>;
	/** look for an "xyz.log" folder inside the vault; null if there's none */
	locateDataFolder(vault: string): Promise<string | null>;
	/** create `<parent>/xyz.log` with the tracker files; returns the path */
	createDataFolder(parent: string): Promise<string>;
	/** create the data folder inside the vault's Obsidian attachment folder
	    (`<vault>/<attachmentFolderPath>/xyz.log`); returns the path */
	createDataFolderInVault(vault: string): Promise<string>;
	/** notify the backend when one of the files changes (external edit / sync) */
	onFilesChanged(cb: () => void): void;
	/** fires when a reminder notification is shown, so the UI can play a sound */
	onReminderFired(cb: () => void): void;
	/** cross-window: the strip asks the main window to open the bad-habits manager */
	onOpenBadManager(cb: () => void): void;
	/** cross-window: quick-add a bad habit (payload = its name) from the strip */
	onQuickAddBad(cb: (name: string) => void): void;
	/** emitted by the strip to open the manager popup on the main window */
	requestBadManager(): Promise<void>;
	/** emitted by the strip to quick-add a bad habit by name */
	requestAddBad(name: string): Promise<void>;
	/** hand the backend the list of reminders to schedule as notifications */
	syncReminders(reminders: Reminder[]): Promise<void>;
	/** show a notification right away (used by the "Test notification" button) */
	notify(title: string, body: string): Promise<void>;
	setOpacity(pct: number): Promise<void>;
	setPinned(on: boolean): Promise<void>;
	/** show or hide the docked bad-habits strip window */
	setBadStrip(on: boolean): Promise<void>;
	setAutostart(on: boolean): Promise<void>;
	/** open a vault note (path without `.md`, relative to the vault) in Obsidian */
	openNote(source: string): Promise<void>;
	/** open an http(s) URL in the user's default browser (import help links) */
	openUrl(url: string): Promise<void>;
	/** size the window to the onboarding layout (on, measured w×h) or the normal widget (off) */
	setOnboarding(on: boolean, width?: number, height?: number): Promise<void>;
	/** Obsidian's current accent color (from appearance.json), or null */
	obsidianAccent(): Promise<string | null>;
	/** Windows' current accent color as #rrggbb, or null */
	windowsAccent(): Promise<string | null>;
	minimizeWindow(): Promise<void>;
	closeWindow(): Promise<void>;
	readonly isReal: boolean;
	/** which host the UI is running in — gates desktop-only chrome/behaviour */
	readonly platform: "tauri" | "android" | "mock";
}

const DEFAULT_CONFIG = (): AppConfig => ({
	folder: "",
	lang: "en",
	dateFormat: "dmy",
	accent: "#44437a",
	opacity: 95,
	pinned: false,
	autostart: true,
	notifications: true,
	accentSource: "obsidian",
	syncAccent: true,
	notifSound: "chime",
	todoSort: "date",
	todoDraggable: false,
	overdueTop: false,
	dayEnd: "00:00",
	activeTab: 0,
	tabs: defaultTabs(),
	badStrip: defaultBadStrip(),
});

/* ------------------------------------------------------------------ */
/* Real backend (Tauri): invokes the Rust commands in src-tauri.       */
/* ------------------------------------------------------------------ */

function isTauri(): boolean {
	return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

class TauriBackend implements Backend {
	readonly isReal = true;
	readonly platform = "tauri" as const;
	private invoke!: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
	private ready: Promise<void>;

	constructor() {
		this.ready = (async () => {
			const core = await import("@tauri-apps/api/core");
			const event = await import("@tauri-apps/api/event");
			this.invoke = core.invoke;
			// the backend emits "vault-changed" when a file changes on disk
			this.changeEvent = event.listen;
			this.emitEvent = event.emit;
			this.listenPayload = (name, cb) => event.listen(name, (e) => cb(e.payload as never));
		})();
	}

	private changeEvent!: (
		name: string,
		cb: () => void
	) => Promise<() => void>;
	private emitEvent!: (name: string, payload?: unknown) => Promise<void>;
	private listenPayload!: <T>(name: string, cb: (p: T) => void) => Promise<() => void>;

	async readFiles(): Promise<VaultFiles> {
		await this.ready;
		return this.invoke<VaultFiles>("read_files");
	}
	async writeFile(which: FileKey, content: string): Promise<void> {
		await this.ready;
		await this.invoke("write_file", { which, content });
	}
	async attachMedia(name: string, bytes: number[]): Promise<string> {
		await this.ready;
		return this.invoke<string>("attach_media", { name, data: bytes });
	}
	async mediaSrc(rel: string): Promise<string> {
		await this.ready;
		return this.invoke<string>("media_data_url", { rel });
	}
	async getConfig(): Promise<AppConfig> {
		await this.ready;
		const cfg = await this.invoke<Partial<AppConfig>>("get_config");
		return {
			...DEFAULT_CONFIG(),
			...cfg,
			tabs: cfg.tabs?.length ? cfg.tabs : defaultTabs(),
			badStrip: { ...defaultBadStrip(), ...cfg.badStrip },
		};
	}
	async setConfig(cfg: AppConfig): Promise<void> {
		await this.ready;
		await this.invoke("set_config", { cfg });
	}
	async pickFolder(): Promise<string | null> {
		await this.ready;
		return this.invoke<string | null>("pick_folder");
	}
	async locateDataFolder(vault: string): Promise<string | null> {
		await this.ready;
		return this.invoke<string | null>("locate_data_folder", { vault });
	}
	async createDataFolder(parent: string): Promise<string> {
		await this.ready;
		return this.invoke<string>("create_data_folder", { parent });
	}
	async createDataFolderInVault(vault: string): Promise<string> {
		await this.ready;
		return this.invoke<string>("create_data_folder_in_vault", { vault });
	}
	onFilesChanged(cb: () => void): void {
		void this.ready.then(() => this.changeEvent("vault-changed", cb));
	}
	onReminderFired(cb: () => void): void {
		void this.ready.then(() => this.changeEvent("reminder-fired", cb));
	}
	onOpenBadManager(cb: () => void): void {
		void this.ready.then(() => this.changeEvent("bad-manage", cb));
	}
	onQuickAddBad(cb: (name: string) => void): void {
		void this.ready.then(() => this.listenPayload<string>("bad-add", cb));
	}
	async requestBadManager(): Promise<void> {
		await this.ready;
		await this.emitEvent("bad-manage");
	}
	async requestAddBad(name: string): Promise<void> {
		await this.ready;
		await this.emitEvent("bad-add", name);
	}
	async syncReminders(reminders: Reminder[]): Promise<void> {
		await this.ready;
		await this.invoke("sync_reminders", { reminders });
	}
	async notify(title: string, body: string): Promise<void> {
		await this.ready;
		await this.invoke("notify_now", { title, body });
	}
	async setOpacity(pct: number): Promise<void> {
		await this.ready;
		await this.invoke("set_opacity", { pct });
	}
	async setPinned(on: boolean): Promise<void> {
		await this.ready;
		await this.invoke("set_pinned", { on });
	}
	async setBadStrip(on: boolean): Promise<void> {
		await this.ready;
		await this.invoke("set_bad_strip", { on });
	}
	async setAutostart(on: boolean): Promise<void> {
		await this.ready;
		await this.invoke("set_autostart", { on });
	}
	async obsidianAccent(): Promise<string | null> {
		await this.ready;
		return this.invoke<string | null>("obsidian_accent");
	}
	async windowsAccent(): Promise<string | null> {
		await this.ready;
		return this.invoke<string | null>("windows_accent");
	}
	async openNote(source: string): Promise<void> {
		await this.ready;
		await this.invoke("open_note", { note: source });
	}
	async openUrl(url: string): Promise<void> {
		await this.ready;
		await this.invoke("open_url", { url });
	}
	async setOnboarding(on: boolean, width = 0, height = 0): Promise<void> {
		await this.ready;
		await this.invoke("set_onboard_window", { on, width, height });
	}
	async minimizeWindow(): Promise<void> {
		await this.ready;
		await this.invoke("minimize_window");
	}
	async closeWindow(): Promise<void> {
		await this.ready;
		await this.invoke("close_window");
	}
}

/* ------------------------------------------------------------------ */
/* Mock backend (browser): in-memory sample data + localStorage, to try */
/* out the interface without the native app.                            */
/* ------------------------------------------------------------------ */

const SAMPLE: VaultFiles = {
	habits: `---
habits:
  - id: meditation
    name: Meditation
    icon: lucide-flower
    reminders: ["08:00"]
  - id: lamictal
    name: Lamictal
    icon: lucide-pill
    goal: 2
    reminders: ["09:00", "21:00"]
  - id: minoxidil
    name: Minoxidil
    icon: lucide-pill
    goal: 2
    reminders: ["09:00", "21:00"]
  - id: reading
    name: Reading
    emoji: "📖"
    cadence: 2
  - id: water
    name: Water
    emoji: "💧"
    countable: true
categories:
  - icon: lucide-pill
    name: Meds
badhabits:
  - id: cigarettes
    name: Cigarettes
    icon: lucide-cigarette
    limit: 5
  - id: coffee
    name: Coffee
    emoji: "☕"
---

# Habits
`,
	log: `# Habit history

- [x] ${iso(-1)} meditation
- [x] ${iso(-2)} meditation
- [x] ${iso(0)} meditation
- [x] ${iso(0)} lamictal
- [x] ${iso(-1)} lamictal
- [x] ${iso(-1)} lamictal
- [x] ${iso(0)} water
- [x] ${iso(0)} water
- [x] ${iso(0)} water
- [x] ${ago(260)} cigarettes
- [x] ${ago(95)} cigarettes
- [x] ${ago(140)} coffee
`,
	todo: `# Todo

## Inbox

- [ ] Call the dentist 🔼 📅 ${iso(2)} ⏰ 15:30
- [ ] Buy the gift ⏫ 📅 ${iso(5)}
- [ ] Pay the bill 🔺 📅 ${iso(-3)}
- [ ] Reply to emails 📅 ${iso(0)} ⏰ 18:00
- [ ] Undated idea

## projects

### visual

- [ ] lidar prototype
	description on indented lines
	with a [link](https://example.com)

## [[Projects/Launch plan|Launch plan]]

- [ ] Write the brief 📅 ${iso(1)}
- [ ] Book the venue
`,
};

function iso(deltaDays: number): string {
	const d = new Date();
	d.setDate(d.getDate() + deltaDays);
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	return `${d.getFullYear()}-${m}-${day}`;
}

/** a timestamped log line stamp "YYYY-MM-DD HH:mm" for `mins` ago (bad-habit
   sample events, so the preview's "time since last" counter has something to
   count up from). */
function ago(mins: number): string {
	const d = new Date(Date.now() - mins * 60_000);
	const m = String(d.getMonth() + 1).padStart(2, "0");
	const day = String(d.getDate()).padStart(2, "0");
	const hh = String(d.getHours()).padStart(2, "0");
	const mm = String(d.getMinutes()).padStart(2, "0");
	return `${d.getFullYear()}-${m}-${day} ${hh}:${mm}`;
}

const LS_FILES = "xl.files";
const LS_CONFIG = "xl.config";

class MockBackend implements Backend {
	readonly isReal = false;
	readonly platform = "mock" as const;
	private files: VaultFiles;
	private listeners: (() => void)[] = [];

	constructor() {
		this.files = load<VaultFiles>(LS_FILES) ?? structuredClone(SAMPLE);
	}

	async readFiles(): Promise<VaultFiles> {
		return structuredClone(this.files);
	}
	async writeFile(which: FileKey, content: string): Promise<void> {
		this.files[which] = content;
		save(LS_FILES, this.files);
		for (const cb of this.listeners) cb();
	}
	private media = new Map<string, string>();
	async attachMedia(name: string, bytes: number[]): Promise<string> {
		let rel = `attachments/${name}`;
		for (let i = 2; this.media.has(rel); i++) rel = `attachments/${dedupeName(name, i)}`;
		this.media.set(rel, `data:${mimeOf(name)};base64,${bytesToB64(bytes)}`);
		return rel;
	}
	async mediaSrc(rel: string): Promise<string> {
		return this.media.get(rel) ?? "";
	}
	async getConfig(): Promise<AppConfig> {
		const saved = load<AppConfig>(LS_CONFIG);
		const cfg = { ...DEFAULT_CONFIG(), ...saved };
		cfg.folder = cfg.folder || "(preview) vault/xyz.log";
		if (!cfg.tabs?.length) cfg.tabs = defaultTabs();
		return cfg;
	}
	async setConfig(cfg: AppConfig): Promise<void> {
		save(LS_CONFIG, cfg);
	}
	async pickFolder(): Promise<string | null> {
		return "(preview) vault";
	}
	async locateDataFolder(vault: string): Promise<string | null> {
		return `${vault}/xyz.log`;
	}
	async createDataFolder(parent: string): Promise<string> {
		return `${parent}/xyz.log`;
	}
	async createDataFolderInVault(vault: string): Promise<string> {
		return `${vault}/allegati/xyz.log`;
	}
	onFilesChanged(cb: () => void): void {
		this.listeners.push(cb);
	}
	onReminderFired(_cb: () => void): void {
		/* no native scheduler in the browser preview */
	}
	onOpenBadManager(_cb: () => void): void {
		/* no second window in the browser preview */
	}
	onQuickAddBad(_cb: (name: string) => void): void {
		/* no second window in the browser preview */
	}
	async requestBadManager(): Promise<void> {}
	async requestAddBad(_name: string): Promise<void> {}
	async syncReminders(_reminders: Reminder[]): Promise<void> {
		/* in the preview there's no native scheduler */
	}
	async notify(title: string, body: string): Promise<void> {
		if ("Notification" in window && Notification.permission === "granted") {
			new Notification(title, { body });
		} else {
			console.info(`[notification] ${title} — ${body}`);
		}
	}
	async setOpacity(_pct: number): Promise<void> {}
	async setPinned(_on: boolean): Promise<void> {}
	async setBadStrip(_on: boolean): Promise<void> {}
	async setAutostart(_on: boolean): Promise<void> {}
	async obsidianAccent(): Promise<string | null> {
		return null;
	}
	async windowsAccent(): Promise<string | null> {
		return null;
	}
	async openNote(source: string): Promise<void> {
		// no vault in the preview: hand the link to the browser
		window.open(`obsidian://open?file=${encodeURIComponent(source)}`);
	}
	async openUrl(url: string): Promise<void> {
		window.open(url, "_blank", "noopener,noreferrer");
	}
	async setOnboarding(_on: boolean, _width = 0, _height = 0): Promise<void> {}
	async minimizeWindow(): Promise<void> {}
	async closeWindow(): Promise<void> {}
}

/** mime type guessed from a filename extension (for the preview's data URLs) */
function mimeOf(name: string): string {
	const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
	const map: Record<string, string> = {
		png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
		webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp", avif: "image/avif",
		mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime",
		mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg",
		pdf: "application/pdf",
	};
	return map[ext] ?? "application/octet-stream";
}

/** "foo.png", 3 → "foo-3.png" */
function dedupeName(name: string, i: number): string {
	const dot = name.lastIndexOf(".");
	return dot > 0 ? `${name.slice(0, dot)}-${i}${name.slice(dot)}` : `${name}-${i}`;
}

/** bytes → base64, chunked so large files don't blow the call stack */
function bytesToB64(bytes: number[]): string {
	let bin = "";
	const CHUNK = 0x8000;
	for (let i = 0; i < bytes.length; i += CHUNK) {
		bin += String.fromCharCode(...bytes.slice(i, i + CHUNK));
	}
	return btoa(bin);
}

function load<T>(key: string): T | null {
	try {
		const raw = localStorage.getItem(key);
		return raw ? (JSON.parse(raw) as T) : null;
	} catch {
		return null;
	}
}

function save<T>(key: string, value: T): void {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		/* storage not available */
	}
}

/* ------------------------------------------------------------------ */
/* Android backend: the app runs inside a native WebView. A tiny        */
/* @JavascriptInterface (window.XyzAndroid) does the vault/notification  */
/* work; each call is async over a request-id promise bridge, and the    */
/* native side pushes events (vault changed, reminder fired) back in.    */
/* ------------------------------------------------------------------ */

interface AndroidBridge {
	/** args is a JSON-encoded array; the native side settles the call by
	    invoking window.__xyzResolve(reqId, value) / __xyzReject(reqId, msg) */
	call(reqId: string, method: string, argsJson: string): void;
}

declare global {
	interface Window {
		XyzAndroid?: AndroidBridge;
		__xyzResolve?: (reqId: string, value: unknown) => void;
		__xyzReject?: (reqId: string, message: string) => void;
		__xyzEmit?: (event: string, payload?: string) => void;
	}
}

function hasAndroidBridge(): boolean {
	return typeof window !== "undefined" && !!window.XyzAndroid;
}

class AndroidBackend implements Backend {
	readonly isReal = true;
	readonly platform = "android" as const;
	private seq = 0;
	private pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
	private events = new Map<string, Array<(p: string) => void>>();

	constructor() {
		window.__xyzResolve = (reqId, value) => {
			const p = this.pending.get(reqId);
			if (!p) return;
			this.pending.delete(reqId);
			p.resolve(value);
		};
		window.__xyzReject = (reqId, message) => {
			const p = this.pending.get(reqId);
			if (!p) return;
			this.pending.delete(reqId);
			p.reject(new Error(message));
		};
		window.__xyzEmit = (event, payload) => {
			for (const cb of this.events.get(event) ?? []) cb(payload ?? "");
		};
	}

	private call<T>(method: string, ...args: unknown[]): Promise<T> {
		const reqId = `r${++this.seq}`;
		return new Promise<T>((resolve, reject) => {
			this.pending.set(reqId, { resolve: resolve as (v: unknown) => void, reject });
			try {
				window.XyzAndroid!.call(reqId, method, JSON.stringify(args));
			} catch (e) {
				this.pending.delete(reqId);
				reject(e);
			}
		});
	}

	private on(event: string, cb: (p: string) => void): void {
		const list = this.events.get(event) ?? [];
		list.push(cb);
		this.events.set(event, list);
	}

	async readFiles(): Promise<VaultFiles> {
		return this.call<VaultFiles>("readFiles");
	}
	async writeFile(which: FileKey, content: string): Promise<void> {
		await this.call("writeFile", which, content);
	}
	async attachMedia(name: string, bytes: number[]): Promise<string> {
		return this.call<string>("attachMedia", name, bytesToB64(bytes));
	}
	async mediaSrc(rel: string): Promise<string> {
		return this.call<string>("mediaSrc", rel);
	}
	async getConfig(): Promise<AppConfig> {
		const cfg = (await this.call<Partial<AppConfig>>("getConfig")) ?? {};
		return {
			...DEFAULT_CONFIG(),
			...cfg,
			tabs: cfg.tabs?.length ? cfg.tabs : defaultTabs(),
			badStrip: { ...defaultBadStrip(), ...cfg.badStrip },
		};
	}
	async setConfig(cfg: AppConfig): Promise<void> {
		await this.call("setConfig", cfg);
	}
	async pickFolder(): Promise<string | null> {
		return this.call<string | null>("pickFolder");
	}
	async locateDataFolder(vault: string): Promise<string | null> {
		return this.call<string | null>("locateDataFolder", vault);
	}
	async createDataFolder(parent: string): Promise<string> {
		return this.call<string>("createDataFolder", parent);
	}
	async createDataFolderInVault(vault: string): Promise<string> {
		return this.call<string>("createDataFolderInVault", vault);
	}
	onFilesChanged(cb: () => void): void {
		this.on("files-changed", cb);
	}
	onReminderFired(cb: () => void): void {
		this.on("reminder-fired", cb);
	}
	onOpenBadManager(_cb: () => void): void {
		/* single-window on Android */
	}
	onQuickAddBad(_cb: (name: string) => void): void {
		/* single-window on Android */
	}
	async requestBadManager(): Promise<void> {}
	async requestAddBad(_name: string): Promise<void> {}
	async syncReminders(reminders: Reminder[]): Promise<void> {
		await this.call("syncReminders", reminders);
	}
	async notify(title: string, body: string): Promise<void> {
		await this.call("notify", title, body);
	}
	async setOpacity(_pct: number): Promise<void> {}
	async setPinned(_on: boolean): Promise<void> {}
	async setBadStrip(_on: boolean): Promise<void> {}
	async setAutostart(_on: boolean): Promise<void> {}
	async obsidianAccent(): Promise<string | null> {
		return this.call<string | null>("obsidianAccent");
	}
	async windowsAccent(): Promise<string | null> {
		return null;
	}
	async openNote(source: string): Promise<void> {
		await this.call("openNote", source);
	}
	async openUrl(url: string): Promise<void> {
		await this.call("openUrl", url);
	}
	async setOnboarding(_on: boolean, _width = 0, _height = 0): Promise<void> {}
	async minimizeWindow(): Promise<void> {}
	async closeWindow(): Promise<void> {}
}

export function createBackend(): Backend {
	if (hasAndroidBridge()) return new AndroidBackend();
	return isTauri() ? new TauriBackend() : new MockBackend();
}

export type { AppConfig, TabLayout };
