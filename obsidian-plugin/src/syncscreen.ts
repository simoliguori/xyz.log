import type { App } from "obsidian";
import { t, tf } from "./strings";

/** What this screen uses of Obsidian's own Sync. It isn't part of the public API, so every part of
    it may be missing: the screen then says so instead of making something up. */
interface SyncCore {
	getStatus(): "uninitialized" | "disconnected" | "error" | "paused" | "syncing" | "synced";
	syncStatus: string;
	syncing: boolean;
	syncingPath: string | null;
	/** the connection has told about everything that changed elsewhere */
	ready: boolean;
	newServerFiles: unknown[];
	localFiles: Record<string, { hash?: string }>;
	serverFiles: Record<string, { hash?: string }>;
	syncLog: { info: string; error: boolean }[];
	server: { disconnect(): void } | null;
	requestSync(): Promise<void>;
	setPause(paused: boolean): void;
}

type Step = "starting" | "connecting" | "checking" | "receiving" | "sending" | "done" | "paused" | "error" | "off";

const TICK_MS = 200;
/** without an answer for this long it isn't "connecting" any more */
const PATIENCE_MS = 25000;
/** the way back to the app (its manifest answers to this) */
const APP_LINK = "xyzlog://app";

/** the mark, as in the app (`LOGO_SVG` in apps/windows-widget/src/main.ts) */
const LOGO = `<svg viewBox="40 40 160 160" aria-hidden="true">
	<defs>
		<clipPath id="xlbox-sync"><rect x="48" y="48" width="144" height="144" rx="1.5"/></clipPath>
		<clipPath id="xlshape-sync">
			<polygon points="77.73,65 162.27,65 205.73,47 34.27,47"/>
			<polygon points="34.27,193 205.73,193 162.27,175 77.73,175"/>
			<polygon points="162.27,65 34.27,193 77.73,175 205.73,47"/>
			<polygon points="34.27,47 113.64,126.36 126.36,113.64 77.73,65"/>
			<polygon points="113.64,126.36 162.27,175 205.73,193 126.36,113.64"/>
		</clipPath>
		<linearGradient id="xlsheen-sync" x1="0" y1="0" x2="1" y2="1">
			<stop offset="0" stop-color="#ffffff" stop-opacity="0.42"/>
			<stop offset="0.38" stop-color="#ffffff" stop-opacity="0.07"/>
			<stop offset="0.62" stop-color="#000000" stop-opacity="0.06"/>
			<stop offset="1" stop-color="#000000" stop-opacity="0.44"/>
		</linearGradient>
		<linearGradient id="xlbslash-sync" gradientUnits="userSpaceOnUse" x1="56" y1="56" x2="184" y2="184">
			<stop offset="0" stop-color="#a0a3d7"/><stop offset="1" stop-color="#5e639e"/>
		</linearGradient>
		<linearGradient id="xldiag-sync" gradientUnits="userSpaceOnUse" x1="184" y1="56" x2="56" y2="184">
			<stop offset="0" stop-color="#767ebf"/><stop offset="0.5" stop-color="#6e76b9"/><stop offset="1" stop-color="#626aae"/>
		</linearGradient>
		<filter id="xldrop-sync" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="0" stdDeviation="1.8" flood-color="#000000" flood-opacity="0.33"/></filter>
	</defs>
	<g clip-path="url(#xlbox-sync)">
		<g clip-path="url(#xlshape-sync)">
			<g filter="url(#xldrop-sync)">
				<polygon points="77.73,65 162.27,65 205.73,47 34.27,47" fill="#6e76b9" stroke="#6e76b9" stroke-width="2.5" stroke-linejoin="round"/>
				<polygon points="34.27,193 205.73,193 162.27,175 77.73,175" fill="#6e76b9" stroke="#6e76b9" stroke-width="2.5" stroke-linejoin="round"/>
			</g>
			<g filter="url(#xldrop-sync)">
				<polygon points="34.27,47 113.64,126.36 162.27,175 205.73,193 126.36,113.64 77.73,65" fill="url(#xlbslash-sync)" stroke="url(#xlbslash-sync)" stroke-width="2.5" stroke-linejoin="round"/>
			</g>
			<g filter="url(#xldrop-sync)">
				<polygon points="162.27,65 34.27,193 77.73,175 205.73,47" fill="url(#xldiag-sync)" stroke="url(#xldiag-sync)" stroke-width="2.5" stroke-linejoin="round"/>
			</g>
		</g>
		<rect x="48" y="48" width="144" height="144" fill="url(#xlsheen-sync)" clip-path="url(#xlshape-sync)"/>
	</g>
</svg>`;

/** A full screen of xyz.log over Obsidian that follows Obsidian Sync until nothing is left to move. */
export class SyncScreen {
	private static open_: SyncScreen | null = null;
	private root: HTMLElement;
	private title: HTMLElement;
	private detail: HTMLElement;
	private bar: HTMLElement;
	private action: HTMLButtonElement;
	private timer = 0;
	private since = Date.now();
	/** the most files seen waiting: what the bar counts against */
	private most = 0;
	private asked = false;
	private finished = false;

	/** `back`: opened by the phone app, which gets the screen back when it is over. */
	static open(app: App, tracked: string[], back: boolean): void {
		SyncScreen.open_?.close();
		SyncScreen.open_ = new SyncScreen(app, tracked, back);
	}
	static dismiss(): void {
		SyncScreen.open_?.close();
	}

	private constructor(private app: App, private tracked: string[], private back: boolean) {
		// on a phone Obsidian draws its bars natively, over the page: this makes it take them away
		this.root = document.body.createDiv({ cls: "th-sync", attr: { role: "dialog", "aria-label": "xyz.log", "data-covers-native-chrome": "true" } });
		const mark = this.root.createDiv({ cls: "th-sync-mark" });
		mark.innerHTML = LOGO;
		this.title = this.root.createDiv({ cls: "th-sync-title", attr: { "aria-live": "polite" } });
		this.detail = this.root.createDiv({ cls: "th-sync-detail" });
		this.bar = this.root.createDiv({ cls: "th-sync-bar" }).createDiv();
		const foot = this.root.createDiv({ cls: "th-sync-foot" });
		this.action = foot.createEl("button", { cls: "th-sync-key is-strong" });
		foot.createEl("button", { cls: "th-sync-key", text: back ? t("syncBack") : t("syncClose") }).onclick = () => this.leave();
		this.timer = window.setInterval(() => void this.tick(), TICK_MS);
		void this.tick();
	}

	private close(): void {
		window.clearInterval(this.timer);
		if (SyncScreen.open_ === this) SyncScreen.open_ = null;
		this.root.addClass("is-leaving");
		window.setTimeout(() => this.root.remove(), 240);
	}

	private leave(): void {
		if (this.back) window.open(APP_LINK);
		this.close();
	}

	private core(): SyncCore | null {
		const plugins = (this.app as unknown as { internalPlugins?: { getEnabledPluginById?(id: string): SyncCore | null } }).internalPlugins;
		const core = plugins?.getEnabledPluginById?.("sync");
		return core && typeof core.getStatus === "function" ? core : null;
	}

	/** Our files as they are on disk are known to Sync, and sent. */
	private async sent(core: SyncCore): Promise<boolean> {
		for (const path of this.tracked) {
			const file = this.app.vault.getFileByPath(path);
			const disk = await this.app.vault.adapter.stat(path).catch(() => null);
			if (!file || !disk) continue;
			// changed by the app a moment ago, and Obsidian hasn't noticed yet
			if (Math.abs(disk.mtime - file.stat.mtime) > 1500) return false;
			const here = core.localFiles?.[path]?.hash;
			const there = core.serverFiles?.[path]?.hash;
			if (here && there && here !== there) return false;
		}
		return true;
	}

	private async tick(): Promise<void> {
		if (this.finished) return;
		const core = this.core();
		if (!core) {
			// at a cold start the core plugins come up after us
			if (Date.now() - this.since < 4000) return this.show("starting");
			return this.show("off");
		}
		const status = core.getStatus();
		if (status === "uninitialized") return this.show("starting");
		if (status === "disconnected") return this.show("off");
		if (status === "paused") return this.show("paused", "", () => core.setPause(false));
		if (!this.asked && !core.syncing) {
			this.asked = true;
			// a line that stayed open in the background may be dead without knowing: a new one is
			// told everything that changed since the last time
			core.server?.disconnect();
			core.server = null;
			core.ready = false;
			void core.requestSync();
			return this.show("connecting");
		}
		const waiting = core.newServerFiles?.length ?? 0;
		this.most = Math.max(this.most, waiting);
		if (status === "error") {
			const last = [...(core.syncLog ?? [])].reverse().find((l) => l.error);
			return this.show("error", last?.info ?? "", () => {
				this.asked = false;
				this.since = Date.now();
				this.show("connecting");
			});
		}
		if (!core.ready) {
			if (Date.now() - this.since > PATIENCE_MS) return this.show("error", t("syncNoAnswer"), () => {
				this.asked = false;
				this.since = Date.now();
			});
			return this.show("connecting");
		}
		const name = core.syncingPath?.split("/").pop() ?? "";
		if (waiting) return this.show("receiving", name, undefined, waiting);
		if (/upload/i.test(core.syncStatus)) return this.show("sending", name);
		if (status === "synced" && /fully synced/i.test(core.syncStatus) && (await this.sent(core))) {
			if (this.finished) return;
			this.finished = true;
			this.show("done");
			window.setTimeout(() => this.root.isConnected && this.leave(), 1100);
			return;
		}
		if (/connecting/i.test(core.syncStatus)) return this.show("connecting");
		// after a start it goes through the whole vault first: on a big one that takes a while
		this.show("checking", name || (/indexing/i.test(core.syncStatus) ? t("syncIndexing") : ""));
	}

	private show(step: Step, detail = "", act?: () => void, waiting = 0): void {
		this.root.dataset.step = step;
		const title = {
			starting: t("syncStarting"), connecting: t("syncConnecting"), checking: t("syncChecking"), receiving: tf.syncReceiving(waiting),
			sending: t("syncSending"), done: t("syncDone"), paused: t("syncPaused"), error: t("syncError"), off: t("syncOff"),
		}[step];
		if (this.title.textContent !== title) this.title.setText(title);
		this.detail.setText(step === "off" ? t("syncOffHint") : detail);
		// known only while files come in; the rest of the time the bar just moves
		const known = step === "receiving" && this.most > 1;
		this.bar.toggleClass("is-known", known || step === "done");
		this.bar.style.width = step === "done" ? "100%" : known ? `${Math.round((1 - waiting / this.most) * 100)}%` : "";
		this.action.toggle(!!act);
		this.action.setText(step === "paused" ? t("syncResume") : t("syncRetry"));
		this.action.onclick = act ?? null;
	}
}
