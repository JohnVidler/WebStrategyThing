/**
 * The cargo pod that delivers an HQ: the mothership carries rows of them, and `buildDropPod` is the one that comes down at
 * the start of a match (`../dropPodView.ts`). Same proportions and colours in both places (`../dropPod.ts`).
 */
import { POD_COLOURS, POD_LENGTH, POD_WIDTH } from '../dropPod';
import { MeshBuilder, Surface } from './builder';
import type { Beacon, Glow, ShipModel } from './model';

/** The pod's size in ship pixels. */
export const POD_LEN = 256;
export const POD_WID = (POD_LEN * POD_WIDTH) / POD_LENGTH;
export const POD_TALL = 92;

const WHITE = 0xaab4c2;
const STEEL = 0x8b95a5;
const HAZARD = 0xc9a227;

/** Groups of the pod's manoeuvring jets, by which way they blow: up (which pushes it down), and out of either long side. */
export const Jet = { Up: 0, Port: 1, Starboard: 2 } as const;
const GAS = 0xdcecff;

/** Adds a pod standing on height `z`: ribbed roof, two gold straps, doors at one end, thrusters on the corners. */
export function addPod(m: MeshBuilder, cx: number, cy: number, z: number): void {
  const x0 = cx - POD_LEN / 2, y0 = cy - POD_WID / 2, x1 = cx + POD_LEN / 2, y1 = cy + POD_WID / 2;
  const top = z + POD_TALL;
  m.box(x0, y0, x1, y1, z, top, { colour: POD_COLOURS.box, surface: Surface.Ribs, chamfer: 5, side: { colour: POD_COLOURS.box, surface: Surface.Ribs } });
  for (const at of [0.3, 0.64]) {
    const sx = x0 + POD_LEN * at;
    m.box(sx - 5, y0 - 3, sx + 5, y1 + 3, z + 20, top + 3, { colour: POD_COLOURS.strap });
    for (const y of [y0 - 5, y1 - 11]) m.box(sx - 9, y, sx + 9, y + 16, z + 40, top + 6, { colour: POD_COLOURS.dark });
  }
  m.box(x0 + POD_LEN * 0.9, y0 + 8, x1 - 4, cy - 2, top - 2, top + 4, { colour: POD_COLOURS.dark, chamfer: 2 });
  m.box(x0 + POD_LEN * 0.9, cy + 2, x1 - 4, y1 - 8, top - 2, top + 4, { colour: POD_COLOURS.dark, chamfer: 2 });
  m.box(x0 + POD_LEN * 0.06, cy - 15, x0 + POD_LEN * 0.18, cy + 15, top - 2, top + 1, { colour: WHITE });
  for (const x of [x0, x1]) {
    for (const y of [y0, y1]) {
      m.box(x - 13, y - 13, x + 13, y + 13, z - 6, top + 6, { colour: POD_COLOURS.dark, chamfer: 3 });
      m.drum(x, y, 9, top + 6, top + 11, { colour: POD_COLOURS.nozzle }, 10);
    }
  }
}

/** One pod by itself, its middle at the origin, with what only shows close up: bells under the thrusters, a cargo frame below, lifting gear, lamps. */
export function buildDropPod(): ShipModel {
  const m = new MeshBuilder();
  const beacons: Beacon[] = [];
  const glows: Glow[] = [];
  const z = -POD_TALL / 2, top = POD_TALL / 2;
  const hx = POD_LEN / 2, hy = POD_WID / 2;
  // The cargo frame the HQ hangs from.
  m.box(-hx + 22, -hy + 8, hx - 22, hy - 8, z - 16, z, { colour: POD_COLOURS.nozzle, side: { colour: HAZARD, surface: Surface.Hazard } });
  addPod(m, 0, 0, z);
  for (const x of [-hx, hx]) {
    for (const y of [-hy, hy]) {
      // A flared bell under each corner, and the bracket that carries its thrust into the box.
      m.drum(x, y, 11, z - 12, z - 6, { colour: STEEL }, 14);
      m.drum(x, y, 15, z - 26, z - 12, { colour: POD_COLOURS.nozzle }, 14);
      m.bar([x, y, 10], [x - Math.sign(x) * 34, y, top - 10], 7, { colour: STEEL });
      beacons.push({ at: [x, y, top + 14], colour: x < 0 ? 0xff4a3a : 0x4aff7a, delay: 0, radius: 46 });
      glows.push({ at: [x, y, z - 26], colour: 0xffa43a, radius: 40, power: 0.9, engine: true });
    }
  }
  // Lifting lugs and the spreader between the straps, where the mothership's crane takes hold.
  const a = -hx + POD_LEN * 0.3, b = -hx + POD_LEN * 0.64;
  for (const y of [-34, 34]) m.bar([a, y, top + 6], [b, y, top + 6], 6, { colour: STEEL });
  for (const x of [a, b]) for (const y of [-34, 34]) m.drum(x, y, 7, top + 3, top + 11, { colour: STEEL }, 10);
  m.drum((a + b) / 2, 0, 17, top, top + 6, { colour: POD_COLOURS.dark, chamfer: 2 }, 16);
  m.drum((a + b) / 2, 0, 10, top + 6, top + 9, { colour: HAZARD }, 16);
  // Hazard edging on the sill by the doors, locking bars on them, and a guidance unit at the other end.
  m.box(hx - POD_LEN * 0.135, -hy + 10, hx - POD_LEN * 0.112, hy - 10, top, top + 2, { colour: HAZARD, surface: Surface.Hazard });
  for (const y of [-46, -24, 24, 46]) m.bar([hx - 23, y, top + 5], [hx - 6, y, top + 5], 3, { colour: STEEL });
  for (const y of [-46, 46]) {
    m.box(-hx + 18, y - 10, -hx + 44, y + 10, top, top + 8, { colour: POD_COLOURS.dark, chamfer: 3 });
    m.drum(-hx + 31, y, 5, top + 8, top + 11, { colour: 0x7fd4ff, glow: 0.45 }, 10);
  }
  // Manoeuvring jets: a block of nozzles near each end of the roof edge.
  for (const x of [-hx + 58, hx - 66]) {
    for (const s of [-1, 1]) {
      m.box(x - 8, s * (hy - 6) - 7, x + 8, s * (hy - 6) + 7, top - 4, top + 7, { colour: STEEL, chamfer: 2 });
      glows.push({ at: [x, s * (hy - 6), top + 10], colour: GAS, radius: 34, power: 1.1, jet: Jet.Up });
      glows.push({ at: [x, s * (hy + 3), top + 2], colour: GAS, radius: 20, power: 1.2, stretch: 7, turn: s > 0 ? -Math.PI / 2 : Math.PI / 2, jet: s > 0 ? Jet.Starboard : Jet.Port });
    }
  }
  return { vertices: m.finish(), count: m.count, beacons, glows };
}
