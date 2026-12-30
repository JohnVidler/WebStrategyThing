/** The drop pod's blueprint sheet: every side of it, with what is where. The same pod as in a match, on the ship and in the briefing. */
import { HQ_CLASS, deriveStats } from '@wst/engine';
import { POD_LENGTH } from '../dropPod';
import { BAY_CABIN, METRES } from '../mothership/plan';
import { POD_LEN, POD_TALL, POD_WID, buildDropPod } from '../mothership/pod';
import { FAINT, LINE, NOTE, paper, printer } from './print';

/** Metres to a map tile, from the pod: in a match it is `POD_LENGTH` times as long as the HQ it brings. */
export const HQ_TILES = deriveStats(HQ_CLASS.parts).footprint;
export const TILE_METRES = (POD_LEN * METRES) / (POD_LENGTH * HQ_TILES);

const m = (px: number): string => `${(px * METRES).toFixed(1)} m`;

export async function podSheet(): Promise<void> {
  const { c, text, stroke, measure, callout, lay } = await paper();
  const print = printer([buildDropPod({ number: BAY_CABIN.outer, closed: true, detail: true })], 2.5);
  const k = 5.4, hx = POD_LEN / 2, hy = POD_WID / 2, hz = POD_TALL / 2, long = 165, wide = 110, tall = 88;
  text('DROP POD', 90, 100, 58);
  text('Drawn from the pod’s own mesh (mothership/pod.ts); positions are ship pixels from the middle of the pod, x to the doors, y to starboard, z up.', 90, 156, 26, FAINT);

  // ---- Top ----
  const tx = 1050, ty = 860;
  text('TOP (doors to the right)', 90, 250, 30);
  lay(print({ ahead: [0, 0, -1], right: [1, 0, 0], up: [0, -1, 0], middle: [0, 0, 0], half: [long, wide] }, k), tx, ty);
  const X = (x: number): number => tx + x * k, Y = (y: number): number => ty + y * k;
  measure(X(-hx - 15), 1500, X(hx + 15), 1500, m(POD_LEN + 30));
  for (const x of [-hx - 15, hx + 15]) stroke([[X(x), Y(hy + 14)], [X(x), 1515]], FAINT, 1.5);
  measure(180, Y(-hy - 15), 180, Y(hy + 15), m(POD_WID + 30));
  for (const y of [-hy - 15, hy + 15]) stroke([[165, Y(y)], [X(-hx - 14), Y(y)]], FAINT, 1.5);
  callout('Guidance units', X(-97), 330, X(-97), Y(-46));
  callout('Pressure hatch', X(-54), 390, X(-54), Y(0));
  callout('Crane spreader and lugs', X(-8), 330, X(-8), Y(-34));
  callout('Manoeuvring jets', X(62), 390, X(62), Y(6 - hy));
  callout('Cargo doors', X(114), 330, X(114), Y(-30));
  callout('Vents', X(-12), 1400, X(-12), Y(47));
  callout('Cargo straps', X(36), 1400, X(36), Y(60));
  callout('Number', X(80), 1400, X(70), Y(17));

  // ---- Underneath ----
  const ux = 2900;
  text('UNDERNEATH (doors to the right)', 1990, 250, 30);
  lay(print({ ahead: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0], middle: [0, 0, 0], half: [long, wide] }, k), ux, ty);
  callout('Cargo frame: the HQ hangs here', ux, 390, ux, Y(-20));
  callout('Lift engines, one at each corner', ux + 300, 1400, ux + hx * k, Y(hy));
  measure(ux - hx * k, 1500, ux + hx * k, 1500, `${m(POD_LEN)} between engines`);
  measure(3760, Y(-hy), 3760, Y(hy), m(POD_WID));
  for (const y of [-hy, hy]) stroke([[ux + (hx + 14) * k, Y(y)], [3775, Y(y)]], FAINT, 1.5);

  // ---- Side ----
  const sy = 2150, Z = (z: number): number => sy - z * k;
  text('SIDE (from starboard)', 90, 1640, 30);
  lay(print({ ahead: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1], middle: [0, 0, 0], half: [long, tall] }, k), tx, sy);
  const low = -hz - 26, high = hz + 11;
  measure(180, Z(high), 180, Z(low), m(high - low));
  for (const z of [low, high]) stroke([[165, Z(z)], [X(-hx - 14), Z(z)]], FAINT, 1.5);
  callout('Service hatch', X(-93), 1740, X(-93), Z(10));
  callout('Corner lamp: red here, green at the doors', X(-20), 1690, X(-hx), Z(hz + 14), NOTE);
  callout('Umbilical socket', X(68), 1740, X(68), Z(-14));
  callout('Ladder', X(104), 1690, X(90), Z(30));
  callout('Lift engine bell', X(-64), 2690, X(5 - hx), Z(low + 4));
  callout('Cargo frame', X(0), 2620, X(0), Z(-hz - 12));
  // Where the exhaust goes: what has to be kept clear below it.
  for (const x of [-hx, hx]) {
    stroke([[X(x - 15), Z(low)], [X(x - 40), Z(low - 45)]], NOTE, 2, [12, 10]);
    stroke([[X(x + 15), Z(low)], [X(x + 40), Z(low - 45)]], NOTE, 2, [12, 10]);
  }
  text('exhaust opens out at once', X(hx - 45), 2690, 24, NOTE, 'right');

  // ---- Ends ----
  for (const [title, ex, way] of [['DOOR END', 2520, -1], ['GUIDANCE END', 3580, 1]] as const) {
    lay(print({ ahead: [way, 0, 0], right: [0, way, 0], up: [0, 0, 1], middle: [0, 0, 0], half: [wide, tall] }, k), ex, sy);
    text(title, ex, 1640, 30, LINE, 'center');
  }
  callout('Door leaves', 2420, 1740, 2520 - 30 * k, Z(20));
  callout('Hinges', 2720, 1740, 2520 + 58 * k, Z(26));
  callout('Guidance port', 3580, 1740, 3580, Z(2));

  c.strokeStyle = LINE;
  c.lineWidth = 2;
  c.strokeRect(2020, 2600, 2080, 250);
  text('PARTICULARS', 2050, 2645, 32);
  [
    `Box  ${m(POD_LEN)} x ${m(POD_WID)} x ${m(POD_TALL)}`, 'Carries  one HQ, slung underneath', 'Engines  4 lift, and 4 blocks of small jets on the roof',
    `Over the ground  ${(POD_LENGTH * HQ_TILES).toFixed(1)} tiles long, for an HQ ${HQ_TILES} tiles wide`, `So one map tile is ${TILE_METRES.toFixed(1)} m`, `Scale  1 ship px = ${METRES} m`,
  ].forEach((line, i) => text(line, 2050 + (i > 2 ? 960 : 0), 2700 + (i % 3) * 48, 27));
}
