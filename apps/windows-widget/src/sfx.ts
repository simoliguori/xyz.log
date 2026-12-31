/* Tap feedback of the shared UI; the sounds themselves are in tones.ts. */
import { playTone, STEPS } from "./tones";

/** a box goes down under the finger; the others start as it comes back up */
export const playPress = () => playTone("press");
export const playComplete = () => playTone("complete");
export const playUncomplete = () => playTone("uncomplete");
/** the `i`th subtask ticked along with its task */
export const playStep = (i: number) => playTone(STEPS[Math.min(i, STEPS.length - 1)]);
export const playAdd = () => playTone("add");
/** one more of a bad habit. `whole`: with the click down too, where the finger going down had none */
export const playBad = (whole = false) => playTone(whole ? "tapBad" : "bad");
/** one taken back */
export const playBadUndo = (whole = false) => playTone(whole ? "tapBadUndo" : "badUndo");
