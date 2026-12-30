/**
 * Builds the runtime of the design system from the app's own source, so that what its previews
 * show is what the app does: `system/components/bundle.js` and `bundle.css`.
 * Run `node design/build.mjs` after changing the UI's motion, sounds or styles, then publish `system/`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "../apps/windows-widget");
const out = join(here, "system/components");
const esbuild = createRequire(join(app, "package.json"))("esbuild");

const { outputFiles } = esbuild.buildSync({
	stdin: {
		contents: `
			export { motionIcon, playMotion } from "./motionicon";
			export { DURATION, glow } from "./motion";
			export { playTone, renderTone, TONE_RATE } from "./tones";
			export { installPress, celebrate } from "./press";
			export { sliceStyle, pourSlices, tickSlice } from "./slices";
			export { analyze } from "./quickadd";`,
		resolveDir: join(app, "src"),
		loader: "ts",
	},
	bundle: true, minify: true, write: false, format: "iife", globalName: "XyzLog", target: "es2022",
});
writeFileSync(join(out, "bundle.js"), `/* xyz.log: motion, sounds and press feedback, built from apps/windows-widget/src */\n${outputFiles[0].text}`);

const KEEP = new RegExp(
	"\\.xl-(check|checking|burst|sweep|count(?:-minus|-slice)?|slice(?:-\\w+)?|motion|habit-row|habit-name|habit|streak|strip|dot|branch|todo-main|todo-text|todo-desc|todo|due|prio-\\w+|smart|" +
	"section-title|group-title|group-count|category-head|category-name|tab|icon-btn|pickbtn|add-btn|logo|heatmap(?:-\\w+)?|cell|bad-(cell|ico|meta|name|count|timer))(?![\\w-])"
);
const FRAMES = /^@keyframes xl-tick-draw/;
const css = readFileSync(join(app, "src/styles.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [];
for (let i = 0; i < css.length; ) {
	const open = css.indexOf("{", i);
	if (open < 0) break;
	let depth = 1, end = open + 1;
	for (; depth; end++) depth += css[end] === "{" ? 1 : css[end] === "}" ? -1 : 0;
	const head = css.slice(i, open).trim();
	const wanted = FRAMES.test(head) || (KEEP.test(head) && !/xl-(android|ov-|app|theme|strip-)|^@/.test(head));
	if (wanted) rules.push(`${head} ${css.slice(open, end)}`);
	i = end;
}
const root = css.match(/:root\s*\{[^}]*\}/)[0]
	// the colours come from tokens.json
	.replace(/--xl-(bg|bg2|surface|border|text|muted|accent|accent-bright|accent-soft|overdue|prio-\w+): [^;]+;/g, "--xl-$1: var(--$1);")
	.replace(/--xl-opacity: [^;]+;/, "--xl-opacity: var(--card-opacity);");
writeFileSync(join(out, "bundle.css"), `/* built from apps/windows-widget/src/styles.css by design/build.mjs */
@import url("https://fonts.googleapis.com/css2?family=Roboto+Mono:wght@400;500&family=Roboto:wght@400;500;700&display=swap");
${root}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 12px/1.4 var(--font-body); }
.nf { font-family: var(--font-glyph); }
${rules.join("\n")}
`);
