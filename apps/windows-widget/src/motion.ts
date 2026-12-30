/**
 * Animated icons for the bad habits: the pack flicks out a cigarette that is smoked in the air while
 * another one comes up,
 * a cup of coffee swings over, pours out in gulps and lands full again, a pill is pushed out through the foil of its blister.
 *
 * Every scene is a pure function of time that returns drawing steps, painted in order; an
 * "erase" step clears what is already there, so things can pass in front of each other.
 * The web UI turns the steps into SVG; `android-widget/gen-icons.mjs` samples the same
 * scenes for the home-screen widget. At t=0 and t=1 a scene is at rest.
 */
export type MotionKind = "cig" | "coffee" | "pill";
/** [what, path data, opacity] in a 512x512 box; strokes are STROKE[kind] wide */
export type Step = ["s" | "f" | "e", string, number];

export const STROKE: Record<MotionKind, number> = { cig: 14, coffee: 17, pill: 17 };
export const DURATION: Record<MotionKind, number> = { cig: 1560, coffee: 1680, pill: 1200 };
/** how many different rest positions a scene goes through (the raised cigarette moves on) */
export const VARIANTS: Record<MotionKind, number> = { cig: 4, coffee: 1, pill: 1 };

export const TOKENS: Record<MotionKind, string[]> = {
	cig: ["nf-cigarette", "xl-cig", "lucide-cigarette", "🚬"],
	coffee: ["nf-coffee", "lucide-coffee", "☕"],
	pill: ["nf-pill", "lucide-pill", "💊"],
};

/** The scene for a bad habit's icon (or emoji, when it has no icon), if there is one. */
export function motionKind(icon: string | undefined, emoji = ""): MotionKind | null {
	const token = icon || emoji;
	return (Object.keys(TOKENS) as MotionKind[]).find((k) => TOKENS[k].includes(token)) ?? null;
}

/* ---- time ---- */
const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** progress of t between a and b */
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const inQuad = (k: number) => k * k;
const outCubic = (k: number) => 1 - (1 - k) ** 3;
const inOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const outBack = (k: number) => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2;

/** The icon lights up while it plays: red for one more, green for one taken back. */
export const GLOW = { add: "#ff5046", remove: "#3cd278" };
/** how solid the halo is at its brightest, whatever its colour */
export const GLOW_ALPHA = 0.5;
/** brightness of the glow, from the tap (0) to the end of the scene (1) */
export const glow = (t: number) => outCubic(span(t, 0, 0.1)) * (1 - inOut(span(t, 0.45, 1)));

/** An icon without a scene of its own is squeezed by the tap and springs back; one taken back only
    sinks. Scale of the icon at a moment of the glow. The CSS has it too (`xlBadHop`). */
export const hop = (t: number, back = false) => {
	const down = 1 - (back ? 0.16 : 0.24) * outCubic(span(t, 0, 0.1));
	if (back) return down + (1 - down) * inOut(span(t, 0.1, 0.32));
	return down + (1.2 - down) * outCubic(span(t, 0.1, 0.24)) - 0.26 * inOut(span(t, 0.24, 0.38)) + 0.06 * inOut(span(t, 0.38, 0.5));
};

/* ---- shapes: commands whose arguments are all points, so they can be moved around ---- */
type Pt = [number, number];
type Shape = [string, ...Pt[]][];
type Move = (p: Pt) => Pt;

/** scale, then rotate (degrees) around `c`, then shift */
const move = (o: { c?: Pt; scale?: number; rot?: number; dx?: number; dy?: number }): Move => {
	const [cx, cy] = o.c ?? [256, 256];
	const a = ((o.rot ?? 0) * Math.PI) / 180;
	const k = o.scale ?? 1;
	return ([x, y]) => {
		const u = (x - cx) * k;
		const v = (y - cy) * k;
		return [cx + u * Math.cos(a) - v * Math.sin(a) + (o.dx ?? 0), cy + u * Math.sin(a) + v * Math.cos(a) + (o.dy ?? 0)];
	};
};
const path = (s: Shape, m: Move = (p) => p) =>
	s.map(([c, ...pts]) => c + pts.map((p) => m(p).map((n) => Math.round(n * 10) / 10).join(" ")).join(" ")).join("");
const poly = (closed: boolean, ...pts: Pt[]): Shape => [
	...pts.map((p, i): Shape[number] => [i ? "L" : "M", p]),
	...(closed ? ([["Z"]] as Shape) : []),
];
const round = (x0: number, y0: number, x1: number, y1: number, r: number): Shape => {
	const k = r * 0.45;
	return [
		["M", [x0 + r, y0]], ["L", [x1 - r, y0]], ["C", [x1 - k, y0], [x1, y0 + k], [x1, y0 + r]],
		["L", [x1, y1 - r]], ["C", [x1, y1 - k], [x1 - k, y1], [x1 - r, y1]],
		["L", [x0 + r, y1]], ["C", [x0 + k, y1], [x0, y1 - k], [x0, y1 - r]],
		["L", [x0, y0 + r]], ["C", [x0, y0 + k], [x0 + k, y0], [x0 + r, y0]], ["Z"],
	];
};

/* ---- the pack ---- */
/** the moments of the scene: the flick, the cigarette lights up, it is smoked, the next one pops */
const [FLICK, LIT, SMOKED, NEXT] = [0.14, 0.42, 0.78, 0.72];

function cig(t: number, n: number): Step[] {
	const out: Step[] = [];
	const slot = (i: number) => 189 + 33.3 * (((i % 4) + 4) % 4);
	// the pack is drawn tall and narrow: smaller than the box, or it outweighs the other icons
	const pack: Move = move({ c: [256, 262], scale: 0.8 });

	// it crouches, flicks upwards, ducks to leave room for the smoke, then springs back
	const crouch = outCubic(span(t, 0, FLICK - 0.02)) * (1 - span(t, FLICK - 0.02, FLICK + 0.04));
	const jump = Math.sin(Math.PI * span(t, FLICK, FLICK + 0.16));
	const duck = inOut(span(t, FLICK + 0.1, LIT)) * (1 - inOut(span(t, NEXT - 0.04, NEXT + 0.06)));
	const k1 = span(t, NEXT + 0.04, 1);
	const spring = Math.sin(k1 * 14) * Math.exp(-4 * k1) * (1 - k1);
	const tall = 1 - 0.17 * crouch + 0.1 * jump - 0.22 * duck + 0.16 * spring;
	const wide = 1 + 0.1 * crouch - 0.05 * jump + 0.06 * duck - 0.08 * spring;
	const tilt = move({ c: [256, 504], rot: -3 * crouch + 4 * jump + 3 * spring, dy: -20 * jump });
	const kick: Move = ([x, y]) => pack(tilt([256 + (x - 256) * wide, 504 + (y - 504) * tall]));

	// inside: the lid behind and the row of cigarettes
	out.push(["s", path([...poly(false, [123, 90], [123, 57], [390, 57], [390, 90]), ...poly(false, [165, 132], [348, 132])], kick), 1]);
	for (const x of [156, 189, 222.3, 255.6, 288.9, 322.2, 356]) out.push(["s", path(poly(false, [x, 57], [x, 156]), kick), 1]);

	const stick = (i: number, top: number) => {
		const x = slot(i);
		const body = round(x, top, x + 33.3, top + 235, 4);
		out.push(["e", path(body, kick), 1], ["s", path(body, kick), 1], ["s", path(poly(false, [x, top + 75], [x + 33.3, top + 75]), kick), 1]);
	};
	const rise = span(t, NEXT, NEXT + 0.16);
	if (rise > 0) stick(n + 1, mix(57, 7, outBack(rise)));
	if (t < FLICK) stick(n, 7 + 26 * crouch);

	// the cigarette slides out of the pack, leans over to the angle it is smoked at, and burns down
	const up = span(t, FLICK, LIT);
	const burn = span(t, LIT, SMOKED);
	const gone = 1 - span(t, SMOKED, SMOKED + 0.1);
	if (up > 0 && gone > 0) {
		const from = pack([slot(n) + 16.6, 124]);
		const lean = inOut(span(up, 0.3, 1));
		const m = move({
			c: [0, 0], scale: mix(0.8, 0.98, up), rot: 60 * lean,
			dx: mix(from[0], 246, lean), dy: mix(from[1], 66, outCubic(up)) + 26 * inQuad(1 - gone),
		});
		// from the tip (it moves back as it burns) to the filter
		const tip = -117 + 156 * inOut(burn);
		// in the pack the band is near the top; it slides to the filter while it shoots up
		const band = mix(-42, 45, span(up, 0, 0.35));
		const body = round(-16.6, tip, 16.6, 118, 4);
		out.push(["e", path(body, m), gone], ["s", path(body, m), gone], ["s", path(poly(false, [-16.6, band], [16.6, band]), m), gone]);
		// the ember glows as if someone were taking a drag, twice
		if (burn > 0) out.push(["f", path(round(-19, tip - 8 - 10 * Math.abs(Math.sin(burn * Math.PI * 2)), 19, tip + 14, 9), m), gone]);
		const [ex, ey] = m([0, tip]);
		// lighting it: a few sparks around the tip
		const spark = span(t, LIT - 0.02, LIT + 0.12);
		if (spark > 0 && spark < 1)
			for (const a of [-120, -75, -30, 15, 60]) {
				const [c, d] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
				const r = 34 + 44 * outCubic(spark);
				const len = 26 * (1 - spark);
				out.push(["s", path(poly(false, [ex + c * r, ey + d * r], [ex + c * (r + len), ey + d * (r + len)])), 1 - spark]);
			}
		// smoke: one curl after the other leaves the tip, sways and thins out
		for (const start of [0.06, 0.28, 0.5, 0.72]) {
			const k = span(burn + (1 - gone) * 0.3, start, start + 0.5);
			if (k <= 0 || k >= 1) continue;
			const y = ey - 26 - 110 * outCubic(k);
			const h = 46 + 40 * k;
			const w = (start * 50) % 2 < 1 ? 24 + 20 * k : -24 - 20 * k;
			out.push(["s", path([["M", [ex, y]], ["C", [ex - w, y - h * 0.35], [ex + w, y - h * 0.65], [ex + w * 0.2, y - h]]]), Math.min(1, k * 6) * (1 - k)]);
		}
	}

	// front: it hides whatever is still inside
	const front = poly(true, [107, 90], [157, 90], [173, 156], [340, 156], [356, 90], [405, 90], [405, 490], [391, 504], [121, 504], [107, 490]);
	out.push(["e", path(front, kick), 1], ["s", path(front, kick), 1]);
	const k = (s: Shape) => out.push(["s", path(s, kick), 1]);
	k(poly(false, [107, 206], [165, 206]));
	k(poly(false, [193, 206], [405, 206]));
	k(poly(false, [107, 353], [256, 240], [405, 353]));
	k(round(223, 306, 289, 372, 33));
	k(poly(true, [187, 405], [325, 405], [325, 438], [187, 438]));
	k(poly(false, [173, 471], [340, 471]));
	return out;
}

/* ---- the cup ---- */
const TABLE = 484;
/** inside of the cup, from its left rim down and up to the right one */
const INSIDE: Pt[] = [[134, 234], [134, 340], [139, 364], [152, 386], [173, 402], [202, 410], [258, 410], [287, 402], [308, 386], [321, 364], [326, 340], [326, 234]];
const LIP: Pt = [112, 232];
const BREW = 268;

/** the part of a polygon below the horizontal line `y` */
function below(pts: Pt[], y: number): Pt[] {
	const out: Pt[] = [];
	pts.forEach((p, i) => {
		const q = pts[(i + 1) % pts.length];
		if (p[1] >= y) out.push(p);
		if (p[1] >= y !== q[1] >= y) out.push([mix(p[0], q[0], (y - p[1]) / (q[1] - p[1])), y]);
	});
	return out;
}
const area = (pts: Pt[]) => Math.abs(pts.reduce((sum, p, i) => {
	const q = pts[(i + 1) % pts.length];
	return sum + p[0] * q[1] - q[0] * p[1];
}, 0)) / 2;
/** the level at which `volume` settles in a cup however tilted */
function settle(pts: Pt[], volume: number): number {
	let lo = Math.min(...pts.map((p) => p[1]));
	let hi = Math.max(...pts.map((p) => p[1]));
	for (let i = 0; i < 24; i++) {
		const y = (lo + hi) / 2;
		if (area(below(pts, y)) > volume) lo = y;
		else hi = y;
	}
	return lo;
}
const FULL_CUP = area(below(INSIDE, BREW));

/** the moments of the scene: it leans back, swings over, is empty, has dripped, lands */
const [WINDUP, SWUNG, EMPTY, DRIPPED, TOUCH] = [0.13, 0.29, 0.52, 0.6, 0.79];
/** a ripple that dies out: `k` goes 0 to 1 */
const ripple = (k: number, waves: number, fade = 3.6) => Math.sin(k * waves * Math.PI * 2) * Math.exp(-fade * k) * (1 - k);

/** how far the cup leans, in degrees: negative is over to the left */
function lean(t: number): number {
	if (t < WINDUP) return 13 * outCubic(t / WINDUP);
	if (t < SWUNG) return mix(13, -50, inOut(span(t, WINDUP, SWUNG)));
	if (t < EMPTY) return mix(-50, -122, span(t, SWUNG, EMPTY) ** 1.15);
	// held still while the last drops fall, then down again in one soft movement
	if (t < DRIPPED) return -122;
	if (t < TOUCH) return mix(-122, 5, inOut(span(t, DRIPPED, TOUCH)));
	return 5 * (1 - inOut(span(t, TOUCH, 0.92)));
}
/** squash and stretch: how tall the cup is; what it loses in height it gains in width */
function tall(t: number): number {
	const crouch = outCubic(span(t, 0, WINDUP - 0.02)) * (1 - span(t, WINDUP, WINDUP + 0.06));
	const leap = Math.sin(Math.PI * span(t, WINDUP + 0.02, SWUNG + 0.02));
	const fall = Math.sin(Math.PI * span(t, DRIPPED + 0.05, TOUCH + 0.005));
	return 1 - 0.17 * crouch + 0.12 * leap + 0.1 * fall - 0.15 * ripple(span(t, TOUCH, 1), 1, 3);
}
const cupMove = (t: number): Move => {
	const a = lean(t);
	const up = outCubic(span(t, WINDUP, SWUNG)) * (1 - inQuad(span(t, DRIPPED + 0.02, TOUCH)));
	// held so that the rim stays over the same spot while it pours
	const rim = move({ c: [230, 333], rot: a })(LIP)[0];
	const over = inOut(span(t, WINDUP, SWUNG)) * (1 - inOut(span(t, DRIPPED, TOUCH)));
	const tip = move({ c: [230, 333], rot: a, dx: (168 - rim) * over, dy: -118 * up });
	const h = tall(t);
	return ([x, y]) => tip([230 + (x - 230) / h, 434 + (y - 434) * h]);
};
/** what is in the cup, its surface leaning by `slope` degrees */
function pool(cup: Pt[], volume: number, slope: number): Pt[] {
	const turn = move({ c: [230, 300], rot: -slope });
	const flat = cup.map(turn);
	return below(flat, settle(flat, volume)).map(move({ c: [230, 300], rot: slope }));
}
/** where the coffee stands, and whether it has reached the rim and runs over */
function brew(t: number, volume: number): { y: number; spills: boolean } {
	const m = cupMove(t);
	const y = settle(INSIDE.map(m), volume);
	const lip = m(LIP)[1];
	return y < lip ? { y: lip, spills: true } : { y, spills: false };
}
const POUR_START = (() => {
	let t = WINDUP;
	while (t < EMPTY && !brew(t, FULL_CUP).spills) t += 0.002;
	return t;
})();
const HIT = POUR_START + 0.07;

const dot = ([x, y]: Pt, r: number): Shape => round(x - r, y - r, x + r, y + r, r);

function coffee(t: number): Step[] {
	const out: Step[] = [];
	const m = cupMove(t);
	const lip = m(LIP);
	const fallX = 152;

	// what is poured spreads on the table, wobbles, then it is gone
	const spread = outBack(span(t, HIT, EMPTY + 0.04));
	const dry = 1 - inOut(span(t, 0.66, 0.8));
	if (spread > 0 && dry > 0) {
		const w = 138 * spread;
		const h = 34 * spread * (1 + 0.22 * Math.sin(t * 70) * (1 - span(t, HIT, 0.66))) * dry;
		out.push(["f", path([["M", [fallX - w, TABLE]], ["C", [fallX - w, TABLE - h * 0.8], [fallX - w * 0.5, TABLE - h], [fallX, TABLE - h]],
			["C", [fallX + w * 0.5, TABLE - h], [fallX + w, TABLE - h * 0.8], [fallX + w, TABLE]], ["Z"]]), dry]);
	}
	// the stream over the rim comes in gulps: they run down it
	const head = inQuad(span(t, POUR_START, HIT));
	const tail = inQuad(span(t, EMPTY - 0.05, EMPTY + 0.04));
	if (head > 0 && tail < 1) {
		const wide = mix(25, 11, span(t, HIT, EMPTY));
		const from = mix(lip[1], TABLE, tail);
		const to = mix(lip[1], TABLE - 8, head);
		if (to - from > 4) {
			const left: Pt[] = [];
			const right: Pt[] = [];
			for (let i = 0; i <= 12; i++) {
				const y = mix(from, to, i / 12);
				const x = mix(lip[0], fallX, outCubic(span(y, lip[1], TABLE)));
				const w = wide * (1 + 0.32 * Math.sin(y / 23 - t * 95)) * (i === 12 && head < 1 ? 0.5 : 1);
				left.push([x - w, y]);
				right.unshift([x + w * 0.8, y]);
			}
			out.push(["f", path(poly(true, ...left, ...right)), 1]);
		}
	}
	// it splashes where it lands, once per gulp
	const splash = (born: number, vx: number, vy: number, r: number) => {
		const k = span(t, born, born + 0.13);
		if (k > 0 && k < 1) out.push(["f", path(dot([fallX + vx * k, TABLE - 20 - vy * 4 * k * (1 - k)], r * (1 - 0.45 * k))), 1]);
	};
	[[-118, 92, 17], [168, 118, 16], [-70, 142, 13], [112, 66, 15], [-136, 60, 14], [190, 84, 15], [84, 126, 13]].forEach(([vx, vy, r], i) => splash(HIT + 0.032 * i, vx, vy, r));
	// the last drops
	for (const born of [EMPTY + 0.02, EMPTY + 0.065]) {
		const k = span(t, born, born + 0.085);
		const [x, y] = cupMove(born)(LIP);
		if (k > 0 && k < 1) {
			const at: Pt = [mix(x, fallX, k), mix(y + 14, TABLE - 24, inQuad(k))];
			out.push(["f", path([["M", [at[0], at[1] - 26]], ["C", [at[0] + 6, at[1] - 10], [at[0] + 13, at[1] - 4], [at[0] + 13, at[1] + 4]],
				["C", [at[0] + 13, at[1] + 18], [at[0] - 13, at[1] + 18], [at[0] - 13, at[1] + 4]], ["C", [at[0] - 13, at[1] - 4], [at[0] - 6, at[1] - 10], [at[0], at[1] - 26]], ["Z"]]), 1]);
		}
	}

	// inside the cup: it lags behind the leaning, and tipping it is what pours it out
	const refill = outCubic(span(t, TOUCH - 0.02, 0.9));
	const cup = INSIDE.map(m);
	let liquid: Pt[] = [];
	if (t < EMPTY) {
		const slosh = -15 * Math.sin(Math.PI * span(t, 0.02, WINDUP + 0.03)) + 16 * Math.sin(Math.PI * span(t, WINDUP + 0.03, POUR_START));
		const { y, spills } = brew(t, FULL_CUP);
		liquid = spills ? below(cup, y) : pool(cup, FULL_CUP, slosh);
	} else if (refill > 0) liquid = pool(cup, FULL_CUP * refill, 17 * ripple(span(t, TOUCH - 0.02, 1), 2.6, 2.4));
	if (liquid.length > 2 && area(liquid) > 250) out.push(["f", path(poly(true, ...liquid)), 1]);
	// landing makes two drops hop out of it and back in
	for (const [x, h, late] of [[196, 128, 0], [262, 92, 0.02]]) {
		const k = span(t, TOUCH + 0.01 + late, TOUCH + 0.14 + late);
		if (k > 0 && k < 1) out.push(["f", path(dot([x + 14 * k, mix(240, 256, k) - h * 4 * k * (1 - k)], 15)), 1]);
	}

	out.push(["s", path([["M", [110, 232]], ["L", [350, 232]], ["L", [350, 340]], ["C", [350, 400], [310, 434], [260, 434]],
		["L", [200, 434]], ["C", [150, 434], [110, 400], [110, 340]], ["Z"]], m), 1]);
	out.push(["s", path([["M", [350, 262]], ["L", [376, 262]], ["C", [416, 262], [432, 286], [432, 312]], ["C", [432, 346], [404, 368], [346, 368]]], m), 1]);

	// the steam is blown away by the first jolt, and curls up again from the new coffee
	[176, 230, 284].forEach((x, i) => {
		const off = span(t, 0, 0.1);
		const back = outCubic(span(t, 0.84 + 0.03 * i, 0.94 + 0.03 * i));
		const on = off < 1 ? 1 - off : back;
		if (on <= 0) return;
		const sway = 28 * (off < 1 ? 1 : Math.cos((1 - back) * 5));
		const h = off < 1 ? 1 : back;
		const dy = -46 * outCubic(off) * (off < 1 ? 1 : 0);
		const dx = off < 1 ? -26 * off : 0;
		out.push(["s", path([["M", [x, 178]], ["C", [x - sway, 178 - 32 * h], [x + sway, 178 - 56 * h], [x, 178 - 88 * h]]], move({ dx, dy })), on]);
	});
	return out;
}

/* ---- the pill ---- */
/** torn foil */
const TORN: Pt[] = [[150, 300], [132, 262], [170, 236], [176, 186], [224, 178], [262, 140], [304, 162], [356, 150], [366, 206],
	[386, 250], [346, 282], [340, 332], [288, 340], [252, 376], [212, 350], [160, 356]];
/** size of the pill at rest */
const ALONE = 1.4;

/** the moments of the scene: the foil gives way, the top of the leap, the landing */
const [POP, APEX, LAND] = [0.26, 0.47, 0.68];

function pill(t: number): Step[] {
	const out: Step[] = [];
	const crouch = outCubic(span(t, 0, 0.17));
	const air = span(t, POP, LAND);

	// the foil: gone in a snap, it recoils, then drops away while the pill is in the air
	const tear = span(t, POP - 0.02, POP + 0.1);
	const drop = inQuad(span(t, APEX - 0.02, LAND + 0.04));
	if (tear > 0 && drop < 1) {
		const recoil = 16 * Math.sin(Math.PI * span(t, POP, POP + 0.14));
		out.push(["s", path(poly(true, ...TORN), move({ scale: mix(0.45, 1.22, outBack(tear)) * (1 - 0.25 * drop), rot: 28 * drop, dy: recoil + 150 * drop })), 1 - span(drop, 0.25, 1)]);
	}
	const burst = span(t, POP, APEX + 0.03);
	if (burst > 0 && burst < 1)
		for (const [x, y] of [[-1, -0.3], [-0.72, 0.72], [0.1, 1.05], [0.85, 0.6], [1, -0.15], [-0.55, -0.9]] as Pt[]) {
			const d = 140 + 120 * outCubic(burst);
			const len = 34 * (1 - burst);
			const c: Pt = [256 + x * d, 256 + y * d + 40 * burst * burst];
			out.push(["s", path(poly(false, c, [c[0] + x * len, c[1] + y * len])), 1 - burst]);
		}

	let size = ALONE;
	/** squash and stretch: length and thickness, the volume stays the same */
	let long = 1;
	let rot = 0;
	let [dx, dy] = [0, 0];
	if (t < POP) {
		// anticipation: pressed in, trembling just before it goes
		const strain = span(t, 0.14, POP);
		size = mix(ALONE, 0.92, crouch);
		long = 1 - 0.2 * crouch;
		rot = -14 * crouch;
		dx = 7 * strain * Math.sin(t * 190);
		dy = 14 * crouch;
	} else if (t < LAND) {
		// out like a cork: quick, slowing down at the top, then down with its weight
		const up = outCubic(span(t, POP, APEX));
		const down = inQuad(span(t, APEX, LAND));
		const h = up - down;
		dx = 46 * h;
		dy = mix(14, 0, up) - 232 * h;
		rot = mix(-14, 360, 0.35 * outCubic(air) + 0.65 * inOut(air));
		size = mix(mix(1, 1.12, up), ALONE * 1.12, down);
		long = 1 + 0.42 * (1 - span(t, POP, POP + 0.13)) + 0.14 * down;
	} else {
		// the landing: it swells past its size and settles
		const k = span(t, LAND, 1);
		const spring = Math.exp(-4.6 * k) * (1 - k);
		size = ALONE * (1 + spring * (0.12 + 0.26 * Math.sin(k * 13)));
		long = 1 - 0.24 * spring * Math.cos(k * 15);
	}

	const [w, h] = [size * long, size / long];
	// lying flat for the stretch, then turned like the classic pill icon
	const place = move({ rot: rot - 45, dx, dy });
	const m: Move = ([x, y]) => place([256 + (x - 256) * w, 256 + (y - 256) * h]);
	const body = round(136, 196, 376, 316, 60);
	out.push(["e", path(body, m), 1], ["s", path(body, m), 1]);
	out.push(["f", path([["M", [256, 196]], ["L", [256, 316]], ["L", [196, 316]], ["C", [163, 316], [136, 289], [136, 256]],
		["C", [136, 223], [163, 196], [196, 196]], ["Z"]], m), 1]);
	return out;
}

/** What a scene looks like at time `t` (0..1), starting from its `n`-th rest position. */
export function motionFrame(kind: MotionKind, t: number, n = 0): Step[] {
	const steps = kind === "cig" ? cig(t, n) : kind === "coffee" ? coffee(t) : pill(t);
	return steps.map(([op, d, a]): Step => [op, d, Math.round(a * 100) / 100]).filter((s) => s[2] > 0);
}

let maskId = 0;
/** The steps as SVG markup: an erase becomes a mask over everything drawn before it. */
export function motionSvg(steps: Step[]): string {
	let g = "";
	for (const [op, d, a] of steps) {
		const o = a < 1 ? ` opacity="${a}"` : "";
		if (op === "s") g += `<path d="${d}"${o}/>`;
		else if (op === "f") g += `<path d="${d}" fill="currentColor" stroke="none"${o}/>`;
		else {
			const id = `xlm${maskId++}`;
			g = `<mask id="${id}" maskUnits="userSpaceOnUse" x="-512" y="-512" width="1536" height="1536"><path d="M-512-512H1024V1024H-512Z" fill="#fff" stroke="none"/><path d="${d}" fill="#000" stroke="none"${o}/></mask><g mask="url(#${id})">${g}</g>`;
		}
	}
	return g;
}
