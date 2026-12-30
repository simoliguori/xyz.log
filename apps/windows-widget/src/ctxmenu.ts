// A right-click context menu: a popup over a dimmed backdrop, with optional
// flyout submenus. Opening animates in with the shared bézier (see styles.css).

import { viewBottom } from "./pickers";
import { el } from "./dom";

export interface MenuItem {
	label: string;
	/** small leading glyph (emoji or short text) */
	icon?: string;
	/** the same, as markup (a category's icon) */
	iconHtml?: string;
	/** a quiet note at the end of the row */
	hint?: string;
	/** CSS color for the icon (e.g. a per-priority accent) */
	iconColor?: string;
	danger?: boolean;
	disabled?: boolean;
	/** a choice that is on or off: its check mark gets a column of its own */
	checked?: boolean;
	/** a flyout submenu */
	children?: MenuEntry[];
	onClick?: () => void;
}

/** `null` renders a divider line. */
export type MenuEntry = MenuItem | null;

let overlay: HTMLElement | null = null;

/** True if one was open. */
export function closeContextMenu(): boolean {
	if (!overlay) return false;
	overlay.remove();
	overlay = null;
	window.removeEventListener("keydown", onKey);
	return true;
}

function onKey(e: KeyboardEvent): void {
	if (e.key === "Escape") closeContextMenu();
}

function position(menu: HTMLElement, x: number, y: number): void {
	const pad = 6;
	// its own size: on screen it is still growing in
	const r = { width: menu.offsetWidth, height: menu.offsetHeight };
	let left = x;
	let top = y;
	if (left + r.width + pad > window.innerWidth) left = Math.max(pad, window.innerWidth - r.width - pad);
	if (top + r.height + pad > viewBottom()) top = Math.max(pad, viewBottom() - r.height - pad);
	menu.style.left = `${left}px`;
	menu.style.top = `${top}px`;
}

/** `after`: what a click does to the menu, instead of closing it. */
function buildMenu(items: MenuEntry[], depth: number, after: () => void = closeContextMenu): HTMLElement {
	const menu = el("div", { cls: `xl-ctx-menu ${depth > 0 ? "is-sub" : ""}`.trim() });
	let openFlyout: HTMLElement | null = null;

	for (const item of items) {
		if (item === null) {
			menu.appendChild(el("div", { cls: "xl-ctx-sep" }));
			continue;
		}
		const row = el("button", {
			cls: `xl-ctx-item ${item.danger ? "is-danger" : ""} ${item.disabled ? "is-disabled" : ""} ${item.children ? "has-sub" : ""}`.trim(),
			attr: { type: "button" },
		});
		if (item.checked !== undefined) {
			row.setAttribute("role", "menuitemcheckbox");
			row.setAttribute("aria-checked", String(item.checked));
			row.appendChild(el("span", { cls: `xl-ctx-check ${item.checked ? "is-on" : ""}` }));
		}
		if (item.icon) {
			const ic = el("span", { cls: "xl-ctx-icon", text: item.icon });
			if (item.iconColor) ic.style.color = item.iconColor;
			row.appendChild(ic);
		}
		if (item.iconHtml) row.appendChild(el("span", { cls: "xl-ctx-icon", html: item.iconHtml }));
		row.appendChild(el("span", { cls: "xl-ctx-label", text: item.label }));
		if (item.hint) row.appendChild(el("span", { cls: "xl-ctx-hint", text: item.hint }));
		if (item.children) row.appendChild(el("span", { cls: "xl-ctx-arrow", text: "▸" }));

		if (item.disabled) {
			menu.appendChild(row);
			continue;
		}

		if (item.children) {
			const showFlyout = () => {
				if (openFlyout) openFlyout.remove();
				const fly = buildMenu(item.children!, depth + 1);
				menu.appendChild(fly);
				const rr = row.getBoundingClientRect();
				const fr = fly.getBoundingClientRect();
				let fx = rr.right + 2;
				if (fx + fr.width + 6 > window.innerWidth) fx = rr.left - fr.width - 2;
				fly.style.left = `${fx - menu.getBoundingClientRect().left}px`;
				fly.style.top = `${rr.top - menu.getBoundingClientRect().top}px`;
				openFlyout = fly;
			};
			row.onmouseenter = showFlyout;
			row.onclick = showFlyout;
		} else {
			row.onclick = () => {
				if (after === closeContextMenu) after();
				item.onClick?.();
				if (after !== closeContextMenu) after();
			};
		}
		menu.appendChild(row);
	}
	return menu;
}

/** Open a context menu at the given viewport coordinates. When `items` is a function the menu
    is a panel of choices: a click leaves it open and redraws it, a click outside closes it. */
export function openContextMenu(x: number, y: number, items: MenuEntry[] | (() => MenuEntry[])): void {
	closeContextMenu();
	const mine = (overlay = el("div", { cls: "xl-ctx-overlay" }));
	let menu: HTMLElement;
	if (typeof items === "function") {
		const redraw = () => {
			if (overlay !== mine) return;
			const next = buildMenu(items(), 0, redraw);
			// same place, no entrance: only what changed should catch the eye
			next.style.cssText = `${menu.style.cssText};animation:none;min-width:${menu.offsetWidth}px`;
			const from = [...menu.querySelectorAll(".xl-ctx-check")].map((c) => c.classList.contains("is-on"));
			next.querySelectorAll(".xl-ctx-check").forEach((c, i) => c.classList.toggle("is-new", c.classList.contains("is-on") && !from[i]));
			menu.replaceWith(next);
			menu = next;
		};
		menu = buildMenu(items(), 0, redraw);
	} else menu = buildMenu(items, 0);
	overlay.appendChild(menu);
	document.body.appendChild(overlay);
	position(menu, x, y);
	overlay.addEventListener("mousedown", (e) => {
		if (e.target === overlay) closeContextMenu();
	});
	overlay.addEventListener("contextmenu", (e) => {
		e.preventDefault();
		closeContextMenu();
	});
	window.addEventListener("keydown", onKey);
}
