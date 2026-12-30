import { nudge, sparks } from "./press";

/**
 * The box of a habit done several times a day: cut into diagonal slices, one per time, that
 * fill up from the top left corner. It is the box's own background (`.xl-count-slice`), so its
 * corners are as soft as a ticked box's. The home-screen widget draws the same (`WidgetArt.kt`).
 */
export const sliceStyle = (count: number, goal: number): string =>
	`--at:${(100 * Math.min(1, Math.max(0, count / goal))).toFixed(2)}%;--n:${Math.max(1, goal)}`;

export function setSlices(box: HTMLElement, count: number, goal: number): void {
	box.classList.add("xl-count-slice");
	box.textContent = "";
	box.style.cssText += `;${sliceStyle(count, goal)}`;
}

/** The fill runs from one count to another behind a bright edge, a little too far and back. */
export function pourSlices(box: HTMLElement, from: number, to: number, goal: number, ms = 340): void {
	const start = performance.now();
	const step = (now: number) => {
		const k = Math.min(1, Math.max(0, (now - start) / ms));
		const e = 1 + 2.9 * (k - 1) ** 3 + 1.9 * (k - 1) ** 2;
		const at = Math.min(1, Math.max(0, (from + (to - from) * e) / goal));
		box.style.setProperty("--at", `${(at * 100).toFixed(2)}%`);
		box.classList.toggle("is-pouring", k < 1 && at > 0 && at < 1);
		if (k < 1 && box.isConnected) requestAnimationFrame(step);
	};
	requestAnimationFrame(step);
}

/** One more time done, not the last: the box is punched, its next slice fills, sparks fly where it was going. */
export function tickSlice(box: HTMLElement, count: number, goal: number): void {
	nudge(box);
	pourSlices(box, count, count + 1, goal);
	sparks(box, [5, 45, 85]);
}
