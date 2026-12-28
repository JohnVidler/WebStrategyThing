/**
 * Fighters on patrol far below us: small, seen with or without the mothership in view, and now and then picked out by the
 * camera with a bracket and the wing's name (`contactHud.ts`). They cross the screen on a course of their own, so they are
 * worked out in screen px (from its middle, at the usual zoom) and put into the ship's space to be drawn. Plain sums.
 */
import { CAMERA } from './flight';
import type { Craft } from './ship';
import { FORMATIONS, nearness } from './wing';

export const WING_NAMES = [
  'SABRE', 'KESTREL', 'HALBERD', 'NOMAD', 'TEMPEST', 'JACKDAW', 'LANCER', 'CINDER', 'OSPREY', 'WARDEN',
  'BRIAR', 'MERIDIAN', 'GAUNTLET', 'NIGHTJAR', 'ROOK', 'HARROW', 'SOLSTICE', 'DAGGER', 'WINTER', 'FOXGLOVE',
] as const;

export interface Patrol {
  readonly name: string;
  /** Ship px, far below the ship. */
  readonly height: number;
  /** Course on the screen, radians, and speed, px per second. */
  readonly course: number;
  readonly speed: number;
  /** Where the leader starts: off the screen. */
  readonly from: readonly [number, number];
  /** Seconds until all of it has left the other side. */
  readonly lasts: number;
  readonly slots: readonly (readonly [number, number])[];
}

export const PATROL_HEIGHT: readonly [number, number] = [-3400, -2000];
export const PATROL_SPEED: readonly [number, number] = [52, 84];
/** Room round the leader for its wing, px. */
const ROOM = 130;
/** Km a ship px stands for, as on the zoom's range readout. */
const KM = 4 / CAMERA;

const lerp = ([lo, hi]: readonly [number, number], t: number): number => lo + (hi - lo) * t;

/** Picks a patrol that crosses the long way, above or below the middle, where the menu is. Never the wing seen last. */
export function choosePatrol(random: () => number, width: number, height: number, last?: string): Patrol {
  const names = WING_NAMES.filter((n) => n !== last);
  const name = names[Math.floor(random() * names.length)];
  const course = (random() < 0.5 ? 0 : Math.PI) + (random() - 0.5) * 0.36;
  const lane = lerp([0.2, 0.36], random()) * height * (random() < 0.5 ? -1 : 1);
  const c = Math.cos(course), s = Math.sin(course);
  // Runs through (0, lane); starts and ends where the course leaves the screen's sides.
  const reach = (width / 2 + ROOM) / Math.abs(c);
  const speed = lerp(PATROL_SPEED, random());
  const mirror = random() < 0.5 ? -1 : 1;
  const slots = FORMATIONS[Math.floor(random() * FORMATIONS.length)].map(([back, side]) => [back, side * mirror] as const);
  return { name, height: lerp(PATROL_HEIGHT, random()), course, speed, from: [-c * reach, lane - s * reach], lasts: (reach * 2) / speed, slots };
}

/** Where the leader is on the screen after `t` seconds, px from the middle at the usual zoom. */
export const leaderAt = (p: Patrol, t: number): [number, number] => [p.from[0] + Math.cos(p.course) * p.speed * t, p.from[1] + Math.sin(p.course) * p.speed * t];

/** How far off it is, km. */
export const rangeOf = (p: Patrol, [x, y]: readonly [number, number]): number => Math.hypot(CAMERA - p.height, x / nearness(p.height), y / nearness(p.height)) * KM;

/** What is on the screen of the patrol: its middle and half its size, px, and half the size of a square that takes in its lamps and exhaust too. */
export interface Extent {
  x: number;
  y: number;
  half: number;
  reach: number;
}

/** A square piece of the screen, in canvas pixels from its top left corner. */
export interface Part {
  readonly left: number;
  readonly top: number;
  readonly size: number;
}

/** How far a fighter's exhaust and lamps reach from its middle, ship px. */
const GLOW_REACH = 84;
/** A patrol's square grows by this many pixels at a time, as its fighters sway in and out: a canvas is costly to resize. */
const PART_STEP = 96;
/** It is put down on multiples of this many canvas pixels, which are whole screen pixels at the usual pixel ratios, so the picture is never resampled askew. */
const PART_SNAP = 6;

/** The square to draw a patrol in on a screen of `width` x `height` px with `density` canvas pixels each; never smaller than `least`, the size it had before. */
export function partRound({ x, y, reach }: Extent, width: number, height: number, density: number, least = 0): Part {
  const size = Math.max(least, Math.ceil((reach * 2 * density + PART_SNAP) / PART_STEP) * PART_STEP);
  const snap = (middle: number): number => Math.round((middle * density - size / 2) / PART_SNAP) * PART_SNAP;
  return { left: snap(width / 2 + x), top: snap(height / 2 + y), size };
}

/**
 * Adds the patrol's fighters to `out` for a ship drawn at `at` with this heading and scale (any place will do when there is no
 * ship), with the leader seen at `lead` (px from the middle of the screen). Returns where the wing is on the screen.
 */
export function placePatrol(p: Patrol, lead: readonly [number, number], at: { x: number; y: number }, heading: number, scale: number, clock: number, out: Craft[]): Extent {
  const near = nearness(p.height), size = scale * near;
  const c = Math.cos(p.course), s = Math.sin(p.course), hc = Math.cos(heading), hs = Math.sin(heading);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  p.slots.forEach(([back, side], i) => {
    const sway = clock * 0.8 + i * 2.1;
    const u = back + Math.sin(sway * 0.7) * 7, v = side + Math.sin(sway) * 6;
    const sx = lead[0] + (u * c - v * s) * size, sy = lead[1] + (u * s + v * c) * size;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    // Back from the screen to the ship's space at that depth (`seenAt` the other way round).
    const dx = (sx / near - at.x) / scale, dy = (sy / near - at.y) / scale;
    out.push({ kind: 'fighter', x: dx * hc + dy * hs, y: dy * hc - dx * hs, z: p.height, heading: p.course - heading, roll: Math.cos(sway) * 0.13, brightness: 1.5, clear: 1 });
  });
  const spread = Math.max(x1 - x0, y1 - y0) / 2;
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, half: spread + 46 * size, reach: spread + GLOW_REACH * size };
}
