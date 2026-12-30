import { type ImportedTask, parseTickTick, tasksToMarkdown, TICKTICK_HELP, tickTickGuide } from "../../packages/core/src/ticktick";
import { App, Modal, Notice, Setting } from "obsidian";
import type XyzlogPlugin from "./main";
import { getLang, t, tf } from "./strings";

/** Modal: pick a TickTick CSV backup, preview the count, confirm the import. */
export class TickTickImportModal extends Modal {
	private tasks: ImportedTask[] = [];

	constructor(app: App, private plugin: XyzlogPlugin) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h2", { text: t("importTickTickTitle") });
		const guide = tickTickGuide(getLang());
		const steps = (tag: "ol" | "ul", lines: string[]) => {
			const list = contentEl.createEl(tag, { cls: "th-import-steps" });
			for (const line of lines) list.createEl("li", { text: line });
		};
		contentEl.createEl("h4", { text: t("importGet") });
		steps("ol", guide.get);
		contentEl.createEl("a", { text: t("importWhere"), href: TICKTICK_HELP });
		contentEl.createEl("h4", { text: t("importHere") });
		contentEl.createEl("p", { text: `${guide.pick} ${t("importOnlyNew")}`, cls: "th-import-help" });

		const fileInput = contentEl.createEl("input", {
			type: "file",
			attr: { accept: ".csv,text/csv" },
		});

		const status = contentEl.createEl("p", { cls: "th-import-status" });

		contentEl.createEl("h4", { text: t("importRest") });
		contentEl.createEl("p", { text: guide.extra, cls: "th-import-help" });
		steps("ul", guide.rest);

		const actions = new Setting(contentEl);
		let importBtn!: HTMLButtonElement;
		actions.addButton((b) =>
			b
				.setButtonText(t("importAction"))
				.setCta()
				.setDisabled(true)
				.onClick(() => void this.runImport())
				.then((b) => (importBtn = b.buttonEl))
		);
		actions.addButton((b) => b.setButtonText(t("cancel")).onClick(() => this.close()));

		fileInput.addEventListener("change", async () => {
			const file = fileInput.files?.[0];
			if (!file) return;
			const text = await file.text();
			this.tasks = parseTickTick(text, t("importNotes"));
			if (this.tasks.length === 0) {
				status.setText(t("importNothing"));
				importBtn.disabled = true;
			} else {
				const lists = new Set(this.tasks.map((task) => task.list)).size;
				status.setText(tf.importFound(this.tasks.length, lists));
				importBtn.disabled = false;
			}
		});
	}

	private async runImport(): Promise<void> {
		if (this.tasks.length === 0) return;
		// what is there already is left alone
		let added = 0;
		await this.plugin.store.appendTodoMarkdown((existing) => {
			const { markdown, count } = tasksToMarkdown(this.tasks, existing);
			added = count;
			return markdown;
		});
		this.plugin.refreshView();
		new Notice(tf.importDone(added));
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
