import { playPress } from "./sfx";
import { warmTones } from "./tones";

/**
 * How everything that can be pressed answers: it sinks under the finger at once, then
 * springs back. One place for the whole UI, so every key feels the same; the home-screen
 * widgets do the same in `res/animator/press_*.xml`.
 */
const PRESSABLE = "button, [role='button'], .xl-bad-cell, .xl-bhstrip-cell, .xl-todo-main, .xl-habit-row, .xl-ctx-item, .xl-category-head";
/** What clicks on its way down. A bad habit on the phone doesn't: a finger on it may be about to
    scroll or swipe, so its whole click comes with the tap. The right button takes one back. */
const CLICKS = ".xl-check, .xl-count";
const BAD = "body:not(.xl-android) .xl-bad-cell, .xl-bhstrip-cell";
/** how deep a key goes, in pixels: a small one shrinks visibly, a wide row only gives */
const DEPTH = 5;
const SINK_MS = 70;

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** A short click in the hand, on the phone. */
export const buzz = (pattern: number | number[]) => {
	if (document.body.classList.contains("xl-android")) navigator.vibrate?.(pattern);
};
/** elements busy with an animation of their own */
const busy = new WeakSet<Element>();

let down: { el: HTMLElement; k: number; at: number; x: number; y: number; anim: Animation } | null = null;

function spring(el: Element, k: number, wait: number): void {
	if (busy.has(el)) return;
	const over = Math.min(0.09, (1 - k) * 0.55);
	el.animate(
		[
			{ scale: k, filter: "brightness(1.22)", easing: "cubic-bezier(.2,.7,.3,1)" },
			{ scale: 1 + over, filter: "brightness(1.08)", offset: 0.38, easing: "ease-in-out" },
			{ scale: 1 - over * 0.35, offset: 0.68, easing: "ease-in-out" },
			{ scale: 1, filter: "brightness(1)" },
		],
		{ duration: 380, delay: wait, fill: "backwards" }
	);
}

/** Let go. `pressed`: it was a click, whose handler may just have rebuilt the page. */
function release(pressed: boolean): void {
	const d = down;
	if (!d) return;
	down = null;
	const box = d.el.getBoundingClientRect();
	const wait = Math.max(0, SINK_MS - (performance.now() - d.at));
	const finish = () => {
		d.anim.cancel();
		let el: Element | null = d.el;
		if (!el.isConnected) {
			// same place, about the same size: it is the key's new copy
			el = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest(PRESSABLE) ?? null;
			if (!el || Math.abs(el.getBoundingClientRect().width - box.width) > 12) return;
		}
		spring(el, d.k, d.el === el ? wait : 0);
	};
	if (pressed) requestAnimationFrame(() => requestAnimationFrame(finish));
	else finish();
}

export function installPress(): void {
	warmTones();
	document.addEventListener("pointerdown", (e) => {
		const at = e.target as Element;
		if ((e.button === 0 && at.closest(CLICKS)) || ((e.button === 0 || e.button === 2) && at.closest(BAD))) playPress();
	}, true);
	if (calm()) return;
	document.addEventListener("pointerdown", (e) => {
		if (e.button !== 0) return;
		const el = (e.target as Element).closest<HTMLElement>(PRESSABLE);
		if (!el || (el as HTMLButtonElement).disabled) return;
		release(false);
		const r = el.getBoundingClientRect();
		const k = Math.max(0.8, 1 - DEPTH / Math.max(1, Math.max(r.width, r.height)));
		const anim = el.animate([{ scale: 1, filter: "brightness(1)" }, { scale: k, filter: "brightness(1.22)" }], { duration: SINK_MS, easing: "ease-out", fill: "forwards" });
		down = { el, k, at: performance.now(), x: e.clientX, y: e.clientY, anim };
	}, true);
	// a drag or a scroll is not a press
	document.addEventListener("pointermove", (e) => {
		if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) release(false);
	}, true);
	document.addEventListener("pointerup", () => release(true), true);
	document.addEventListener("pointercancel", () => release(false), true);
}

/** A box is punched in, snaps back a bit too big and settles. `deep`: how small and how big it gets. */
export function nudge(box: HTMLElement, deep: [number, number] = [0.74, 1.17]): void {
	if (calm()) return;
	busy.add(box);
	box.animate(
		[
			{ scale: deep[0], easing: "cubic-bezier(.2,.8,.3,1)" },
			{ scale: deep[1], offset: 0.34, easing: "ease-in-out" },
			{ scale: 0.95, offset: 0.62, easing: "ease-in-out" },
			{ scale: 1 },
		],
		{ duration: 440 }
	).onfinish = () => busy.delete(box);
}

/** Sparks fly off a box towards `angles` (degrees, clockwise from the right); `ring`: and a ring spreads out. */
export function sparks(box: HTMLElement, angles: number[], ring = false): void {
	if (calm()) return;
	const r = box.getBoundingClientRect();
	const burst = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	burst.setAttribute("class", "xl-burst");
	burst.setAttribute("viewBox", "-30 -30 60 60");
	burst.style.left = `${r.x + r.width / 2 - 30}px`;
	burst.style.top = `${r.y + r.height / 2 - 30}px`;
	const rays = angles.map((a, i) => {
		const [c, s] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
		// a corner is farther than a side
		const from = ring ? 12 : 10 + 4 * Math.abs(Math.sin((a * Math.PI) / 90));
		const to = from + (i % 2 ? 5 : 8);
		return `<path pathLength="1" d="M${c * from} ${s * from}L${c * to} ${s * to}"/>`;
	});
	burst.innerHTML = `${ring ? '<rect x="-9" y="-9" width="18" height="18" rx="6"/>' : ""}${rays.join("")}`;
	document.body.appendChild(burst);
	burst.querySelector("rect")?.animate(
		[{ transform: "scale(.9)", opacity: 0.9 }, { transform: "scale(1.9)", opacity: 0 }],
		{ duration: 420, delay: 70, easing: "cubic-bezier(.1,.7,.3,1)", fill: "both" }
	);
	for (const p of burst.querySelectorAll("path"))
		p.animate(
			[{ strokeDashoffset: 1, opacity: 1 }, { strokeDashoffset: 0, opacity: 1, offset: 0.45 }, { strokeDashoffset: -1, opacity: 0.4 }],
			{ duration: 400, delay: 90, easing: "ease-out", fill: "both" }
		);
	window.setTimeout(() => burst.remove(), 560);
}

/**
 * A box gets ticked: it is punched in, snaps back a bit too big, the check is drawn
 * (`.xl-checking`), a ring and a few sparks fly off, and a light crosses its row.
 */
export function celebrate(box: HTMLElement, row?: Element | null): void {
	box.classList.add("xl-checking");
	buzz([14, 60, 8]);
	if (calm()) return;
	nudge(box, [0.7, 1.24]);
	sparks(box, [20, 65, 110, 155, 200, 245, 290, 335], true);

	if (!row) return;
	const w = row.getBoundingClientRect();
	const light = document.createElement("div");
	light.className = "xl-sweep";
	Object.assign(light.style, { left: `${w.x}px`, top: `${w.y}px`, width: `${w.width}px`, height: `${w.height}px` });
	document.body.appendChild(light);
	light.animate(
		[{ backgroundPosition: "94% 0", opacity: 1 }, { backgroundPosition: "6% 0", opacity: 0 }],
		{ duration: 520, easing: "cubic-bezier(.3,.5,.4,1)", fill: "both" }
	).onfinish = () => light.remove();
}
