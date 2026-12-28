/**
 * The cargo pod that delivers an HQ: the mothership carries rows of them, and `buildDropPod` is the one that comes down at
 * the start of a match (`../dropPodView.ts`). Same proportions and colours in both places (`../dropPod.ts`).
 */
import { POD_COLOURS, POD_LENGTH, POD_WIDTH } from '../dropPod';
import { MeshBuilder, Surface } from './builder';
import { paintNumber } from './digits';
import type { Beacon, Glow, ShipModel } from './model';

/** The pod's size in ship pixels. */
export const POD_LEN = 256;
export const POD_WID = (POD_LEN * POD_WIDTH) / POD_LENGTH;
export const POD_TALL = 92;

const WHITE = 0xaab4c2;
const STEEL = 0x8b95a5;
const HAZARD = 0xc9a227;

/** Groups of the pod's manoeuvring jets, by which way they blow: up (which pushes it down), and out of either long side. */
export const Jet = { Up: 0, Port: 1, Starboard: 2, Vent: 3 } as const;
const GAS = 0xdcecff;

/** Where the blocks of manoeuvring jets sit along the pod, from its middle. */
const JETS_AT = [58 - POD_LEN / 2, POD_LEN / 2 - 66] as const;

/**
 * Adds a pod standing on height `z`: ribbed roof, two gold straps, doors at one end, thrusters on the corners, a cargo frame
 * below, and `number` stencilled on its roof and both sides if it has one. This is all of its mesh, for the ones clamped to the mothership and the ones that fly, so they cannot differ.
 */
export function addPod(m: MeshBuilder, cx: number, cy: number, z: number, number?: number): void {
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
  const hy = POD_WID / 2;
  // The cargo frame the HQ hangs from.
  m.box(x0 + 22, y0 + 8, x1 - 22, y1 - 8, z - 16, z, { colour: POD_COLOURS.nozzle, side: { colour: HAZARD, surface: Surface.Hazard } });
  for (const x of [x0, x1]) {
    for (const y of [y0, y1]) {
      // A flared bell under each corner, and the bracket that carries its thrust into the box.
      m.drum(x, y, 15, z - 26, z - 6, { colour: POD_COLOURS.nozzle, rim: false }, 8);
      m.bar([x, y, z + POD_TALL / 2 + 10], [x - Math.sign(x - cx) * 34, y, top - 10], 7, { colour: STEEL });
    }
  }
  // Lifting lugs and the spreader between the straps, where the mothership's crane takes hold.
  const a = x0 + POD_LEN * 0.3, b = x0 + POD_LEN * 0.64;
  for (const y of [cy - 34, cy + 34]) m.bar([a, y, top + 6], [b, y, top + 6], 6, { colour: STEEL });
  for (const x of [a, b]) for (const y of [cy - 34, cy + 34]) m.drum(x, y, 7, top + 3, top + 11, { colour: STEEL, rim: false }, 6);
  m.drum((a + b) / 2, cy, 17, top, top + 6, { colour: POD_COLOURS.dark }, 12);
  m.drum((a + b) / 2, cy, 10, top + 6, top + 9, { colour: HAZARD }, 10);
  // Hazard edging on the sill by the doors, locking bars on them, and a guidance unit at the other end.
  m.box(x1 - POD_LEN * 0.135, y0 + 10, x1 - POD_LEN * 0.112, y1 - 10, top, top + 2, { colour: HAZARD, surface: Surface.Hazard });
  for (const y of [-46, -24, 24, 46]) m.bar([x1 - 23, cy + y, top + 5], [x1 - 6, cy + y, top + 5], 3, { colour: STEEL });
  for (const y of [cy - 46, cy + 46]) {
    m.box(x0 + 18, y - 10, x0 + 44, y + 10, top, top + 8, { colour: POD_COLOURS.dark });
    m.drum(x0 + 31, y, 5, top + 8, top + 11, { colour: 0x7fd4ff, glow: 0.45, rim: false }, 8);
  }
  // Manoeuvring jets: a block of nozzles near each end of the roof edge.
  for (const x of JETS_AT) for (const s of [-1, 1]) m.box(cx + x - 8, cy + s * (hy - 6) - 7, cx + x + 8, cy + s * (hy - 6) + 7, top - 4, top + 7, { colour: STEEL });
  if (number === undefined) return;
  const text = String(number).padStart(2, '0');
  // On the roof between the after strap and the doors, and on each side between the straps.
  paintNumber(m, text, 34, (u, v) => [x0 + POD_LEN * 0.77 + u, cy - v, top + 0.8], [0, 0, 1]);
  for (const s of [-1, 1]) paintNumber(m, text, 48, (u, v) => [x0 + POD_LEN * 0.47 + s * u, cy + s * (POD_WID / 2 + 0.8), z + POD_TALL * 0.47 + v], [0, s, 0]);
}

/** The corner whose thruster a damaged pod has trouble with. */
const HURT = [POD_LEN / 2, POD_WID / 2] as const;
/** Half width and length of the lift flames, ship px. */
const FLAME_WIDTH = 34;
const FLAME_LENGTH = 560;

/** What a hard drop does to a pod (the shader scorches it besides: `u_hurt`): a hole torn in the roof with the frames showing, a burnt-out corner. */
function addDamage(m: MeshBuilder): void {
  const top = POD_TALL / 2, hx = POD_LEN / 2, hy = POD_WID / 2;
  const SOOT = { colour: 0x14120f, rim: false } as const;
  // The hole: darkness inside, torn plate curling up all round it, bent frames across and something still glowing.
  const rim: readonly (readonly [number, number])[] = [[-30, -6], [-13, -25], [8, -20], [27, -27], [34, -3], [45, 10], [21, 17], [13, 32], [-8, 19], [-27, 21]];
  rim.forEach(([x, y], i) => {
    const [u, v] = rim[(i + 1) % rim.length];
    m.prism([[x * 0.9 + 1, y * 0.9], [u * 0.9 + 1, v * 0.9], [6, 0]], top - 1, top + 8.5, SOOT);
    const out = 1.25 + (i % 3) * 0.12;
    m.face([[x, y, top + 8.5], [u, v, top + 8.5], [((x + u) / 2) * out, ((y + v) / 2) * out, top + 13 + (i % 4) * 4]], [0, 0, 1], { colour: i % 3 === 0 ? 0x7a4a38 : 0xa3adb8 });
  });
  m.bar([-24, -10, top + 10], [32, 3, top + 11], 4, { colour: 0x7a4a38 });
  m.bar([-10, 19, top + 10], [3, 0, top + 14], 3, { colour: 0x8b95a5 });
  m.bar([3, 0, top + 14], [24, -20, top + 10], 3, { colour: 0x8b95a5 });
  m.drum(10, 5, 6, top + 7, top + 9.5, { colour: 0xff7a2a, glow: 0.9, rim: false }, 7);
  // A panel peeled back off it.
  m.face([[30, -22, top + 10], [46, 8, top + 10], [70, -2, top + 30], [56, -30, top + 26]], [0, 0, 1], { colour: 0x7a4a38 });
  m.box(HURT[0] - 24, HURT[1] - 20, HURT[0] + 14, HURT[1] + 14, top, top + 13, { colour: 0x14120f, chamfer: 5 });
}

/** One pod by itself, its middle at the origin, with its lights: corner lamps, engines and jets. */
export function buildDropPod({ flames = false, damaged = false, number = undefined as number | undefined } = {}): ShipModel {
  const m = new MeshBuilder();
  const beacons: Beacon[] = [];
  const glows: Glow[] = [];
  const z = -POD_TALL / 2, top = POD_TALL / 2;
  const hx = POD_LEN / 2, hy = POD_WID / 2;
  addPod(m, 0, 0, z, number);
  if (damaged) addDamage(m);
  for (const x of [-hx, hx]) {
    for (const y of [-hy, hy]) {
      beacons.push({ at: [x, y, top + 14], colour: x < 0 ? 0xff4a3a : 0x4aff7a, delay: 0, radius: 46 });
      // A damaged pod's hurt thruster catches and dies.
      const misfire = damaged && x === HURT[0] && y === HURT[1] ? { weld: 1.3 } : {};
      glows.push({ at: [x, y, z - 26], colour: 0xffa43a, radius: 40, power: 0.9, engine: true, ...misfire });
      if (flames) {
        glows.push({ at: [x, y, z - 24], colour: 0xffa43a, radius: FLAME_WIDTH, power: 1, stretch: FLAME_LENGTH / FLAME_WIDTH, down: true, engine: true, ...misfire });
        glows.push({ at: [x, y, z - 34], colour: 0xff7a24, radius: 105, power: 0.5, engine: true, ...misfire });
      }
    }
  }
  for (const x of JETS_AT) {
    for (const s of [-1, 1]) {
      glows.push({ at: [x, s * (hy - 6), top + 10], colour: GAS, radius: 34, power: 1.1, jet: Jet.Up });
      glows.push({ at: [x, s * (hy + 3), top + 2], colour: GAS, radius: 20, power: 1.2, stretch: 7, turn: s > 0 ? -Math.PI / 2 : Math.PI / 2, jet: s > 0 ? Jet.Starboard : Jet.Port });
    }
  }
  if (damaged) {
    // Gas venting from the hole, sparks from torn wiring.
    glows.push({ at: [8, 6, top + 16], colour: 0xc8d4e4, radius: 30, power: 0.55, stretch: 8, turn: -0.9, jet: Jet.Vent });
    glows.push({ at: [26, -14, top + 18], colour: 0xffc36a, radius: 40, power: 1.3, weld: 0.4 });
    glows.push({ at: [HURT[0] - 20, HURT[1] - 8, top + 18], colour: 0xbfe0ff, radius: 30, power: 1.2, weld: 3.1 });
  }
  return { vertices: m.finish(), count: m.count, beacons, glows };
}
