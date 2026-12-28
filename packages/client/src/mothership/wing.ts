/**
 * Small groups of fighters overtaking the mothership in formation, over it or under it. They fly in the ship's own space
 * (`Craft` in `ship.ts`), so the camera makes the high ones large and quick and the low ones small and slow. Plain sums.
 */
import { CAMERA, type Pass } from './flight';
import type { Craft } from './ship';

export interface Wing {
  /** Height above the ship's middle, ship px: always well clear of the hull, its masts and the spin habitat. */
  readonly height: number;
  /** Course relative to the ship's, radians: near enough parallel to it, or slanting across under it. */
  readonly heading: number;
  /** How fast it overtakes the ship, ship px per second. */
  readonly speed: number;
  /** How far off the middle of the screen it passes, as a share of half the screen's height. */
  readonly lane: number;
  /** Each fighter's place: behind the leader, and to the side. */
  readonly slots: readonly (readonly [number, number])[];
}

export const WING_ABOVE: readonly [number, number] = [540, 700];
export const WING_BELOW: readonly [number, number] = [-850, -540];
export const WING_SPEED: readonly [number, number] = [360, 520];
/** Pair, vic, finger-four, echelon and a five-ship arrow. */
export const FORMATIONS: readonly Wing['slots'][] = [
  [[0, 0], [-90, 96]],
  [[0, 0], [-100, -92], [-100, 92]],
  [[0, 0], [-92, -88], [-92, 88], [-184, 176]],
  [[0, 0], [-86, 84], [-172, 168], [-258, 252]],
  [[0, 0], [-96, -86], [-96, 86], [-192, -172], [-192, 172]],
];
/** Room for the whole formation when judging whether it is off the screen, ship px. */
const ROOM = 380;

const lerp = ([lo, hi]: readonly [number, number], t: number): number => lo + (hi - lo) * t;

/**
 * Picks a group. High ones fly over the ship along its length. Low ones would be hidden by it all the way, so they pass
 * beside it on its open side (`open`: 1 or -1, the side with more of the screen free), or slant across underneath.
 */
export function chooseWing(random: () => number, above: boolean, open: number): Wing {
  const across = !above && random() < 0.4;
  const slots = FORMATIONS[Math.floor(random() * FORMATIONS.length)];
  const mirror = random() < 0.5 ? -1 : 1;
  return {
    height: lerp(above ? WING_ABOVE : WING_BELOW, random()),
    heading: across ? lerp([0.45, 0.75], random()) * (random() < 0.5 ? -1 : 1) : (random() - 0.5) * (above ? 0.24 : 0.08),
    speed: lerp(WING_SPEED, random()),
    lane: above ? lerp([0.15, 0.7], random()) * (random() < 0.5 ? -1 : 1) : across ? (random() - 0.5) * 0.4 : lerp([0.74, 0.86], random()) * open,
    slots: slots.map(([back, side]) => [back, side * mirror] as const),
  };
}

/** How much larger (above 1) or smaller things look at this height than at the ship's. */
export const nearness = (height: number): number => 1 / (1 - height / CAMERA);

/** Where the middle of the screen is in ship space, for a ship drawn at (x, y) with this heading and scale, at a wing's height. */
export function viewCentre(at: { x: number; y: number }, heading: number, scale: number): [number, number] {
  const c = Math.cos(heading), s = Math.sin(heading);
  return [-(at.x * c + at.y * s) / scale, (at.x * s - at.y * c) / scale];
}

/** How far from the middle of the screen (ship px, along its course) a wing must be for none of it to show. */
export function wingReach(wing: Wing, pass: Pass, width: number, height: number, scale: number): number {
  const a = pass.heading + wing.heading;
  return (Math.abs(Math.cos(a)) * width + Math.abs(Math.sin(a)) * height) / 2 / scale / nearness(wing.height) + ROOM;
}

/** Sets the fighters' places: `from` is the middle of the screen in ship space when the wing was sent, `along` how far past it the leader is. */
export function placeWing(wing: Wing, from: readonly [number, number], along: number, height: number, scale: number, clock: number, out: Craft[]): Craft[] {
  const c = Math.cos(wing.heading), s = Math.sin(wing.heading);
  const lane = (wing.lane * height) / 2 / scale / nearness(wing.height);
  out.length = 0;
  wing.slots.forEach(([back, side], i) => {
    // Nobody holds station perfectly: each drifts a little and banks into it.
    const sway = clock * 0.9 + i * 2.1;
    const u = along + back + Math.sin(sway * 0.7) * 7;
    const v = lane + side + Math.sin(sway) * 6;
    out.push({
      kind: 'fighter',
      x: from[0] + u * c - v * s,
      y: from[1] + u * s + v * c,
      z: wing.height + Math.sin(sway * 1.3) * 5,
      heading: wing.heading,
      roll: Math.cos(sway) * 0.13,
      // Lit a little above the ship itself, or such small things are lost against it; the low ones most of all.
      brightness: wing.height < 0 ? 1.4 : 1.25,
    });
  });
  return out;
}
