/** Where the mothership is on its way across the menu, and when its beacons flash. Plain sums, no drawing. */
import { SHIP_BOW, SHIP_HALF_BEAM, SHIP_STERN } from './model';

/** One crossing of the screen. */
export interface Pass {
  /** Direction of travel on the screen, radians (0 is to the right, positive turns clockwise as y points down). */
  readonly heading: number;
  /** How far off the middle of the screen the ship's centre line runs, as a share of the screen's height. */
  readonly offset: number;
}

/** How fast it crosses, in screen px per second: slow enough to feel enormous (about two minutes from bow to stern). */
export const SHIP_SPEED = 52;
/** Quiet time between crossings, seconds. */
export const CLEAR_S: readonly [number, number] = [18, 40];
/** Height of the camera above the middle of the ship, px: lower means more perspective. */
export const CAMERA = 1700;
/** The ship's ends look at most this much further out than they are, being nearer the camera; allowed for when judging what is in view. */
const NEAR = 1.06;

/** Screen px per ship px: the ship keeps the same overwhelming share of the screen on any monitor. */
export const shipScale = (width: number, height: number): number => Math.max(0.6, Math.min(2.4, Math.max(height / 1080, width / 2400)));

/** Picks a crossing from two random numbers in 0..1: left or right across the long side of the screen, always a little askew. */
export function choosePass(a: number, b: number): Pass {
  const tilt = (0.1 + 0.26 * Math.abs(b * 2 - 1)) * (b < 0.5 ? -1 : 1);
  return { heading: (a < 0.5 ? 0 : Math.PI) + tilt, offset: ((a * 2) % 1 - 0.5) * 0.2 };
}

/** Half the screen's extent along a heading: beyond it, plus the ship's own overhang, nothing shows. */
const reach = (pass: Pass, width: number, height: number): number => {
  const c = Math.abs(Math.cos(pass.heading)), s = Math.abs(Math.sin(pass.heading));
  return (c * width + s * height) / 2;
};

/** Travel distances (px, along the heading; 0 puts the ship's middle at the middle of the screen) between which the ship is in view. */
export function passSpan(pass: Pass, width: number, height: number): { from: number; to: number } {
  const s = shipScale(width, height);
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
