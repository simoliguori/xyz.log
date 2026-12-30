import {
	addDays,
	buildHabitGroups,
	buildHabitView,
	doneTodos,
	groupTodos,
	groupTodosByFolder,
	groupTodosBySource,
	habitCategories,
	splitPinned,
	type OverduePlace,
	withSubtasks,
	Habit,
	HabitView,
	Lang,
	locale,
	Priority,
	streak,
	Todo,
	TrackerData,
	ui,
	groupLabel,
	branches,
	type TodoGroupId,
} from "@xyzlog/core";
import { clear, el, renderRich } from "./dom";
import { openContextMenu, type MenuEntry } from "./ctxmenu";
import { openRemindersPopup, reminderChip } from "./pickers";
import { dateButton, timeButton, type DateFormat } from "./datefmt";
import { NF, PRIO_BTN_GLYPH, PRIO_PICK, PRIO_VAR } from "./nf";
import { analyze, quickParse, type PrioKey } from "./quickadd";
import { OVERDUE_PLACES, overdueLabel, sortComparator, sortLabel, TODO_SORTS, type TodoSort } from "./sort";
import { dragToOrder } from "./dragorder";

/** quick-add priority keyword → app Priority */
const PRIO_FROM_KEY: Record<PrioKey, Priority> = {
	highest: Priority.Highest,
	high: Priority.High,
	low: Priority.Low,
	lowest: Priority.Lowest,
};
import { iconHtml, lucideSvg, NO_ICON } from "./icons";
import { buzz, celebrate, nudge, sparks } from "./press";
import { pourSlices, setSlices, tickSlice } from "./slices";
import { playAdd, playComplete, playUncomplete, playStep } from "./sfx";

/** Collapse the element (height → 0) then run `fn`, like in the plugin. */
function collapseThenRun(node: HTMLElement, fn: () => void, ms = 220): void {
	node.style.maxHeight = `${node.scrollHeight}px`;
	node.style.overflow = "hidden";
	void node.offsetHeight; // reflow
	node.classList.add("xl-collapsing");
	window.setTimeout(fn, ms);
}

/** Obsidian wiki-embed `![[path]]` (optional `|alias`) or markdown image `![](path)`. */
const MEDIA_RE = /!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]|!\[[^\]]*\]\(([^)]+)\)/g;

/** Pull media embeds out of a task's text, returning the clean text + the paths. */
export function extractMedia(text: string): { clean: string; paths: string[] } {
	const paths: string[] = [];
	const clean = text
		.replace(MEDIA_RE, (_m, wiki, md) => {
			paths.push(String(wiki || md).trim());
			return "";
		})
		.replace(/\s{2,}/g, " ")
		.trim();
	return { clean, paths };
}

export const isImagePath = (p: string): boolean => /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(p);

/** The embed markup for a vault-relative attachment path (`![[path]]`). */
export const mediaEmbed = (p: string): string => `![[${p}]]`;

/** A small preview strip (image thumbnails / file-icon placeholders) for a task. */
function mediaStrip(paths: string[], ctx: RenderCtx): HTMLElement {
	const wrap = el("div", { cls: "xl-media-strip" });
	for (const p of paths.slice(0, 3)) {
		if (isImagePath(p)) {
			const img = el("img", { cls: "xl-media-thumb", attr: { alt: "", title: p, loading: "lazy" } }) as HTMLImageElement;
			void ctx.mediaSrc(p).then((src) => { if (src) img.src = src; });
			wrap.appendChild(img);
		} else {
			wrap.appendChild(el("span", { cls: "xl-media-file", text: "", attr: { title: p } }));
		}
	}
	if (paths.length > 3) wrap.appendChild(el("span", { cls: "xl-media-more", text: `+${paths.length - 3}` }));
	return wrap;
}

/** Grow the element in (height 0 → full, fade in): the inverse of the check-off
   collapse. Call once the node is already in the DOM (e.g. in requestAnimationFrame). */
function expandIn(node: HTMLElement): void {
	const full = node.scrollHeight;
	if (!full) return;
	// apply the collapsed start state WITHOUT animating into it…
	node.style.transition = "none";
	node.style.maxHeight = "0px";
	node.style.opacity = "0";
	node.style.overflow = "hidden";
	void node.offsetHeight; // commit the start state
	// …then let the row's own transition animate it open
	node.style.transition = "";
	node.style.maxHeight = `${full}px`;
	node.style.opacity = "1";
	window.setTimeout(() => {
		node.style.maxHeight = "";
		node.style.opacity = "";
		node.style.overflow = "";
		node.style.transition = "";
	}, 260);
}

/** The habit whose details were just opened by a click, so its expanding panel
    animates in (GitHub-style slide-down) on the very next render. Cleared once
    consumed, so a plain re-render of an already-open habit doesn't re-animate. */
let justExpandedHabit: string | null = null;

/** Azioni di scrittura: implementate in main.ts su file + core, poi backend. */
export interface Store {
	toggleHabit(id: string, date: string): void;
	incrementHabit(id: string, date: string): void;
	decrementHabit(id: string, date: string): void;
	/** back to none for that day */
	clearHabit(id: string, date: string): void;
	toggleTodo(todo: Todo): void;
	/** with its description and its subtasks */
	deleteTodo(todo: Todo): void;
	/** a subtask becomes a task of its own */
	liftTodo(todo: Todo): void;
	updateTodo(
		todo: Todo,
		fields: { text?: string; priority?: Priority; due?: string | null; time?: string | null; pinned?: boolean }
	): void;
	/** the pinned tasks as they were put in order, by their lines */
	orderPins(lines: string[]): void;
	addTodo(text: string, prio: Priority, due: string | null, time: string | null, pinned?: boolean): void;
	addHabit(name: string, icon?: string): void;
	deleteHabit(id: string): void;
	setHabitFields(id: string, fields: Record<string, string | number>): void;
	setHabitReminders(id: string, times: string[]): void;
	/** bad-habit CRUD (stored under `badhabits:` in Habits.md) */
	addBadHabit(name: string, icon?: string): void;
	deleteBadHabit(id: string): void;
	setBadHabitFields(id: string, fields: Record<string, string | number>): void;
	/** log one bad-habit event (+1, timestamped) or remove the most recent (−1) */
	bumpBad(id: string, delta: 1 | -1): void;
	/** show/hide the docked bad-habits strip window */
	toggleBadStrip(): void;
	/** rename a category (keyed by its shared icon) */
	setCategoryName(icon: string, name: string): void;
	/** change a category's icon (reassigns every member habit) */
	setCategoryIcon(oldIcon: string, newIcon: string): void;
	/** delete a category: its habits stay, without one */
	deleteCategory(icon: string): void;
	/** persist a new habit order (list of habit ids); also reorders categories */
	reorderHabits(orderedIds: string[]): void;
}

export interface RenderCtx {
	data: TrackerData;
	/** calendar date (for task due dates) */
	today: string;
	/** logical "today" for habits, honouring the custom end-of-day time */
	habitToday: string;
	/** the day whose habits are shown and ticked: today, or one before it */
	habitDay: string;
	setHabitDay: (day: string) => void;
	lang: Lang;
	dateFormat: DateFormat;
	sort: TodoSort;
	/** pin overdue tasks on top in every sort mode */
	overduePlace: OverduePlace;
	overdueNewest: boolean;
	/** whether the docked bad-habits strip window is currently shown */
	badStripShown: boolean;
	setTodoSort: (s: TodoSort) => void;
	setOverduePlace: (place: OverduePlace) => void;
	setOverdueNewest: (on: boolean) => void;
	store: Store;
	expanded: Set<string>;
	settingsOpen: Set<string>;
	/** ids of task groups the user has collapsed (persist across re-renders) */
	collapsedGroups: Set<string>;
	setCollapsed: (key: string, closed: boolean) => void;
	/** the order as it is now: the sort menu stays open while it changes */
	order: () => { sort: TodoSort; overduePlace: OverduePlace; overdueNewest: boolean };
	heatmapWeeks: number;
	rerender: () => void;
	/** opens a task's edit popup (implemented by the app) */
	/** `nest` opens it on its subtasks ("add") or on the choice of its parent ("under") */
	editTodo: (todo: Todo, nest?: "add" | "under") => void;
	/** opens the sheet that makes a new category; `done` gets its icon */
	newCategory: (done: (icon: string) => void) => void;
	/** opens the icon picker for a category (implemented by the app) */
	pickIcon: (current: string, onChoose: (icon: string) => void) => void;
	/** opens a vault note in Obsidian (path without `.md`) */
	openNote: (source: string) => void;
	/** copy picked bytes into the vault; returns the vault-relative attachment path */
	attachMedia: (name: string, bytes: number[]) => Promise<string>;
	/** a displayable URL (data:/asset) for a vault-relative attachment path */
	mediaSrc: (rel: string) => Promise<string>;
}

const PRIO_CLASS: Record<Priority, string> = {
	[Priority.Highest]: "xl-prio-highest",
	[Priority.High]: "xl-prio-high",
	[Priority.None]: "xl-prio-none",
	[Priority.Low]: "xl-prio-low",
	[Priority.Lowest]: "xl-prio-lowest",
};

function sectionTitle(text: string): HTMLElement {
	return el("h2", { cls: "xl-section-title", text });
}

/* ---------------- Header & stats ---------------- */

export function renderHeader(host: HTMLElement, ctx: RenderCtx): void {
	const d = new Date();
	const date = d.toLocaleDateString(locale(ctx.lang), {
		weekday: "long",
		day: "numeric",
		month: "long",
	});
	const wrap = el("div", { cls: "xl-header" });
	wrap.appendChild(el("div", { cls: "xl-header-date", text: date }));
	const clock = el("div", { cls: "xl-header-clock", text: hhmm(d) });
	wrap.appendChild(clock);
	host.appendChild(wrap);
	// aggiorna l'orologio al minuto
	const tick = () => (clock.textContent = hhmm(new Date()));
	const id = window.setInterval(tick, 15000);
	host.addEventListener("xl-dispose", () => window.clearInterval(id), { once: true });
}

function hhmm(d: Date): string {
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function renderStats(host: HTMLElement, ctx: RenderCtx): void {
	const { data, today } = ctx;
	const open = data.todos.filter((t) => !t.done);
	const overdue = open.filter((t) => t.due && t.due < today).length;
	const habitsDone = data.habits.filter((h) => {
		const v = buildHabitView(h, data.log, ctx.habitToday);
		return v.doneToday;
	}).length;
	const grid = el("div", { cls: "xl-stats" });
	const cell = (n: string, label: string, cls = "") =>
		el("div", { cls: `xl-stat ${cls}` }, [
			el("div", { cls: "xl-stat-n", text: n }),
			el("div", { cls: "xl-stat-l", text: label }),
		]);
	grid.appendChild(cell(String(open.length), ctx.lang === "it" ? "aperte" : "open"));
	grid.appendChild(cell(String(overdue), ctx.lang === "it" ? "in ritardo" : "overdue", overdue ? "is-alert" : ""));
	grid.appendChild(cell(`${habitsDone}/${data.habits.length}`, ctx.lang === "it" ? "abitudini" : "habits"));
	host.appendChild(grid);
}

/* ---------------- Habits ---------------- */

/** which way the day just changed: the rows come in from that side */
let dayMove: "" | "back" | "on" = "";

function showDay(ctx: RenderCtx, day: string): void {
	if (day === ctx.habitDay || day > ctx.habitToday) return;
	dayMove = day < ctx.habitDay ? "back" : "on";
	ctx.setHabitDay(day);
}

/** The days a habit can still be ticked on: one back, one on, and the day's name in the
    middle, which goes back to today. */
function daySwitch(ctx: RenderCtx): HTMLElement {
	const it = ctx.lang === "it";
	const past = ctx.habitDay < ctx.habitToday;
	const [y, m, d] = ctx.habitDay.split("-").map(Number);
	const name = !past
		? ui("today", ctx.lang)
		: ctx.habitDay === addDays(ctx.habitToday, -1)
		? it ? "Ieri" : "Yesterday"
		: new Date(y, m - 1, d).toLocaleDateString(locale(ctx.lang), { weekday: "short", day: "numeric", month: "short" });
	const key = (icon: string, label: string, days: number, off = false) => {
		const b = el("button", { cls: "xl-day-key", html: iconHtml(icon, 14)!, attr: { type: "button", title: label, "aria-label": label } }) as HTMLButtonElement;
		b.disabled = off;
		b.onclick = () => showDay(ctx, addDays(ctx.habitDay, days));
		return b;
	};
	const label = el("button", { cls: "xl-day-name", attr: { type: "button", title: past ? (it ? "Torna a oggi" : "Back to today") : "" } }, [
		el("span", { cls: dayMove ? `xl-day-${dayMove}` : "", text: name }),
	]) as HTMLButtonElement;
	label.disabled = !past;
	label.onclick = () => showDay(ctx, ctx.habitToday);
	return el("div", { cls: `xl-day${past ? " is-past" : ""}` }, [
		key("lucide-chevron-left", it ? "Giorno prima" : "Day before", -1),
		label,
		key("lucide-chevron-right", it ? "Giorno dopo" : "Day after", 1, !past),
	]);
}

export function renderHabits(host: HTMLElement, ctx: RenderCtx, withAdd = true): void {
	const section = el("div", { cls: "xl-section" });
	const head = el("div", { cls: "xl-section-head" }, [sectionTitle(ui("habits", ctx.lang))]);
	if (ctx.data.habits.length) head.appendChild(daySwitch(ctx));
	section.appendChild(head);
	if (withAdd) section.appendChild(habitAddForm(ctx));

	if (ctx.data.habits.length === 0) {
		section.appendChild(el("div", { cls: "xl-empty", text: ui("noHabits", ctx.lang) }));
		host.appendChild(section);
		return;
	}
	const list = el("div", { cls: `xl-habit-scroll${dayMove ? ` xl-day-${dayMove}` : ""}` });
	dayMove = "";
	const it = ctx.lang === "it";
	const groups = buildHabitGroups(ctx.data, ctx.habitToday, ctx.habitDay);
	const flatIds = (order: number[]): string[] => order.flatMap((i) => groups[i].habits.map((v) => v.habit.id));

	// Whole groups are draggable to reorder (grab a category anywhere, or a lone
	// habit); every group is also a drop target. Reordering rewrites the habit
	// order in the frontmatter (category order follows habit order).
	let dragFrom = -1;
	const clearDrops = () =>
		list.querySelectorAll(".xl-drop-before,.xl-drop-after").forEach((n) => n.classList.remove("xl-drop-before", "xl-drop-after"));
	const dragSource = (node: HTMLElement, gi: number) => {
		node.setAttribute("draggable", "true");
		node.addEventListener("dragstart", (e) => {
			const d = e as DragEvent;
			// setData is required for a drag to actually start in some engines
			if (d.dataTransfer) {
				d.dataTransfer.effectAllowed = "move";
				d.dataTransfer.setData("text/plain", String(gi));
			}
			dragFrom = gi;
			node.classList.add("is-dragging");
		});
		node.addEventListener("dragend", () => {
			node.classList.remove("is-dragging");
			clearDrops();
			dragFrom = -1;
		});
		node.addEventListener("dragover", (e) => {
			if (dragFrom < 0) return;
			e.preventDefault();
			const rect = node.getBoundingClientRect();
			const after = (e as DragEvent).clientY > rect.top + rect.height / 2;
			clearDrops();
			if (gi !== dragFrom) node.classList.add(after ? "xl-drop-after" : "xl-drop-before");
		});
		node.addEventListener("drop", (e) => {
			if (dragFrom < 0 || gi === dragFrom) return;
			e.preventDefault();
			const rect = node.getBoundingClientRect();
			const after = (e as DragEvent).clientY > rect.top + rect.height / 2;
			clearDrops();
			const order = groups.map((_, i) => i).filter((i) => i !== dragFrom);
			let idx = order.indexOf(gi);
			if (idx < 0) idx = order.length;
			if (after) idx++;
			order.splice(idx, 0, dragFrom);
			ctx.store.reorderHabits(flatIds(order));
		});
	};

	groups.forEach((group, gi) => {
		if (group.category) {
			const cs = group.category;
			const cat = el("div", { cls: "xl-category" });
			const iconSvg = iconHtml(cs.icon, 13);
			const iconEl = el("span", { cls: "xl-category-icon xl-cat-editable", html: iconSvg ?? iconHtml(NO_ICON, 13)!, attr: { title: it ? "Cambia icona" : "Change icon" } });
			iconEl.onclick = (e) => {
				e.stopPropagation();
				ctx.pickIcon(cs.icon, (newIcon) => {
					if (newIcon && newIcon !== cs.icon) ctx.store.setCategoryIcon(cs.icon, newIcon);
				});
			};
			const nameEl = el("span", { cls: "xl-category-name xl-cat-editable", text: cs.name, attr: { title: it ? "Rinomina categoria" : "Rename category" } });
			nameEl.onclick = (e) => {
				e.stopPropagation();
				startCategoryRename(nameEl, cs.icon, cs.name, ctx);
			};
			const grip = el("span", { cls: "xl-cat-grip", text: "⠿", attr: { "aria-hidden": "true", title: it ? "Trascina per riordinare" : "Drag to reorder" } });
			const changeIcon = () => iconEl.click();
			const head = el("div", { cls: "xl-category-head" }, [
				grip,
				iconEl,
				nameEl,
				el("span", { cls: "xl-group-count", text: String(group.habits.length) }),
			]);
			head.oncontextmenu = (e) => {
				e.preventDefault();
				e.stopPropagation();
				openContextMenu(e.clientX, e.clientY, [
					{ label: it ? "Rinomina" : "Rename", icon: NF.edit, onClick: () => startCategoryRename(nameEl, cs.icon, cs.name, ctx) },
					{ label: it ? "Cambia icona…" : "Change icon…", iconHtml: iconHtml(cs.icon, 14) ?? undefined, onClick: changeIcon },
					null,
					// the habits stay: only the group goes
					{ label: it ? "Elimina categoria" : "Delete category", hint: it ? "le abitudini restano" : "habits stay", icon: NF.trash, danger: true, onClick: () => ctx.store.deleteCategory(cs.icon) },
				]);
			};
			cat.appendChild(head);
			const body = el("div", { cls: "xl-category-body" });
			for (const v of group.habits) body.appendChild(habitRow(v, ctx));
			cat.appendChild(body);
			dragSource(cat, gi);
			list.appendChild(cat);
		} else {
			const row = habitRow(group.habits[0], ctx);
			row.classList.add("xl-habit-draggable");
			dragSource(row, gi);
			list.appendChild(row);
		}
	});
	section.appendChild(list);
	host.appendChild(section);
}

/** Swap a category's name label for an inline input (commit on Enter/blur). */
function startCategoryRename(nameEl: HTMLElement, icon: string, name: string, ctx: RenderCtx): void {
	// the whole category is draggable; disable it so the text field stays editable
	const cat = nameEl.closest(".xl-category");
	cat?.setAttribute("draggable", "false");
	const input = el("input", { cls: "xl-category-name-input", attr: { type: "text", value: name } }) as HTMLInputElement;
	input.addEventListener("mousedown", (e) => e.stopPropagation());
	nameEl.replaceWith(input);
	input.focus();
	input.select();
	let done = false;
	const commit = (save: boolean) => {
		if (done) return;
		done = true;
		const v = input.value.trim();
		if (save && v && v !== name) ctx.store.setCategoryName(icon, v);
		else ctx.rerender();
	};
	input.onkeydown = (e) => {
		if (e.key === "Enter") commit(true);
		if (e.key === "Escape") commit(false);
	};
	input.onblur = () => commit(true);
}

/** The categories to choose from, by name; the last entry makes a new one. */
function categoryChoices(current: string, ctx: RenderCtx, choose: (icon: string) => void): MenuEntry[] {
	const it = ctx.lang === "it";
	const all = habitCategories(ctx.data);
	return [
		{ checked: !all.some((c) => c.icon === current), label: it ? "Nessuna categoria" : "No category", iconHtml: iconHtml(NO_ICON, 14)!, onClick: () => choose("") },
		...all.map((c) => ({
			checked: c.icon === current,
			label: c.name,
			iconHtml: iconHtml(c.icon, 14) ?? iconHtml(NO_ICON, 14)!,
			hint: String(c.count),
			onClick: () => choose(c.icon),
		})),
		null,
		{ checked: false, label: it ? "Nuova categoria…" : "New category…", icon: NF.plus, onClick: () => ctx.newCategory(choose) },
	];
}

/** A button that says which category it is, icon and name, and opens the choice. */
function categoryButton(cls: string, current: string, ctx: RenderCtx, choose: (icon: string) => void): HTMLElement {
	const it = ctx.lang === "it";
	const now = habitCategories(ctx.data).find((c) => c.icon === current);
	const btn = el("button", { cls: `${cls} ${now ? "is-set" : ""}`, attr: { type: "button", title: it ? "Categoria dell'abitudine" : "The habit's category" } }, [
		el("span", { cls: "xl-cat-ico", html: iconHtml(now?.icon, 15) ?? iconHtml(NO_ICON, 15)! }),
		el("span", { cls: "xl-cat-name", text: now?.name ?? (it ? "Categoria" : "Category") }),
		el("span", { cls: "xl-cat-caret", text: "▾", attr: { "aria-hidden": "true" } }),
	]);
	btn.onclick = (e) => {
		e.stopPropagation();
		const r = btn.getBoundingClientRect();
		openContextMenu(r.left, r.bottom + 4, categoryChoices(now?.icon ?? "", ctx, choose));
	};
	return btn;
}

/** The habit being written. It lives out here because the page is redrawn while the category is
    being chosen; the category stays for the next habit, since they are often added in a row. */
const newHabit = { name: "", icon: "" };

function habitAddForm(ctx: RenderCtx): HTMLElement {
	const form = el("div", { cls: "xl-add" });
	const cat = categoryButton("xl-add-cat", newHabit.icon, ctx, (icon) => {
		newHabit.icon = icon;
		ctx.rerender();
	});
	const input = el("input", {
		cls: "xl-add-text",
		attr: { type: "text", placeholder: ui("newHabit", ctx.lang), value: newHabit.name },
	}) as HTMLInputElement;
	input.oninput = () => (newHabit.name = input.value);
	const btn = el("button", { cls: "xl-add-btn", html: lucideSvg("plus", 20)!, attr: { title: ui("add", ctx.lang), "aria-label": ui("add", ctx.lang) } });
	const submit = () => {
		const name = input.value.trim();
		if (!name) return;
		newHabit.name = "";
		playAdd();
		// a category deleted meanwhile is not brought back
		ctx.store.addHabit(name, habitCategories(ctx.data).find((c) => c.icon === newHabit.icon)?.icon);
	};
	btn.onclick = submit;
	input.onkeydown = (e) => {
		if (e.key === "Enter") submit();
	};
	form.append(cat, input, btn);
	return form;
}

/** the tick gets to play before the page is redrawn */
const TICK_MS = 440;

function habitRow(v: HabitView, ctx: RenderCtx): HTMLElement {
	const { habit } = v;
	const card = el("div", { cls: `xl-habit ${v.doneToday ? "is-done" : ""}` });
	const row = el("div", { cls: "xl-habit-row" });
	// the habit's label — hoisted so the complete handlers can play the cross-out on it
	const nameEl = el("span", { cls: "xl-habit-name", text: habit.name, attr: { title: habit.name } });

	const counterMode = habit.countable || habit.goal > 1;
	if (counterMode) {
		const counter = el("button", { cls: `xl-count ${v.doneToday ? "is-done" : ""}` });
		const sliced = habit.goal > 1;
		if (sliced) {
			counter.setAttribute("title", `${v.countToday}/${habit.goal}`);
			if (v.doneToday) {
				// completed: same filled accent square + check as the other habits
				counter.textContent = "✓";
			} else {
				// diagonal slices: faint oblique dividers always shown, filled diagonally
				setSlices(counter, v.countToday, habit.goal);
			}
		} else {
			counter.textContent = String(v.countToday);
		}
		const inc = () => ctx.store.incrementHabit(habit.id, ctx.habitDay);
		counter.onclick = (e) => {
			e.stopPropagation();
			if (sliced) {
				// goal-based (e.g. 2×/day): once complete, clicking again empties the box, to
				// count again from none — with the falling sound and the strike retracting
				if (v.doneToday) {
					playUncomplete();
					nameEl.classList.add("xl-uncrossing");
					counter.classList.remove("is-done");
					setSlices(counter, habit.goal, habit.goal);
					pourSlices(counter, habit.goal, 0, habit.goal, 300);
					window.setTimeout(() => ctx.store.clearHabit(habit.id, ctx.habitDay), 320);
					return;
				}
				playComplete();
				// the tick that completes it crosses the name out (normal check animation)
				if (v.countToday + 1 >= habit.goal) {
					nameEl.classList.add("xl-crossing");
					celebrate(counter, row);
					// the last slice shoots in, then the box is one
					pourSlices(counter, v.countToday, habit.goal, habit.goal, 110);
					window.setTimeout(() => {
						counter.classList.replace("xl-count-slice", "is-done");
						counter.textContent = "✓";
					}, 110);
					window.setTimeout(inc, TICK_MS + 60);
					return;
				}
				tickSlice(counter, v.countToday, habit.goal);
				window.setTimeout(inc, TICK_MS);
				return;
			}
			// free count (unlimited): every click is just +1 (the − button removes one)
			playComplete();
			nudge(counter);
			sparks(counter, [270]);
			counter.textContent = String(v.countToday + 1);
			window.setTimeout(inc, TICK_MS);
		};
		row.appendChild(counter);
		// a goal starts over from its own box: only a free count needs a way down
		if (!sliced && v.countToday > 0) {
			const minus = el("button", { cls: "xl-count-minus", text: "−" });
			minus.onclick = (e) => {
				e.stopPropagation();
				playUncomplete();
				ctx.store.decrementHabit(habit.id, ctx.habitDay);
			};
			row.appendChild(minus);
		}
	} else {
		const check = el("button", { cls: `xl-check ${v.doneToday ? "is-done" : ""}`, text: v.doneToday ? "✓" : "" });
		check.onclick = (e) => {
			e.stopPropagation();
			const run = () => ctx.store.toggleHabit(habit.id, ctx.habitDay);
			if (!v.doneToday) {
				// mirror the task: the box snaps shut + the name is crossed out left→right
				playComplete();
				check.textContent = "✓";
				check.classList.add("is-done");
				nameEl.classList.add("xl-crossing");
				celebrate(check, row);
				window.setTimeout(run, TICK_MS);
			} else {
				// un-check: falling sound + the strike retracting, then flip the state
				playUncomplete();
				check.classList.remove("is-done");
				check.textContent = "";
				nameEl.classList.add("xl-uncrossing");
				window.setTimeout(run, 260);
			}
		};
		row.appendChild(check);
	}

	// no icon for a single habit: icons are only for the category
	row.appendChild(nameEl);
	if (v.streak > 0) row.appendChild(el("span", { cls: "xl-streak", text: `${v.streak}×` }));

	// bell, before the dots so that these stay in one column: only when a reminder is set. No
	// room is kept for it otherwise — the row stays clean. Everything else (delete, settings,
	// history, ±) now lives in the right-click context menu (habitMenu below). Set or
	// clear a reminder from there → Settings.
	if (habit.reminders.length) {
		const bell = el("button", {
			cls: "xl-nf xl-habit-bell is-on",
			text: NF.bell,
			attr: {
				title:
					ctx.lang === "it"
						? `Promemoria: ${habit.reminders.join(", ")}`
						: `Reminders: ${habit.reminders.join(", ")}`,
			},
		});
		bell.onclick = (e) => {
			e.stopPropagation();
			editReminders(habit, ctx, bell.getBoundingClientRect());
		};
		row.appendChild(bell);
	}

	const strip = el("div", { cls: "xl-strip" });
	for (const day of v.last) {
		strip.appendChild(
			el("div", {
				cls: `xl-dot ${day.done ? "is-done" : ""} ${day.today ? "is-today" : day.date === ctx.habitToday ? "is-now" : ""}`,
				attr: { title: day.date },
			})
		);
	}
	row.appendChild(strip);

	row.onclick = () => {
		if (ctx.expanded.has(habit.id)) ctx.expanded.delete(habit.id);
		else {
			ctx.expanded.add(habit.id);
			justExpandedHabit = habit.id;
		}
		ctx.rerender();
	};
	card.appendChild(row);
	card.oncontextmenu = (e) => {
		e.preventDefault();
		e.stopPropagation();
		openContextMenu(e.clientX, e.clientY, habitMenu(v, ctx, new DOMRect(e.clientX, e.clientY)));
	};

	if (ctx.expanded.has(habit.id)) {
		const panel = el("div", { cls: "xl-habit-expand" });
		panel.appendChild(heatmap(v.counts, ctx));
		panel.appendChild(habitSettings(habit, ctx));
		card.appendChild(panel);
		// animate the slide-down only when this habit was just opened by a click
		if (justExpandedHabit === habit.id) {
			justExpandedHabit = null;
			requestAnimationFrame(() => expandIn(panel));
		}
	}
	return card;
}

function habitSettings(habit: Habit, ctx: RenderCtx): HTMLElement {
	const wrap = el("div");
	const key = `s:${habit.id}`;
	const open = ctx.settingsOpen.has(key);
	const toggle = el("button", {
		cls: "xl-habit-settings-toggle",
		text: open ? (ctx.lang === "it" ? "Nascondi impostazioni" : "Hide settings") : ui("settings", ctx.lang),
	});
	toggle.onclick = (e) => {
		e.stopPropagation();
		if (open) ctx.settingsOpen.delete(key);
		else ctx.settingsOpen.add(key);
		ctx.rerender();
	};
	wrap.appendChild(toggle);
	if (!open) return wrap;

	const panel = el("div", { cls: "xl-habit-settings" });
	panel.onclick = (e) => e.stopPropagation();

	const catRow = el("div", { cls: "xl-setting" }, [el("span", { cls: "xl-setting-label", text: ctx.lang === "it" ? "Categoria" : "Category" })]);
	catRow.appendChild(categoryButton("xl-set-cat", habit.icon, ctx, (icon) => ctx.store.setHabitFields(habit.id, { icon })));
	panel.appendChild(catRow);
	panel.appendChild(
		stepper(ui("perDay", ctx.lang), habit.goal, 1, (g) =>
			ctx.store.setHabitFields(habit.id, { goal: g === 1 ? "" : g })
		)
	);
	panel.appendChild(
		toggleRow(ui("freeCount", ctx.lang), habit.countable, (on) =>
			ctx.store.setHabitFields(habit.id, { countable: on ? "true" : "" })
		)
	);
	panel.appendChild(
		stepper(ui("cadence", ctx.lang), habit.cadence, 1, (c) =>
			ctx.store.setHabitFields(habit.id, { cadence: c === 1 ? "" : c })
		)
	);
	panel.appendChild(remindersRow(habit, ctx));
	wrap.appendChild(panel);
	return wrap;
}

function stepper(label: string, value: number, min: number, onChange: (v: number) => void): HTMLElement {
	const row = el("div", { cls: "xl-setting" });
	row.appendChild(el("span", { cls: "xl-setting-label", text: label }));
	const val = el("span", { cls: "xl-step-val", text: String(value) });
	const minus = el("button", { cls: "xl-step-btn", text: "−" });
	const plus = el("button", { cls: "xl-step-btn", text: "+" });
	minus.onclick = () => onChange(Math.max(min, value - 1));
	plus.onclick = () => onChange(value + 1);
	row.appendChild(el("div", { cls: "xl-stepper" }, [minus, val, plus]));
	return row;
}

function toggleRow(label: string, on: boolean, onChange: (on: boolean) => void): HTMLElement {
	const row = el("div", { cls: "xl-setting" });
	row.appendChild(el("span", { cls: "xl-setting-label", text: label }));
	const tog = el("button", { cls: `xl-toggle ${on ? "is-on" : ""}` }, [el("span", { cls: "xl-toggle-knob" })]);
	tog.onclick = () => onChange(!on);
	row.appendChild(tog);
	return row;
}

function editReminders(habit: Habit, ctx: RenderCtx, at: DOMRect): void {
	openRemindersPopup(at, habit.name, habit.reminders, ctx.lang, (times) => ctx.store.setHabitReminders(habit.id, times));
}

function remindersRow(habit: Habit, ctx: RenderCtx): HTMLElement {
	const row = el("div", { cls: "xl-setting xl-setting-col" });
	row.appendChild(el("span", { cls: "xl-setting-label", text: ui("reminders", ctx.lang) }));
	const chips = el("div", { cls: "xl-rem-chips" });
	for (const time of habit.reminders) {
		chips.appendChild(reminderChip(time, ctx.lang, () => ctx.store.setHabitReminders(habit.id, habit.reminders.filter((r) => r !== time))));
	}
	const add = el("button", { cls: "xl-rem-addbtn", text: "+", attr: { "aria-label": ctx.lang === "it" ? "Aggiungi promemoria" : "Add a reminder" } });
	add.onclick = () => editReminders(habit, ctx, add.getBoundingClientRect());
	chips.appendChild(add);
	row.appendChild(chips);
	return row;
}

/** The history: a column per week, a row per weekday with its name on the left. */
function heatmap(counts: Map<string, number>, ctx: RenderCtx): HTMLElement {
	const weeks = ctx.heatmapWeeks;
	const scroller = el("div", { cls: "xl-heatmap-scroll" });
	const grid = el("div", { cls: "xl-heatmap-grid" });
	const [y, m, day] = ctx.habitToday.split("-").map(Number);
	const dow = (new Date(y, m - 1, day).getDay() + 6) % 7;
	const start = addDays(ctx.habitToday, -dow - (weeks - 1) * 7);
	let done = 0;
	for (let i = 0; i < weeks * 7; i++) {
		const date = addDays(start, i);
		const cell = el("div", { cls: "xl-cell", attr: { title: date } });
		if (date > ctx.habitToday) cell.classList.add("is-future");
		else if (counts.has(date)) {
			cell.classList.add("is-done");
			done++;
		}
		if (date === ctx.habitDay) cell.classList.add("is-today");
		else if (date === ctx.habitToday) cell.classList.add("is-now");
		if (date <= ctx.habitToday) {
			cell.onclick = (e) => {
				e.stopPropagation();
				showDay(ctx, date);
			};
		}
		grid.appendChild(cell);
	}
	scroller.appendChild(grid);
	requestAnimationFrame(() => (scroller.scrollLeft = scroller.scrollWidth));
	const names = ctx.lang === "it" ? ["lun", "mar", "mer", "gio", "ven", "sab", "dom"] : ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
	const days = el("div", { cls: "xl-heatmap-days", attr: { "aria-hidden": "true" } }, names.map((text) => el("span", { text })));
	const cap = ctx.lang === "it"
		? `${done} completamenti nelle ultime ${weeks} settimane`
		: `${done} completions in the last ${weeks} weeks`;
	const box = el("div");
	box.append(el("div", { cls: "xl-heatmap" }, [days, scroller]), el("div", { cls: "xl-heatmap-caption", text: cap }));
	return box;
}

/* ---------------- Single habit ---------------- */

export function renderSingleHabit(host: HTMLElement, ctx: RenderCtx, habitId: string | undefined): void {
	const habit = ctx.data.habits.find((h) => h.id === habitId);
	const section = el("div", { cls: "xl-section" });
	if (!habit) {
		section.appendChild(el("div", { cls: "xl-empty", text: ctx.lang === "it" ? "Scegli un'abitudine nelle impostazioni del riquadro." : "Pick a habit in the tile settings." }));
		host.appendChild(section);
		return;
	}
	ctx.expanded.add(habit.id);
	const v = buildHabitView(habit, ctx.data.log, ctx.habitToday, ctx.habitDay);
	section.appendChild(habitRow(v, ctx));
	host.appendChild(section);
}

/* ---------------- Todos (by date) ---------------- */

export function renderTodos(host: HTMLElement, ctx: RenderCtx): void {
	const section = el("div", { cls: "xl-section" });
	section.appendChild(sectionTitle(ui("todos", ctx.lang)));
	const form = todoAddForm(ctx);
	form.prepend(el("div", { cls: "xl-add-sep" }));
	form.prepend(sortControl(ctx));
	section.appendChild(form);
	const list = el("div", { cls: "xl-todo-scroll" });

	// tasks exported from a note: one section per note, above everything else
	const { pinned, rest: todos } = splitPinned(ctx.data.todos);
	const sources = groupTodosBySource(todos);
	const openMain = todos.filter((t) => !t.done && !t.source);
	if (openMain.length === 0 && sources.length === 0 && !pinned.length) {
		list.appendChild(el("div", { cls: "xl-empty", text: ui("allDone", ctx.lang) + " ✨" }));
	}
	if (pinned.length) list.appendChild(pinnedGroup(pinned, ctx));
	for (const g of sources) {
		const groupEl = groupDetails(`src:${g.source}`, "xl-group xl-group-source", ctx);
		groupEl.appendChild(
			el("summary", { cls: "xl-group-title" }, [
				el("span", { cls: "xl-group-name", text: g.title }),
				el("span", { cls: "xl-group-count", text: String(g.todos.length) }),
				noteLink(g.source, ctx),
				chevron(),
			])
		);
		groupEl.append(...todoRows(g.todos, ctx));
		list.appendChild(groupEl);
	}

	const group = (id: TodoGroupId, todos: Todo[]) => {
		const groupEl = groupDetails(`grp:${id}`, `xl-group ${id === "overdue" ? "xl-group-overdue" : ""}`, ctx);
		groupEl.appendChild(
			el("summary", { cls: "xl-group-title" }, [
				el("span", { text: labelFor(id, ctx.lang) }),
				el("span", { cls: "xl-group-count", text: String(todos.length) }),
				chevron(),
			])
		);
		groupEl.append(...todoRows(todos, ctx));
		list.appendChild(groupEl);
	};
	if (ctx.sort === "date") {
		for (const g of groupTodos(todos, ctx.today, ctx.overduePlace, ctx.overdueNewest)) group(g.id, g.todos);
	} else {
		// the overdue ones keep their group in every order, unless they go with the others
		const place = ctx.overduePlace;
		const late = place === "today" ? [] : groupTodos(todos, ctx.today, place, ctx.overdueNewest).find((g) => g.overdue)?.todos ?? [];
		if (late.length && place === "top") group("overdue", late);
		const rest = openMain.filter((t) => !late.includes(t) && t.depth === 0).sort(sortComparator(ctx.sort));
		// subtasks stay with their task
		const tree = (tops: Todo[]) => tops.flatMap((t) => withSubtasks(ctx.data.todos, t));
		// by due date, what is overdue comes right after today and the coming days: the undated go below it
		const undated = late.length && place === "last" && ctx.sort.startsWith("due") ? rest.filter((t) => !t.due) : [];
		list.append(...todoRows(tree(rest.filter((t) => !undated.includes(t))), ctx));
		if (late.length && place === "last") group("overdue", late);
		if (undated.length) group("nodate", tree(undated));
	}

	const done = doneTodos(ctx.data.todos);
	if (done.length) {
		// groupDetails (not a bare <details>) so the open/closed state survives a
		// re-render — otherwise un-checking a completed task collapses this section.
		const details = groupDetails("grp:completed", "xl-done-group", ctx);
		details.appendChild(el("summary", {}, [el("span", { text: `${ui("completed", ctx.lang)} (${done.length})` }), chevron()]));
		details.append(...todoRows(done, ctx));
		list.appendChild(details);
	}
	section.appendChild(list);
	host.appendChild(section);
}

/** What was pinned: on top of every other group, in any order, and the one that stands out.
    Held and dragged, its tasks go in the order one likes. */
function pinnedGroup(todos: Todo[], ctx: RenderCtx): HTMLElement {
	const groupEl = groupDetails("grp:pinned", "xl-group xl-group-pinned", ctx);
	groupEl.appendChild(
		el("summary", { cls: "xl-group-title" }, [
			el("span", { cls: "xl-group-pin", text: NF.pin, attr: { "aria-hidden": "true" } }),
			el("span", { text: ctx.lang === "it" ? "Fissate" : "Pinned" }),
			el("span", { cls: "xl-group-count", text: String(todos.length) }),
			chevron(),
		])
	);
	const tops = todos.filter((t) => t.depth === 0);
	const blocks = tops.map((t) => el("div", { cls: "xl-pin-block" }, todoRows(withSubtasks(ctx.data.todos, t), ctx)));
	if (blocks.length > 1) {
		const title = ctx.lang === "it" ? "Trascina per riordinare" : "Drag to reorder";
		for (const b of blocks) b.querySelector(".xl-todo-main")?.append(el("span", { cls: "xl-pin-grip", text: "⠿", attr: { "data-grip": "", "aria-hidden": "true", title } }));
	}
	groupEl.append(...blocks);
	dragToOrder(blocks, (order) => ctx.store.orderPins(order.map((i) => tops[i].raw)));
	return groupEl;
}

function labelFor(id: TodoGroupId, lang: Lang): string {
	return groupLabel(id, lang);
}

/** A <details> whose open/closed state is remembered across re-renders. */
function groupDetails(key: string, cls: string, ctx: RenderCtx): HTMLDetailsElement {
	const open = !ctx.collapsedGroups.has(key);
	const d = el("details", { cls, attr: open ? { open: "" } : {} }) as HTMLDetailsElement;
	d.addEventListener("toggle", () => {
		if (d.open === !ctx.collapsedGroups.has(key)) return;
		ctx.setCollapsed(key, !d.open);
	});
	return d;
}

/** What tells a heading opens and closes; it turns with its group (styles.css). */
const chevron = (): HTMLElement => el("span", { cls: "xl-chevron", attr: { "aria-hidden": "true" } });

/** The sort button + menu. */
function sortControl(ctx: RenderCtx): HTMLElement {
	const it = ctx.lang === "it";
	const btn = el("button", { cls: "xl-sort-btn", attr: { type: "button", title: it ? "Ordina" : "Sort" } });
	btn.textContent = NF.sort;
	btn.style.fontFamily = "var(--xl-nerd)";
	btn.onclick = () => {
		const r = btn.getBoundingClientRect();
		openContextMenu(Math.max(6, r.right - 270), r.bottom + 4, () => {
			const now = ctx.order();
			return [
				...TODO_SORTS.map((s) => ({ checked: now.sort === s, label: sortLabel(s, ctx.lang), onClick: () => ctx.setTodoSort(s) })),
				null,
				...OVERDUE_PLACES.map((p) => ({ checked: now.overduePlace === p, label: overdueLabel(p, ctx.lang), onClick: () => ctx.setOverduePlace(p) })),
				null,
				{ checked: now.overdueNewest, label: it ? "Tra quelle in ritardo, prima le più recenti" : "Among the overdue, latest first", onClick: () => ctx.setOverdueNewest(!now.overdueNewest) },
			];
		});
	};
	return btn;
}

/* ---------------- Todos (folders) ---------------- */

export function renderFolders(host: HTMLElement, ctx: RenderCtx): void {
	const section = el("div", { cls: "xl-section" });
	section.appendChild(sectionTitle(ui("tasks", ctx.lang)));
	section.appendChild(todoAddForm(ctx));
	const scroll = el("div", { cls: "xl-todo-scroll" });
	const { pinned, rest } = splitPinned(ctx.data.todos);
	const folders = groupTodosByFolder(rest, ui("inbox", ctx.lang));
	if (pinned.length) scroll.appendChild(pinnedGroup(pinned, ctx));
	else if (folders.length === 0) {
		scroll.appendChild(el("div", { cls: "xl-empty", text: ui("allDone", ctx.lang) + " ✨" }));
	}
	for (const folder of folders) {
		const det = el("details", { cls: "xl-folder", attr: { open: "" } });
		const count = folder.sections.reduce((a, s) => a + s.todos.length, 0);
		det.appendChild(
			el("summary", { cls: "xl-folder-title" }, [
				el("span", { text: folder.list }),
				el("span", { cls: "xl-group-count", text: String(count) }),
				folder.source ? noteLink(folder.source, ctx) : null,
			])
		);
		for (const sec of folder.sections) {
			if (sec.section) {
				const sub = el("details", { cls: "xl-subfolder", attr: { open: "" } });
				sub.appendChild(
					el("summary", { cls: "xl-subfolder-title" }, [
						el("span", { text: sec.section }),
						el("span", { cls: "xl-group-count", text: String(sec.todos.length) }),
					])
				);
				sub.append(...todoRows(sec.todos, ctx));
				det.appendChild(sub);
			} else {
				det.append(...todoRows(sec.todos, ctx));
			}
		}
		scroll.appendChild(det);
	}
	section.appendChild(scroll);
	host.appendChild(section);
}

/** Button that opens, in Obsidian, the note a section's tasks were exported from. */
function noteLink(source: string, ctx: RenderCtx): HTMLElement {
	const label = ctx.lang === "it" ? "Apri la nota in Obsidian" : "Open the note in Obsidian";
	const btn = el("button", { cls: "xl-note-link", attr: { title: label, "aria-label": label }, html: lucideSvg("arrow-up-right", 12) ?? "↗" });
	btn.onclick = (e) => {
		// inside a <summary>: don't toggle the group
		e.preventDefault();
		e.stopPropagation();
		ctx.openNote(source);
	};
	return btn;
}

/** set when a task is added, so the next-rendered + button pops once */
let popAddBtn = false;
/** signature of the task just added, so its freshly-rendered row grows in once */
let justAdded: { text: string; due: string | null; time: string | null } | null = null;

function todoAddForm(ctx: RenderCtx): HTMLElement {
	const form = el("div", { cls: "xl-add" });
	const qaHint =
		ctx.lang === "it"
			? "Scrittura rapida: es. «pagare affitto domani 9:00 !alta»"
			: "Quick add: e.g. “pay rent tomorrow 9am !high”";
	const input = el("input", {
		cls: "xl-add-text",
		attr: { type: "text", placeholder: ui("newTask", ctx.lang), title: qaHint },
	}) as HTMLInputElement;
	// highlight overlay: a mirror behind the (transparent-text) input that paints
	// the recognised smart-text (dates / times / priority) in the accent colour.
	const field = el("div", { cls: "xl-add-field" });
	const mirror = el("div", { cls: "xl-add-mirror", attr: { "aria-hidden": "true" } });
	field.append(mirror, input);
	const paintMirror = () => {
		const raw = input.value;
		mirror.textContent = "";
		if (raw) {
			const { spans } = analyze(raw);
			let i = 0;
			for (const s of spans) {
				if (s.start > i) mirror.appendChild(document.createTextNode(raw.slice(i, s.start)));
				mirror.appendChild(el("span", { cls: `xl-smart xl-smart-${s.kind}`, text: raw.slice(s.start, s.end) }));
				i = s.end;
			}
			if (i < raw.length) mirror.appendChild(document.createTextNode(raw.slice(i)));
		}
		mirror.scrollLeft = input.scrollLeft;
	};
	input.addEventListener("input", paintMirror);
	input.addEventListener("scroll", () => { mirror.scrollLeft = input.scrollLeft; });
	const date = dateButton(null, ctx.dateFormat, ctx.lang);
	const time = timeButton("", ctx.lang);
	// custom priority picker: a compact button whose glyph/colour reflect the
	// chosen priority; clicking opens a colour-coded menu.
	let curPrio: Priority = Priority.None;
	const prio = el("button", {
		cls: "xl-add-prio",
		attr: { type: "button", title: ctx.lang === "it" ? "Priorità" : "Priority" },
	});
	const paintPrio = () => {
		prio.textContent = PRIO_BTN_GLYPH;
		prio.style.color = PRIO_VAR[curPrio];
		prio.classList.toggle("is-set", curPrio !== Priority.None);
	};
	paintPrio();
	prio.onclick = () => {
		const r = prio.getBoundingClientRect();
		openContextMenu(
			r.left,
			r.bottom + 4,
			PRIO_PICK.map((c) => ({
				label: ctx.lang === "it" ? c.it : c.en,
				icon: c.glyph,
				iconColor: c.color,
				onClick: () => {
					curPrio = c.value;
					paintPrio();
				},
			}))
		);
	};
	// media attach: a paperclip that picks files, copies them into the vault, and
	// embeds them into the task (Obsidian `![[…]]`) on submit.
	const pendingMedia: string[] = [];
	const fileInput = el("input", {
		cls: "xl-file-hidden",
		attr: { type: "file", multiple: "true", accept: "image/*,video/*,audio/*,application/pdf" },
	}) as HTMLInputElement;
	const clip = el("button", {
		cls: "xl-pickbtn xl-clip",
		text: "",
		attr: { type: "button", title: ctx.lang === "it" ? "Allega media" : "Attach media" },
	});
	// the paperclip lives in a wrap so a small preview strip can hang under it
	const clipWrap = el("div", { cls: "xl-pickbtn-wrap xl-clip-wrap" });
	const clipPreview = el("div", { cls: "xl-clip-preview" });
	clipWrap.append(clip, clipPreview);
	const paintClip = () => {
		const n = pendingMedia.length;
		clip.classList.toggle("is-set", n > 0);
		clip.title = n
			? (ctx.lang === "it" ? `${n} allegato/i` : `${n} attached`)
			: ctx.lang === "it" ? "Allega media" : "Attach media";
		// rebuild the preview strip shown under the paperclip
		clipPreview.replaceChildren();
		clipPreview.classList.toggle("is-open", n > 0);
		pendingMedia.forEach((p, i) => {
			const cell = el("div", { cls: "xl-clip-mcell", attr: { title: p } });
			if (isImagePath(p)) {
				const img = el("img", { cls: "xl-clip-mimg", attr: { alt: "", loading: "lazy" } }) as HTMLImageElement;
				void ctx.mediaSrc(p).then((src) => { if (src) img.src = src; });
				cell.appendChild(img);
			} else {
				cell.appendChild(el("span", { cls: "xl-clip-mfile", text: p.split(/[\\/]/).pop() ?? p }));
			}
			const rm = el("button", {
				cls: "xl-clip-mrm",
				text: "×",
				attr: { type: "button", title: ctx.lang === "it" ? "Rimuovi" : "Remove" },
			});
			rm.onclick = (e) => {
				e.stopPropagation();
				pendingMedia.splice(i, 1);
				paintClip();
			};
			cell.appendChild(rm);
			clipPreview.appendChild(cell);
		});
	};
	clip.onclick = () => fileInput.click();
	fileInput.onchange = async () => {
		const files = Array.from(fileInput.files ?? []);
		fileInput.value = "";
		for (const f of files) {
			try {
				const bytes = Array.from(new Uint8Array(await f.arrayBuffer()));
				pendingMedia.push(await ctx.attachMedia(f.name, bytes));
			} catch {
				/* attach failed: skip this file */
			}
		}
		paintClip();
	};

	let pinned = false;
	const pin = el("button", { cls: "xl-pickbtn xl-add-pin", text: NF.pin, attr: { type: "button", title: ctx.lang === "it" ? "Fissa in alto" : "Pin to top" } });
	const setPin = (on: boolean) => {
		pinned = on;
		pin.classList.toggle("is-set", on);
		pin.setAttribute("aria-pressed", String(on));
	};
	setPin(false);
	pin.onclick = () => setPin(!pinned);

	const btn = el("button", { cls: "xl-add-btn", html: lucideSvg("plus", 20)!, attr: { title: ui("add", ctx.lang), "aria-label": ui("add", ctx.lang) } });
	// pop the + when a task was just added (the form is rebuilt on re-render)
	if (popAddBtn) {
		popAddBtn = false;
		requestAnimationFrame(() => btn.classList.add("xl-pop"));
	}
	const submit = () => {
		const raw = input.value.trim();
		if (!raw) return;
		// TickTick-style quick add: pull date / time / priority out of the text,
		// but anything set explicitly in the pickers wins.
		const q = quickParse(raw);
		const parsed = q.text.length > 0;
		let text = parsed ? q.text : raw;
		// append any attached media as Obsidian embeds, so they persist in the line
		if (pendingMedia.length) text = `${text} ${pendingMedia.map((p) => `![[${p}]]`).join(" ")}`.trim();
		const due = date.getIso() ?? (parsed ? q.due : null);
		const t = time.getValue() || (parsed ? q.time : null);
		const prio = curPrio !== Priority.None ? curPrio : parsed && q.priority ? PRIO_FROM_KEY[q.priority] : Priority.None;
		// feedback: a falling "drop" sound now, a pop on the + button, and the new
		// row grows in (the inverse of the check-off collapse) on the next render
		playAdd();
		popAddBtn = true;
		justAdded = { text, due: due ?? null, time: t ?? null };
		ctx.store.addTodo(text, prio, due, t, pinned);
		input.value = "";
		paintMirror();
		date.clear();
		time.clear();
		curPrio = Priority.None;
		paintPrio();
		pendingMedia.length = 0;
		paintClip();
		setPin(false);
	};
	btn.onclick = submit;
	input.onkeydown = (e) => {
		if (e.key === "Enter") submit();
	};
	form.append(field, date.root, time.root, prio, clipWrap, pin, fileInput, btn);
	// on the phone the keys have a row of their own, there while something is being written
	input.addEventListener("focus", () => {
		if (form.classList.contains("is-open")) return;
		form.classList.add("is-open");
		const away = (e: Event) => {
			if (form.isConnected && ((e.target as Element).closest?.(".xl-add, .xl-ctx-overlay, .xl-pick-overlay") || input.value.trim() || pinned || pendingMedia.length || date.getIso() || time.getValue())) return;
			form.classList.remove("is-open");
			document.removeEventListener("pointerdown", away, true);
		};
		document.addEventListener("pointerdown", away, true);
	});
	return form;
}

/** Context-menu entries for a task (all its editable options). */
function todoMenu(todo: Todo, ctx: RenderCtx): MenuEntry[] {
	const it = ctx.lang === "it";
	return [
		// a subtask goes where its task goes
		...(todo.done || todo.depth > 0
			? []
			: [
					{
						label: todo.pinned ? (it ? "Togli dalle fissate" : "Unpin") : it ? "Fissa in alto" : "Pin to top",
						icon: NF.pin,
						onClick: () => ctx.store.updateTodo(todo, { pinned: !todo.pinned }),
					},
					null,
				]),
		{ label: it ? "Modifica…" : "Edit…", icon: NF.edit, onClick: () => ctx.editTodo(todo) },
		{
			label: todo.done ? (it ? "Riapri" : "Reopen") : it ? "Completa" : "Complete",
			icon: todo.done ? NF.undo : NF.check,
			onClick: () => ctx.store.toggleTodo(todo),
		},
		{
			label: it ? "Priorità" : "Priority",
			icon: NF.flag,
			children: PRIO_PICK.map((c) => ({
				label: it ? c.it : c.en,
				icon: c.glyph,
				iconColor: c.color,
				onClick: () => ctx.store.updateTodo(todo, { priority: c.value }),
			})),
		},
		null,
		{ label: it ? "Aggiungi subtask…" : "Add subtask…", icon: NF.plus, onClick: () => ctx.editTodo(todo, "add") },
		{ label: it ? "Metti sotto…" : "Put under…", icon: NF.nest, onClick: () => ctx.editTodo(todo, "under") },
		...(todo.depth > 0
			? [{ label: it ? "Rendi attività a sé" : "Make it a task of its own", icon: NF.lift, onClick: () => ctx.store.liftTodo(todo) }]
			: []),
		null,
		deleteEntry(todo, ctx),
	];
}

/** "Delete", saying so when subtasks go with it. */
function deleteEntry(todo: Todo, ctx: RenderCtx): MenuEntry {
	const n = withSubtasks(ctx.data.todos, todo).length - 1;
	const label = ctx.lang === "it" ? (n ? `Elimina con ${n} subtask` : "Elimina") : n ? `Delete with ${n} subtask${n > 1 ? "s" : ""}` : "Delete";
	return { label, icon: NF.trash, danger: true, onClick: () => ctx.store.deleteTodo(todo) };
}

/** Context-menu entries for a habit (all its editable options). */
function habitMenu(v: HabitView, ctx: RenderCtx, at: DOMRect): MenuEntry[] {
	const it = ctx.lang === "it";
	const { habit } = v;
	const counter = habit.countable || habit.goal > 1;
	const items: MenuEntry[] = [];
	if (counter) {
		items.push({ label: "+1", icon: NF.plus, onClick: () => ctx.store.incrementHabit(habit.id, ctx.habitDay) });
		items.push({ label: "−1", icon: NF.minus, disabled: v.countToday <= 0, onClick: () => ctx.store.decrementHabit(habit.id, ctx.habitDay) });
	} else {
		items.push({
			label: v.doneToday ? (it ? "Segna da fare" : "Mark not done") : it ? "Segna fatto" : "Mark done",
			icon: v.doneToday ? NF.undo : NF.check,
			onClick: () => ctx.store.toggleHabit(habit.id, ctx.habitDay),
		});
	}
	items.push(null);
	items.push({
		label: habit.reminders.length ? (it ? "Promemoria…" : "Reminders…") : it ? "Aggiungi promemoria…" : "Add a reminder…",
		icon: NF.bell,
		hint: habit.reminders.join(", "),
		onClick: () => editReminders(habit, ctx, at),
	});
	items.push({
		label: it ? "Categoria" : "Category",
		icon: NF.folder,
		children: categoryChoices(habit.icon, ctx, (icon) => ctx.store.setHabitFields(habit.id, { icon })),
	});
	items.push({
		label: it ? "Impostazioni…" : "Settings…",
		icon: NF.cog,
		onClick: () => {
			ctx.expanded.add(habit.id);
			ctx.settingsOpen.add(`s:${habit.id}`);
			ctx.rerender();
		},
	});
	items.push({
		label: ctx.expanded.has(habit.id) ? (it ? "Nascondi cronologia" : "Hide history") : it ? "Cronologia" : "History",
		icon: NF.history,
		onClick: () => {
			if (ctx.expanded.has(habit.id)) ctx.expanded.delete(habit.id);
			else ctx.expanded.add(habit.id);
			ctx.rerender();
		},
	});
	items.push(null);
	items.push({ label: it ? "Elimina" : "Delete", icon: NF.trash, danger: true, onClick: () => ctx.store.deleteHabit(habit.id) });
	return items;
}

/** The rows of a list, subtasks joined to the box of their task by a branch (styles.css). */
function todoRows(todos: Todo[], ctx: RenderCtx): HTMLElement[] {
	const tree = branches(ctx.data.todos, todos);
	return todos.map((todo, i) => {
		const row = todoRow(todo, ctx);
		const { level, open, parent } = tree[i];
		if (level) row.style.setProperty("--level", String(level));
		const line = (cls: string, at: number) => {
			const l = el("span", { cls: `xl-branch ${cls}`, attr: { "aria-hidden": "true" } });
			l.style.setProperty("--at", String(at));
			row.prepend(l);
		};
		open.forEach((on, at) => on && line("is-through", at));
		if (level) line("is-to", level - 1);
		if (parent) line("is-from", level);
		return row;
	});
}

/** A ticked task ticks its subtasks one by one, top to bottom (`Widgets.kt` does the same):
    the first after a moment, a long list quicker than a short one. */
const CASCADE_FROM = 200;
const cascadeStep = (n: number) => Math.min(130, 900 / n);

/** The rows of a task's subtasks, right below its own. */
function subtaskRows(row: HTMLElement): HTMLElement[] {
	const level = (r: Element) => Number((r as HTMLElement).style.getPropertyValue("--level")) || 0;
	const out: HTMLElement[] = [];
	for (let r = row.nextElementSibling; r?.classList.contains("xl-todo") && level(r) > level(row); r = r.nextElementSibling) out.push(r as HTMLElement);
	return out;
}

/** A subtask ticked along with its task: the same gesture, smaller. */
function follow(row: HTMLElement, i: number): void {
	if (!row.isConnected) return;
	const check = row.querySelector<HTMLElement>(".xl-check")!;
	playStep(i);
	check.classList.add("is-done", "xl-checking");
	check.textContent = "✓";
	row.querySelector(".xl-todo-text")?.classList.add("xl-crossing");
	nudge(check);
	buzz(6);
}

/** Rows that go away as one; with subtasks it takes longer, there is more to close. */
function leaveTogether(rows: HTMLElement[], fn: () => void): void {
	if (rows.length === 1 || !rows[0].isConnected) return collapseThenRun(rows[0], fn);
	const all = el("div", { cls: "xl-leaving" });
	rows[0].before(all);
	all.append(...rows);
	collapseThenRun(all, fn, 460);
}

function todoRow(todo: Todo, ctx: RenderCtx): HTMLElement {
	const wrap = el("div", { cls: `xl-todo ${todo.done ? "is-done" : ""}` });
	// the row just added by the quick-add form grows in once (inverse of collapse)
	if (justAdded && !todo.done && todo.text === justAdded.text && (todo.due ?? null) === justAdded.due && (todo.time ?? null) === justAdded.time) {
		justAdded = null;
		requestAnimationFrame(() => expandIn(wrap));
	}
	const row = el("div", { cls: "xl-todo-main" });
	const check = el("button", { cls: `xl-check xl-check-sm ${todo.done ? "is-done" : ""}`, text: todo.done ? "✓" : "" });
	check.onclick = (e) => {
		e.stopPropagation();
		if (todo.done) {
			playUncomplete();
			ctx.store.toggleTodo(todo);
			return;
		}
		playComplete();
		check.classList.add("is-done");
		check.textContent = "✓";
		text.classList.add("xl-crossing"); // left→right strike before the row collapses
		celebrate(check, row);
		const under = subtaskRows(wrap);
		const open = under.filter((r) => !r.classList.contains("is-done"));
		const cascade = open.length ? CASCADE_FROM + (open.length - 1) * cascadeStep(open.length) : 0;
		open.forEach((r, i) => window.setTimeout(() => follow(r, i), CASCADE_FROM + i * cascadeStep(open.length)));
		window.setTimeout(() => leaveTogether([wrap, ...under], () => ctx.store.toggleTodo(todo)), cascade + TICK_MS - 60);
	};
	row.appendChild(check);

	if (todo.priority !== Priority.None) {
		row.appendChild(el("span", { cls: `xl-prio-dot ${PRIO_CLASS[todo.priority]}` }));
	}
	// pull any media embeds out of the text: they render as thumbnails, not raw `![[…]]`
	const { clean, paths } = extractMedia(todo.text);
	const text = el("div", { cls: "xl-todo-text" });
	renderRich(text, clean);
	// click on the text = open the edit popup (not the links); inline rename is gone
	text.onclick = (e) => {
		if ((e.target as HTMLElement).closest("a")) return;
		e.stopPropagation();
		ctx.editTodo(todo);
	};
	row.appendChild(text);
	if (paths.length) row.appendChild(mediaStrip(paths, ctx));
	// click in the empty space of the row = edit popup
	row.onclick = () => ctx.editTodo(todo);
	// right-click = context menu with every editable option
	row.oncontextmenu = (e) => {
		e.preventDefault();
		e.stopPropagation();
		openContextMenu(e.clientX, e.clientY, todoMenu(todo, ctx));
	};

	if (todo.due) {
		const overdue = !todo.done && todo.due < ctx.today;
		const dateText = todo.due === ctx.today ? ui("dueToday", ctx.lang) : formatDue(todo.due, ctx.lang);
		row.appendChild(el("span", { cls: `xl-due ${overdue ? "is-overdue" : ""}`, text: dateText }));
	}
	// event time shown softly to the right of the task
	if (todo.time) {
		row.appendChild(el("span", { cls: "xl-task-time", text: todo.time }));
	}
	const del = el("button", { cls: "xl-del", text: "×" });
	del.onclick = (e) => {
		e.stopPropagation();
		// one click is enough for one task, not for all those under it
		if (withSubtasks(ctx.data.todos, todo).length > 1) openContextMenu(e.clientX, e.clientY, [deleteEntry(todo, ctx)]);
		else ctx.store.deleteTodo(todo);
	};
	row.appendChild(del);
	wrap.appendChild(row);

	if (todo.description) {
		const desc = el("div", { cls: "xl-todo-desc" });
		for (const line of todo.description.split("\n")) {
			const d = el("div");
			renderRich(d, line);
			desc.appendChild(d);
		}
		wrap.appendChild(desc);
	}
	return wrap;
}

function formatDue(iso: string, lang: Lang): string {
	const [y, m, d] = iso.split("-").map(Number);
	const date = new Date(y, m - 1, d);
	const sameYear = y === new Date().getFullYear();
	return date.toLocaleDateString(locale(lang), { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

/* ---------------- History overview ---------------- */

export function renderHistory(host: HTMLElement, ctx: RenderCtx): void {
	const section = el("div", { cls: "xl-section" });
	section.appendChild(sectionTitle(ui("history", ctx.lang)));
	if (ctx.data.habits.length === 0) {
		section.appendChild(el("div", { cls: "xl-empty", text: ui("noHabits", ctx.lang) }));
		host.appendChild(section);
		return;
	}
	for (const group of buildHabitGroups(ctx.data, ctx.habitToday)) {
		if (group.category) {
			section.appendChild(
				el("div", { cls: "xl-hist-cat" }, [el("span", { text: group.category.name })])
			);
		}
		for (const v of group.habits) section.appendChild(historyLine(v, ctx));
	}
	host.appendChild(section);
}

function historyLine(v: HabitView, ctx: RenderCtx): HTMLElement {
	const line = el("div", { cls: "xl-hist-line" });
	line.appendChild(el("span", { cls: "xl-hist-name", text: v.habit.name, attr: { title: v.habit.name } }));
	const s = streak(v.counts, ctx.habitToday, v.habit.goal, v.habit.cadence);
	if (s > 0) line.appendChild(el("span", { cls: "xl-streak", text: `${s}×` }));
	const strip = el("div", { cls: "xl-hist-strip" });
	const DAYS = 28;
	for (let i = DAYS - 1; i >= 0; i--) {
		const d = addDays(ctx.habitToday, -i);
		strip.appendChild(
			el("div", { cls: `xl-cell ${v.counts.has(d) ? "is-done" : ""} ${d === ctx.habitToday ? "is-today" : ""}`, attr: { title: d } })
		);
	}
	line.appendChild(strip);
	return line;
}

/* ---------------- Dispatcher ---------------- */

export function renderTileBody(host: HTMLElement, type: string, habitId: string | undefined, ctx: RenderCtx): void {
	clear(host);
	switch (type) {
		case "header": return renderHeader(host, ctx);
		case "stats": return renderStats(host, ctx);
		case "habits": return renderHabits(host, ctx);
		case "todos": return renderTodos(host, ctx);
		case "folders": return renderFolders(host, ctx);
		case "history": return renderHistory(host, ctx);
		case "habit": return renderSingleHabit(host, ctx, habitId);
		default: host.appendChild(el("div", { cls: "xl-empty", text: "?" }));
	}
}
