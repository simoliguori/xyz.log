import { Platform, debounce, Editor, MarkdownPostProcessorContext, MarkdownRenderChild, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { exportEditorExtension, exportPostProcessor } from "./export";
import type { SharedSettings } from "./parser";
import { TrackerRenderer, RenderOptions } from "./renderer";
import { DEFAULT_SETTINGS, TrackerSettings, TrackerSettingTab } from "./settings";
import { Store } from "./store";
import { setLang, t, tf } from "./strings";
import { SyncScreen } from "./syncscreen";
import { TrackerView, VIEW_TYPE } from "./view";

/** The link that Obsidian's Android app was last opened with. */
async function launchLink(): Promise<string> {
	const shell = (window as unknown as { Capacitor?: { Plugins?: { App?: { getLaunchUrl?(): Promise<{ url?: string } | undefined> } } } }).Capacitor;
	return (await shell?.Plugins?.App?.getLaunchUrl?.().catch(() => undefined))?.url ?? "";
}

export default class XyzlogPlugin extends Plugin {
	settings: TrackerSettings;
	store: Store;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.store = new Store(this.app, () => this.settings.folder);

		this.registerView(VIEW_TYPE, (leaf) => new TrackerView(leaf, this));

		this.addRibbonIcon("calendar-check", t("openTracker"), () => {
			void this.activateView();
		});

		this.addCommand({
			id: "open-tracker",
			name: t("openTracker"),
			callback: () => void this.activateView(),
		});

		// "Sync" in the phone app comes here; the command does the same from inside Obsidian
		const followSync = (back: boolean) => SyncScreen.open(this.app, [this.store.habitsPath, this.store.logPath, this.store.todoPath], back);
		const answered = "xyzlog-sync-answered";
		this.registerObsidianProtocolHandler("xyzlog-sync", ({ t }) => {
			this.app.saveLocalStorage(answered, t);
			followSync(true);
		});
		// a link that starts Obsidian may come before this plugin is up (slow phone, plugins loaded
		// late on purpose): it is still there to be read
		if (Platform.isAndroidApp) void launchLink().then((url) => {
			const asked = /^obsidian:\/\/xyzlog-sync\/?\?(?:.*&)?t=(\d+)/.exec(url)?.[1];
			if (!asked || asked === this.app.loadLocalStorage(answered) || Date.now() - Number(asked) > 120_000) return;
			this.app.saveLocalStorage(answered, asked);
			followSync(true);
		});
		this.addCommand({ id: "sync-now", name: t("syncNow"), callback: () => followSync(false) });
		this.register(() => SyncScreen.dismiss());

		// one command per block, found in the palette as "xyz.log - …"
		const blocks: [string, string, string][] = [
			["dashboard", "Dashboard (tasks + habits)", "cross"],
			["tasks", "Tasks by date", "todos"],
			["folders", "Tasks by folder", "folders"],
			["habits", "Habits", "habits"],
			["single-habit", "Single habit (heatmap)", "habit: <id>"],
			["header", "Header (today's date)", "header"],
			["full", "Full (header + habits + tasks)", "header\nhabits\ntodos"],
		];
		for (const [id, label, body] of blocks) {
			this.addCommand({
				id: `insert-${id}`,
				name: `- ${label}`,
				editorCallback: (editor: Editor) => {
					editor.replaceSelection("```xyz.log\n" + body + "\n```\n");
				},
			});
		}

		// copy a note's tasks into their own section of Todo.md: from the palette
		// on the whole note, or from the button shown while hovering a task list
		this.addCommand({
			id: "export-tasks",
			name: t("exportTasks"),
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || file.extension !== "md" || this.store.isTrackedPath(file.path)) return false;
				if (!checking) void this.exportTasks(file);
				return true;
			},
		});
		this.registerMarkdownPostProcessor(exportPostProcessor(this));
		this.registerEditorExtension(exportEditorExtension(this));

		this.addSettingTab(new TrackerSettingTab(this.app, this));

		// ```xyz.log``` block, embeddable in any note
		// (`xyzlog` works too)
		const blockHandler = (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
			const opts = parseEmbedOptions(source);
			el.addClass("th-embed");
			const renderer = new TrackerRenderer(this, el, opts);

			const child = new MarkdownRenderChild(el);
			ctx.addChild(child);
			const refresh = debounce(() => void renderer.render(), 150, true);
			child.registerEvent(
				this.app.vault.on("modify", (file) => {
					if (file instanceof TFile && this.store.isTrackedPath(file.path)) {
						refresh();
					}
				})
			);

			void renderer.render();
		};
		for (const lang of ["xyz.log", "xyzlog"]) {
			this.registerMarkdownCodeBlockProcessor(lang, blockHandler);
		}

		// what the apps chose is there also for the settings tab
		this.app.workspace.onLayoutReady(() => void this.store.readSettings().then((s) => this.adoptShared(s)));

		// re-render when one of the three files changes (manual edit or Obsidian Sync)
		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (file instanceof TFile && this.store.isTrackedPath(file.path)) {
					if (file.path === this.store.habitsPath) void this.store.readSettings().then((s) => this.adoptShared(s));
					this.refreshView();
				}
			})
		);
	}

	/** Export the open tasks of `file` (optionally lines `from`..`to`, 0-based) into xyz.log. */
	async exportTasks(file: TFile, from?: number, to?: number): Promise<void> {
		const { found, added } = await this.store.exportNoteTasks(file, from, to);
		new Notice(
			found === 0 ? t("exportNone") : added === 0 ? t("exportUpToDate") : tf.exported(added, file.basename)
		);
	}

	refreshView = debounce(
		() => {
			for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
				if (leaf.view instanceof TrackerView) void leaf.view.render();
			}
		},
		150,
		true
	);

	async activateView(): Promise<void> {
		const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
		if (existing) {
			await this.app.workspace.revealLeaf(existing);
			return;
		}
		await this.store.ensureFiles();
		const leaf: WorkspaceLeaf = this.app.workspace.getLeaf("tab");
		await leaf.setViewState({ type: VIEW_TYPE, active: true });
		await this.app.workspace.revealLeaf(leaf);
	}

	async loadSettings(): Promise<void> {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		setLang(this.settings.lang);
	}

	/** What the apps say for every device, in Habits.md, wins over this plugin's own copy. */
	adoptShared({ dayEnd, overdue, overdueNewest }: SharedSettings): void {
		if (dayEnd) this.settings.dayEnd = dayEnd;
		if (overdue) Object.assign(this.settings, { overdueTop: overdue === "top", overdueLast: overdue === "last" });
		if (overdueNewest) this.settings.overdueNewest = overdueNewest === "true";
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}

/**
 * Options of the ```xyz.log``` block, one per line:
 * `habits`, `todos`, `header`, `habit: <id>`. Empty = habits + todos.
 */
function parseEmbedOptions(source: string): RenderOptions {
	const opts: RenderOptions = {
		header: false,
		habits: false,
		todos: false,
		cross: false,
		folders: false,
	};
	let any = false;
	for (const raw of source.split(/\r?\n/)) {
		const line = raw.trim().toLowerCase();
		if (!line) continue;
		if (line === "habits" || line === "abitudini") {
			opts.habits = true;
			any = true;
		} else if (line === "todos" || line === "todo") {
			opts.todos = true;
			any = true;
		} else if (line === "cross" || line === "croce" || line === "griglia") {
			opts.cross = true;
			any = true;
		} else if (line === "folders" || line === "cartelle" || line === "liste") {
			opts.folders = true;
			any = true;
		} else if (line === "header" || line === "data") {
			opts.header = true;
		} else {
			const m = line.match(/^habit:\s*([a-z0-9-]+)$/);
			if (m) {
				opts.habitId = m[1];
				any = true;
			}
		}
	}
	if (!any) {
		opts.habits = true;
		opts.todos = true;
	}
	return opts;
}
