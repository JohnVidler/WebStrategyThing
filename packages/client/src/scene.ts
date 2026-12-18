/**
 * The cutscene's logic, apart from the DOM (`sceneView.ts`): how long a cue lasts in milliseconds, and how much of a
 * line of dialogue is typed out at a moment. Pure, so it is unit-tested (`test/scene.test.ts`).
 *
 * A cue's length is fixed in server ticks. The client may shorten what it shows (a click finishes the typing, or closes
 * the box early) but never lengthens it, and the mission never waits for a client.
 */

/** Typing speed: characters a second, but a line always finishes typing within `TYPE_SHARE` of its length so a long line is readable at its end. */
export const TYPE_CHARS_PER_SECOND = 45;
export const TYPE_SHARE = 0.7;

/** A cue's length in milliseconds. */
export const cueMs = (ticks: number, tickRate: number): number => (ticks > 0 && tickRate > 0 ? (ticks * 1000) / tickRate : 0);

/**
 * How many characters of a line are shown `elapsedMs` after it appeared, for a line that stays up `totalMs`. With
 * Reduce motion (or a cue of 0 ticks) all of it at once.
 */
export function typedChars(length: number, elapsedMs: number, totalMs: number, instant: boolean): number {
  if (instant || length <= 0 || totalMs <= 0) return length;
  const natural = (length * 1000) / TYPE_CHARS_PER_SECOND;
  const duration = Math.min(natural, totalMs * TYPE_SHARE);
  if (duration <= 0) return length;
  return Math.max(0, Math.min(length, Math.floor((elapsedMs / duration) * length)));
}

/** What the player sees of a scene, as the server last said it. */
export interface SceneInfo {
  readonly mode: 'paused' | 'running';
  readonly skipping: boolean;
}

/** Reads the scene part of a `missionState` message; undefined when no scene is on. */
export function sceneOf(msg: { scene?: string; skipping?: boolean }): SceneInfo | undefined {
  return msg.scene === 'paused' || msg.scene === 'running' ? { mode: msg.scene, skipping: msg.skipping === true } : undefined;
}

/** The option a key press picks in a choice prompt of `count` buttons: the digit keys 1 to `count`; 0 for any other key. */
export function choiceKey(key: string, count: number): number {
  if (key.length !== 1 || key < '1' || key > '9') return 0;
  const n = Number(key);
  return n <= count ? n : 0;
}

/** How long a hint banner stays, in milliseconds (never 0: a hint with no length shows for a few seconds). */
export const hintMs = (ticks: number, tickRate: number): number => cueMs(ticks, tickRate) || 4000;

/** How long a comms message stays, in milliseconds (never 0: a message with no length shows for a while). */
export const commsMs = (ticks: number, tickRate: number): number => cueMs(ticks, tickRate) || 8000;

/** What a key does while a modal comms message is up: Esc and Enter close it, other plain keys are swallowed (so hotkeys do not reach the game), shortcuts pass. */
export function commsKey(key: string, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean }): 'close' | 'swallow' | 'pass' {
  if (mods.ctrl || mods.meta || mods.alt) return 'pass';
  return key === 'Escape' || key === 'Enter' ? 'close' : 'swallow';
}
