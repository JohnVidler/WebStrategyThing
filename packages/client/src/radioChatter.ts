import { onReduceMotionChange, reduceMotion } from './settings';
import { sound, type SoundHandle } from './sound';

/**
 * Background radio chatter for the scenes set in space: the menus (over the planet and the mothership) and the drop-in.
 * The clips are the `chatter.*` tags (tools/voice/chatter.yaml). Each transmission gets its own distance and stereo
 * position, calls are often answered, and now and then a second channel talks over the first. It plays at the player's
 * unit voice volume, and runs no timer while there is no such scene, the tab is hidden or Reduce motion is on.
 */

export interface Transmission {
  tag: 'chatter.call' | 'chatter.reply' | 'chatter.aside';
  /** Seconds after the previous transmission of the exchange ended (negative: talks over it). */
  after: number;
  volume: number;
  /** -1 (left) to 1 (right). */
  pan: number;
  /** Low-pass cutoff in Hz: the further away, the duller. */
  muffle: number;
}

/** Seconds from a scene appearing to its first transmission, and between one exchange and the next. */
export const FIRST_GAP_S = [3, 8] as const;
export const GAP_S = [8, 22] as const;

const between = (lo: number, hi: number, random: () => number): number => lo + (hi - lo) * random();

/** A transmission from a random distance and side. `far` pushes it away: a channel heard behind another. */
function transmission(tag: Transmission['tag'], after: number, random: () => number, far = 0): Transmission {
  const distance = between(far, 1, random);
  return { tag, after, volume: 0.5 - 0.38 * distance, pan: between(-0.8, 0.8, random), muffle: 3600 - 2700 * distance };
}

/** The next exchange: a lone aside, or a call that is usually answered, sometimes with another channel cutting across. */
export function planExchange(random: () => number = Math.random): Transmission[] {
  if (random() < 0.3) return [transmission('chatter.aside', 0, random)];
  const plan = [transmission('chatter.call', 0, random)];
  if (random() < 0.7) plan.push(transmission('chatter.reply', between(0.25, 1.4, random), random));
  if (random() < 0.2) plan.push(transmission('chatter.aside', -between(0.4, 1.2, random), random, 0.6));
  return plan;
}

const scenes = new Set<string>();
const playing = new Set<SoundHandle>();
let timer: number | undefined;
let listening = false;

const running = (): boolean => scenes.size > 0 && !document.hidden && !reduceMotion();

function later(seconds: number, then: () => void): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = undefined;
    if (running()) then();
  }, seconds * 1000);
}

/** Plays the rest of an exchange, then waits for the next one. */
function speak(plan: readonly Transmission[], at: number): void {
  const next = plan[at];
  if (!next) {
    later(between(...GAP_S, Math.random), () => speak(planExchange(), 0));
    return;
  }
  const handle = sound.play(next.tag, { volume: next.volume, pan: next.pan, muffle: next.muffle });
  if (handle) {
    for (const h of playing) if (h.ended) playing.delete(h);
    playing.add(handle);
  }
  const following = plan[at + 1];
  // Nothing was heard (still loading, muted or no audio yet): drop the exchange rather than answer silence.
  if (!handle || !following) speak(plan, plan.length);
  else later(Math.max(0.1, handle.duration + following.after), () => speak(plan, at + 1));
}

function silence(): void {
  window.clearTimeout(timer);
  timer = undefined;
  for (const h of playing) h.stop(600);
  playing.clear();
}

function sync(): void {
  if (!running()) silence();
  else if (timer === undefined) later(between(...FIRST_GAP_S, Math.random), () => speak(planExchange(), 0));
}

/** Says whether the named space scene is showing; chatter carries on while any is. */
export function setChatterScene(name: string, showing: boolean): void {
  if (showing) scenes.add(name);
  else scenes.delete(name);
  if (!listening) {
    listening = true;
    document.addEventListener('visibilitychange', sync);
    onReduceMotionChange(sync);
  }
  sync();
}

const followed = new WeakSet<HTMLElement>();

/** Chatter while `root` (the menus) is not hidden. Safe to call again. */
export function followRadioChatter(root: HTMLElement): void {
  if (!followed.has(root)) {
    followed.add(root);
    new MutationObserver(() => setChatterScene('menu', !root.hidden)).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  }
  setChatterScene('menu', !root.hidden);
}

/** Dev tools: an answered call right now, instead of after the usual wait. */
export function chatterNow(): void {
  if (scenes.size === 0) return;
  silence();
  speak([transmission('chatter.call', 0, Math.random), transmission('chatter.reply', 0.5, Math.random)], 0);
}
