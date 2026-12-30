// Custom date & time picker popups, styled like the priority context menu, so the
// task date/time fields don't fall back to the native OS pickers (which render
// inconsistently and follow the OS locale). Each opens over a dim backdrop near
// its anchor button; click-outside or Escape closes it.

import { clear, el } from "./dom";

type Lang = "it" | "en";

let overlay: HTMLElement | null = null;

/** True if one was open. */
export function closePicker(): boolean {
	if (!overlay) return false;
	overlay.remove();
	overlay = null;
	window.removeEventListener("keydown", onKey);
	return true;
}

function onKey(e: KeyboardEvent): void {
	if (e.key === "Escape") closePicker();
}

/** Where the visible page ends: above the phone's keyboard when it is open. */
export const viewBottom = (): number =>
	window.innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--xl-ime")) || 0);

/** Mount `panel` over a dim backdrop and place it under `anchor`, flipping up and
   clamping so it stays on screen. */
function openAt(panel: HTMLElement, anchor: DOMRect): void {
	closePicker();
	overlay = el("div", { cls: "xl-pick-overlay" });
	overlay.appendChild(panel);
	document.body.appendChild(overlay);
	const gap = 4;
	const pad = 6;
	// its own size: on screen it is still growing in
	const r = { width: panel.offsetWidth, height: panel.offsetHeight };
	let left = anchor.left;
	let top = anchor.bottom + gap;
	if (left + r.width + pad > window.innerWidth) left = Math.max(pad, window.innerWidth - r.width - pad);
	if (left < pad) left = pad;
	if (top + r.height + pad > viewBottom()) top = anchor.top - r.height - gap;
	if (top < pad) top = pad;
	panel.style.left = `${left}px`;
	panel.style.top = `${top}px`;
	overlay.addEventListener("mousedown", (e) => {
		if (e.target === overlay) closePicker();
	});
	window.addEventListener("keydown", onKey);
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const toIso = (y: number, m: number, d: number) => `${y}-${pad2(m + 1)}-${pad2(d)}`;

const MONTHS_IT = [
	"gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
	"luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre",
];
const MONTHS_EN = [
	"January", "February", "March", "April", "May", "June",
	"July", "August", "September", "October", "November", "December",
];
const DOW_IT = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];
const DOW_EN = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/** A mini-calendar popup. `iso` is the current `yyyy-mm-dd` (or null); `onPick`
   gets the chosen ISO date, or null when the user clears it. */
export function openDatePopup(
	anchor: DOMRect,
	iso: string | null,
	lang: Lang,
	onPick: (iso: string | null) => void
): void {
	const months = lang === "it" ? MONTHS_IT : MONTHS_EN;
	const dows = lang === "it" ? DOW_IT : DOW_EN;
	const now = new Date();
	const todayIso = toIso(now.getFullYear(), now.getMonth(), now.getDate());
	const sel = iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
	let view = sel
		? new Date(+sel.slice(0, 4), +sel.slice(5, 7) - 1, 1)
		: new Date(now.getFullYear(), now.getMonth(), 1);

	const panel = el("div", { cls: "xl-pickpop xl-datepop" });
	const head = el("div", { cls: "xl-pickpop-head" });
	const prev = el("button", { cls: "xl-pickpop-nav", text: "‹", attr: { type: "button" } });
	const title = el("div", { cls: "xl-pickpop-title" });
	const next = el("button", { cls: "xl-pickpop-nav", text: "›", attr: { type: "button" } });
	head.append(prev, title, next);
	panel.appendChild(head);

	const dowRow = el("div", { cls: "xl-datepop-dow" });
	for (const d of dows) dowRow.appendChild(el("span", { text: d }));
	panel.appendChild(dowRow);

	const grid = el("div", { cls: "xl-datepop-grid" });
	panel.appendChild(grid);

	const foot = el("div", { cls: "xl-pickpop-foot" });
	const todayBtn = el("button", { cls: "xl-pickpop-foot-btn", text: lang === "it" ? "Oggi" : "Today", attr: { type: "button" } });
	const clearBtn = el("button", { cls: "xl-pickpop-foot-btn", text: lang === "it" ? "Cancella" : "Clear", attr: { type: "button" } });
	todayBtn.onclick = () => { onPick(todayIso); closePicker(); };
	clearBtn.onclick = () => { onPick(null); closePicker(); };
	foot.append(todayBtn, clearBtn);
	panel.appendChild(foot);

	const renderGrid = () => {
		clear(grid);
		title.textContent = `${months[view.getMonth()]} ${view.getFullYear()}`;
		const first = new Date(view.getFullYear(), view.getMonth(), 1);
		const startDow = (first.getDay() + 6) % 7; // Monday-first
		const daysInMonth = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
		const prevDays = new Date(view.getFullYear(), view.getMonth(), 0).getDate();
		for (let i = 0; i < 42; i++) {
			const dayNum = i - startDow + 1;
			let m = view.getMonth();
			let d = dayNum;
			let out = false;
			if (dayNum < 1) { m -= 1; d = prevDays + dayNum; out = true; }
			else if (dayNum > daysInMonth) { m += 1; d = dayNum - daysInMonth; out = true; }
			const dt = new Date(view.getFullYear(), m, d);
			const cellIso = toIso(dt.getFullYear(), dt.getMonth(), dt.getDate());
			const cell = el("button", { cls: "xl-datepop-day", text: String(dt.getDate()), attr: { type: "button" } });
			if (out) cell.classList.add("is-out");
			if (cellIso === todayIso) cell.classList.add("is-today");
			if (sel && cellIso === sel) cell.classList.add("is-sel");
			cell.onclick = () => { onPick(cellIso); closePicker(); };
			grid.appendChild(cell);
		}
	};
	prev.onclick = () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); renderGrid(); };
	next.onclick = () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); renderGrid(); };
	renderGrid();

	openAt(panel, anchor);
}

/** Two columns, hours and minutes (in steps of 5), with the chosen one lit. */
function timeColumns(h: number, min: number, onChange: (value: string) => void): { cols: HTMLElement; value: () => string; settle: () => void } {
	const cols = el("div", { cls: "xl-timepop-cols" });
	const value = () => `${pad2(h)}:${pad2(min)}`;
	const column = (count: number, step: number, get: () => number, set: (v: number) => void) => {
		const col = el("div", { cls: "xl-timepop-col" });
		const paint = () => {
			for (const o of Array.from(col.children) as HTMLElement[]) o.classList.toggle("is-sel", Number(o.dataset.v) === get());
			col.querySelector(".is-sel")?.scrollIntoView({ block: "center" });
		};
		for (let i = 0; i < count; i += step) {
			const o = el("button", { cls: "xl-timepop-opt", text: pad2(i), attr: { type: "button" } });
			o.dataset.v = String(i);
			o.onclick = () => { set(i); paint(); onChange(value()); };
			col.appendChild(o);
		}
		cols.appendChild(col);
		return paint;
	};
	const paints = [column(24, 1, () => h, (v) => (h = v)), column(60, 5, () => min, (v) => (min = v))];
	return { cols, value, settle: () => paints.forEach((p) => p()) };
}

/** An hour / minute popup (minutes in steps of 5). `value` is the current "HH:mm"
   (or ""); `onPick` gets the chosen value live, or null when cleared. */
export function openTimePopup(
	anchor: DOMRect,
	value: string,
	lang: Lang,
	onPick: (value: string | null) => void
): void {
	const m = /^(\d{1,2}):(\d{2})$/.exec(value || "");
	const preview = el("div", { cls: "xl-timepop-preview" });
	const time = timeColumns(m ? Math.min(23, +m[1]) : 9, m ? Math.min(55, Math.round(+m[2] / 5) * 5) : 0, (v) => {
		preview.textContent = v;
		onPick(v);
	});
	preview.textContent = time.value();
	const clearBtn = el("button", { cls: "xl-pickpop-foot-btn", text: lang === "it" ? "Cancella" : "Clear", attr: { type: "button" } });
	const doneBtn = el("button", { cls: "xl-pickpop-foot-btn is-primary", text: lang === "it" ? "Fatto" : "Done", attr: { type: "button" } });
	clearBtn.onclick = () => { onPick(null); closePicker(); };
	doneBtn.onclick = () => { onPick(time.value()); closePicker(); };
	openAt(
		el("div", { cls: "xl-pickpop xl-timepop" }, [
			el("div", { cls: "xl-pickpop-head xl-timepop-head" }, [preview]),
			time.cols,
			el("div", { cls: "xl-pickpop-foot" }, [clearBtn, doneBtn]),
		]),
		anchor
	);
	time.settle();
}

export function reminderChip(time: string, lang: Lang, remove: () => void): HTMLElement {
	const x = el("button", { cls: "xl-rem-chip-x", text: "×", attr: { type: "button", "aria-label": lang === "it" ? `Togli ${time}` : `Remove ${time}` } });
	x.onclick = remove;
	return el("span", { cls: "xl-rem-chip" }, [el("span", { text: time }), x]);
}

/** A habit's reminders: the times it has, each with its ×, and one more to add. The panel stays
   open, so that several can be set in one go. `onChange` gets the whole list, in order. */
export function openRemindersPopup(anchor: DOMRect, name: string, times: string[], lang: Lang, onChange: (times: string[]) => void): void {
	const it = lang === "it";
	let list = [...times].sort();
	const chips = el("div", { cls: "xl-rem-chips xl-rempop-chips" });
	const add = el("button", { cls: "xl-pickpop-foot-btn is-primary", attr: { type: "button" } });
	const change = (next: string[]) => {
		list = next.sort();
		onChange(list);
		paint();
	};
	const time = timeColumns(times.length ? 20 : 10, 0, () => paint());
	const paint = () => {
		clear(chips);
		if (!list.length) chips.appendChild(el("span", { cls: "xl-rempop-none", text: it ? "Nessun promemoria" : "No reminders yet" }));
		for (const t of list) {
			chips.appendChild(reminderChip(t, lang, () => change(list.filter((o) => o !== t))));
		}
		const v = time.value();
		add.textContent = it ? `Aggiungi ${v}` : `Add ${v}`;
		(add as HTMLButtonElement).disabled = list.includes(v);
	};
	add.onclick = () => change([...list, time.value()]);
	const done = el("button", { cls: "xl-pickpop-foot-btn", text: it ? "Chiudi" : "Close", attr: { type: "button" } });
	done.onclick = closePicker;
	paint();
	openAt(
		el("div", { cls: "xl-pickpop xl-timepop xl-rempop" }, [
			el("div", { cls: "xl-rempop-head" }, [
				el("span", { cls: "xl-rempop-title", text: it ? "Promemoria" : "Reminders" }),
				el("span", { cls: "xl-rempop-name", text: name }),
			]),
			chips,
			time.cols,
			el("div", { cls: "xl-pickpop-foot" }, [done, add]),
		]),
		anchor
	);
	time.settle();
}
