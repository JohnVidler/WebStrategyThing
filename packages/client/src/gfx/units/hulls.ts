/** The hull: a chain of convex blocks whose plan differs for every chassis tier, as `art.ts` draws them. */
import { Surface, type MeshBuilder } from '../scene';
import { C, block, owner, wedge } from './kit';
import type { Body, Drive, Size } from './drives';
import { hole, stub, type Damage } from './damage';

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
export function halfWidthAt(b: Body, tier: number, fx: number, airframe = false): number {
  const plan = airframe ? AIRFRAME : PLANS[tier];
  const seg = plan.find(([, to]) => fx <= to) ?? plan[plan.length - 1];
  const t = Math.max(0, Math.min(1, (fx - seg[0]) / (seg[1] - seg[0])));
  return b.halfW * (seg[2] + (seg[3] - seg[2]) * t);
}

/** The drone chassis on a ground drive: a slim airframe. */
const AIRFRAME: Plan = [[-1, -0.5, 0.55, 0.8], [-0.5, 0.35, 0.8, 0.8], [0.35, 1.2, 0.8, 0.2]];

/** Seams, vents, bolted edges and hazard touches, to break up the colossus's big blocks. */
function greeble(m: MeshBuilder, b: Body, r: number, lost: number): void {
  const seam = { colour: C.dark, rim: false } as const;
  const stud = (x: number, y: number, z: number): void => block(m, x, y, z - 1, z + r * 0.035, r * 0.055, r * 0.055, seam);
  for (const s of [-1, 1]) {
    // The waist deck: hatches with vent slats, and a row of bolts along each edge.
    block(m, b.halfL * 0.06, s * b.halfW * 0.44, b.deck - 1, b.deck + r * 0.045, b.halfL * 0.5, b.halfW * 0.34, { colour: C.pale, chamfer: 2 });
    for (let i = -1; i <= 1; i++) block(m, b.halfL * (0.06 + i * 0.12), s * b.halfW * 0.44, b.deck + r * 0.04, b.deck + r * 0.06, r * 0.05, b.halfW * 0.26, seam);
    for (let i = -3; i <= 3; i++) stud(b.halfL * i * 0.14, s * b.halfW * 0.65, b.deck);
    // The waist's flank: armour panels with a hazard strip.
    for (const x of [-0.26, 0.26]) block(m, x * b.halfL, s * b.halfW * 0.71, b.floor + r * 0.06, b.deck - r * 0.1, b.halfL * 0.36, r * 0.08, { colour: C.white, chamfer: 2 });
    block(m, 0, s * b.halfW * 0.71, b.deck - r * 0.14, b.deck - r * 0.04, b.halfL * 0.9, r * 0.07, { colour: C.gold, surface: Surface.Hazard });
  }
  let tower = 0;
  for (const x of [-0.74, 0.74]) {
    for (const s of [-1, 1]) {
      if (tower++ === lost) continue;
      const cx = x * b.halfL, cy = s * b.halfW * 0.82, top = b.deck + r * 0.38;
      // On each tower: a split roof, a vent, corner bolts and a hazard lip on the outer face.
      block(m, cx, cy, top - 1, top + r * 0.02, b.halfL * 0.305, r * 0.035, seam);
      block(m, cx - Math.sign(x) * b.halfL * 0.06, cy + s * b.halfW * 0.09, top - 1, top + r * 0.05, b.halfL * 0.09, b.halfW * 0.13, { colour: C.dark, surface: Surface.Radiator, rim: false });
      for (const dx of [-0.18, 0.18]) for (const dy of [-0.21, 0.21]) stud(cx + dx * b.halfL, cy + dy * b.halfW, b.deck + r * 0.3);
      block(m, cx, cy + s * b.halfW * 0.25, b.deck + r * 0.08, b.deck + r * 0.18, b.halfL * 0.36, r * 0.05, { colour: C.gold, surface: Surface.Hazard, rim: false });
    }
  }
}

export function addHull(m: MeshBuilder, drive: Drive, b: Body, size: Size, airframe = false, d?: Damage): void {
  const level = d?.level ?? 0;
  const { r, tier } = size;
  const plan = airframe ? AIRFRAME : PLANS[tier];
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
      wedge(m, x0 * b.halfL, halfWidthAt(b, tier, x0, airframe) * 0.62, x1 * b.halfL, halfWidthAt(b, tier, x1, airframe) * 0.62, top - 1, top + r * 0.07, { colour: owner, chamfer: 2 });
    }
  }
  if (flying) return;
  // Headlamps and an engine grille astern.
  const bow = plan[plan.length - 1][1];
  // Damaged, one of them is smashed.
  const dead = level ? (d!.roll('lamp') < 0.5 ? -1 : 1) : 0;
  for (const s of [-1, 1]) block(m, bow * b.halfL - r * 0.04, s * halfWidthAt(b, tier, bow, airframe) * 0.62, b.floor + r * 0.08, b.floor + r * 0.22, r * 0.12, r * 0.16, s === dead ? { colour: C.tyre, rim: false } : { colour: C.amber, glow: 0.7, rim: false });
  block(m, -b.halfL * 0.93, 0, b.deck - 1, b.deck + r * 0.05, b.halfL * 0.16, b.halfW * 0.9, { colour: C.dark, surface: Surface.Radiator });
  if (airframe) {
    // Small swept wings over the running gear, so that it is still plainly the drone.
    for (const s of [-1, 1]) {
      m.prism([[b.halfL * 0.2, s * b.halfW * 0.4], [-b.halfL * 0.55, s * b.halfW * 2.3], [-b.halfL * 0.9, s * b.halfW * 2.3], [-b.halfL * 0.5, s * b.halfW * 0.4]], b.deck - 1, b.deck + r * 0.1, { colour: owner, chamfer: 1 });
    }
  }
  if (tier === 5) {
    const lost = level > 1 ? Math.floor(d!.roll('bastion') * 4) : -1;
    greeble(m, b, r, lost);
    // Owner-coloured decks fore and aft of the turret.
    for (const x of [-0.42, 0.56]) block(m, x * b.halfL, 0, b.deck - 1, b.deck + r * 0.07, b.halfL * 0.3, b.halfW * 0.95, { colour: owner, chamfer: r * 0.03 });
    // Bastions: tall armoured towers on the four corners.
    let tower = 0;
    for (const x of [-0.74, 0.74]) {
      for (const s of [-1, 1]) {
        if (tower++ === lost) {
          // One tower has had its roof blown off and is burnt out. It keeps its height, for what stands on it.
          block(m, x * b.halfL, s * b.halfW * 0.82, b.deck - 1, b.deck + r * 0.3, b.halfL * 0.42, b.halfW * 0.5, { colour: C.mid, chamfer: r * 0.03 });
          hole(m, x * b.halfL, s * b.halfW * 0.82, b.deck + r * 0.3, b.halfL * 0.17, b.halfW * 0.22, d!.roll('stump'));
          stub(m, x * b.halfL - b.halfL * 0.17, s * b.halfW * 0.98, b.deck + r * 0.28, r * 0.18, r * 0.1);
          continue;
        }
        block(m, x * b.halfL, s * b.halfW * 0.82, b.deck - 1, b.deck + r * 0.3, b.halfL * 0.42, b.halfW * 0.5, { colour: C.white, surface: Surface.Plates, chamfer: r * 0.07 });
        block(m, x * b.halfL, s * b.halfW * 0.82, b.deck + r * 0.3 - 1, b.deck + r * 0.38, b.halfL * 0.3, b.halfW * 0.38, { colour: owner, chamfer: r * 0.04 });
      }
    }
  }
}
