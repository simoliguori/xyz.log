// Custom date & time picker popups, styled like the priority context menu, so the
// task date/time fields don't fall back to the native OS pickers (which render
// inconsistently and follow the OS locale). Each opens over a dim backdrop near
// its anchor button; click-outside or Escape closes it.

import { clear, el } from "./dom";

type Lang = "it" | "en";

let overlay: HTMLElement | null = null;

export function closePicker(): void {
	if (overlay) {
		overlay.remove();
		overlay = null;
		window.removeEventListener("keydown", onKey);
	}
}

function onKey(e: KeyboardEvent): void {
	if (e.key === "Escape") closePicker();
}

/** Mount `panel` over a dim backdrop and place it under `anchor`, flipping up and
   clamping so it stays on screen. */
function openAt(panel: HTMLElement, anchor: DOMRect): void {
	closePicker();
	overlay = el("div", { cls: "xl-pick-overlay" });
	overlay.appendChild(panel);
	document.body.appendChild(overlay);
	const gap = 4;
	const pad = 6;
	const r = panel.getBoundingClientRect();
	let left = anchor.left;
	let top = anchor.bottom + gap;
	if (left + r.width + pad > window.innerWidth) left = Math.max(pad, window.innerWidth - r.width - pad);
	if (left < pad) left = pad;
	if (top + r.height + pad > window.innerHeight) top = anchor.top - r.height - gap;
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

/** An hour / minute popup (minutes in steps of 5). `value` is the current "HH:mm"
   (or ""); `onPick` gets the chosen value live, or null when cleared. */
export function openTimePopup(
	anchor: DOMRect,
	value: string,
	lang: Lang,
	onPick: (value: string | null) => void
): void {
	const m = /^(\d{1,2}):(\d{2})$/.exec(value || "");
	let h = m ? Math.min(23, +m[1]) : 9;
	let min = m ? Math.min(55, Math.round(+m[2] / 5) * 5) : 0;

	const panel = el("div", { cls: "xl-pickpop xl-timepop" });
	const head = el("div", { cls: "xl-pickpop-head xl-timepop-head" });
	const preview = el("div", { cls: "xl-timepop-preview" });
	head.appendChild(preview);
	panel.appendChild(head);

	const cols = el("div", { cls: "xl-timepop-cols" });
	const hourCol = el("div", { cls: "xl-timepop-col" });
	const minCol = el("div", { cls: "xl-timepop-col" });
	cols.append(hourCol, minCol);
	panel.appendChild(cols);

	const scrollSel = (col: HTMLElement) => {
		const s = col.querySelector(".is-sel") as HTMLElement | null;
		if (s) s.scrollIntoView({ block: "center" });
	};
	const paint = () => {
		preview.textContent = `${pad2(h)}:${pad2(min)}`;
		hourCol.querySelectorAll(".xl-timepop-opt").forEach((n) => {
			n.classList.toggle("is-sel", Number((n as HTMLElement).dataset.v) === h);
		});
		minCol.querySelectorAll(".xl-timepop-opt").forEach((n) => {
			n.classList.toggle("is-sel", Number((n as HTMLElement).dataset.v) === min);
		});
	};

	for (let i = 0; i < 24; i++) {
		const o = el("button", { cls: "xl-timepop-opt", text: pad2(i), attr: { type: "button" } });
		o.dataset.v = String(i);
		o.onclick = () => { h = i; onPick(`${pad2(h)}:${pad2(min)}`); paint(); scrollSel(hourCol); };
		hourCol.appendChild(o);
	}
	for (let i = 0; i < 60; i += 5) {
		const o = el("button", { cls: "xl-timepop-opt", text: pad2(i), attr: { type: "button" } });
		o.dataset.v = String(i);
		o.onclick = () => { min = i; onPick(`${pad2(h)}:${pad2(min)}`); paint(); scrollSel(minCol); };
		minCol.appendChild(o);
	}

	const foot = el("div", { cls: "xl-pickpop-foot" });
	const clearBtn = el("button", { cls: "xl-pickpop-foot-btn", text: lang === "it" ? "Cancella" : "Clear", attr: { type: "button" } });
	const doneBtn = el("button", { cls: "xl-pickpop-foot-btn is-primary", text: lang === "it" ? "Fatto" : "Done", attr: { type: "button" } });
	clearBtn.onclick = () => { onPick(null); closePicker(); };
	doneBtn.onclick = () => { onPick(`${pad2(h)}:${pad2(min)}`); closePicker(); };
	foot.append(clearBtn, doneBtn);
	panel.appendChild(foot);

	paint();
	openAt(panel, anchor);
	scrollSel(hourCol);
	scrollSel(minCol);
}
