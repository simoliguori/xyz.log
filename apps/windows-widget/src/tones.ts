/**
 * The tap sounds, as samples. One synth for every client, so they can't drift apart: the web
 * UI and the Obsidian plugin render them when needed, `android-widget/gen-icons.mjs` writes
 * them out for the home-screen widgets.
 *
 * Soft on purpose: round sine-like tones in the middle register, no hard attack. A box that
 * is ticked is also a key, and clicks like one: once going down ("press"), once coming back
 * up, which is where "complete" and "uncomplete" start. So does a bad habit: "bad", "badUndo".
 */
export type Tone = "press" | "complete" | "uncomplete" | "add" | "bad" | "badUndo" | Step;
/** the subtasks that follow their task, one after the other: a small click each, a little higher every time */
export const STEPS = ["step1", "step2", "step3", "step4", "step5"] as const;
type Step = (typeof STEPS)[number];
/** a whole press in one sound, down and up, for who hears of a tap only when it is over */
export const TAPS = { tapComplete: "complete", tapUncomplete: "uncomplete", tapBad: "bad", tapBadUndo: "badUndo" } as const;
type Tap = keyof typeof TAPS;
/** seconds from the click down to the click up: where the box of a home-screen widget springs
    back (Tick.kt: it starts at frame 2 of 22, and is up at a fifth of them) */
const HELD = ((22 / 5 - 2) * 24) / 1000;
export const TONE_RATE = 48000;

const PEAK = 0.17;
const ATTACK = 0.024;

interface Voice {
	/** [frequency, start in seconds] */
	notes: [number, number][];
	/** how fast a note dies away (seconds to 1/e) */
	decay: number;
	/** loudness of the 2nd and 3rd harmonic: warmth, not brightness */
	warmth: [number, number];
	/** starts with the click of a key coming back up */
	key?: boolean;
	/** how loud it is next to the others */
	level?: number;
}
/** the two clicks of a key: a wooden knock with a little noise, [pitch, loudness] */
const DOWN = [760, 0.15] as const;
const UP = [1180, 0.12] as const;
const VOICES: Record<Tone, Voice> = {
	press: { notes: [], decay: 0, warmth: [0, 0] },
	// D5 up to A5, and back down
	complete: { notes: [[587.33, 0], [880, 0.09]], decay: 0.13, warmth: [0.08, 0], key: true },
	uncomplete: { notes: [[880, 0], [587.33, 0.09]], decay: 0.13, warmth: [0.08, 0], key: true },
	// D5 E5 F#5 A5 B5, the scale "complete" is in
	...(Object.fromEntries([587.33, 659.26, 739.99, 880, 987.77].map((f, i) => [STEPS[i], { notes: [[f, 0]], decay: 0.06, warmth: [0.06, 0], key: true, level: 0.5 }])) as unknown as Record<Step, Voice>),
	// three drops
	add: { notes: [[783.99, 0], [587.33, 0.065], [440, 0.13]], decay: 0.09, warmth: [0.1, 0.02] },
	// low and dull: D4 down to A3
	bad: { notes: [[293.66, 0], [220, 0.11]], decay: 0.12, warmth: [0.3, 0.12], key: true },
	badUndo: { notes: [[440, 0], [587.33, 0.09]], decay: 0.12, warmth: [0.12, 0.02], key: true },
};

function addClick(out: Float32Array, from: number, [pitch, level]: readonly [number, number]): void {
	let seed = 7, soft = 0;
	for (let i = 0; i < 0.045 * TONE_RATE && from + i < out.length; i++) {
		const t = i / TONE_RATE;
		const attack = Math.min(1, t / 0.0012);
		seed = (seed * 16807) % 2147483647;
		// the noise without its hiss
		soft += 0.22 * ((seed / 1073741823.5 - 1) - soft);
		const body = Math.sin(2 * Math.PI * pitch * t) * Math.exp(-t / 0.007) + 0.5 * Math.sin(2 * Math.PI * pitch * 0.42 * t) * Math.exp(-t / 0.011);
		out[from + i] += level * attack * (0.8 * body + 1.1 * soft * Math.exp(-t / 0.003));
	}
}

export function renderTone(name: Tone | Tap): Float32Array<ArrayBuffer> {
	const tap = name in TAPS;
	const held = tap ? HELD : 0;
	const { notes, decay, warmth, key, level = 1 } = VOICES[tap ? TAPS[name as Tap] : (name as Tone)];
	const lead = Math.round(held * TONE_RATE);
	const length = Math.max(0, ...notes.map((n) => n[1] + ATTACK + decay * 5));
	const out = new Float32Array(Math.max(Math.ceil(length * TONE_RATE), 0.05 * TONE_RATE) + lead);
	for (const [freq, start] of notes) {
		const from = lead + Math.round(start * TONE_RATE);
		for (let i = from; i < out.length; i++) {
			const t = (i - from) / TONE_RATE;
			const env = t < ATTACK ? 0.5 - 0.5 * Math.cos((Math.PI * t) / ATTACK) : Math.exp((ATTACK - t) / decay);
			const w = 2 * Math.PI * freq * t;
			// the harmonics fade first, as on a wooden bar
			const h = Math.exp(-t / (decay * 0.4));
			out[i] += env * (Math.sin(w) + h * (warmth[0] * Math.sin(2 * w) + warmth[1] * Math.sin(3 * w)));
		}
	}
	const max = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
	const fade = 0.03 * TONE_RATE;
	const tone = out.map((v, i) => (v / max) * PEAK * level * Math.min(1, (out.length - 1 - i) / fade));
	if (name === "press" || tap) addClick(tone, 0, DOWN);
	if (key) addClick(tone, lead, [UP[0], UP[1] * level]);
	return tone;
}

/** The phone app plays the same samples by itself: a page's audio comes out late there. */
const host = () => (globalThis as { XyzAndroid?: { playTone?: (name: string) => void } }).XyzAndroid;

let ctx: AudioContext | null = null;
const buffers = new Map<Tone | Tap, AudioBuffer>();

function bufferOf(audio: AudioContext, name: Tone | Tap): AudioBuffer {
	let buffer = buffers.get(name);
	if (!buffer) {
		const samples = renderTone(name);
		buffer = audio.createBuffer(1, samples.length, TONE_RATE);
		buffer.copyToChannel(samples, 0);
		buffers.set(name, buffer);
	}
	return buffer;
}

/** Get ready before the first tap, so that its sound is on time too. */
export function warmTones(): void {
	try {
		if (host()?.playTone) return;
		ctx ??= new AudioContext({ latencyHint: "interactive" });
		for (const name of ["press", "complete", "uncomplete", "bad", "badUndo", ...STEPS] as const) bufferOf(ctx, name);
	} catch {
		/* audio not available: ignore */
	}
}

export function playTone(name: Tone | Tap): void {
	try {
		const phone = host();
		if (phone?.playTone) return phone.playTone(name);
		ctx ??= new AudioContext({ latencyHint: "interactive" });
		if (ctx.state === "suspended") void ctx.resume();
		const src = ctx.createBufferSource();
		src.buffer = bufferOf(ctx, name);
		src.connect(ctx.destination);
		src.start();
	} catch {
		/* audio not available: ignore */
	}
}
