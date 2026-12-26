/** Turrets: one look for each weapon, all facing +x from a mount at the origin. */
import { Surface, type GlowSpot, type MeshBuilder, type Point } from '../scene';
import { C, beam, block, glow, owner, ownerDim, tube, wedge } from './kit';
import { mount } from './damage';

/** The part ids that are weapons, and how big their mounting is against the chassis radius. */
export const WEAPON_SCALE: Readonly<Record<string, number>> = {
  'gun.light': 0.4, 'gun.cannon': 0.5, 'cannon.siege': 0.52, 'gun.rotary': 0.42, 'laser.beam': 0.42, 'tesla.coil': 0.52,
  'flak.cannon': 0.42, 'flame.projector': 0.42, 'rail.gun': 0.44, 'ion.gun': 0.42, 'mortar.lob': 0.52, 'howitzer.lob': 0.5,
};

export type MissileSize = 'small' | 'medium' | 'large' | 'huge';

/** Where each weapon's shots leave it, in units of the turret's half-size. */
const MUZZLES: Readonly<Record<string, readonly Point[]>> = {
  'gun.light': [[4.45, 0, 0.72]],
  'gun.cannon': [[3.75, 0, 0.76]],
  'cannon.siege': [[3.7, -0.4, 0.85], [3.7, 0.4, 0.85]],
  'gun.rotary': [[3.3, 0, 0.82]],
  'laser.beam': [[3.05, 0, 0.68]],
  'tesla.coil': [[0, 0, 1.9]],
  'flak.cannon': [[2.3, -0.62, 2.05], [2.3, -0.26, 2.05], [2.3, 0.26, 2.05], [2.3, 0.62, 2.05]],
  'flame.projector': [[2.7, 0, 0.62]],
  'rail.gun': [[4.3, 0, 0.68]],
  'ion.gun': [[3.25, 0, 0.72]],
  'mortar.lob': [[1.25, 0, 2.3]],
  'howitzer.lob': [[3.1, 0, 2.45]],
  'missile.small': [[1.2, -0.95, 1.15], [1.2, -0.45, 1.15], [1.2, 0.45, 1.15], [1.2, 0.95, 1.15]],
  'missile.medium': [[1.45, -0.55, 1.1], [1.45, 0, 1.1], [1.45, 0.55, 1.1]],
  'missile.large': [[2.15, -0.5, 1.2], [2.15, 0.5, 1.2]],
  'missile.huge': [[2.9, 0, 1.5]],
};

/** The muzzle points of `id` in turret space, model units, for the half-size `s` given to `addTurret` or `addLauncher`. */
export function muzzleOf(id: string, s: number): Point[] {
  return (MUZZLES[id] ?? [[2.4, 0, 0.6]]).map(([x, y, z]): Point => [x * s, y * s, z * s]);
}

/** A turret's low ring: all that is left of one whose gun is broken. The same faces as the whole turret starts with. */
export function turretRing(m: MeshBuilder, s: number, missile: boolean): void {
  m.drum(0, 0, s * (missile ? 0.9 : 0.95), 0, s * 0.3, { colour: C.dark }, 10);
  mount(m, 0, 0, s * 0.3, s * 1.3, s * 1.3);
}

/** Builds the turret for `id` with half-size `s`. */
export function addTurret(m: MeshBuilder, glows: GlowSpot[], id: string, s: number): void {
  m.drum(0, 0, s * 0.95, 0, s * 0.3, { colour: C.dark }, 10);
  const house = (l0: number, l1: number, w: number, h: number): void => {
    wedge(m, -s * l0, s * w, s * l1, s * w * 0.66, s * 0.28, s * h, { colour: C.steel, chamfer: s * 0.18 });
    wedge(m, -s * l0 * 0.82, s * w * 0.74, s * l1 * 0.55, s * w * 0.56, s * h - 1, s * (h + 0.16), { colour: owner, chamfer: s * 0.1 });
    block(m, -s * l0 * 0.45, -s * w * 0.3, s * (h + 0.14), s * (h + 0.3), s * 0.42, s * 0.42, { colour: C.dark, chamfer: s * 0.08 });
  };
  const barrel = (from: number, to: number, y: number, z: number, r: number, colour: number = C.pale): void => tube(m, s * from, s * to, s * y, s * z, s * r, { colour });
  /** A block across the gun at `x`, from height `z0` to `z1`. */
  const band = (x: number, length: number, width: number, z0: number, z1: number, colour: number, y = 0): void => block(m, s * x, s * y, s * z0, s * z1, s * length, s * width, { colour, chamfer: s * 0.08 });
  switch (id) {
    case 'gun.light':
      // The longest and brightest single barrel for its house: it has to show which way a small unit points.
      house(0.9, 0.85, 0.78, 0.95);
      band(1.05, 0.6, 0.72, 0.4, 1.02, C.white);
      barrel(1.1, 4.1, 0, 0.72, 0.31, C.bright);
      band(4.15, 0.6, 0.78, 0.38, 1.08, C.gold);
      break;
    case 'gun.cannon':
      house(1.15, 0.9, 0.98, 1.15);
      band(1.05, 0.6, 1.15, 0.34, 1.12, C.white);
      barrel(1.1, 3.25, 0, 0.76, 0.34);
      barrel(1.9, 2.4, 0, 0.76, 0.45, C.mid);
      band(3.4, 0.7, 1.1, 0.34, 1.18, C.dark);
      break;
    case 'cannon.siege':
      house(1.3, 1, 1.15, 1.3);
      for (const y of [-0.4, 0.4]) barrel(0.9, 3.5, y, 0.85, 0.27);
      for (const x of [2.1, 3.45]) band(x, 0.42, 1.55, 0.48, 1.22, C.dark);
      band(-1.35, 0.7, 1.5, 0.5, 1.2, C.mid);
      band(-1.35, 0.3, 1.52, 1.18, 1.34, C.gold);
      break;
    case 'gun.rotary':
      house(1.1, 0.9, 1, 1.2);
      for (const [y, z] of [[-0.34, 0.55], [0.34, 0.55], [-0.34, 1.1], [0.34, 1.1], [0, 0.82]]) barrel(0.9, 3.15, y, z, 0.16);
      for (const x of [1.7, 2.95]) band(x, 0.26, 1.15, 0.3, 1.35, C.dark);
      for (const y of [-1, 1]) m.drum(-s * 0.35, y * s * 1.15, s * 0.52, s * 0.25, s * 1.0, { colour: C.gold, chamfer: s * 0.1 }, 10);
      break;
    case 'laser.beam':
      // A forked emitter with a red lens, and cooling fins astern.
      house(0.9, 0.8, 0.82, 0.95);
      for (const y of [-0.55, 0.55]) band(1.8, 2.3, 0.24, 0.45, 0.9, C.white, y);
      barrel(0.8, 2.7, 0, 0.67, 0.13, C.red);
      band(2.85, 0.4, 0.7, 0.36, 1.0, C.dark);
      band(3.06, 0.14, 0.48, 0.48, 0.88, C.red);
      for (const x of [-0.95, -0.65, -0.35]) band(x, 0.14, 1.5, 0.9, 1.3, C.pale);
      glow(glows, s * 3.1, 0, s * 0.68, C.red, s * 1.1, 1.2);
      break;
    case 'tesla.coil':
      for (const [i, z] of [0.3, 0.75, 1.2].entries()) {
        m.drum(0, 0, s * (0.82 - i * 0.16), s * z, s * (z + 0.25), { colour: i % 2 ? C.gold : C.steel, chamfer: s * 0.08 }, 10);
        m.drum(0, 0, s * 0.25, s * (z + 0.25), s * (z + 0.46), { colour: C.dark, rim: false }, 6);
      }
      m.drum(0, 0, s * 0.48, s * 1.6, s * 2.15, { colour: C.violet, glow: 0.8, chamfer: s * 0.22 }, 8);
      for (const a of [0, 2.09, 4.19]) m.bar([Math.cos(a) * s * 0.85, Math.sin(a) * s * 0.85, s * 0.3], [Math.cos(a) * s * 0.75, Math.sin(a) * s * 0.75, s * 1.75], s * 0.16, { colour: C.pale });
      glow(glows, 0, 0, s * 1.9, C.violet, s * 1.7, 1);
      break;
    case 'flak.cannon':
      // Two pairs of barrels raised at the sky, well apart, with an ammunition drum between.
      house(0.9, 0.6, 0.95, 0.85);
      for (const y of [-0.9, -0.5, 0.5, 0.9]) {
        beam(m, [s * 0.1, s * y, s * 0.8], [s * 2.2, s * y, s * 2], s * 0.24, s * 0.24, { colour: C.bright });
        band(2.25, 0.36, 0.34, 1.82, 2.22, C.dark, y);
      }
      for (const y of [-0.7, 0.7]) band(0.2, 0.9, 0.62, 0.45, 1.15, C.mid, y);
      m.drum(-s * 0.2, 0, s * 0.5, s * 0.95, s * 1.45, { colour: C.gold, chamfer: s * 0.12 }, 10);
      break;
    case 'flame.projector':
      // Two fuel tanks astern and a flared nozzle with a pilot light.
      house(0.8, 0.8, 0.75, 0.85);
      for (const y of [-0.66, 0.66]) {
        barrel(-1.75, -0.15, y, 0.95, 0.48, C.ore);
        band(-0.95, 0.24, 0.98, 0.5, 1.46, C.dark, y);
      }
      barrel(0.8, 2.1, 0, 0.62, 0.22, C.mid);
      wedge(m, s * 2, s * 0.24, s * 2.65, s * 0.55, s * 0.36, s * 0.9, { colour: C.gold, surface: Surface.Hazard });
      glow(glows, s * 2.8, 0, s * 0.62, C.amber, s * 0.8, 1.1);
      break;
    case 'rail.gun':
      // Two long bare rails with coils across them.
      house(1.25, 0.8, 0.85, 0.95);
      for (const y of [-0.36, 0.36]) block(m, s * 2.55, s * y, s * 0.5, s * 0.86, s * 3.6, s * 0.2, { colour: C.bright, rim: false });
      for (const x of [1.35, 2.35, 3.35]) block(m, s * x, 0, s * 0.3, s * 0.56, s * 0.3, s * 1.2, { colour: C.lens, glow: 0.8, rim: false });
      for (const x of [1.35, 2.35, 3.35]) for (const y of [-0.62, 0.62]) block(m, s * x, s * y, s * 0.3, s * 0.95, s * 0.36, s * 0.22, { colour: C.dark, rim: false });
      glow(glows, s * 4.3, 0, s * 0.68, C.lens, s * 0.8, 0.8);
      break;
    case 'ion.gun':
      // Stacked discs on a stalk, ending in a glowing ball.
      house(0.9, 0.6, 0.8, 0.9);
      barrel(0.6, 2.8, 0, 0.72, 0.15, C.steel);
      for (const [x, r] of [[1.2, 0.72], [1.8, 0.58], [2.4, 0.44]]) tube(m, s * (x - 0.11), s * (x + 0.11), 0, s * 0.72, s * r, { colour: C.white });
      m.drum(s * 2.95, 0, s * 0.34, s * 0.45, s * 1.0, { colour: C.lens, glow: 0.9, chamfer: s * 0.2 }, 8);
      glow(glows, s * 3, 0, s * 0.8, C.lens, s * 1.3, 1.1);
      break;
    case 'mortar.lob':
      // A short, very fat tube pointing steeply up from a square baseplate, on a bipod: its open mouth shows from above.
      block(m, -s * 0.2, 0, s * 0.25, s * 0.6, s * 1.9, s * 1.9, { colour: owner, chamfer: s * 0.2 });
      for (const x of [-0.95, 0.55]) for (const y of [-0.75, 0.75]) band(x, 0.26, 0.26, 0.55, 0.74, C.gold, y);
      beam(m, [-s * 0.3, 0, s * 0.6], [s * 1.15, 0, s * 2], s * 0.9, s * 0.9, { colour: C.pale });
      m.drum(s * 1.2, 0, s * 0.72, s * 1.85, s * 2.3, { colour: C.gold, chamfer: s * 0.14 }, 8);
      m.drum(s * 1.2, 0, s * 0.45, s * 2.25, s * 2.34, { colour: C.tyre, rim: false }, 8);
      for (const y of [-1, 1]) m.bar([s * 0.55, s * y * 0.3, s * 1.4], [s * 1.35, s * y * 1.05, s * 0.4], s * 0.18, { colour: C.steel });
      break;
    case 'howitzer.lob':
      // A very long barrel raised from an open cradle, with recoil spades astern.
      block(m, -s * 0.3, 0, s * 0.25, s * 0.7, s * 1.9, s * 1.7, { colour: owner, chamfer: s * 0.2 });
      for (const y of [-0.66, 0.66]) {
        band(0.1, 1.2, 0.26, 0.65, 1.55, C.steel, y);
        beam(m, [-s * 0.9, s * y, s * 0.5], [-s * 2.4, s * y * 1.7, s * 0.14], s * 0.26, s * 0.24, { colour: C.dark });
      }
      beam(m, [-s * 0.8, 0, s * 0.8], [s * 1.3, 0, s * 1.65], s * 0.8, s * 0.72, { colour: C.white });
      beam(m, [s * 1.1, 0, s * 1.57], [s * 2.85, 0, s * 2.33], s * 0.5, s * 0.5, { colour: C.pale });
      beam(m, [s * 1.5, 0, s * 1.74], [s * 1.9, 0, s * 1.91], s * 0.62, s * 0.62, { colour: owner });
      beam(m, [s * 2.75, 0, s * 2.29], [s * 3.15, 0, s * 2.46], s * 0.74, s * 0.74, { colour: C.dark });
      break;
    default:
      house(0.9, 0.9, 0.8, 0.95);
      barrel(0.8, 2.4, 0, 0.6, 0.18);
  }
  block(m, -s * 1.05, 0, s * 0.4, s * 0.72, s * 0.35, s * 0.9, { colour: ownerDim, surface: Surface.Ribs });
}

/** A missile launcher, its shape by the missile's size: `rows` is the number of tubes of the plain box (small and medium). */
export function addLauncher(m: MeshBuilder, s: number, rows: number, size: MissileSize = 'medium'): void {
  m.drum(0, 0, s * 0.9, 0, s * 0.3, { colour: C.dark }, 10);
  const warhead = (x: number, y: number, z: number, r: number): void => m.lathe(y * s, z * s, [[x * s, r * s], [(x + r * 2.2) * s, 0]], { colour: C.red }, 8, true);
  if (size === 'small') {
    // Two little pods of tubes, one each side of a post.
    block(m, 0, 0, s * 0.25, s * 1.2, s * 0.7, s * 0.5, { colour: C.steel, chamfer: s * 0.1 });
    for (const side of [-1, 1]) {
      block(m, 0, side * s * 0.7, s * 0.8, s * 1.45, s * 2, s * 0.95, { colour: owner, chamfer: s * 0.1 });
      // The tubes show on top too, or from above this is only a box.
      for (const y of [0.45, 0.95]) block(m, 0, side * s * y, s * 1.43, s * 1.55, s * 1.8, s * 0.3, { colour: C.white, rim: false });
      for (const y of [0.45, 0.95]) block(m, s * 1.02, side * s * y, s * 0.95, s * 1.33, s * 0.12, s * 0.34, { colour: C.tyre, rim: false });
      for (const y of [0.45, 0.95]) block(m, s * 1.1, side * s * y, s * 1.03, s * 1.25, s * 0.12, s * 0.18, { colour: C.red, rim: false });
    }
    return;
  }
  if (size === 'large') {
    // Two fat tubes with their red warheads showing.
    block(m, -s * 0.2, 0, s * 0.25, s * 0.9, s * 1.6, s * 1.2, { colour: C.steel, chamfer: s * 0.15 });
    for (const side of [-1, 1]) {
      tube(m, -s * 1.5, s * 1.35, side * s * 0.6, s * 1.2, s * 0.5, { colour: C.white });
      for (const x of [-0.9, 0.7]) block(m, s * x, side * s * 0.6, s * 0.75, s * 1.76, s * 0.42, s * 1.12, { colour: owner, chamfer: s * 0.12 });
      warhead(1.35, side * 0.6, 1.2, 0.4);
    }
    return;
  }
  if (size === 'huge') {
    // One great missile lying on its rail.
    for (const side of [-1, 1]) block(m, -s * 0.1, side * s * 0.7, s * 0.25, s * 0.95, s * 2.8, s * 0.28, { colour: C.gold, surface: Surface.Hazard });
    block(m, -s * 0.2, 0, s * 0.25, s * 0.95, s * 2.4, s * 1.2, { colour: C.steel, chamfer: s * 0.15 });
    tube(m, -s * 2, s * 1.9, 0, s * 1.5, s * 0.62, { colour: C.bright }, 10);
    for (const x of [-1.1, 0.5]) tube(m, s * x, s * (x + 0.55), 0, s * 1.5, s * 0.66, { colour: owner }, 10);
    warhead(1.9, 0, 1.5, 0.6);
    for (const side of [-1, 1]) wedge(m, -s * 2.1, s * 0.1, -s * 1.2, s * 0.1, s * 1.4, s * 2.35, { colour: owner });
    block(m, -s * 1.75, 0, s * 1.38, s * 1.56, s * 0.7, s * 2.4, { colour: owner, chamfer: 1 });
    return;
  }
  for (const y of [-1, 1]) block(m, 0, y * s * 0.95, s * 0.25, s * 1.1, s * 0.8, s * 0.3, { colour: C.steel, rim: false });
  wedge(m, -s * 1.2, s * 0.8, s * 1.3, s * 0.8, s * 0.7, s * 1.5, { colour: owner, chamfer: s * 0.12 });
  for (let i = 0; i < rows; i++) {
    const y = s * 0.8 * ((2 * i + 1) / rows - 1);
    block(m, s * 1.36, y, s * 0.85, s * 1.35, s * 0.16, (s * 1.1) / rows, { colour: C.tyre, rim: false });
    block(m, s * 0.1, y, s * 1.48, s * 1.58, s * 2, (s * 0.7) / rows, { colour: C.white, rim: false });
    // The warheads stand out of the tubes.
    m.lathe(y, s * 1.1, [[s * 1.35, (s * 0.42) / rows], [s * 1.95, 0]], { colour: C.red }, 6, true);
  }
}
