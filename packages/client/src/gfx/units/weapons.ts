/** Turrets: one look for each weapon, all facing +x from a mount at the origin. */
import { Surface, type GlowSpot, type MeshBuilder } from '../scene';
import { C, block, glow, owner, ownerDim, tube, wedge } from './kit';

/** The part ids that are weapons, and how big their mounting is against the chassis radius. */
export const WEAPON_SCALE: Readonly<Record<string, number>> = {
  'gun.light': 0.4, 'gun.cannon': 0.5, 'cannon.siege': 0.52, 'gun.rotary': 0.42, 'laser.beam': 0.42, 'tesla.coil': 0.4,
  'flak.cannon': 0.42, 'flame.projector': 0.42, 'rail.gun': 0.44, 'ion.gun': 0.42, 'mortar.lob': 0.44, 'howitzer.lob': 0.5,
};

/** Builds the turret for `id` with half-size `s`. */
export function addTurret(m: MeshBuilder, glows: GlowSpot[], id: string, s: number): void {
  m.drum(0, 0, s * 0.95, 0, s * 0.3, { colour: C.dark }, 10);
  const house = (l0: number, l1: number, w: number, h: number): void => {
    wedge(m, -s * l0, s * w, s * l1, s * w * 0.66, s * 0.28, s * h, { colour: C.steel, chamfer: s * 0.18 });
    wedge(m, -s * l0 * 0.82, s * w * 0.74, s * l1 * 0.55, s * w * 0.56, s * h - 1, s * (h + 0.16), { colour: owner, chamfer: s * 0.1 });
    block(m, -s * l0 * 0.45, -s * w * 0.3, s * (h + 0.14), s * (h + 0.3), s * 0.42, s * 0.42, { colour: C.dark, chamfer: s * 0.08 });
  };
  const barrel = (from: number, to: number, y: number, z: number, r: number, colour: number = C.pale): void => tube(m, s * from, s * to, s * y, s * z, s * r, { colour });
  switch (id) {
    case 'gun.light':
      house(0.95, 0.95, 0.8, 0.95);
      block(m, s * 1.1, 0, s * 0.36, s * 0.96, s * 0.6, s * 0.7, { colour: C.white, chamfer: 1.5 });
      barrel(1.1, 3.3, 0, 0.68, 0.24);
      block(m, s * 3.45, 0, s * 0.38, s * 0.98, s * 0.55, s * 0.66, { colour: C.dark, chamfer: s * 0.08 });
      break;
    case 'gun.cannon':
      house(1.15, 0.9, 0.98, 1.15);
      block(m, s * 1.05, 0, s * 0.36, s * 1.05, s * 0.55, s * 0.95, { colour: C.white, chamfer: s * 0.1 });
      barrel(1.1, 3.25, 0, 0.74, 0.34);
      barrel(1.9, 2.3, 0, 0.74, 0.43, C.mid);
      block(m, s * 3.4, 0, s * 0.3, s * 1.18, s * 0.65, s * 1.05, { colour: C.dark, chamfer: s * 0.1 });
      break;
    case 'cannon.siege':
      house(1.3, 1, 1.05, 1.3);
      for (const y of [-0.34, 0.34]) barrel(0.9, 3.4, y, 0.82, 0.23);
      for (const x of [2.1, 3.4]) block(m, s * x, 0, s * 0.5, s * 1.15, s * 0.4, s * 1.3, { colour: C.dark, chamfer: s * 0.08 });
      break;
    case 'gun.rotary':
      house(1.1, 0.9, 1, 1.2);
      for (const [y, z] of [[-0.3, 0.55], [0.3, 0.55], [-0.3, 1.05], [0.3, 1.05], [0, 0.8]]) barrel(0.9, 3.1, y, z, 0.15);
      for (const x of [1.7, 2.8]) block(m, s * x, 0, s * 0.3, s * 1.3, s * 0.25, s * 1.05, { colour: C.dark, chamfer: s * 0.2 });
      for (const y of [-1, 1]) m.drum(-s * 0.35, y * s * 1.1, s * 0.48, s * 0.25, s * 0.95, { colour: C.gold, chamfer: s * 0.1 }, 10);
      break;
    case 'laser.beam':
      house(0.9, 0.8, 0.82, 0.95);
      for (const y of [-0.42, 0.42]) block(m, s * 1.7, s * y, s * 0.45, s * 0.85, s * 2, s * 0.22, { colour: C.white, chamfer: 1.5 });
      barrel(0.8, 2.6, 0, 0.65, 0.14, C.red);
      block(m, s * 2.75, 0, s * 0.3, s * 1.02, s * 0.35, s * 1.15, { colour: C.dark, chamfer: s * 0.08 });
      block(m, s * 2.95, 0, s * 0.48, s * 0.84, s * 0.14, s * 0.5, { colour: C.red, glow: 1, rim: false });
      glow(glows, s * 3.05, 0, s * 0.68, C.red, s * 1.1, 1.1);
      break;
    case 'tesla.coil':
      for (const [i, z] of [0.3, 0.75, 1.2].entries()) {
        m.drum(0, 0, s * (0.72 - i * 0.14), s * z, s * (z + 0.25), { colour: i % 2 ? C.gold : C.steel, chamfer: s * 0.08 }, 10);
        m.drum(0, 0, s * 0.25, s * (z + 0.25), s * (z + 0.46), { colour: C.dark, rim: false }, 6);
      }
      m.drum(0, 0, s * 0.42, s * 1.6, s * 2.1, { colour: C.violet, glow: 0.8, chamfer: s * 0.2 }, 8);
      for (const a of [0, 2.09, 4.19]) m.bar([Math.cos(a) * s * 0.8, Math.sin(a) * s * 0.8, s * 0.3], [Math.cos(a) * s * 0.7, Math.sin(a) * s * 0.7, s * 1.7], s * 0.14, { colour: C.pale });
      glow(glows, 0, 0, s * 1.9, C.violet, s * 1.7, 1);
      break;
    case 'flak.cannon':
      house(0.8, 0.6, 0.85, 0.85);
      for (const y of [-0.42, 0.42]) {
        m.bar([s * 0.3, s * y, s * 0.75], [s * 2.1, s * y, s * 1.9], s * 0.25, { colour: C.pale });
        block(m, s * 2.15, s * y, s * 1.75, s * 2.15, s * 0.35, s * 0.35, { colour: C.dark, rim: false });
      }
      break;
    case 'flame.projector':
      house(0.8, 0.8, 0.75, 0.85);
      for (const y of [-0.62, 0.62]) barrel(-1.6, -0.15, y, 0.9, 0.42, C.ore);
      barrel(0.8, 2.1, 0, 0.6, 0.2, C.mid);
      block(m, s * 2.25, 0, s * 0.3, s * 0.9, s * 0.45, s * 0.7, { colour: C.dark, chamfer: s * 0.12 });
      glow(glows, s * 2.55, 0, s * 0.6, C.amber, s * 0.7, 1);
      break;
    case 'rail.gun':
      house(1.25, 0.8, 0.85, 0.95);
      for (const y of [-0.34, 0.34]) block(m, s * 2.1, s * y, s * 0.45, s * 0.9, s * 2.8, s * 0.2, { colour: C.pale, rim: false });
      for (const x of [1.3, 2.2, 3.1]) block(m, s * x, 0, s * 0.35, s * 0.55, s * 0.22, s * 1.05, { colour: C.lens, glow: 0.8, rim: false });
      glow(glows, s * 3.4, 0, s * 0.65, C.lens, s * 0.8, 0.8);
      break;
    case 'ion.gun':
      house(0.9, 0.7, 0.8, 0.9);
      barrel(0.7, 2.6, 0, 0.66, 0.16, C.steel);
      for (const x of [1.25, 1.9, 2.55]) block(m, s * x, 0, s * 0.25, s * 1.1, s * 0.22, s * 0.95, { colour: C.lens, glow: 0.5, chamfer: s * 0.12 });
      glow(glows, s * 2.7, 0, s * 0.68, C.lens, s * 1.1, 1);
      break;
    case 'mortar.lob':
    case 'howitzer.lob': {
      const long = id === 'howitzer.lob' ? 3 : 1.9;
      block(m, -s * 0.35, 0, s * 0.25, s * 0.85, s * 1.5, s * 1.5, { colour: owner, chamfer: s * 0.18 });
      for (const y of [-0.62, 0.62]) block(m, s * 0.15, s * y, s * 0.8, s * 1.35, s * 0.6, s * 0.22, { colour: C.steel, rim: false });
      m.bar([-s * 0.45, 0, s * 0.7], [s * long * 0.8, 0, s * (0.7 + long * 0.66)], s * 0.55, { colour: C.pale });
      block(m, s * long * 0.82, 0, s * (0.55 + long * 0.66), s * (1 + long * 0.66), s * 0.3, s * 0.66, { colour: C.dark, chamfer: s * 0.1 });
      break;
    }
    default:
      house(0.9, 0.9, 0.8, 0.95);
      barrel(0.8, 2.4, 0, 0.6, 0.18);
  }
  block(m, -s * 1.05, 0, s * 0.4, s * 0.72, s * 0.35, s * 0.9, { colour: ownerDim, surface: Surface.Ribs });
}

/** A missile launcher: a box of tubes, sized by the missile. */
export function addLauncher(m: MeshBuilder, s: number, rows: number): void {
  m.drum(0, 0, s * 0.9, 0, s * 0.3, { colour: C.dark }, 10);
  for (const y of [-1, 1]) block(m, 0, y * s * 0.95, s * 0.25, s * 1.1, s * 0.8, s * 0.3, { colour: C.steel, rim: false });
  wedge(m, -s * 1.2, s * 0.8, s * 1.3, s * 0.8, s * 0.7, s * 1.5, { colour: owner, chamfer: s * 0.12 });
  for (let i = 0; i < rows; i++) {
    const y = s * 0.8 * ((2 * i + 1) / rows - 1);
    block(m, s * 1.36, y, s * 0.85, s * 1.35, s * 0.16, (s * 1.1) / rows, { colour: C.tyre, rim: false });
    block(m, s * 0.1, y, s * 1.48, s * 1.58, s * 2, (s * 0.7) / rows, { colour: C.white, rim: false });
    block(m, s * 1.5, y, s * 0.95, s * 1.25, s * 0.14, (s * 0.6) / rows, { colour: C.red, rim: false });
  }
}
