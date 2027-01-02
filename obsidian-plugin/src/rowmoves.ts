// What the task rows do when the tasks change: one that is new opens up, one that is gone closes,
// one that goes elsewhere leaves by the side and comes back from there in its new place, and the
// others make room. The list is rebuilt at every change, so the rows are looked at before and
// after. Twins: apps/windows-widget and obsidian-plugin; the phone's widget does the same (Fold.kt).

/** the same as the rows that close when a task is ticked */
const ROOM_MS = 220;
const ASIDE_MS = 200;
/** the one that comes back waits for some room */
const BACK_FROM = 140;
const ALL_MS = BACK_FROM + ROOM_MS;
const ASIDE = "translateX(35%)";

interface Place {
	node: HTMLElement;
	/** a task's text, or the key of a group's title */
	name: string;
	group: string;
	task: boolean;
	/** in the list; null while its group is closed */
	box: { top: number; left: number; width: number } | null;
}

/** For each of the rows, where it was, or -1: a task is the same one in another group, or with another name. */
export function places(before: Pick<Place, "name" | "group" | "task">[], after: Pick<Place, "name" | "group" | "task">[]): number[] {
	const free = new Set(before.keys());
	const at = after.map(() => -1);
	const pair = (same: (b: (typeof before)[0], a: (typeof after)[0]) => boolean) =>
		after.forEach((a, i) => {
			if (at[i] >= 0) return;
			for (const j of free) {
				if (before[j].task !== a.task || before[j].name !== a.name || !same(before[j], a)) continue;
				at[i] = j;
				free.delete(j);
				return;
			}
		});
	pair((b, a) => b.group === a.group);
	pair((_, a) => a.task);
	// one that isn't there any more and one that wasn't there, right below the same row
	after.forEach((a, i) => {
		if (at[i] >= 0 || !a.task || (i && at[i - 1] < 0)) return;
		const was = i ? at[i - 1] + 1 : 0;
		if (before[was]?.task && free.delete(was)) at[i] = was;
	});
	return at;
}

/** The most rows that are still in the order they were in: the others are the ones that moved. */
export function inOrder(at: number[]): Set<number> {
	const best: number[] = at.map((a) => (a < 0 ? 0 : 1));
	const prev = at.map(() => -1);
	at.forEach((a, i) => {
		if (a < 0) return;
		for (let j = 0; j < i; j++)
			if (at[j] >= 0 && at[j] < a && best[j] + 1 > best[i]) {
				best[i] = best[j] + 1;
				prev[i] = j;
			}
	});
	const out = new Set<number>();
	for (let i = best.indexOf(Math.max(0, ...best)); i >= 0 && best[i]; i = prev[i]) out.add(i);
	return out;
}

export class RowMoves {
	private content: string | null = null;
	private before: Place[][] | null = null;
	private start = 0;
	private delay = 0;

	/** `list`: selector of the lists; `row`: of their tasks, which have their text in `data-task`;
	    `closing`: of what is closing by itself already. */
	constructor(private root: HTMLElement, private list: string, private row: string, private closing: string) {}

	/** Before the lists are rebuilt. Rows move only if `content`, what the tasks are made from, has changed. */
	look(content: string): void {
		if (this.content !== null && content !== this.content) {
			this.before = this.shoot();
			this.start = performance.now();
			this.delay = 0;
		} else if (performance.now() > this.start + this.delay + ALL_MS) {
			this.before = null;
		}
		this.content = content;
	}

	/** Once they are in place. Rebuilt again halfway, they go on from where they were.
	    `delay`: how long something still covers the list. */
	play(delay = 0): void {
		if (!this.before || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		this.delay = Math.max(this.delay, delay);
		const lists = this.root.querySelectorAll<HTMLElement>(this.list);
		const after = this.shoot();
		this.before.forEach((rows, i) => after[i] && this.move(lists[i], rows, after[i]));
	}

	private shoot(): Place[][] {
		return Array.from(this.root.querySelectorAll<HTMLElement>(this.list)).map((list) => {
			const from = list.getBoundingClientRect();
			return Array.from(list.querySelectorAll<HTMLElement>(`${this.row}, summary`))
				.filter((n) => !n.closest(`.is-ghost, ${this.closing}`))
				.map((node) => {
					const r = node.getClientRects()[0];
					const details = node.closest("details");
					const group = details?.dataset.group ?? details?.querySelector("summary > span")?.textContent ?? "";
					const task = node.tagName !== "SUMMARY";
					return {
						node, group, task, name: task ? node.dataset.task ?? "" : group,
						box: r ? { top: r.top - from.top + list.scrollTop, left: r.left - from.left, width: r.width } : null,
					};
				});
		});
	}

	private move(list: HTMLElement, before: Place[], after: Place[]): void {
		const at = places(before, after);
		// nothing in common: another list
		if (before.length && at.every((a) => a < 0)) return;
		const stays = inOrder(at);
		// a group cuts what is in it to its edge, and the rows come from beyond it
		list.classList.add("is-moving");
		window.setTimeout(() => list.classList.remove("is-moving"), this.start + this.delay + ALL_MS - performance.now());
		const run = (node: HTMLElement, frames: Keyframe[], duration: number, wait = 0) => {
			const a = node.animate(frames, { duration, delay: this.delay + wait, easing: "ease", fill: "both" });
			a.currentTime = performance.now() - this.start;
			return a;
		};
		/** the row as it was, where it was, on its way out */
		const leave = ({ node, box }: Place, to: Keyframe) => {
			if (!box) return;
			const ghost = document.createElement("div");
			ghost.className = "is-ghost";
			ghost.inert = true;
			ghost.style.cssText = `position:absolute;top:${box.top}px;left:${box.left}px;width:${box.width}px;pointer-events:none`;
			ghost.append(node);
			list.append(ghost);
			run(ghost, [{ opacity: 1, transform: "none", clipPath: "inset(0)" }, { opacity: 0, transform: "none", clipPath: "inset(0)", ...to }], ASIDE_MS).onfinish = () => ghost.remove();
		};
		const settle = (a: Animation) => (a.onfinish = () => a.cancel());
		after.forEach((now, i) => {
			const was = before[at[i]];
			if (!was) {
				// a group that is new opens whole, with its ground, unless it is around a row that was there
				const details = now.task ? null : now.node.closest("details");
				const whole = details && !after.some((a, j) => stays.has(j) && details.contains(a.node));
				if (now.box) settle(run(whole ? details : now.node, [{ opacity: 0, clipPath: "inset(0 0 100% 0)" }, { opacity: 1, clipPath: "inset(0)" }], ROOM_MS));
				return;
			}
			const up = was.box && now.box ? was.box.top - now.box.top : 0;
			if (stays.has(i)) {
				if (Math.abs(up) > 1) settle(run(now.node, [{ transform: `translateY(${up}px)` }, { transform: "none" }], ROOM_MS));
				return;
			}
			// dragged there by hand: it has already arrived
			if (was.box && now.box && Math.abs(up) < 2) return;
			leave(was, { transform: ASIDE });
			if (now.box) settle(run(now.node, [{ opacity: 0, transform: ASIDE }, { opacity: 1, transform: "none" }], ROOM_MS, BACK_FROM));
		});
		const kept = new Set(at);
		before.forEach((was, i) => !kept.has(i) && leave(was, { clipPath: "inset(0 0 100% 0)" }));
	}
}
