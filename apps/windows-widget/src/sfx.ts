/* Completion sound: a soft two-note "ding" (Web Audio, no external file).
   Shares its character with the Obsidian plugin. */

let ctx: AudioContext | null = null;

export function playComplete(): void {
	try {
		const Ctx =
			(window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!Ctx) return;
		if (!ctx) ctx = new Ctx();
		if (ctx.state === "suspended") void ctx.resume();
		const now = ctx.currentTime;

		const master = ctx.createGain();
		master.connect(ctx.destination);
		master.gain.setValueAtTime(0.0001, now);
		master.gain.exponentialRampToValueAtTime(0.09, now + 0.015);
		master.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);

		// two notes a fifth apart (A5 → E6), soft, with a small tail
		const notes: [number, number][] = [
			[880, 0],
			[1318.51, 0.08],
		];
		for (const [freq, t] of notes) {
			const o = ctx.createOscillator();
			const g = ctx.createGain();
			o.type = "sine";
			o.frequency.setValueAtTime(freq, now + t);
			o.connect(g);
			g.connect(master);
			g.gain.setValueAtTime(0.0001, now + t);
			g.gain.exponentialRampToValueAtTime(0.9, now + t + 0.02);
			g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.42);
			o.start(now + t);
			o.stop(now + t + 0.45);
		}
	} catch {
		/* audio not available: ignore */
	}
}

/* Uncomplete sound: the completion ding played falling (E6 → A5) — the same two
   notes, reversed, so un-checking mirrors the check. */
export function playUncomplete(): void {
	try {
		const Ctx =
			(window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!Ctx) return;
		if (!ctx) ctx = new Ctx();
		if (ctx.state === "suspended") void ctx.resume();
		const now = ctx.currentTime;

		const master = ctx.createGain();
		master.connect(ctx.destination);
		master.gain.setValueAtTime(0.0001, now);
		master.gain.exponentialRampToValueAtTime(0.09, now + 0.015);
		master.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);

		// same two notes as the ding, but falling (E6 → A5)
		const notes: [number, number][] = [
			[1318.51, 0],
			[880, 0.08],
		];
		for (const [freq, t] of notes) {
			const o = ctx.createOscillator();
			const g = ctx.createGain();
			o.type = "sine";
			o.frequency.setValueAtTime(freq, now + t);
			o.connect(g);
			g.connect(master);
			g.gain.setValueAtTime(0.0001, now + t);
			g.gain.exponentialRampToValueAtTime(0.9, now + t + 0.02);
			g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.42);
			o.start(now + t);
			o.stop(now + t + 0.45);
		}
	} catch {
		/* audio not available: ignore */
	}
}

/* Add sound: a soft falling three-note "drop", distinct from the (rising)
   completion ding. */
export function playAdd(): void {
	try {
		const Ctx =
			(window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!Ctx) return;
		if (!ctx) ctx = new Ctx();
		if (ctx.state === "suspended") void ctx.resume();
		const now = ctx.currentTime;

		const master = ctx.createGain();
		master.connect(ctx.destination);
		master.gain.setValueAtTime(0.0001, now);
		master.gain.exponentialRampToValueAtTime(0.07, now + 0.01);
		master.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);

		// three notes falling (C6 → G5 → D5), quick and soft
		const notes: [number, number][] = [
			[1046.5, 0],
			[783.99, 0.055],
			[587.33, 0.11],
		];
		for (const [freq, t] of notes) {
			const o = ctx.createOscillator();
			const g = ctx.createGain();
			o.type = "triangle";
			o.frequency.setValueAtTime(freq, now + t);
			o.connect(g);
			g.connect(master);
			g.gain.setValueAtTime(0.0001, now + t);
			g.gain.exponentialRampToValueAtTime(0.8, now + t + 0.015);
			g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.26);
			o.start(now + t);
			o.stop(now + t + 0.28);
		}
	} catch {
		/* audio not available: ignore */
	}
}

/* Bad-habit "slip" sound: a low, dull, descending buzz — played when you log a bad
   habit (+1). Sawtooth, two falling low notes, slightly detuned for grit: negative
   in feel, the opposite of the bright completion ding. */
export function playBad(): void {
	try {
		const Ctx =
			(window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!Ctx) return;
		if (!ctx) ctx = new Ctx();
		if (ctx.state === "suspended") void ctx.resume();
		const now = ctx.currentTime;

		const master = ctx.createGain();
		master.connect(ctx.destination);
		master.gain.setValueAtTime(0.0001, now);
		master.gain.exponentialRampToValueAtTime(0.08, now + 0.012);
		master.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);

		// two low notes falling (G3 → D3), each a slightly detuned pair for a dull buzz
		const notes: [number, number][] = [
			[196, 0],
			[146.83, 0.1],
		];
		for (const [freq, t] of notes) {
			for (const det of [0, 5]) {
				const o = ctx.createOscillator();
				const g = ctx.createGain();
				o.type = "sawtooth";
				o.frequency.setValueAtTime(freq, now + t);
				o.detune.setValueAtTime(det, now + t);
				o.connect(g);
				g.connect(master);
				g.gain.setValueAtTime(0.0001, now + t);
				g.gain.exponentialRampToValueAtTime(0.5, now + t + 0.02);
				g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.4);
				o.start(now + t);
				o.stop(now + t + 0.42);
			}
		}
	} catch {
		/* audio not available: ignore */
	}
}

/* Bad-habit "recover" sound: a bright little rising chime — played when you remove a
   bad-habit tally (−1). Warm triangle, a tone lower than the task ding so it reads as
   a small positive relief, distinct from completing a habit. */
export function playBadUndo(): void {
	try {
		const Ctx =
			(window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ||
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!Ctx) return;
		if (!ctx) ctx = new Ctx();
		if (ctx.state === "suspended") void ctx.resume();
		const now = ctx.currentTime;

		const master = ctx.createGain();
		master.connect(ctx.destination);
		master.gain.setValueAtTime(0.0001, now);
		master.gain.exponentialRampToValueAtTime(0.07, now + 0.012);
		master.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);

		// two notes rising (A4 → E5), warm triangle
		const notes: [number, number][] = [
			[440, 0],
			[659.25, 0.08],
		];
		for (const [freq, t] of notes) {
			const o = ctx.createOscillator();
			const g = ctx.createGain();
			o.type = "triangle";
			o.frequency.setValueAtTime(freq, now + t);
			o.connect(g);
			g.connect(master);
			g.gain.setValueAtTime(0.0001, now + t);
			g.gain.exponentialRampToValueAtTime(0.85, now + t + 0.02);
			g.gain.exponentialRampToValueAtTime(0.0001, now + t + 0.38);
			o.start(now + t);
			o.stop(now + t + 0.4);
		}
	} catch {
		/* audio not available: ignore */
	}
}
