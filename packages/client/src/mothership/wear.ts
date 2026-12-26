/**
 * What years of service have done to the mothership, and the crews putting it right: patched plates, holes laid open to
 * the frames with scaffolding round them, splints on the spine, and welders at work. The grime, scorch marks and odd
 * plates all over the hull are painted by the shader (`u_worn` in `shaders.ts`). Placed by hand: it is the same ship every time.
 */
import { Surface, type Flat, type MeshBuilder, type Point } from './builder';
import type { Glow } from './model';

const DARK = 0x0d1116;
const FRAME = 0x2b333e;
const STEEL = 0x8b95a5;
const BARE = 0xa3adb8;
const PRIMER = 0x7a4a38;
const PRIMER_GREEN = 0x5d664c;
const HAZARD = 0xc9a227;
const SUIT = 0xd8dde4;
const ARC = 0xbfe0ff;

/** Patches riveted over the hull: middle, height of the deck they lie on, length, width, turn (radians) and colour. */
const PATCHES: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [1780, -226, 74, 96, 62, 0.05, PRIMER], [1846, -262, 74, 58, 44, -0.08, BARE], [1960, 214, 74, 84, 70, 0.03, PRIMER_GREEN],
  [2542, 130, 56, 74, 58, -0.06, PRIMER], [2515, -330, 56, 60, 84, 0.1, BARE], [2700, 236, 42, 58, 46, 0.3, PRIMER],
  [1600, 280, 48, 52, 78, 0.04, PRIMER_GREEN], [1604, -262, 48, 46, 60, -0.05, BARE], [2262, 268, 56, 90, 48, 0.02, BARE],
  [2320, -286, 56, 70, 58, -0.04, PRIMER], [2296, 24, 212, 46, 38, 0.12, PRIMER_GREEN],
  [-2136, 150, 112, 44, 56, 0.05, PRIMER], [-2572, -150, 112, 40, 66, -0.04, BARE], [-2420, 215, 112, 74, 36, 0.03, PRIMER_GREEN],
  [-2660, 250, 34, 56, 90, 0.05, PRIMER], [-2664, -240, 34, 50, 70, -0.07, BARE], [-2700, 40, 74, 56, 64, 0.08, PRIMER], [-2704, -400, 74, 62, 50, -0.05, PRIMER_GREEN],
  [-1550, -180, 96, 34, 84, 0.04, PRIMER], [-1549, 96, 96, 32, 60, -0.03, BARE],
  [-800, -66, 62, 60, 34, 0.06, PRIMER], [480, 70, 62, 70, 30, -0.05, BARE], [1120, -72, 62, 54, 28, 0.04, PRIMER_GREEN],
];

/** Repair sites: middle, deck height, length and width of the opening. */
const SITES: readonly (readonly [number, number, number, number, number])[] = [
  [1960, -214, 74, 124, 104],
  [2712, -118, 42, 92, 120],
  [-2390, -318, 60, 150, 66],
];

export function addWear(m: MeshBuilder, glows: Glow[]): void {
  const turned = (x: number, y: number, long: number, wide: number, turn: number): Flat[] => {
    const c = Math.cos(turn), s = Math.sin(turn);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + (i * long * c - j * wide * s) / 2, y + (i * long * s + j * wide * c) / 2] as const);
  };
  const weld = (at: Point, delay: number): void => {
    glows.push({ at, colour: ARC, radius: 58, power: 1.5, weld: delay });
  };
  /** Someone in a suit, with a pack and a lamp. */
  const worker = (x: number, y: number, z: number): void => {
    m.box(x - 5, y - 4, x + 5, y + 4, z, z + 13, { colour: SUIT, chamfer: 2 });
    m.box(x - 8, y - 4, x - 4, y + 4, z + 3, z + 12, { colour: HAZARD });
    m.drum(x, y, 3.4, z + 13, z + 18, { colour: SUIT, chamfer: 1.5 }, 8);
  };

  for (const [x, y, z, long, wide, turn, colour] of PATCHES) {
    m.prism(turned(x, y, long, wide, turn), z - 2, z + 4, { colour, chamfer: 2 });
    // A strap across the middle, the way a hurried crew does it.
    if (long > 65) m.prism(turned(x, y, 7, wide + 10, turn), z, z + 7, { colour: STEEL });
  }

  SITES.forEach(([x, y, z, long, wide], n) => {
    const hx = long / 2, hy = wide / 2;
    // The opening: torn outline, darkness, and the ship's frames showing in it.
    const torn: Flat[] = [[-1, -0.55], [-0.62, -1], [0.3, -0.9], [0.86, -0.98], [1, -0.2], [0.93, 0.7], [0.45, 1], [-0.5, 0.92], [-0.96, 0.5]].map(([i, j]) => [x + i * hx, y + j * hy] as const);
    m.prism(torn, z - 2, z + 1.5, { colour: BARE });
    m.prism(torn.map(([a, b]) => [x + (a - x) * 0.9, y + (b - y) * 0.9] as const), z - 2, z + 2.5, { colour: DARK, rim: false });
    for (let i = -2; i <= 2; i++) m.bar([x + i * hx * 0.34, y - hy * 0.78, z + 3], [x + i * hx * 0.34, y + hy * 0.78, z + 3], 6, { colour: i % 2 ? FRAME : PRIMER });
    for (const j of [-0.4, 0.3]) m.bar([x - hx * 0.8, y + j * hy, z + 5], [x + hx * 0.8, y + j * hy, z + 5], 5, { colour: STEEL });
    // The first of the new plates is on.
    m.box(x - hx * 0.82, y - hy * 0.72, x - hx * 0.2, y - hy * 0.02, z + 5, z + 9, { colour: PRIMER, chamfer: 2 });
    // Scaffolding over it on four legs, with a taped walkway along one side.
    const top = z + 44;
    for (const s of [-1, 1]) {
      m.truss([x - hx - 16, y + s * (hy + 14), top], [x + hx + 16, y + s * (hy + 14), top], 12, 12, 3.5, { colour: HAZARD });
      for (const e of [-1, 1]) m.bar([x + e * (hx + 16), y + s * (hy + 14), z], [x + e * (hx + 16), y + s * (hy + 14), top], 5, { colour: STEEL });
    }
    const at = x + hx * 0.45;
    m.box(at - 9, y - hy - 18, at + 9, y + hy + 18, top, top + 4, { colour: HAZARD, surface: Surface.Hazard });
    worker(at, y - hy * 0.3, top + 4);
    worker(x - hx * 0.1, y + hy * 0.55, z + 5);
    weld([x - hx * 0.18, y + hy * 0.1, z + 12], n * 2.7);
    glows.push({ at: [x + hx, y + hy, top + 6], colour: 0xffd9a0, radius: 70, power: 0.3 });
    // New plates stacked ready beside it.
    for (let i = 0; i < 3; i++) m.prism(turned(x - hx - 40, y + i * 2, 34, 50, 0.1 - i * 0.09), z + i * 4, z + 4 + i * 4, { colour: i === 1 ? BARE : PRIMER, chamfer: 1 });
  });

  // Splints: a cracked chord of the spine is clamped between new beams until it can be replaced.
  for (const [a, b, y, delay] of [[-560, -410, -84, 1.4], [710, 860, 84, 4.6]] as const) {
    for (const o of [-15, 15]) m.bar([a, y + o, 56], [b, y + o, 56], 9, { colour: PRIMER });
    for (let i = 0; i <= 3; i++) {
      const x = a + 8 + ((b - a - 16) * i) / 3;
      m.box(x - 6, y - 25, x + 6, y + 25, 34, 68, { colour: i % 3 ? STEEL : HAZARD, chamfer: 2 });
    }
    worker((a + b) / 2, y + 15, 60);
    weld([b - 34, y, 72], delay);
  }

  // A band of new metal round one fuel tank and a sleeve on another, bolted along the top.
  for (const [y, z, r, x, wide, colour] of [[262, -40, 87, -1790, 66, PRIMER], [-90, 0, 85, -1930, 48, BARE]] as const) {
    m.lathe(y, z, [[x - wide / 2, r], [x - wide / 2, r + 4], [x + wide / 2, r + 4], [x + wide / 2, r]], { colour }, 18);
    m.box(x - wide / 2 - 4, y - 7, x + wide / 2 + 4, y + 7, z + r, z + r + 10, { colour: STEEL, chamfer: 2 });
  }
}
