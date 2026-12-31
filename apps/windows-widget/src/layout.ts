/* Model of the modular composition: the widget is made of "tabs", each a grid
   of tiles. Every tile has a type and a footprint in grid units — wide
   (horizontal) or tall (vertical) as you like. Everything is customizable and
   saved in the config. */

import type { DateFormat } from "./datefmt";
import type { TodoSort } from "./sort";

export type TileType =
	| "header"
	| "habits"
	| "todos"
	| "folders"
	| "history"
	| "habit"
	| "stats";

export interface Tile {
	id: string;
	type: TileType;
	/** width in columns (1..COLS) */
	w: number;
	/** height in rows (1..6) */
	h: number;
	/** horizontal flex weight in the Overview row (drag-to-resize); defaults to w */
	fw?: number;
	/** for type "habit": the id of the habit shown */
	habitId?: string;
}

export interface TabLayout {
	id: string;
	name: string;
	tiles: Tile[];
}

/** the default accent: a quiet grey that reads as "on" without adding a colour */
export const NEUTRAL_ACCENT = "#5c5c62";

export interface AppConfig {
	folder: string;
	lang: "it" | "en";
	/** how dates are shown/typed in the task fields */
	dateFormat: DateFormat;
	accent: string;
	/** where the accent comes from; "neutral" is the default everywhere */
	accentSource: "obsidian" | "windows" | "custom" | "neutral";
	/** the config already went through the switch to a neutral default */
	neutralSeen?: boolean;
	/** the accent actually on screen ("" = neutral), for the Android widgets */
	accentShown?: string;
	/** legacy flag, kept for back-compat; superseded by accentSource */
	syncAccent: boolean;
	/** id of the sound played when a reminder fires ("none" = silent) */
	notifSound: string;
	/** how the Tasks list is ordered */
	todoSort: TodoSort;
	/** the overdue tasks above the others, in every sort mode… */
	overdueTop: boolean;
	/** …or after today's and the coming ones; neither: together with today's */
	overdueLast: boolean;
	/** among the overdue tasks, the ones missed last come first */
	overdueNewest: boolean;
	/** room above and below each row, in px */
	taskGap: number;
	habitGap: number;
	/** PC: stay on this view, without the bar at the top; its keys sit in the tasks' heading */
	lockView: boolean;
	/** no vault: the data is in the app's own folder, and travels only over Wi-Fi */
	local: boolean;
	/** the logo writes itself at every start, and not only at the first setup */
	bootAnim: boolean;
	/** task groups closed by the user (shared with the widget on the phone) */
	collapsed: string[];
	/** custom end-of-day time "HH:mm" after midnight; the habit day rolls over
	    here instead of at midnight ("00:00" = standard midnight) */
	dayEnd: string;
	opacity: number;
	pinned: boolean;
	autostart: boolean;
	notifications: boolean;
	/** index of the tab left open, remembered between launches */
	activeTab: number;
	tabs: TabLayout[];
	/** the bad-habits strip docked under the main window */
	badStrip: BadStripConfig;
}

export interface BadStripConfig {
	/** whether the bad-habits dock (anchored under the Overview) is shown */
	show: boolean;
	/** dock height in logical px */
	height: number;
	/** dock width as a fraction (0..1) of the Overview row it docks into */
	width: number;
	/** which side of the Overview the dock is anchored to; drag its grip to switch */
	side: "left" | "right";
}

export function defaultBadStrip(): BadStripConfig {
	return { show: true, height: 200, width: 0.5, side: "right" };
}

/** Columns of the widget grid. */
export const COLS = 4;
export const MAX_H = 6;

export function uid(): string {
	return Math.random().toString(36).slice(2, 9);
}

export const TILE_META: Record<TileType, { it: string; en: string; icon: string }> = {
	header: { it: "Intestazione", en: "Header", icon: "clock" },
	habits: { it: "Abitudini", en: "Habits", icon: "list-checks" },
	todos: { it: "Attività (per data)", en: "Tasks (by date)", icon: "calendar-check" },
	folders: { it: "Attività (a cartelle)", en: "Tasks (folders)", icon: "folder" },
	history: { it: "Cronologia", en: "History", icon: "grid-3x3" },
	habit: { it: "Abitudine singola", en: "Single habit", icon: "square-check" },
	stats: { it: "Riepilogo", en: "Summary", icon: "sigma" },
};

export function newTile(type: TileType): Tile {
	const sizes: Partial<Record<TileType, { w: number; h: number }>> = {
		header: { w: COLS, h: 1 },
		habits: { w: 2, h: 3 },
		todos: { w: 2, h: 3 },
		folders: { w: 2, h: 4 },
		history: { w: 2, h: 3 },
		habit: { w: 2, h: 3 },
		stats: { w: COLS, h: 1 },
	};
	const s = sizes[type] ?? { w: 2, h: 2 };
	return { id: uid(), type, w: s.w, h: s.h };
}

export function defaultTabs(): TabLayout[] {
	// Dashboard like the Obsidian plugin: date on top, tasks on the left (tall),
	// habits top-right and history below. No summary tile.
	return [
		{
			id: uid(),
			name: "Overview",
			tiles: [
				{ id: uid(), type: "todos", w: 2, h: 6 },
				{ id: uid(), type: "habits", w: 2, h: 6 },
			],
		},
		{
			id: uid(),
			name: "Habits",
			tiles: [{ id: uid(), type: "habits", w: COLS, h: 6 }],
		},
		{
			id: uid(),
			name: "Tasks",
			tiles: [{ id: uid(), type: "folders", w: COLS, h: 6 }],
		},
	];
}
