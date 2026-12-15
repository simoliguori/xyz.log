// Date format for the task date fields. The native <input type="date"> follows
// the OS locale (so on an Italian PC it always shows "gg/mm/aaaa" and eats a lot
// of width); here we use a compact text field whose format the user picks in
// settings, with a small calendar button that still opens the native picker.

import { el } from "./dom";
import { NF } from "./nf";
import { openDatePopup, openTimePopup } from "./pickers";

type Lang = "it" | "en";

export type DateFormat = "dmy" | "mdy" | "iso";

export const DATE_FORMATS: DateFormat[] = ["dmy", "mdy", "iso"];

/** Placeholder / human label for a format, e.g. "dd/mm/yyyy". */
export function datePlaceholder(fmt: DateFormat): string {
	switch (fmt) {
		case "mdy":
			return "mm/dd/yyyy";
		case "iso":
			return "yyyy-mm-dd";
		default:
			return "dd/mm/yyyy";
	}
}

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO `yyyy-mm-dd` → display text in the chosen format. "" if iso is empty/invalid. */
export function formatIso(iso: string | null | undefined, fmt: DateFormat): string {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
	if (!m) return "";
	const [, y, mo, d] = m;
	if (fmt === "iso") return `${y}-${mo}-${d}`;
	if (fmt === "mdy") return `${mo}/${d}/${y}`;
	return `${d}/${mo}/${y}`;
}

/** Display text (lenient about separators / leading zeros) → ISO `yyyy-mm-dd`,
   or null if it isn't a valid date. */
export function parseDate(text: string, fmt: DateFormat): string | null {
	const parts = text.trim().split(/[^\d]+/).filter(Boolean).map(Number);
	if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
	let y: number, mo: number, d: number;
	if (fmt === "iso") [y, mo, d] = parts;
	else if (fmt === "mdy") [mo, d, y] = parts;
	else [d, mo, y] = parts;
	if (y < 100) y += 2000;
	if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1000 || y > 9999) return null;
	// reject impossible days like 31/02
	const dt = new Date(y, mo - 1, d);
	if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
	return `${y}-${pad(mo)}-${pad(d)}`;
}

export interface DateField {
	root: HTMLElement;
	/** current value as ISO `yyyy-mm-dd`, or null when empty/invalid */
	getIso(): string | null;
	clear(): void;
}

/** A compact date field: a format-aware text input plus a calendar button that
   opens the custom calendar popup. `extraClass` lets callers tag it. */
export function dateField(iso: string | null, fmt: DateFormat, lang: Lang = "en", extraClass = ""): DateField {
	const root = el("div", { cls: `xl-datefield ${extraClass}`.trim() });
	const text = el("input", {
		cls: "xl-df-text",
		attr: {
			type: "text",
			placeholder: datePlaceholder(fmt),
			inputmode: "numeric",
			value: iso ? formatIso(iso, fmt) : "",
			title: datePlaceholder(fmt),
		},
	}) as HTMLInputElement;
	const cal = el("button", { cls: "xl-df-cal", text: NF.calendar, attr: { type: "button", tabindex: "-1" } });

	const markBad = () => {
		const bad = text.value.trim() !== "" && parseDate(text.value, fmt) === null;
		text.classList.toggle("is-bad", bad);
	};
	text.oninput = markBad;
	cal.onclick = () => {
		openDatePopup(cal.getBoundingClientRect(), parseDate(text.value, fmt), lang, (picked) => {
			text.value = picked ? formatIso(picked, fmt) : "";
			markBad();
		});
	};

	root.append(text, cal);
	return {
		root,
		getIso: () => parseDate(text.value, fmt),
		clear: () => {
			text.value = "";
			text.classList.remove("is-bad");
		},
	};
}

const CLOCK_GLYPH = ""; // clock-o

/** A compact icon BUTTON (no visible text) that opens the custom calendar popup;
   it tints when a date is set and shows the value as a tooltip. */
export function dateButton(iso: string | null, fmt: DateFormat, lang: Lang = "en"): DateField {
	const root = el("div", { cls: "xl-pickbtn-wrap" });
	let value = iso ?? "";
	const btn = el("button", { cls: "xl-pickbtn", text: NF.calendar, attr: { type: "button" } });
	const paint = () => {
		btn.classList.toggle("is-set", !!value);
		btn.title = value ? formatIso(value, fmt) : datePlaceholder(fmt);
	};
	btn.onclick = () => {
		openDatePopup(btn.getBoundingClientRect(), value || null, lang, (picked) => {
			value = picked ?? "";
			paint();
		});
	};
	paint();
	root.append(btn);
	return {
		root,
		getIso: () => value || null,
		clear: () => {
			value = "";
			paint();
		},
	};
}

export interface TimeField {
	root: HTMLElement;
	getValue(): string;
	clear(): void;
}

/** A compact icon BUTTON (no visible text) that opens the custom time popup. */
export function timeButton(value = "", lang: Lang = "en"): TimeField {
	const root = el("div", { cls: "xl-pickbtn-wrap" });
	let val = value;
	const btn = el("button", { cls: "xl-pickbtn", text: CLOCK_GLYPH, attr: { type: "button" } });
	const paint = () => {
		btn.classList.toggle("is-set", !!val);
		btn.title = val || "--:--";
	};
	btn.onclick = () => {
		openTimePopup(btn.getBoundingClientRect(), val, lang, (picked) => {
			val = picked ?? "";
			paint();
		});
	};
	paint();
	root.append(btn);
	return {
		root,
		getValue: () => val,
		clear: () => {
			val = "";
			paint();
		},
	};
}
