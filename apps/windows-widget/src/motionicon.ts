import { DURATION, GLOW, GLOW_ALPHA, glow, type MotionKind, motionFrame, motionSvg, STROKE } from "./motion";

/** What is playing, by habit: a redraw of the page picks the animation up where it was. */
const playing = new Map<string, { start: number; delta: number }>();

/** Play the icon of habit `id`: forwards for one more, backwards when one is taken back. */
export function playMotion(id: string, delta: number): void {
	if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
	playing.set(id, { start: performance.now(), delta });
}

let haloId = 0;
/** the light around the icon, painted under it */
const halo = (color: string, light: number) => {
	const id = `xlg${haloId++}`;
	return `<radialGradient id="${id}"><stop offset="0" stop-color="${color}" stop-opacity="${GLOW_ALPHA}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient><circle cx="256" cy="256" r="430" fill="url(#${id})" stroke="none" opacity="${light.toFixed(2)}"/>`;
};

/** The animated icon of a bad habit; `count` is today's count, already updated. */
export function motionIcon(id: string, kind: MotionKind, count: number, size: number): SVGSVGElement {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	for (const [k, v] of Object.entries({
		class: "xl-motion", viewBox: "0 0 512 512", width: size, height: size, fill: "none", stroke: "currentColor",
		"stroke-width": STROKE[kind], "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
	})) svg.setAttribute(k, String(v));
	const tick = (now: number) => {
		const p = playing.get(id);
		const t = p ? Math.max(0, now - p.start) / DURATION[kind] : 1;
		if (!p || t >= 1) {
			playing.delete(id);
			svg.style.color = "";
			svg.innerHTML = motionSvg(motionFrame(kind, 0, count));
			return;
		}
		const light = glow(t);
		const tint = p.delta > 0 ? GLOW.add : GLOW.remove;
		svg.style.color = `color-mix(in srgb, ${tint} ${Math.round(light * 100)}%, currentColor)`;
		svg.innerHTML = halo(tint, light) + motionSvg(p.delta > 0 ? motionFrame(kind, t, count - 1) : motionFrame(kind, 1 - t, count));
		requestAnimationFrame((n) => svg.isConnected && tick(n));
	};
	tick(performance.now());
	return svg;
}
