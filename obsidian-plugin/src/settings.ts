import { App, PluginSettingTab, Setting } from "obsidian";
import type XyzlogPlugin from "./main";
import { normalizeTime } from "./parser";
import { Lang, setLang, t } from "./strings";
import { TickTickImportModal } from "./ticktick";

export interface TrackerSettings {
	folder: string;
	heatmapWeeks: number;
	lang: Lang;
	/** pin overdue tasks into a block above everything else in the task list */
	overdueTop: boolean;
	/** or below today and what is coming; neither: together with today */
	overdueLast: boolean;
	/** among the overdue tasks, the ones missed last come first */
	overdueNewest: boolean;
	/** custom end-of-day time "HH:mm" after midnight; the habit day rolls over
	    here instead of at midnight ("00:00" = standard midnight) */
	dayEnd: string;
}

export const DEFAULT_SETTINGS: TrackerSettings = {
	folder: "xyz.log",
	heatmapWeeks: 52,
	lang: "en",
	overdueTop: false,
	overdueLast: true,
	overdueNewest: true,
	dayEnd: "00:00",
};

export class TrackerSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: XyzlogPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName(t("setLangName"))
			.setDesc(t("setLangDesc"))
			.addDropdown((d) =>
				d
					.addOption("en", "English")
					.addOption("it", "Italiano")
					.setValue(this.plugin.settings.lang)
					.onChange(async (value) => {
						this.plugin.settings.lang = value as Lang;
						setLang(this.plugin.settings.lang);
						await this.plugin.saveSettings();
						this.plugin.refreshView();
						this.display(); // redraw the settings in the new language
					})
			);

		new Setting(containerEl)
			.setName(t("setFolderName"))
			.setDesc(t("setFolderDesc"))
			.addText((text) =>
				text
					.setPlaceholder("xyz.log")
					.setValue(this.plugin.settings.folder)
					.onChange(async (value) => {
						this.plugin.settings.folder = value.trim() || "xyz.log";
						await this.plugin.saveSettings();
						this.plugin.refreshView();
					})
			);

		new Setting(containerEl)
			.setName(t("setHeatmapName"))
			.setDesc(t("setHeatmapDesc"))
			.addSlider((slider) =>
				slider
					.setLimits(12, 53, 1)
					.setValue(this.plugin.settings.heatmapWeeks)
					.setDynamicTooltip()
					.onChange(async (value) => {
						this.plugin.settings.heatmapWeeks = value;
						await this.plugin.saveSettings();
						this.plugin.refreshView();
					})
			);

		new Setting(containerEl)
			.setName(t("setOverdueName"))
			.setDesc(t("setOverdueDesc"))
			.addDropdown((d) =>
				d
					.addOption("top", t("overdueTop"))
					.addOption("today", t("overdueToday"))
					.addOption("last", t("overdueLast"))
					.setValue(this.plugin.settings.overdueTop ? "top" : this.plugin.settings.overdueLast ? "last" : "today")
					.onChange(async (value) => {
						this.plugin.settings.overdueTop = value === "top";
						this.plugin.settings.overdueLast = value === "last";
						await this.plugin.saveSettings();
						await this.plugin.store.shareSettings({ overdue: value });
						this.plugin.refreshView();
					})
			);

		new Setting(containerEl)
			.setName(t("setOverdueNewestName"))
			.setDesc(t("setOverdueNewestDesc"))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.overdueNewest).onChange(async (value) => {
					this.plugin.settings.overdueNewest = value;
					await this.plugin.saveSettings();
					await this.plugin.store.shareSettings({ overdueNewest: String(value) });
					this.plugin.refreshView();
				})
			);

		new Setting(containerEl)
			.setName(t("setDayEndName"))
			.setDesc(t("setDayEndDesc"))
			.addText((text) =>
				text
					.setPlaceholder("00:00")
					.setValue(this.plugin.settings.dayEnd)
					.onChange(async (value) => {
						const v = value.trim();
						// while it is being typed it is not a time yet
						const time = normalizeTime(v);
						if (!time || !/:\d{2}$/.test(v)) return;
						this.plugin.settings.dayEnd = time;
						await this.plugin.saveSettings();
						await this.plugin.store.shareSettings({ dayEnd: time });
						this.plugin.refreshView();
					})
			);

		new Setting(containerEl)
			.setName(t("setImportName"))
			.setDesc(t("setImportDesc"))
			.addButton((b) =>
				b
					.setButtonText(t("importButton"))
					.onClick(() => new TickTickImportModal(this.app, this.plugin).open())
			);

		containerEl.createDiv({ cls: "th-set-credit", text: t("credit") });
	}
}
