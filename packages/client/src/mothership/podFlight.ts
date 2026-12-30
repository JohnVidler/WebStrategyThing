/**
 * A drop pod leaving the mothership or coming back: small jets push it down out of its cradle and then clear of the ship's
 * side, it leans over, lights its main engines and falls away below until it is off the screen. Plain sums, in ship space.
 * A return is the same flight run backwards: slowing down takes the same pushes in the same directions, so the jets fit too.
 */
import { CAMERA } from './flight';
import type { PodBay } from './model';
import type { Craft } from './ship';

/** Seconds after release: the push down ends, it is clear below the ship and is pushed sideways, and the main engines light. */
const DROP_S = 0.8;
const OUT_S = 3.2;
const OUT_END_S = 4.4;
const BURN_S = 7.4;
/** Speeds the jets give it and what the engines add, ship px per second (and per second). */
const DOWN = 46;
const OUT = 74;
const BURN_OUT = 64;
const BURN_DOWN = 44;
const ASTERN = 7;
/** The longest a flight is followed, seconds. */
export const POD_FLIGHT_S = 24;

/** Distance covered `t` seconds in by a push that reaches `speed` in `over` seconds, then coasts. */
export const pushed = (t: number, speed: number, over: number): number => (t <= 0 ? 0 : t < over ? (speed * t * t) / (2 * over) : speed * (t - over / 2));
export const ease = (t: number): number => {
  const p = Math.max(0, Math.min(1, t));
  return p * p * (3 - 2 * p);
};
/** A puff of gas starting at `at`: quick on, then thinning out. */
export const puff = (t: number, at: number, lasts: number): number => (t < at || t > at + lasts ? 0 : Math.min(1, (t - at) / 0.06) * (1 - (t - at) / lasts) ** 0.6);

/** A damaged pod's troubles start only once it is this far into the flight out (the end of its way home): well below its neighbours. */
const ROUGH_FROM_S = 3.3;
/** How far it drops back from its first try at the cradle, and how long that takes it. */
const MISS = 90;
const MISS_S = 2;

/**
 * The pod `t` seconds after it left its cradle (0 or less: still clamped in it). A `rough` one is damaged and only ever comes
 * home: it wallows, falls back from its first try and hits its seat hard. Near the cradle it flies as true as any other.
 */
export function podAt({ at, side, number }: PodBay, t: number, rough = false): Craft {
  const burn = Math.max(0, t - BURN_S);
  const free = ease(t / 1.5);
  const trim = puff(t, 1.7, 0.35) * 0.7;
  // The later ones are out in the open, where they show.
  const push = Math.max(puff(t, OUT_S, 0.7), puff(t, OUT_S + 0.6, 0.6), puff(t, 5.1, 0.5), puff(t, 5.9, 0.5), puff(t, 6.7, 0.6));
  const steady = puff(t, 5.5, 0.3) * 0.8;
  const wild = rough ? ease((t - ROUGH_FROM_S) / 1.5) : 0;
  const missed = rough && t > ROUGH_FROM_S && t < ROUGH_FROM_S + MISS_S ? MISS * Math.sin((Math.PI * (t - ROUGH_FROM_S)) / MISS_S) ** 2 : 0;
  // It lands with a knock.
  const knock = rough && t > 0 && t < 0.6 ? 9 * Math.sin((Math.PI * t) / 0.6) : 0;
  // Snatches at the controls, and the hole venting until the clamps have it.
  const snatch = (every: number, from: number): number => (wild === 0 ? 0 : puff((t + from) % every, 0, 0.3) * wild);
  const out: Craft = {
    kind: rough ? 'wreck' : 'pod',
    number,
    x: at[0] - pushed(t - OUT_S, ASTERN, 1) - burn * burn * 6,
    y: at[1] + side * (pushed(t - OUT_S, OUT, OUT_END_S - OUT_S) + (burn * burn * BURN_OUT) / 2),
    z: at[2] - pushed(t, DOWN, DROP_S) - (burn * burn * BURN_DOWN) / 2,
    heading: side * 0.3 * ease((t - OUT_END_S) / 6) + free * Math.sin(t * 0.8) * 0.012,
    // Its top leans outboard, so the engines underneath push it away from the ship.
    roll: -side * 0.5 * ease((t - OUT_END_S) / 3) + free * Math.sin(t * 1.1) * 0.02,
    // Lit just like the pods still clamped to the ship. The ship's shadow lets go of it on the way down, or it would be lost against the planet.
    brightness: 1 + 0.12 * ease((t - 2) / 4),
    clear: ease((t - 1.5) / 4),
    lamps: ease(t / 0.8),
    engines: ease((t - BURN_S) / 0.8),
    jets: [Math.max(puff(t, 0, 0.55), puff(t, 0.4, 0.5), trim), side > 0 ? push : steady, side > 0 ? steady : push],
  };
  if (!rough) return out;
  const [up, port, starboard] = out.jets!;
  return {
    ...out,
    x: out.x + wild * 46 * Math.sin(t * 1.7),
    y: out.y + side * wild * 36 * (1 + Math.sin(t * 1.25)),
    z: out.z - missed - knock,
    heading: out.heading + wild * 0.45 * Math.sin(t * 0.9),
    roll: out.roll + wild * 0.3 * Math.sin(t * 2.1),
    jets: [Math.max(up, snatch(1.1, 0)), Math.max(port, snatch(0.8, 0.3)), Math.max(starboard, snatch(0.9, 0.6)), t > 0.6 ? 0.45 + 0.55 * wild : 0],
  };
}

/** Where a point in ship space is seen, px from the middle of the screen, with the ship drawn at (x, y) at this heading and scale. */
export function seenAt(p: { x: number; y: number; z: number }, at: { x: number; y: number }, heading: number, scale: number): { x: number; y: number; near: number } {
  const c = Math.cos(heading), s = Math.sin(heading), near = 1 / (1 - p.z / CAMERA);
  return { x: ((p.x * c - p.y * s) * scale + at.x) * near, y: ((p.x * s + p.y * c) * scale + at.y) * near, near };
}
