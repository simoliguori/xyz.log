// The sections side by side: a page follows the finger, the next one comes in from its edge,
// and the ground of the active tab moves along with them.

export interface PagerHost {
	index: () => number;
	count: () => number;
	/** the page at `i`, ready to be put on screen */
	build: (i: number) => HTMLElement;
	/** the tabs of the bar, in the order of the pages */
	tabs: () => HTMLElement[];
	/** nothing may be redrawn from here… */
	begin: () => void;
	/** …to here, with the page that is on screen now */
	end: (i: number, page: HTMLElement, changed: boolean) => void;
	/** the finger went far enough for the page to change */
	commit: () => void;
}

const GAP = 28;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
/** where a sideways move already means something else */
const OWN_MOVE = ".xl-heatmap-scroll, .xl-ov-split, input, .is-dragging";

class Turn {
	private next: HTMLElement | null = null;
	private to = -1;
	private readonly from: number;
	private readonly box: DOMRect;
	private readonly pill = document.createElement("span");
	private readonly tabs: HTMLElement[];

	constructor(private readonly page: HTMLElement, private readonly host: PagerHost) {
		host.begin();
		this.from = host.index();
		this.box = page.getBoundingClientRect();
		this.tabs = host.tabs();
		this.pill.className = "xl-tab-pill";
		this.tabs[0]?.parentElement?.append(this.pill);
		this.tabs[0]?.parentElement?.classList.add("is-turning");
		page.style.willChange = "transform";
		this.movePill(0);
	}

	/** Bring the page at `i` beside this one. */
	private aim(i: number): void {
		if (i === this.to) return;
		this.next?.remove();
		this.next = null;
		this.to = i;
		if (i < 0 || i >= this.host.count()) return;
		const { left, top, width, height } = this.box;
		const next = this.host.build(i);
		Object.assign(next.style, { position: "fixed", left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, margin: "0", boxSizing: "border-box", willChange: "transform" });
		this.page.before(next);
		this.next = next;
	}

	private get span(): number {
		return this.box.width + GAP;
	}

	private place(x: number): void {
		this.page.style.transform = `translateX(${x}px)`;
		if (this.next) this.next.style.transform = `translateX(${x + (this.to > this.from ? this.span : -this.span)}px)`;
	}

	/** `part`: how far the pages are from this one (0) to the next (1) */
	private movePill(part: number): void {
		const a = this.tabs[this.from];
		const b = this.tabs[this.to] ?? a;
		if (!a) return;
		const mix = (p: number, q: number) => p + (q - p) * part;
		this.pill.style.left = `${mix(a.offsetLeft, b.offsetLeft)}px`;
		this.pill.style.width = `${mix(a.offsetWidth, b.offsetWidth)}px`;
		this.pill.style.top = `${a.offsetTop}px`;
		this.pill.style.height = `${a.offsetHeight}px`;
		this.tabs.forEach((t, i) => t.classList.toggle("is-active", i === (part > 0.5 ? this.to : this.from)));
	}

	drag(dx: number): void {
		this.aim(this.from + (dx < 0 ? 1 : -1));
		// no page on that side: this one barely gives
		const x = this.next ? dx : dx * 0.18;
		this.place(x);
		this.movePill(this.next ? Math.min(1, Math.abs(x) / this.span) : 0);
	}

	/** Slide to the next page, or back, and leave only the one that stays. */
	async settle(go: boolean, speed = 0): Promise<void> {
		const change = go && !!this.next;
		const now = Math.abs(new DOMMatrix(getComputedStyle(this.page).transform).m41);
		const left = change ? this.span - now : now;
		// as fast as the finger was, within what the eye can follow
		const ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : Math.min(380, Math.max(190, speed > 0 ? (left / speed) * 1.9 : 380 * Math.sqrt(left / this.span)));
		const moving = [this.page, this.next, this.pill].filter((e): e is HTMLElement => !!e);
		// the page has to be on screen where it starts from before it is told to leave
		void this.page.offsetWidth;
		for (const e of moving) e.style.transition = `transform ${ms}ms ${EASE}, left ${ms}ms ${EASE}, width ${ms}ms ${EASE}`;
		this.place(change ? (this.to > this.from ? -this.span : this.span) : 0);
		this.movePill(change ? 1 : 0);
		if (ms) await new Promise((r) => window.setTimeout(r, ms + 20));
		this.pill.parentElement?.classList.remove("is-turning");
		this.pill.remove();
		const stays = change ? this.next! : this.page;
		(change ? this.page : this.next)?.remove();
		for (const p of ["position", "left", "top", "width", "height", "margin", "box-sizing", "will-change", "transform", "transition"]) stays.style.removeProperty(p);
		this.host.end(change ? this.to : this.from, stays, change);
	}

	/** Go there without a finger (a tap on its tab). */
	jump(i: number): Promise<void> {
		this.aim(i);
		this.place(0);
		return this.settle(true);
	}
}

let turn: Turn | null = null;

export function turnPage(page: HTMLElement, i: number, host: PagerHost): void {
	if (turn || i === host.index()) return;
	turn = new Turn(page, host);
	void turn.jump(i).finally(() => (turn = null));
}

export function attachPager(page: HTMLElement, host: PagerHost): void {
	let start: { x: number; y: number } | null = null;
	let past: { x: number; t: number }[] = [];
	/** what this touch is: not known yet, ours, or something else */
	let state: "?" | "on" | "no" = "no";

	page.addEventListener("touchstart", (e) => {
		if (state === "on") return;
		const at = e.touches[0];
		start = { x: at.clientX, y: at.clientY };
		past = [];
		state = turn || e.touches.length > 1 || (e.target as Element).closest(OWN_MOVE) ? "no" : "?";
	}, { passive: true });

	page.addEventListener("touchmove", (e) => {
		if (!start || state === "no") return;
		const { clientX, clientY } = e.touches[0];
		const dx = clientX - start.x;
		const dy = clientY - start.y;
		if (state === "?") {
			if (Math.hypot(dx, dy) < 9) return;
			// a bad habit pulled to the left takes one back; a pinned task held is being moved
			const own = (dx < 0 && (e.target as Element).closest(".xl-bad-cell")) || page.querySelector(".is-dragging, .is-lifted");
			if (own || !e.cancelable || Math.abs(dx) < Math.abs(dy) * 1.2) return void (state = "no");
			state = "on";
			// from here: the page doesn't jump by what it took to tell
			start.x = clientX;
			turn = new Turn(page, host);
			return;
		}
		e.preventDefault();
		past.push({ x: clientX, t: e.timeStamp });
		if (past.length > 6) past.shift();
		turn?.drag(dx);
	}, { passive: false });

	const finish = (e: TouchEvent) => {
		if (state !== "on" || !start) return void (state = "no");
		state = "no";
		const dx = e.changedTouches[0].clientX - start.x;
		const [first, last] = [past[0], past[past.length - 1]];
		const speed = first && last && last.t > first.t && e.timeStamp - last.t < 80 ? (last.x - first.x) / (last.t - first.t) : 0;
		const flick = Math.abs(speed) > 0.35 && Math.sign(speed) === Math.sign(dx);
		const back = Math.abs(speed) > 0.35 && Math.sign(speed) !== Math.sign(dx);
		const to = host.index() + (dx < 0 ? 1 : -1);
		const go = e.type === "touchend" && !back && (flick || Math.abs(dx) > page.clientWidth * 0.32) && to >= 0 && to < host.count();
		if (go) host.commit();
		void turn?.settle(go, Math.abs(speed)).finally(() => (turn = null));
	};
	page.addEventListener("touchend", finish, { passive: true });
	page.addEventListener("touchcancel", finish, { passive: true });
}
