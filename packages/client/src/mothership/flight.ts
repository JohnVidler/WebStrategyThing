/** Where the mothership is on its way across the menu, and when its beacons flash. Plain sums, no drawing. */
import { SHIP_BOW, SHIP_HALF_BEAM, SHIP_STERN } from './model';

/** One escort's view of the ship. */
export interface Pass {
  /** Direction of travel on the screen, radians (0 is to the right, positive turns clockwise as y points down). */
  readonly heading: number;
  /** How far off the middle of the screen the ship's centre line runs, as a share of the screen's height. */
  readonly offset: number;
  /** How close the escort flies: 1 is right above the hull, less is higher up. */
  readonly zoom: number;
  /** How the ship moves through the view, screen px per second along its heading; negative when the escort is overtaking it. */
  readonly speed: number;
}

/** Slowest and fastest the ship moves through the view, screen px per second at zoom 1: slow enough to feel enormous. */
export const SHIP_SPEED: readonly [number, number] = [36, 58];
/** Closest and furthest views. */
const ZOOM: readonly [number, number] = [0.62, 1.05];
/** The part a view opens on is at the middle of the screen this many seconds in. */
const CENTRED_S = 9;
/** Height of the camera above the middle of the ship, px: lower means more perspective. */
export const CAMERA = 1700;
/** The ship's ends look at most this much further out than they are, being nearer the camera; allowed for when judging what is in view. */
const NEAR = 1.06;

/** Screen px per ship px: the ship keeps the same overwhelming share of the screen on any monitor. */
export const shipScale = (width: number, height: number): number => Math.max(0.6, Math.min(2.4, Math.max(height / 1080, width / 2400)));

const lerp = ([lo, hi]: readonly [number, number], t: number): number => lo + (hi - lo) * t;

/** Picks an escort's view from random numbers in 0..1. The ship always lies along the long side of the screen, a little askew. */
export function choosePass(random: () => number): Pass {
  const side = random() < 0.5 ? 0 : Math.PI;
  const tilt = lerp([0.1, 0.5], random()) * (random() < 0.5 ? -1 : 1);
  const zoom = lerp(ZOOM, random());
  const overtaking = random() < 0.35;
  return { heading: side + tilt, offset: (random() - 0.5) * 0.24, zoom, speed: lerp(SHIP_SPEED, random()) * zoom * (overtaking ? -1 : 1) };
}

/** How far along its way the ship is when a view opens on `sight` (ship px along it). */
export const openOn = (pass: Pass, sight: number, width: number, height: number): number => -sight * shipScale(width, height) * pass.zoom - pass.speed * CENTRED_S;

/** Half the screen's extent along a heading: beyond it, plus the ship's own overhang, nothing shows. */
const reach = (pass: Pass, width: number, height: number): number => {
  const c = Math.abs(Math.cos(pass.heading)), s = Math.abs(Math.sin(pass.heading));
  return (c * width + s * height) / 2;
};

/** Travel distances (px, along the heading; 0 puts the ship's middle at the middle of the screen) between which the ship is in view. */
export function passSpan(pass: Pass, width: number, height: number): { from: number; to: number } {
  const s = shipScale(width, height) * pass.zoom;
  const edge = reach(pass, width, height) + SHIP_HALF_BEAM * s * 0.1;
  return { from: -edge - SHIP_BOW * s * NEAR, to: edge - SHIP_STERN * s * NEAR };
}

/** The ship's middle on the screen, px from the screen's middle, after travelling to `along`. */
export function placeShip(pass: Pass, along: number, height: number): { x: number; y: number } {
  const c = Math.cos(pass.heading), s = Math.sin(pass.heading);
  const aside = pass.offset * height;
  return { x: c * along - s * aside, y: s * along + c * aside };
}

/** A beacon's cycle: two quick flashes, then a long dark pause (seconds). */
export const BEACON_CYCLE_S = 3.6;
const SECOND_FLASH_S = 0.24;
const FLASH_S = 0.16;

/** Brightness of a beacon, 0..1, `t` seconds into the show; `delay` staggers it against the others. */
export function beaconLevel(t: number, delay: number): number {
  const p = (((t - delay) % BEACON_CYCLE_S) + BEACON_CYCLE_S) % BEACON_CYCLE_S;
  const flash = (since: number): number => (since < 0 || since >= FLASH_S ? 0 : since < 0.02 ? since / 0.02 : 1 - (since - 0.02) / (FLASH_S - 0.02));
  return Math.max(flash(p), flash(p - SECOND_FLASH_S));
}
/** How bright a beacon stays when flashing is not wanted (Reduce motion): a steady lamp. */
export const BEACON_STEADY = 0.45;
