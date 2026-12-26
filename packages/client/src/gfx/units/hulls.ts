/** The hull: a chain of convex blocks whose plan differs for every chassis tier, as `art.ts` draws them. */
import { Surface, type MeshBuilder } from '../scene';
import { C, block, owner, wedge } from './kit';
import type { Body, Drive, Size } from './drives';

/** [from, to, half-width at from, at to], as fractions of the body: -1 is the stern, 1 the bow. */
type Plan = readonly (readonly [number, number, number, number])[];

const PLANS: readonly Plan[] = [
  // Micro: rounded off into a bean.
  [[-1, -0.55, 0.62, 1], [-0.55, 0.45, 1, 1], [0.45, 1, 1, 0.55]],
  // Light: tapered, narrow nose.
  [[-1, -0.1, 0.86, 1], [-0.1, 0.5, 1, 0.88], [0.5, 1.02, 0.88, 0.48]],
  // Medium: the plain body.
  [[-1, -0.82, 0.82, 1], [-0.82, 0.6, 1, 1], [0.6, 1, 1, 0.7]],
  // Heavy: a wide belt amidships with narrower ends.
  [[-1, -0.48, 0.78, 0.82], [-0.48, 0.55, 1.14, 1.14], [0.55, 1.02, 0.84, 0.68]],
  // Super-heavy: a long prow, flared sponsons, a narrow stern.
  [[-1, -0.55, 0.62, 0.66], [-0.55, 0.05, 0.9, 0.9], [0.05, 0.62, 1.12, 1.18], [0.62, 1.28, 0.78, 0.2]],
  // Colossus: corner bastions round a narrow waist.
  [[-1, -0.5, 1.08, 1.08], [-0.5, 0.5, 0.7, 0.7], [0.5, 1, 1.08, 1.08]],
];

/** The hull's half-width at `fx` (-1..1), model units. */
export function halfWidthAt(b: Body, tier: number, fx: number): number {
  const plan = PLANS[tier];
  const seg = plan.find(([, to]) => fx <= to) ?? plan[plan.length - 1];
  const t = Math.max(0, Math.min(1, (fx - seg[0]) / (seg[1] - seg[0])));
  return b.halfW * (seg[2] + (seg[3] - seg[2]) * t);
}

export function addHull(m: MeshBuilder, drive: Drive, b: Body, size: Size): void {
  const { r, tier } = size;
  const plan = PLANS[tier];
  const flying = drive === 'rotor';
  for (const [i, [from, to, w0, w1]] of plan.entries()) {
    const nose = i === plan.length - 1;
    // Legs pinch the middle in, so that head, thorax and belly show and the legs have room.
    const pinch = drive === 'legs' && !nose && i === 1 ? 0.86 : 1;
    const top = nose && tier !== 5 ? b.deck - (b.deck - b.floor) * 0.3 : b.deck;
    wedge(m, from * b.halfL, w0 * b.halfW * pinch, to * b.halfL, w1 * b.halfW * pinch, b.floor, top, { colour: C.steel, surface: Surface.Plates, chamfer: r * 0.09 });
    if (nose && tier !== 5) {
      // The glacis: an owner-coloured plate on the dropped nose.
      const x0 = from + (to - from) * 0.12, x1 = from + (to - from) * 0.72;
      wedge(m, x0 * b.halfL, halfWidthAt(b, tier, x0) * 0.62, x1 * b.halfL, halfWidthAt(b, tier, x1) * 0.62, top - 1, top + r * 0.07, { colour: owner, chamfer: 2 });
    }
  }
  if (flying) return;
  // Headlamps and an engine grille astern.
  const bow = plan[plan.length - 1][1];
  for (const s of [-1, 1]) block(m, bow * b.halfL - r * 0.04, s * halfWidthAt(b, tier, bow) * 0.62, b.floor + r * 0.08, b.floor + r * 0.22, r * 0.12, r * 0.16, { colour: C.amber, glow: 0.7, rim: false });
  block(m, -b.halfL * 0.93, 0, b.deck - 1, b.deck + r * 0.05, b.halfL * 0.16, b.halfW * 0.9, { colour: C.dark, surface: Surface.Radiator });
  if (tier === 5) {
    // Owner-coloured decks fore and aft of the turret.
    for (const x of [-0.42, 0.56]) block(m, x * b.halfL, 0, b.deck - 1, b.deck + r * 0.07, b.halfL * 0.3, b.halfW * 0.95, { colour: owner, chamfer: r * 0.03 });
    // Bastions: tall armoured towers on the four corners.
    for (const x of [-0.74, 0.74]) {
      for (const s of [-1, 1]) {
        block(m, x * b.halfL, s * b.halfW * 0.82, b.deck - 1, b.deck + r * 0.3, b.halfL * 0.42, b.halfW * 0.5, { colour: C.white, surface: Surface.Plates, chamfer: r * 0.07 });
        block(m, x * b.halfL, s * b.halfW * 0.82, b.deck + r * 0.3 - 1, b.deck + r * 0.38, b.halfL * 0.3, b.halfW * 0.38, { colour: owner, chamfer: r * 0.04 });
      }
    }
  }
}
