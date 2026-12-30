import { icons } from "lucide";
import { nfGlyph } from "./nficons";

/* Renders lucide icons (the ones used by the Obsidian plugin) as inline SVG, so
   habits show their icon in the widget too. */

type IconNode = [string, Record<string, string>][];

function pascal(name: string): string {
	return name.replace(/(^|-)([a-z0-9])/g, (_m, _s, c: string) => c.toUpperCase());
}

/** Elenco dei nomi icona lucide in kebab-case (es. "pill", "arrow-down"). */
let cachedNames: string[] | null = null;
export function lucideIconNames(): string[] {
	if (cachedNames) return cachedNames;
	const out: string[] = [];
	for (const key of Object.keys(icons)) {
		const kebab = key
			.replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
			.replace(/([a-z\d])([A-Z])/g, "$1-$2")
			.toLowerCase();
		if (pascal(kebab) === key) out.push(kebab);
	}
	out.sort();
	cachedNames = out;
	return out;
}

/** SVG lucide per un nome icona ("lucide-pill" o "pill"), o null se non esiste. */
export function lucideSvg(iconName: string, size = 14): string | null {
	const key = pascal(iconName.replace(/^lucide-/, ""));
	const node = (icons as Record<string, IconNode>)[key];
	if (!node) return null;
	const inner = node
		.map(([tag, attrs]) => {
			const a = Object.entries(attrs)
				.map(([k, v]) => `${k}="${v}"`)
				.join(" ");
			return `<${tag} ${a} />`;
		})
		.join("");
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
}

function escapeHtml(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Hand-drawn inline icons keyed by a custom token. A clean, minimal cigarette
    (stroke style, matches lucide) that also replaces the old busy "nf-cigarette"
    glyph wherever it is still stored, so existing vault data upgrades for free. */
function customSvg(icon: string, size: number): string | null {
	if (icon !== "xl-cig" && icon !== "nf-cigarette") return null;
	return (
		`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
		`stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
		`<g transform="rotate(-35 12 12)">` +
		`<rect x="2.5" y="9.5" width="19" height="5" rx="2.5"/>` +
		`<line x1="8" y1="9.5" x2="8" y2="14.5"/></g>` +
		// smoke: a clean S-wisp rising from the lit tip, kept inside the 24×24 viewBox
		// (top stays above y≈1 so the svg edge never crops it; the 20px glyph sits well
		// inside the 34px round badge, so the badge doesn't clip it either).
		`<path d="M19.2 6.5c-.9-.6-1.2-1.7-.5-2.5c.7-.8 .4-1.8-.4-2.3" stroke-width="1.5"/></svg>`
	);
}

/** Stands where no icon has been chosen yet: "pick a symbol". Same as the Obsidian plugin. */
export const NO_ICON = "lucide-shapes";

/** Unified icon markup for a stored icon token. A few custom tokens render a
    hand-drawn SVG; Nerd Font glyphs ("nf-<name>") render as a font span; legacy
    lucide tokens ("lucide-<name>") fall back to inline SVG so existing vault data
    keeps working. Returns null when nothing matches. */
export function iconHtml(icon: string | undefined | null, size = 14): string | null {
	if (!icon) return null;
	const custom = customSvg(icon, size);
	if (custom) return custom;
	const g = nfGlyph(icon);
	if (g) return `<span class="xl-nf-icon" style="font-size:${size}px;line-height:1">${escapeHtml(g)}</span>`;
	return lucideSvg(icon, size);
}
