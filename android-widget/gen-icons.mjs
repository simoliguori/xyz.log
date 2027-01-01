// Writes app/src/main/assets/icons.json: the icon set of the shared UI, for the native
// widgets. Lucide icons become a single SVG path; Nerd Font ones are font glyphs.
// Also motion.json, the animated bad-habit icons (motion.ts) sampled frame by frame, and
// sfx/*.pcm, the tap sounds (tones.ts) as 16-bit mono samples.
// Usage: node android-widget/gen-icons.mjs   (Node 22.18+, which runs .ts files)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderTone, STEPS } from "../apps/windows-widget/src/tones.ts";
import { DURATION, GLOW, GLOW_ALPHA, glow, hop, motionFrame, STROKE, TOKENS, VARIANTS } from "../apps/windows-widget/src/motion.ts";

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "../apps/windows-widget");
const { icons } = createRequire(join(web, "package.json"))("lucide");

const n = (v) => Number(v ?? 0);
const shape = {
	path: (a) => a.d,
	line: (a) => `M${a.x1} ${a.y1}L${a.x2} ${a.y2}`,
	polyline: (a) => "M" + a.points.trim().split(/[\s,]+/).join(" "),
	polygon: (a) => "M" + a.points.trim().split(/[\s,]+/).join(" ") + "Z",
	circle: (a) => ellipse(n(a.cx), n(a.cy), n(a.r), n(a.r)),
	ellipse: (a) => ellipse(n(a.cx), n(a.cy), n(a.rx), n(a.ry)),
	rect: (a) => {
		const [x, y, w, h] = [n(a.x), n(a.y), n(a.width), n(a.height)];
		const r = Math.min(n(a.rx ?? a.ry), w / 2, h / 2);
		if (!r) return `M${x} ${y}h${w}v${h}h${-w}Z`;
		const c = (dx, dy) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
		return `M${x + r} ${y}h${w - 2 * r}${c(r, r)}v${h - 2 * r}${c(-r, r)}h${2 * r - w}${c(-r, -r)}v${2 * r - h}${c(r, -r)}Z`;
	},
};
const ellipse = (cx, cy, rx, ry) => `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;

const lucide = {};
for (const [key, node] of Object.entries(icons)) {
	const kebab = key
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
		.replace(/([a-z\d])([A-Z])/g, "$1-$2")
		.toLowerCase();
	lucide[kebab] = node.map(([tag, a]) => shape[tag](a)).join("");
}

const nf = {};
const src = readFileSync(join(web, "src/nficons.ts"), "utf8");
for (const m of src.matchAll(/name: "([^"]+)", glyph: "([^"]+)"/g)) nf[m[1]] = JSON.parse(`"${m[2].replace(/\\u\{([0-9a-f]+)\}/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))}"`);

writeFileSync(join(here, "app/src/main/assets/icons.json"), JSON.stringify({ lucide, nf }));

const FRAME_MS = 40;
const scenes = {};
for (const kind of Object.keys(DURATION)) {
	const last = Math.round(DURATION[kind] / FRAME_MS);
	scenes[kind] = {
		tokens: TOKENS[kind],
		stroke: STROKE[kind],
		variants: Array.from({ length: VARIANTS[kind] }, (_, n) => Array.from({ length: last + 1 }, (_, i) => motionFrame(kind, i / last, n))),
	};
}
writeFileSync(join(here, "app/src/main/assets/motion.json"), JSON.stringify({
	frameMs: FRAME_MS,
	// size of an icon without a scene while it is lit: one more, one taken back
	hop: [false, true].map((back) => Array.from({ length: 41 }, (_, i) => Math.round(hop(i / 40, back) * 1000) / 1000)),
	// brightness of the glow over a scene, for any number of frames
	glow: { ...GLOW, alpha: GLOW_ALPHA, curve: Array.from({ length: 41 }, (_, i) => Math.round(glow(i / 40) * 100) / 100) },
	scenes,
}));

mkdirSync(join(here, "app/src/main/assets/sfx"), { recursive: true });
const pcm = (file, tone) =>
	writeFileSync(join(here, `app/src/main/assets/sfx/${file}.pcm`), new Uint8Array(Int16Array.from(tone, (v) => Math.round(v * 32767)).buffer));
for (const name of ["press", "complete", "uncomplete", "add", "bad", "badUndo", ...STEPS]) pcm(name, renderTone(name));
// a widget hears of a tap when it is over: the click down is in the sample, and the click up falls
// where the box springs back (Tick.kt: it starts at frame 2 of 22, and is up at a fifth of them)
const HELD = ((22 / 5 - 2) * 24) / 1000;
pcm("tapComplete", renderTone("complete", HELD));
pcm("tapUncomplete", renderTone("uncomplete", HELD));
pcm("tapBad", renderTone("bad", HELD));
pcm("tapBadUndo", renderTone("badUndo", HELD));
console.log(Object.keys(lucide).length, "lucide,", Object.keys(nf).length, "nerd font");
