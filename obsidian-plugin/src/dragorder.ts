// Putting a short list in order by hand: hold (finger) or press and move (mouse) one of its
// blocks, and the others make room for it. Twins: apps/windows-widget and obsidian-plugin.

const HOLD_MS = 320;
/** a finger that moves before the hold is over is scrolling; a mouse that moves is dragging */
const SLACK = 7;

/** `drop` gets the blocks' old places in their new order. */
export function dragToOrder(blocks: HTMLElement[], drop: (order: number[]) => void): void {
	if (blocks.length < 2) return;
	blocks.forEach((block, from) => {
		block.classList.add("is-orderable");
		let down: PointerEvent | null = null;
		let hold = 0;
		let lifted = false;
		let moved = false;
		let to = from;
		let tops: number[] = [];
		let heights: number[] = [];

		const lift = () => {
			lifted = true;
			moved = false;
			to = from;
			tops = blocks.map((b) => b.offsetTop);
			heights = blocks.map((b) => b.offsetHeight);
			for (const b of blocks) b.classList.add("is-ordering");
			block.classList.add("is-lifted");
			block.setPointerCapture(down!.pointerId);
			if (down!.pointerType !== "mouse") navigator.vibrate?.(12);
		};
		/** where a block goes to make room, or the lifted one to land */
		const shift = (i: number): number => {
			if (i === from) return to > from ? tops[to] + heights[to] - heights[from] - tops[from] : tops[to] - tops[from];
			const room = from < blocks.length - 1 ? tops[from + 1] - tops[from] : tops[from] + heights[from] - tops[from - 1] - heights[from - 1];
			if (from < to && i > from && i <= to) return -room;
			if (to < from && i >= to && i < from) return room;
			return 0;
		};
		const clean = () => {
			for (const b of blocks) {
				b.classList.remove("is-ordering", "is-lifted");
				b.style.transform = "";
			}
		};
		const reset = () => {
			window.clearTimeout(hold);
			down = null;
			lifted = false;
		};

		block.addEventListener("pointerdown", (e) => {
			if (e.button || !e.isPrimary || (e.target as Element).closest("button, a, input")) return;
			down = e;
			if (e.pointerType === "mouse") return;
			// the handle is there to be dragged: no need to hold it first
			if ((e.target as Element).closest("[data-grip]")) lift();
			else hold = window.setTimeout(lift, HOLD_MS);
		});
		block.addEventListener("pointermove", (e) => {
			if (!down || e.pointerId !== down.pointerId) return;
			const dy = e.clientY - down.clientY;
			if (!lifted) {
				if (Math.hypot(e.clientX - down.clientX, dy) < SLACK) return;
				if (down.pointerType !== "mouse") return reset();
				lift();
			}
			if (!moved && Math.abs(dy) < SLACK) return;
			moved = true;
			const middle = tops[from] + heights[from] / 2 + dy;
			to = blocks.filter((_, i) => i !== from && tops[i] + heights[i] / 2 < middle).length;
			blocks.forEach((b, i) => (b.style.transform = `translateY(${i === from ? dy : shift(i)}px)`));
		});
		block.addEventListener("pointerup", (e) => {
			const was = { lifted, moved };
			reset();
			if (!was.lifted) return;
			// the click that follows is the end of the hold, not a click
			const eat = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
			block.addEventListener("click", eat, { capture: true, once: true });
			window.setTimeout(() => block.removeEventListener("click", eat, true), 60);
			if (!was.moved) {
				clean();
				// held and let go where it was: its menu, as anywhere else
				(e.target as Element).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
				return;
			}
			block.classList.remove("is-lifted");
			block.style.transform = `translateY(${shift(from)}px)`;
			window.setTimeout(() => {
				const order = blocks.map((_, i) => i).filter((i) => i !== from);
				order.splice(to, 0, from);
				if (to === from) clean();
				else drop(order);
			}, 170);
		});
		block.addEventListener("pointercancel", () => {
			reset();
			clean();
		});
		// while one is held the page doesn't scroll, change tab or open the menu by itself
		block.addEventListener("touchmove", (e) => lifted && e.preventDefault(), { passive: false });
		block.addEventListener("touchend", (e) => lifted && e.stopPropagation());
		block.addEventListener("contextmenu", (e) => {
			if (!down || down.pointerType === "mouse" || !e.isTrusted) return;
			e.preventDefault();
			e.stopPropagation();
		}, true);
	});
}
