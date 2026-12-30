/**
 * The cargo pod that delivers an HQ: the mothership carries rows of them, and `buildDropPod` is the one that comes down at
 * the start of a match (`../dropPodView.ts`). Same proportions and colours in both places (`../dropPod.ts`).
 */
import { POD_COLOURS, POD_LENGTH, POD_WIDTH } from '../dropPod';
import { MeshBuilder, Surface, type BlockPaint } from './builder';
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
export function addPod(m: MeshBuilder, cx: number, cy: number, z: number, number?: number, detail = false): void {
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
  if (detail) addPodDetail(m, cx, cy, z);
  if (number === undefined) return;
  const text = String(number).padStart(2, '0');
  // On the roof between the after strap and the doors, and on each side between the straps.
  paintNumber(m, text, 34, (u, v) => [x0 + POD_LEN * 0.77 + u, cy - v, top + 0.8], [0, 0, 1]);
  for (const s of [-1, 1]) paintNumber(m, text, 48, (u, v) => [x0 + POD_LEN * 0.47 + s * u, cy + s * (POD_WID / 2 + 0.8), z + POD_TALL * 0.47 + v], [0, s, 0]);
}

/**
 * Small parts that only show from close to (the briefing's pod bay): they sit on the pod's faces and never change its outline,
 * so it is the same pod as from afar.
 */
function addPodDetail(m: MeshBuilder, cx: number, cy: number, z: number): void {
  const x0 = cx - POD_LEN / 2, x1 = cx + POD_LEN / 2, hy = POD_WID / 2, top = z + POD_TALL;
  for (const s of [-1, 1]) {
    const y = cy + s * hy;
    /** A flat thing on this long side: from `u0` to `u1` along the pod, `v0` to `v1` up from its floor, standing `out` proud. */
    const on = (u0: number, u1: number, v0: number, v1: number, out: number, paint: BlockPaint): void => m.box(x0 + u0, s > 0 ? y - 1 : y - out, x0 + u1, s > 0 ? y + out : y + 1, z + v0, z + v1, paint);
    // Kerb and header rails, with lashing eyes along the kerb.
    on(16, POD_LEN - 16, 2, 7, 1.6, { colour: POD_COLOURS.dark });
    on(16, POD_LEN - 16, POD_TALL - 12, POD_TALL - 8, 1.4, { colour: POD_COLOURS.dark });
    for (let u = 28; u < POD_LEN - 24; u += 22) on(u, u + 4, 7.5, 11, 2.2, { colour: STEEL });
    // A service hatch with its handle, a socket panel for the umbilical and a rung ladder up to the roof.
    on(22, 48, 24, 60, 1.6, { colour: 0x566c80, chamfer: 0.6 });
    on(42, 44.5, 38, 46, 3, { colour: STEEL });
    on(25, 38, 50, 56, 2.2, { colour: HAZARD, surface: Surface.Hazard });
    on(186, 206, 16, 34, 2, { colour: POD_COLOURS.dark, chamfer: 0.6 });
    for (const [u, colour] of [[189, 0x7fd4ff], [195, HAZARD], [201, 0xff6b5b]] as const) on(u, u + 3, 26, 29, 2.8, { colour, glow: 0.55, rim: false });
    for (const u of [189, 197]) on(u, u + 5, 18, 23, 3, { colour: STEEL });
    for (let v = 12; v < POD_TALL - 12; v += 7) on(212, 225, v, v + 1.6, 3, { colour: STEEL });
    for (const u of [210.6, 225]) on(u, u + 1.6, 10, POD_TALL - 8, 3, { colour: STEEL });
    // Conduit along the header, with its clips.
    m.bar([x0 + 52, y + s * 2, top - 17], [x0 + 208, y + s * 2, top - 17], 2, { colour: 0x8f7440 });
    for (let u = 60; u < 206; u += 24) on(u, u + 3, POD_TALL - 19, POD_TALL - 15, 3.4, { colour: STEEL });
    // Strap ratchets.
    for (const at of [0.3, 0.64]) for (const v of [16, 28]) on(POD_LEN * at - 4, POD_LEN * at + 4, v, v + 6, 5, { colour: STEEL, chamfer: 0.8 });
  }
  // Roof: fasteners along both edges and grab rails.
  for (let u = 24; u < POD_LEN - 20; u += 16) for (const s of [-1, 1]) m.box(x0 + u, cy + s * (hy - 9) - 1.2, x0 + u + 2.4, cy + s * (hy - 9) + 1.2, top, top + 1, { colour: STEEL });
  for (const s of [-1, 1]) m.bar([x0 + 96, cy + s * 54, top + 4], [x0 + 150, cy + s * 54, top + 4], 1.8, { colour: HAZARD });
  // A pressure hatch with its wheel, louvred vents, a cable duct with junction boxes, lashing points and stencilled notices.
  const rx = x0 + 74, ry = cy;
  m.drum(rx, ry, 15, top, top + 2.4, { colour: POD_COLOURS.dark, chamfer: 1 });
  m.drum(rx, ry, 11.5, top + 2.4, top + 4, { colour: 0x7f93a6, chamfer: 1.2 });
  for (let k = 0; k < 3; k++) m.bar([rx - Math.cos(k * 1.047) * 7, ry - Math.sin(k * 1.047) * 7, top + 5], [rx + Math.cos(k * 1.047) * 7, ry + Math.sin(k * 1.047) * 7, top + 5], 1.6, { colour: HAZARD });
  for (let k = 0; k < 8; k++) m.drum(rx + Math.cos(k * 0.785) * 13.3, ry + Math.sin(k * 0.785) * 13.3, 1, top + 2.4, top + 3.3, { colour: STEEL, rim: false }, 6);
  for (const s of [-1, 1]) {
    m.box(x0 + 96, cy + s * 47 - 9, x0 + 136, cy + s * 47 + 3, top, top + 2, { colour: 0x4d6376, chamfer: 0.6 });
    for (let u = 99; u < 134; u += 4) m.box(x0 + u, cy + s * 47 - 7, x0 + u + 2, cy + s * 47 + 1, top + 2, top + 3.4, { colour: 0x1c242d });
    m.box(x0 + 56, cy + s * 29 - 2, x0 + 226, cy + s * 29 + 2, top, top + 2.2, { colour: 0x8f7440, chamfer: 0.6 });
    for (const u of [92, 150, 196]) m.box(x0 + u - 5, cy + s * 29 - 4, x0 + u + 5, cy + s * 29 + 4, top, top + 4, { colour: POD_COLOURS.dark, chamfer: 0.8 });
    for (const u of [52, 112, 178, 218]) {
      m.box(x0 + u - 4, cy + s * 63 - 3, x0 + u + 4, cy + s * 63 + 3, top, top + 1.4, { colour: STEEL });
      m.bar([x0 + u - 2, cy + s * 63, top + 3.4], [x0 + u + 2, cy + s * 63, top + 3.4], 1.6, { colour: HAZARD });
    }
    m.box(x0 + 26, cy + s * 18 - 6, x0 + 38, cy + s * 18 + 6, top, top + 1.2, { colour: HAZARD, surface: Surface.Hazard });
  }
  // Ends: door leaves with hinges at the bow end, a guidance port at the other.
  for (const s of [-1, 1]) {
    m.box(x1 - 1, cy + (s > 0 ? 3 : -60), x1 + 2, cy + (s > 0 ? 60 : -3), z + 8, top - 10, { colour: 0x4d6376, chamfer: 0.8 });
    for (const v of [16, 42, 68]) m.box(x1, cy + s * 58 - 4, x1 + 4, cy + s * 58 + 4, z + v, z + v + 5, { colour: STEEL });
    m.bar([x1 + 3.4, cy + s * 10, z + 12], [x1 + 3.4, cy + s * 10, top - 14], 2, { colour: STEEL });
  }
  m.box(x0 - 3, cy - 20, x0 + 1, cy + 20, z + 34, z + 62, { colour: POD_COLOURS.dark, chamfer: 1 });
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
export function buildDropPod({ flames = false, damaged = false, number = undefined as number | undefined, closed = false, detail = false } = {}): ShipModel {
  const m = new MeshBuilder(closed, detail ? () => true : undefined);
  const beacons: Beacon[] = [];
  const glows: Glow[] = [];
  const z = -POD_TALL / 2, top = POD_TALL / 2;
  const hx = POD_LEN / 2, hy = POD_WID / 2;
  addPod(m, 0, 0, z, number, detail);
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
