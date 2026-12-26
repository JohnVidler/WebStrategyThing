/** The mothership's small delta-winged fighters: parked in its hangars, and flying past it in formation (`wing.ts`). */
import { MeshBuilder } from './builder';
import type { Beacon, Glow, ShipModel } from './model';

const TEAM = 0x3f7fc4;
const TEAM_PALE = 0x7fb2e8;
const WHITE = 0xaab4c2;
const DARK = 0x20262e;
const STEEL = 0x8b95a5;

/** Nose, tail and half the wingspan, in ship pixels: also the outline of the shadow it throws (`shaders.ts`). */
export const FIGHTER_NOSE = 52;
export const FIGHTER_TAIL = -40;
export const FIGHTER_HALF_SPAN = 34;

/** Adds a fighter with its middle at (x, y), nose towards the bow, its belly at height `z`. */
export function addFighter(m: MeshBuilder, x: number, y: number, z: number): void {
  // Wings, then the hull on top of them, and the canopy.
  m.prism([[x + 40, y], [x - 26, y - 32], [x - 34, y - 30], [x - 34, y + 30], [x - 26, y + 32]], z + 6, z + 14, { colour: TEAM, chamfer: 3 });
  m.prism([[x + 48, y - 4], [x + 48, y + 4], [x + 20, y + 11], [x - 36, y + 11], [x - 36, y - 11], [x + 20, y - 11]], z + 8, z + 28, { colour: WHITE, chamfer: 5 });
  m.box(x + 18, y - 5, x + 32, y + 5, z + 26, z + 30, { colour: 0x7fd4ff, glow: 0.35 });
  m.bar([x + 46, y, z + 17], [x + FIGHTER_NOSE, y, z + 17], 2, { colour: STEEL });
  for (const s of [-1, 1]) {
    // Small parts go without the dark rim, which would swallow them: tail fins, wing-tip rails, engine bells.
    m.bar([x - 14, y + s * 17, z + 16], [x - 35, y + s * 20, z + 30], 3, { colour: TEAM_PALE });
    m.bar([x - 34, y + s * 31, z + 12], [x - 6, y + s * 31, z + 12], 3, { colour: STEEL });
    m.lathe(y + s * 6, z + 18, [[x - 36, 5], [x + FIGHTER_TAIL, 4.5]], { colour: DARK }, 8);
  }
}

/** One fighter by itself, its middle at the origin, with its engines lit and lamps on its wing tips and tail. */
export function buildFighter(): ShipModel {
  const m = new MeshBuilder();
  addFighter(m, 0, 0, -16);
  const glows: Glow[] = [-6, 6].map((y) => ({ at: [FIGHTER_TAIL, y, 2], colour: 0x8fd8ff, radius: 6, power: 0.65, stretch: 7, engine: true }));
  const beacons: Beacon[] = [
    { at: [-30, -34, -3], colour: 0xff4a3a, delay: 0, radius: 22 },
    { at: [-30, 34, -3], colour: 0x4aff7a, delay: 0, radius: 22 },
    { at: [-36, 0, 14], colour: 0xe8f4ff, delay: 0.6, radius: 26 },
  ];
  return { vertices: m.finish(), count: m.count, beacons, glows };
}
