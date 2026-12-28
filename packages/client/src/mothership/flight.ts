/** Where the mothership is on its way across the menu, and when its beacons flash. Plain sums, no drawing. */
import { PLUME_END, SHIP_BOW, SHIP_HALF_BEAM, SHIP_STERN } from './model';

/** One escort's view of the ship going by, in screen px at zoom 1. */
export interface Pass {
  /** Direction of travel on the screen, radians (0 is to the right, positive turns clockwise as y points down). */
  readonly heading: number;
  /** How far off the middle of the screen the ship's centre line runs, as a share of the screen's height. */
  readonly offset: number;
  /** How the ship moves through the view, px per second along its heading: it always comes in bow first, and the view runs back along it to the stern. */
  readonly speed: number;
}

/** Slowest and fastest the ship moves through the view, px per second at zoom 1: slow enough to feel enormous (about two minutes to pass). */
export const SHIP_SPEED: readonly [number, number] = [66, 88];
/** The camera's zoom when nothing is being looked at, and the stops it moves between while the ship is there (wide, usual, close). */
export const BASE_ZOOM = 0.8;
export const ZOOM_STOPS: readonly number[] = [0.56, BASE_ZOOM, 1.3];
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
  return { heading: side + tilt, offset: (random() - 0.5) * 0.24, speed: lerp(SHIP_SPEED, random()) };
}

/** Half the screen's extent along a heading: beyond it, plus the ship's own overhang, nothing shows. */
const reach = (pass: Pass, width: number, height: number): number => {
  const c = Math.abs(Math.cos(pass.heading)), s = Math.abs(Math.sin(pass.heading));
  return (c * width + s * height) / 2;
};

/** Travel distances (px, along the heading; 0 puts the ship's middle at the middle of the screen) between which the ship is in view. */
export function passSpan(pass: Pass, width: number, height: number, zoom: number): { from: number; to: number } {
  const s = shipScale(width, height);
  const edge = reach(pass, width, height) / zoom + SHIP_HALF_BEAM * s * 0.1;
  return { from: -edge - SHIP_BOW * s * NEAR, to: edge - PLUME_END * s * NEAR };
}

/** The ship's middle on the screen, px from the screen's middle, after travelling to `along`. */
export function placeShip(pass: Pass, along: number, height: number, zoom: number): { x: number; y: number } {
  const c = Math.cos(pass.heading), s = Math.sin(pass.heading);
  const aside = pass.offset * height;
  return { x: (c * along - s * aside) * zoom, y: (s * along + c * aside) * zoom };
}

/** Where to start a pass so that the ship comes into view `seconds` from now. */
export function approach(pass: Pass, width: number, height: number, zoom: number, seconds: number): number {
  return passSpan(pass, width, height, zoom).from - pass.speed * seconds;
}

/** Whether the ship lies under the middle of the screen, and still will in `seconds`: there is something to zoom in on. */
export function centred(pass: Pass, along: number, width: number, height: number, seconds: number): boolean {
  const s = shipScale(width, height);
  const over = (at: number): boolean => -at / s > SHIP_STERN + 780 && -at / s < SHIP_BOW - 500;
  return over(along) && over(along + pass.speed * seconds);
}

/**
 * The camera's zoom, in the manner of a long lens on a warship: the frame locks on, the lens drives in quick steps with a
 * short stop after each, then the picture is brought back into focus (the frame and the focus are `zoomHud.ts`).
 */
export const ZOOM_LOCK_S = 0.7;
export const ZOOM_STEPS = 3;
export const ZOOM_STEP_S = 0.55;
const ZOOM_MOVE_S = 0.4;
export const ZOOM_SETTLE_S = 0.7;
export const ZOOM_TOTAL_S = ZOOM_LOCK_S + ZOOM_STEPS * ZOOM_STEP_S + ZOOM_SETTLE_S;

/** The zoom `t` seconds into a move between two stops: every step multiplies by the same amount, so it looks even. */
export function zoomAt(t: number, from: number, to: number): number {
  const into = Math.max(0, Math.min(ZOOM_STEPS * ZOOM_STEP_S, t - ZOOM_LOCK_S));
  const step = Math.min(ZOOM_STEPS - 1, Math.floor(into / ZOOM_STEP_S));
  const p = Math.min(1, (into - step * ZOOM_STEP_S) / ZOOM_MOVE_S);
  return from * (to / from) ** ((step + p * p * (3 - 2 * p)) / ZOOM_STEPS);
}

/**
 * How far the camera has moved sideways towards what it zooms on, 0..1, when the zoom has got to `zoom`: in step with the
 * lens, so the picture grows out of (or shrinks back into) one spot and does not slide about.
 */
export const panAt = (zoom: number, from: number, to: number): number => (1 / from - 1 / zoom) / (1 / from - 1 / to);

/** Another stop than the one the camera is at. */
export function nextZoom(zoom: number, random: () => number): number {
  const others = ZOOM_STOPS.filter((stop) => Math.abs(stop - zoom) > 0.01);
  return others[Math.floor(random() * others.length)];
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
/** Brightness of a welder's arc, 0..1: a few seconds of uneven flicker, then a pause to look at the work. */
export function weldLevel(t: number, delay: number): number {
  const p = (((t - delay) % 8) + 8) % 8;
  if (p > 4.6 || (p > 2 && p < 2.5)) return 0;
  return 0.62 + 0.2 * Math.sin(p * 31) + 0.18 * Math.sin(p * 47 + 1);
}
/** How bright an arc stays when flicker is not wanted. */
export const WELD_STEADY = 0.35;

/** How bright a beacon stays when flashing is not wanted (Reduce motion): a steady lamp. */
export const BEACON_STEADY = 0.45;
