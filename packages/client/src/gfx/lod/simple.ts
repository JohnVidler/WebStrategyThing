/**
 * The middle level of detail (about 14 to 36 px per tile): the same silhouette, owner colour and gun direction as the full
 * model, in a few blocks. Only the top of a block is rimmed (3 triangles a side), which keeps a unit under 200 triangles
 * and a 3x3 building under 400. A pure function of the parts.
 */
import { lookOf, type Look } from '../../art';
import { mesh, Surface, type Flat, type GlowSpot, type Mesh, type MeshBuilder, type Point } from '../scene';
import { C, owner, type PieceKind } from '../units/kit';
import type { Body, Drive, Size } from '../units/drives';
import type { UnitModel, UnitPiece } from '../units/index';
import { driveOf, frameOf } from './drive';

/** Solar panels: the same near-black violet as the full models'. */
const PANEL = C.solar;
const PANEL_EDGE = C.solarLine;

type Piece = (kind: PieceKind, pivot: Point, build: (m: MeshBuilder) => void, glows?: GlowSpot[]) => void;
interface Ctx {
  readonly m: MeshBuilder;
  readonly glows: GlowSpot[];
  readonly piece: Piece;
}

/** An upright block on a convex outline: rimmed top, plain walls. */
function slab(m: MeshBuilder, outline: readonly Flat[], z0: number, z1: number, colour: number, surface?: typeof Surface.Ribs | typeof Surface.Hazard | typeof Surface.Plates): void {
  const n = outline.length;
  let cx = 0, cy = 0;
  for (const [x, y] of outline) {
    cx += x / n;
    cy += y / n;
  }
  m.face(outline.map(([x, y]): Point => [x, y, z1]), [0, 0, 1], { colour, surface });
  for (let i = 0; i < n; i++) {
    const a = outline[i], b = outline[(i + 1) % n];
    m.face([[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]], [(a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy, 0], { colour, rim: false });
  }
}

const rect = (x: number, y: number, l: number, w: number): Flat[] => [[x - l / 2, y - w / 2], [x + l / 2, y - w / 2], [x + l / 2, y + w / 2], [x - l / 2, y + w / 2]];
const ring = (x: number, y: number, r: number, sides: number): Flat[] => Array.from({ length: sides }, (_, i): Flat => {
  const a = ((i + 0.5) / sides) * Math.PI * 2;
  return [x + Math.cos(a) * r, y + Math.sin(a) * r];
});
/** Middle, length, width, then the heights it runs between. */
const box = (m: MeshBuilder, x: number, y: number, l: number, w: number, z0: number, z1: number, colour: number, surface?: typeof Surface.Ribs | typeof Surface.Hazard | typeof Surface.Plates): void => slab(m, rect(x, y, l, w), z0, z1, colour, surface);
/** A flat painted panel: 4 triangles. */
function plate(m: MeshBuilder, x: number, y: number, l: number, w: number, z: number, colour: number, surface?: typeof Surface.Ribs | typeof Surface.Hazard): void {
  m.face(rect(x, y, l, w).map(([px, py]): Point => [px, py, z]), [0, 0, 1], { colour, surface });
}
const bar = (m: MeshBuilder, a: Point, b: Point, width: number, colour: number): void => m.bar(a, b, width, { colour });

// --- Running gear -------------------------------------------------------------------------------

function drives(ctx: Ctx, drive: Drive, b: Body, { r, tier, long }: Size, look: Look): void {
  const { m } = ctx;
  if (drive === 'wheels' || drive === 'turbo') {
    const n = (tier >= 4 ? 4 : tier === 3 ? 3 : 2) + (long ? 1 : 0);
    const spacing = (1.36 / (n - 1)) * b.halfL;
    for (let i = 0; i < n; i++) {
      const x = (-0.68 + (1.36 * i) / (n - 1)) * b.halfL;
      const wr = Math.min(r * (drive === 'turbo' && i === 0 ? 0.46 : 0.36), spacing * 0.47);
      for (const s of [-1, 1]) {
        box(m, x, s * r * 0.92, wr * 2, r * 0.32, 0, wr * 1.9, C.tyre);
        plate(m, x, s * r * 0.76, wr * 1.6, r * 0.3, wr * 2 + r * 0.06, owner);
      }
    }
    if (drive === 'turbo') for (const s of [-1, 1]) box(m, -b.halfL - r * 0.08, s * r * 0.32, r * 0.5, r * 0.2, b.deck - r * 0.1, b.deck + r * 0.15, C.pale);
  } else if (drive === 'tracks' || drive === 'bigTracks') {
    const big = drive === 'bigTracks';
    const h = r * (big ? 0.72 : 0.56), l = b.halfL * 1.04;
    for (const s of [-1, 1]) {
      box(m, 0, s * r * (big ? 0.86 : 0.84), l * 2, r * (big ? 0.42 : 0.34), 0, h, C.tyre);
      box(m, -l * 0.06, s * r * 0.8, l * (big ? 1.5 : 1.08), r * 0.34, h, h + r * 0.14, owner);
    }
    if (big) box(m, l * 1.1, 0, r * 0.14, r * 2.1, r * 0.08, r * 0.55, C.gold, Surface.Hazard);
  } else if (drive === 'hover') {
    const l = b.halfL * 1.08, w = r * 1.05, k = r * 0.45;
    slab(m, [[-l + k, -w], [l - k, -w], [l, -w + k], [l, w - k], [l - k, w], [-l + k, w], [-l, w - k], [-l, -w + k]], r * 0.06, r * 0.45, C.dark);
    for (const s of [-1, 1]) {
      const x = -l * 0.74, y = s * r * 0.55, z = b.deck + r * 0.28;
      slab(m, ring(x, y, r * 0.45, 8), r * 0.45, z, owner);
      m.face(ring(x, y, r * 0.24, 6).map(([px, py]): Point => [px, py, z + 0.5]), [0, 0, 1], { colour: C.tyre });
      ctx.glows.push({ at: [-l, y, r * 0.2], colour: C.lens, radius: r * 0.45, power: 0.9 });
    }
  } else if (drive === 'amphibious') {
    const l = b.halfL * 1.05, h = r * 0.6;
    for (const s of [-1, 1]) {
      slab(m, [[-l, s * r * 0.62], [l * 0.8, s * r * 0.62], [l * 1.1, s * r * 0.82], [l * 0.8, s * r * 1.02], [-l, s * r * 1.02]], r * 0.2, h, owner);
      plate(m, -l * 0.1, s * r * 0.82, l * 1.4, r * 0.14, h + 1, C.gold, Surface.Hazard);
    }
  } else if (drive === 'legs') {
    const strength = look.legs === 'none' ? 'light' : look.legs;
    const t = r * (strength === 'light' ? 0.16 : strength === 'heavy' ? 0.24 : 0.26);
    for (const s of [-1, 1]) {
      for (const fx of [-0.64, 0.64]) {
        const reach = Math.sign(fx);
        const hip: Point = [fx * b.halfL, s * b.halfW * 0.9, (b.floor + b.deck) / 2];
        const knee: Point = [fx * b.halfL + reach * r * 0.34, s * r * 1.16, b.deck + r * 0.12];
        const foot: Point = [fx * b.halfL + reach * r * 0.5, s * r * 1.36, t * 0.8];
        bar(m, hip, knee, t * 1.5, strength === 'light' ? C.steel : owner);
        bar(m, knee, foot, t * 1.1, C.white);
        // A colossus's triangles go on its bulk: flat feet.
        if (strength === 'colossus') plate(m, foot[0], foot[1], t * 3, t * 2.4, t, C.dark);
        else box(m, foot[0], foot[1], t * 3, t * 2.4, 0, t * 1.1, C.dark);
      }
    }
  } else if (drive === 'none') {
    for (const x of [-1, 1]) plate(m, x * b.halfL * 0.65, 0, r * 0.3, b.halfW * 1.9, b.floor * 0.6, C.dark);
  }
}

function rotors(ctx: Ctx, b: Body, { r, tier }: Size): void {
  const { m } = ctx;
  const reach = r * 0.98, z = b.deck - r * 0.08;
  for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const x = sx * reach, y = sy * reach;
    bar(m, [sx * b.halfL * 0.4, sy * b.halfW * 0.5, z], [x, y, z], r * 0.2, C.steel);
    slab(m, ring(x, y, r * 0.22, 4), z - r * 0.14, z + r * 0.14, owner);
    ctx.glows.push({ at: [x + sx * r * 0.16, y, z], colour: sx > 0 ? C.green : C.red, radius: r * 0.18, power: 0.8 });
    // Turning, the disc; stopped, the blades.
    ctx.piece('blur', [x, y, z + r * 0.2], (p) => {
      p.face(ring(0, 0, r * 0.58, 8).map(([px, py]): Point => [px, py, 0]), [0, 0, 1], { colour: C.pale, rim: false });
    });
    ctx.piece('rotor', [x, y, z + r * 0.18], (p) => {
      const blades = tier > 1 ? 3 : 2;
      for (let k = 0; k < blades; k++) {
        const a = (k / blades) * Math.PI * 2, c = Math.cos(a) * r * 0.56, s = Math.sin(a) * r * 0.56;
        const nx = -Math.sin(a) * r * 0.06, ny = Math.cos(a) * r * 0.06;
        p.face([[nx, ny, 0], [c + nx, s + ny, 0], [c - nx, s - ny, 0], [-nx, -ny, 0]], [0, 0, 1], { colour: C.pale, rim: false });
      }
    });
  }
}

/** A carrier's drone: a small jet with owner-coloured delta wings. */
function jet(ctx: Ctx, b: Body, { r }: Size): void {
  const { m } = ctx;
  const z = b.floor;
  slab(m, [[-r * 1.1, -r * 0.26], [r * 0.5, -r * 0.26], [r * 1.35, 0], [r * 0.5, r * 0.26], [-r * 1.1, r * 0.26]], z, z + r * 0.4, C.white);
  for (const s of [-1, 1]) {
    slab(m, [[r * 0.45, s * r * 0.2], [-r * 0.85, s * r * 1.3], [-r * 1.15, s * r * 1.3], [-r * 0.9, s * r * 0.2]], z + r * 0.08, z + r * 0.2, owner);
  }
  box(m, -r * 0.9, 0, r * 0.45, r * 0.08, z + r * 0.4, z + r * 0.75, C.gold);
  ctx.glows.push({ at: [-r * 1.2, 0, z + r * 0.2], colour: C.lens, radius: r * 0.5, power: 1 });
}

// --- Hull ---------------------------------------------------------------------------------------

/** Plan outlines per chassis tier as [fraction of half-length, fraction of half-width], one side, stern to bow. */
const PLANS: readonly (readonly (readonly Flat[])[])[] = [
  [[[-1, 0.62], [-0.55, 1], [0.45, 1], [1, 0.55]]],
  [[[-1, 0.86], [-0.1, 1], [0.5, 0.9], [1.02, 0.48]]],
  [[[-1, 0.84], [-0.8, 1], [0.6, 1], [1, 0.7]]],
  [[[-1, 0.78], [-0.48, 1.14], [0.55, 1.14], [1.02, 0.68]]],
  [[[-1, 0.62], [-0.55, 0.78], [0.05, 0.9]], [[0.05, 1.1], [0.62, 1.18], [1.28, 0.2]]],
  [[[-1, 1.08], [-0.5, 1.08]], [[-0.5, 0.7], [0.5, 0.7]], [[0.5, 1.08], [1, 1.08]]],
];

function hull(ctx: Ctx, b: Body, { r, tier }: Size): void {
  const { m } = ctx;
  for (const part of PLANS[tier]) {
    const outline: Flat[] = part.map(([x, w]) => [x * b.halfL, -w * b.halfW]);
    for (let i = part.length - 1; i >= 0; i--) outline.push([part[i][0] * b.halfL, part[i][1] * b.halfW]);
    slab(m, outline, b.floor, b.deck, C.steel);
  }
  const z = b.deck + r * 0.05;
  if (tier === 5) {
    for (const x of [-0.74, 0.74]) for (const s of [-1, 1]) box(m, x * b.halfL, s * b.halfW * 0.82, b.halfL * 0.4, b.halfW * 0.48, b.deck, b.deck + r * 0.34, owner);
    plate(m, 0.4 * b.halfL, 0, b.halfL * 0.3, b.halfW, z, owner);
    return;
  }
  // Owner panels on the nose and the stern: what says friend or foe from above.
  plate(m, 0.62 * b.halfL, 0, b.halfL * 0.46, b.halfW * (tier >= 4 ? 0.9 : 1.1), z, owner);
  plate(m, -0.62 * b.halfL, 0, b.halfL * 0.5, b.halfW * (tier === 4 ? 1.1 : 1.5), z, owner);
}

// --- Weapons ------------------------------------------------------------------------------------

/** The gun, built around its pivot: length and thickness tell the classes apart. `s` is its unit of size. */
function gun(m: MeshBuilder, glows: GlowSpot[], look: Look, parts: readonly string[], s: number): void {
  const house = (l: number, w: number, h: number): void => {
    slab(m, [[-l * 0.5, -w * 0.5], [l * 0.25, -w * 0.5], [l * 0.5, -w * 0.28], [l * 0.5, w * 0.28], [l * 0.25, w * 0.5], [-l * 0.5, w * 0.5]], 0, h, owner);
  };
  const barrel = (from: number, to: number, y: number, z: number, w: number, colour: number, rise = 0): void => bar(m, [from, y, z], [to, y, z + rise], w, colour);
  const heavy = parts.includes('cannon.siege') || look.weaponMass >= 40;
  switch (look.weapon) {
    case 'cannon':
      house(s * 2.1, s * 1.8, s * 0.8);
      barrel(s * 0.6, s * (heavy ? 4 : 3.4), 0, s * 0.55, s * (heavy ? 0.8 : 0.62), C.pale);
      box(m, s * (heavy ? 4 : 3.4), 0, s * 0.5, s * 1, s * 0.2, s * 0.95, C.dark);
      break;
    case 'laser':
      house(s * 1.7, s * 1.3, s * 0.7);
      barrel(s * 0.5, s * 3.3, 0, s * 0.55, s * 0.34, C.pale);
      box(m, s * 3.4, 0, s * 0.5, s * 0.55, s * 0.3, s * 0.85, C.lens);
      glows.push({ at: [s * 3.6, 0, s * 0.6], colour: C.lens, radius: s, power: 1.2 });
      break;
    case 'tesla':
      slab(m, ring(0, 0, s * 1.15, 8), 0, s * 0.55, owner);
      slab(m, ring(0, 0, s * 0.55, 6), s * 0.55, s * 1.9, C.pale);
      slab(m, ring(0, 0, s * 0.8, 6), s * 1.9, s * 2.4, C.violet);
      glows.push({ at: [0, 0, s * 2.4], colour: C.violet, radius: s * 2, power: 1.2 });
      break;
    case 'missile': {
      const huge = parts.some((p) => p === 'missile.huge');
      const k = huge ? 1.45 : parts.includes('missile.small') ? 0.85 : 1.1;
      box(m, 0, 0, s * 2.6 * k, s * 2 * k, 0, s * 0.9 * k, owner);
      for (const y of [-0.5, 0.5]) {
        barrel(-s * 1.2 * k, s * 1.5 * k, y * s * k, s * 1.1 * k, s * 0.66 * k, C.white);
        box(m, s * 1.7 * k, y * s * k, s * 0.45 * k, s * 0.66 * k, s * 0.8 * k, s * 1.4 * k, C.red);
      }
      break;
    }
    case 'flak':
      house(s * 1.7, s * 1.8, s * 0.8);
      for (const y of [-0.62, 0.62]) barrel(s * 0.4, s * 2.6, y * s, s * 0.6, s * 0.3, C.pale, s * 1.3);
      break;
    case 'flame':
      house(s * 1.8, s * 1.5, s * 0.75);
      barrel(s * 0.6, s * 2.1, 0, s * 0.5, s * 0.72, C.dark);
      box(m, s * 2.3, 0, s * 0.45, s * 1, s * 0.1, s * 0.9, C.amber);
      for (const y of [-0.45, 0.45]) slab(m, ring(-s * 1.1, y * s, s * 0.45, 6), 0, s * 1.3, C.gold);
      glows.push({ at: [s * 2.6, 0, s * 0.5], colour: C.amber, radius: s * 0.9, power: 1 });
      break;
    case 'rail':
      house(s * 2, s * 1.6, s * 0.7);
      for (const y of [-0.45, 0.45]) barrel(s * 0.2, s * 4.6, y * s, s * 0.6, s * 0.28, C.pale);
      box(m, s * 2.6, 0, s * 0.4, s * 1.4, s * 0.3, s * 0.95, C.lens);
      glows.push({ at: [s * 4.4, 0, s * 0.6], colour: C.lens, radius: s * 0.8 });
      break;
    case 'ion':
      house(s * 1.7, s * 1.4, s * 0.7);
      barrel(s * 0.4, s * 2.8, 0, s * 0.55, s * 0.4, C.dark);
      for (const x of [1.4, 2.1, 2.8]) box(m, s * x, 0, s * 0.3, s * (2 - x * 0.35), s * 0.15, s * 0.95, C.violet);
      glows.push({ at: [s * 3, 0, s * 0.6], colour: C.violet, radius: s * 1.1 });
      break;
    case 'lob':
      slab(m, ring(0, 0, s * 1.2, 8), 0, s * 0.6, owner);
      barrel(-s * 0.3, s * 1.5, 0, s * 0.8, s * 1.05, C.pale, s * 1.6);
      break;
    default:
      house(s * 1.7, s * 1.45, s * 0.75);
      if (parts.includes('gun.rotary')) {
        for (const y of [-0.34, 0.34]) barrel(s * 0.5, s * 2.9, y * s, s * 0.55, s * 0.32, C.pale);
        box(m, s * 2.6, 0, s * 0.3, s * 1.2, s * 0.35, s * 0.8, C.dark);
      } else barrel(s * 0.5, s * 3.1, 0, s * 0.65, s * 0.5, C.pale);
  }
}

const GUN_SCALE: Record<Look['weapon'], number> = { none: 0, gun: 0.46, cannon: 0.44, laser: 0.4, tesla: 0.36, missile: 0.34, flak: 0.4, flame: 0.4, rail: 0.44, ion: 0.42, lob: 0.44 };

// --- Vehicle jobs -------------------------------------------------------------------------------

/** One marker for what the design is for, besides its gun. */
function job(ctx: Ctx, b: Body, { r }: Size, look: Look, parts: readonly string[]): void {
  const { m } = ctx;
  const armed = look.weapon !== 'none';
  const d = b.deck, w = b.halfW;
  const stern = -0.5 * b.halfL;
  if (look.builders > 0 || look.repairers > 0) {
    const repair = look.builders === 0;
    ctx.piece('arm', [armed ? stern : 0.05 * b.halfL, 0, d], (p) => {
      slab(p, ring(0, 0, r * 0.3, 6), 0, r * 0.25, C.dark);
      bar(p, [0, 0, r * 0.2], [r * 0.55, 0, r * 0.9], r * 0.24, repair ? C.white : C.gold);
      bar(p, [r * 0.55, 0, r * 0.9], [r * 1.35, 0, r * 0.55], r * 0.2, repair ? C.white : C.gold);
      if (repair) {
        plate(p, r * 1.4, 0, r * 0.6, r * 0.2, r * 0.7, C.green);
        plate(p, r * 1.4, 0, r * 0.2, r * 0.6, r * 0.71, C.green);
      } else for (const s of [-1, 1]) box(p, r * 1.45, s * r * 0.17, r * 0.4, r * 0.12, r * 0.4, r * 0.62, C.gold);
    });
  }
  if (look.hangars > 0) {
    box(m, stern * 0.6, 0, b.halfL * 0.9, w * 1.5, d, d + r * 0.25, C.dark);
    for (const x of [-0.6, 0, 0.6]) plate(m, stern * 0.6 + x * r * 0.6, 0, r * 0.2, w * 0.9, d + r * 0.26, C.gold);
  } else if (look.shields > 0) {
    ctx.piece('dish', [armed ? stern : 0, 0, d], (p) => {
      slab(p, ring(0, 0, r * 0.5, 8), 0, r * 0.3, C.mid);
      slab(p, ring(0, 0, r * 0.32, 6), r * 0.3, r * 0.55, C.lens);
    });
    ctx.glows.push({ at: [armed ? stern : 0, 0, d + r * 0.6], colour: C.lens, radius: r * 0.9, power: 0.9 });
  } else if (look.radar) {
    ctx.piece('dish', [stern, 0, d + r * 0.3], (p) => {
      box(p, 0, 0, r * 0.22, r * 1.3, 0, r * 0.3, C.pale);
      plate(p, r * 0.2, 0, r * 0.16, r, r * 0.31, C.lens);
    });
    box(m, stern, 0, r * 0.2, r * 0.2, d, d + r * 0.3, C.mid);
  } else if (!armed && look.cargo > 0) {
    const x = stern * 0.55, l = b.halfL * 1.05;
    box(m, x, 0, l, w * 1.7, d, d + r * 0.3, C.white, Surface.Ribs);
    plate(m, x, 0, l * 0.75, w * 1.25, d + r * 0.31, C.dark);
    box(m, x + l * 0.14, -w * 0.2, l * 0.34, w * 0.7, d + r * 0.3, d + r * 0.48, C.ore);
    box(m, x - l * 0.18, w * 0.22, l * 0.32, w * 0.6, d + r * 0.3, d + r * 0.44, C.gold);
  } else if (look.solar > 0) {
    for (const s of [-1, 1]) {
      box(m, stern * 0.5, s * w * 0.72, b.halfL * 1.05, w * 1.05, d + r * 0.08, d + r * 0.16, PANEL_EDGE);
      plate(m, stern * 0.5, s * w * 0.72, b.halfL * 0.9, w * 0.85, d + r * 0.17, PANEL);
    }
  } else if (!armed && look.sensor !== 'none') {
    const x = -0.2 * b.halfL, long = look.sensor === 'long';
    bar(m, [x, 0, d], [x, 0, d + r * (long ? 1.3 : 0.7)], r * 0.18, C.pale);
    box(m, x, 0, r * 0.4, r * (long ? 1 : 0.6), d + r * (long ? 1.3 : 0.7), d + r * (long ? 1.6 : 1), C.lens);
    ctx.glows.push({ at: [x, 0, d + r * 1.5], colour: C.lens, radius: r * 0.6 });
  } else if (look.defenders > 0) {
    slab(m, ring(stern, 0, r * 0.3, 6), d, d + r * 0.35, C.pale);
    bar(m, [stern, 0, d + r * 0.3], [stern + r * 0.45, 0, d + r * 0.6], r * 0.16, C.dark);
  } else if (look.smokers > 0) {
    for (const s of [-1, 1]) box(m, stern, s * w * 0.55, r * 0.35, r * 0.3, d, d + r * 0.4, C.dark);
  } else if (look.antenna !== 'none') {
    bar(m, [stern, 0, d], [stern, 0, d + r * 1.6], r * 0.12, C.pale);
    ctx.glows.push({ at: [stern, 0, d + r * 1.65], colour: C.red, radius: r * 0.4 });
  } else if (!armed && look.batteries >= 2) {
    for (const s of [-1, 1]) slab(m, ring(stern, s * w * 0.45, r * 0.26, 6), d, d + r * 0.35, C.gold);
  }
  if (look.factories > 0) plate(m, 0, 0, b.halfL * 0.5, w * 1.2, d + r * 0.06, C.gold, Surface.Hazard);
  if (look.armour > 0 && look.size < 5) for (const s of [-1, 1]) box(m, 0, s * w * 1.04, b.halfL * 1.3, r * 0.14, b.floor, d + r * 0.04, parts.includes('armor.heavy') ? C.mid : C.white);
  // Nothing aboard to shoot with: a cab up front, so that it has a face.
  if (!armed) box(m, 0.55 * b.halfL, 0, b.halfL * 0.4, w * 1.1, d, d + r * 0.3, C.white);
}

function vehicle(ctx: Ctx, parts: readonly string[], look: Look, broken: number): void {
  const drive = driveOf(parts, look);
  const { size, body: b } = frameOf(look, drive);
  const { r, tier } = size;
  if (drive === 'rotor' && look.drone) {
    jet(ctx, b, size);
  } else {
    if (drive === 'rotor') rotors(ctx, b, size);
    else drives(ctx, drive, b, size, look);
    hull(ctx, b, size);
    job(ctx, b, size, look, parts);
  }
  if (look.weapon === 'none') return;
  const s = r * GUN_SCALE[look.weapon] * (tier === 5 ? 0.95 : tier === 4 ? 0.9 : 1) * (drive === 'rotor' ? 0.7 : 1);
  const main = look.cargo > 0 ? 0.22 : tier === 4 ? 0.1 : -0.05;
  const z = drive === 'rotor' && look.drone ? b.floor + r * 0.4 : b.deck + (tier >= 4 ? r * 0.18 : 0);
  const glows: GlowSpot[] = [];
  // The gun shown is one of those still working; with none, only its ring is left.
  const working = broken ? parts.filter((_, i) => !(i < 32 && (broken >>> i) & 1)) : parts;
  const shown = broken ? lookOf(working) : look;
  ctx.piece('turret', [main * b.halfL, 0, z], (p) => (shown.weapon === 'none' ? slab(p, ring(0, 0, s * 0.95, 8), 0, s * 0.3, C.dark) : gun(p, glows, shown, working, s)), glows);
}

// --- Buildings ----------------------------------------------------------------------------------

/** A lot on the pad: its middle and how wide a thing on it may be. */
interface Lot {
  x: number;
  y: number;
  s: number;
}

/** The pad, and the lots on it: the first is the main one. */
function ground(m: MeshBuilder, look: Look, half: number): Lot[] {
  if (look.shape) {
    const cells: Lot[] = [];
    for (const [row, line] of look.shape.entries()) {
      for (let col = 0; col < line.length; col++) {
        if (line[col] !== 'X') continue;
        const x = col * 100 - half + 50, y = row * 100 - half + 50;
        box(m, x, y, 98, 98, 0, 9, C.mid);
        plate(m, x - 32, y - 32, 24, 24, 10, owner);
        cells.push({ x, y, s: 88 });
      }
    }
    // Nearest the middle first; ties by the back of the plan, so the order never depends on anything else.
    return cells.sort((a, c) => Math.hypot(a.x, a.y) - Math.hypot(c.x, c.y) || a.y - c.y || a.x - c.x);
  }
  const e = half - 3, k = 10;
  slab(m, [[-e + k, -e], [e - k, -e], [e, -e + k], [e, e - k], [e - k, e], [-e + k, e], [-e, e - k], [-e, -e + k]], 0, 9, C.mid);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) plate(m, sx * (half - 19), sy * (half - 19), 28, 28, 10, owner);
  const q = half * 0.5;
  return [{ x: 0, y: 0, s: half * 1.3 }, { x: q, y: -q, s: half * 0.62 }, { x: -q, y: -q, s: half * 0.62 }, { x: q, y: q, s: half * 0.62 }, { x: -q, y: q, s: half * 0.62 }];
}

type Fixture = (ctx: Ctx, lot: Lot) => void;

/** What stands on a building, most important first. */
function fixtures(parts: readonly string[], look: Look): Fixture[] {
  const out: Fixture[] = [];
  if (look.weapon !== 'none') {
    out.push((ctx, { x, y, s }) => {
      const k = Math.max(64, Math.min(s, 130));
      slab(ctx.m, ring(x, y, k * 0.4, 8), 9, 40, C.steel);
      const glows: GlowSpot[] = [];
      ctx.piece('turret', [x, y, 40], (p) => gun(p, glows, look, parts, (19 + 5 * Math.min(3, look.size)) * (look.weapon === 'missile' ? 0.9 : 1)), glows);
    });
  }
  // One shed a factory, up to two.
  for (let i = 0; i < Math.min(look.size > 1 ? 2 : 1, look.factories); i++) {
    out.push((ctx, { x, y, s }) => {
      const { m } = ctx;
      const w = s * 0.95, d = s * 0.72;
      box(m, x, y - s * 0.06, w, d, 9, 9 + s * 0.34, C.steel, Surface.Plates);
      box(m, x, y - s * 0.1, w * 0.8, d * 0.6, 9 + s * 0.34, 9 + s * 0.44, owner);
      const front = y - s * 0.06 + d / 2;
      box(m, x, front, w * 0.5, 6, 9, 9 + s * 0.26, C.tyre);
      plate(m, x, front + s * 0.1, w * 0.56, s * 0.12, 10.5, C.gold, Surface.Hazard);
      ctx.glows.push({ at: [x, front + 6, 9 + s * 0.2], colour: C.amber, radius: s * 0.22, power: 0.8 });
    });
  }
  if (look.silos > 0 && !(look.weapon !== 'none')) {
    for (let i = 0; i < Math.min(look.silos, look.factories > 0 ? 2 : 4); i++) {
      out.push((ctx, { x, y, s }) => {
        const r = Math.min(s, 90) * 0.4;
        slab(ctx.m, ring(x, y, r, 6), 9, 9 + r * 1.5, C.white, Surface.Ribs);
        slab(ctx.m, ring(x, y, r * 0.62, 4), 9 + r * 1.5, 9 + r * 1.8, owner);
      });
    }
  }
  if (look.solar > 0) {
    // Panels over the whole lot, two rows of them.
    out.push((ctx, { x, y, s }) => {
      const w = Math.min(s * 1.25, 160);
      for (const dy of [-0.26, 0.26]) {
        for (const dx of [-0.26, 0.26]) {
          box(ctx.m, x + dx * w, y + dy * w, w * 0.48, w * 0.44, 14, 20, PANEL_EDGE);
          plate(ctx.m, x + dx * w, y + dy * w, w * 0.4, w * 0.36, 21, PANEL);
        }
      }
    });
  }
  if (look.wind > 0) {
    out.push((ctx, { x, y, s }) => {
      const h = 40 + s * 0.6;
      bar(ctx.m, [x, y, 9], [x, y, h], s * 0.14, C.white);
      box(ctx.m, x, y, s * 0.24, s * 0.18, h - 6, h + 8, owner);
      ctx.piece('rotor', [x, y, h + 10], (p) => {
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2;
          bar(p, [0, 0, 0], [Math.cos(a) * s * 0.55, Math.sin(a) * s * 0.55, 0], s * 0.13, C.pale);
        }
      });
    });
  }
  if (look.steam > 0) {
    out.push((ctx, { x, y, s }) => {
      const r = Math.min(s, 100) * 0.3;
      slab(ctx.m, ring(x, y, r * 1.3, 8), 9, 30, owner);
      slab(ctx.m, ring(x, y, r, 8), 30, 70, C.white);
      ctx.m.face(ring(x, y, r * 0.6, 6).map(([px, py]): Point => [px, py, 71]), [0, 0, 1], { colour: C.tyre });
      ctx.glows.push({ at: [x, y, 75], colour: 0xdfe8ee, radius: r * 1.4, power: 0.7 });
    });
  }
  if (look.chargers > 0) {
    // A wireless charging antenna: a mast with coils round it, narrowing upwards.
    out.push((ctx, { x, y, s }) => {
      const r = Math.min(s, 100) * 0.45;
      slab(ctx.m, ring(x, y, r, 8), 9, 16, owner);
      bar(ctx.m, [x, y, 16], [x, y, 84], r * 0.22, C.pale);
      for (const [z, k] of [[34, 0.72], [54, 0.52], [72, 0.34]]) slab(ctx.m, ring(x, y, r * k, 6), z, z + 4, C.lens);
      ctx.glows.push({ at: [x, y, 88], colour: C.lens, radius: r, power: 0.9 });
    });
  }
  if (look.batteries >= 2 && look.weapon === 'none' && look.radar === false && look.shields === 0 && look.sensor === 'none') {
    out.push((ctx, { x, y, s }) => {
      const w = Math.min(s * 1.2, 150);
      for (const [dx, dy] of [[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]]) {
        slab(ctx.m, ring(x + dx * w, y + dy * w, w * 0.21, 6), 9, 9 + w * 0.3, C.gold);
        ctx.m.face(ring(x + dx * w, y + dy * w, w * 0.1, 4).map(([px, py]): Point => [px, py, 10 + w * 0.3]), [0, 0, 1], { colour: C.lens, glow: 0.8 });
      }
    });
  }
  if (look.radar) {
    out.push((ctx, { x, y, s }) => {
      const k = Math.min(s, 100);
      bar(ctx.m, [x, y, 9], [x, y, 60], k * 0.18, C.steel);
      ctx.piece('dish', [x, y, 62], (p) => {
        box(p, 0, 0, k * 0.14, k * 0.85, 0, 16, C.pale);
        plate(p, k * 0.12, 0, k * 0.1, k * 0.7, 17, C.lens);
      });
    });
  }
  if (look.shields > 0) {
    out.push((ctx, { x, y, s }) => {
      const k = Math.min(s, 100);
      slab(ctx.m, ring(x, y, k * 0.34, 8), 9, 40, C.steel);
      ctx.piece('dish', [x, y, 40], (p) => slab(p, ring(0, 0, k * 0.24, 6), 0, 20, C.lens));
      ctx.glows.push({ at: [x, y, 66], colour: C.lens, radius: k * 0.6 });
    });
  }
  if (look.builders > 0 || look.repairers > 0) {
    out.push((ctx, { x, y, s }) => {
      const k = Math.min(s, 100);
      slab(ctx.m, ring(x, y, k * 0.24, 6), 9, 60, C.steel);
      ctx.piece('arm', [x, y, 60], (p) => {
        bar(p, [0, 0, 0], [k * 0.5, 0, k * 0.35], k * 0.14, C.gold);
        bar(p, [k * 0.5, 0, k * 0.35], [k * 0.8, 0, k * 0.1], k * 0.11, C.gold);
      });
    });
  }
  if (look.antenna !== 'none') {
    out.push((ctx, { x, y, s }) => {
      const h = look.antenna === 'large' ? 130 : look.antenna === 'medium' ? 100 : 75;
      bar(ctx.m, [x, y, 9], [x, y, h], Math.min(s, 100) * 0.12, C.white);
      box(ctx.m, x, y, 44, 10, h * 0.78, h * 0.78 + 6, owner);
      ctx.glows.push({ at: [x, y, h + 4], colour: C.red, radius: 22 });
    });
  }
  if (look.defenders > 0 && look.weapon === 'none') {
    out.push((ctx, { x, y, s }) => {
      const k = Math.min(s, 100);
      slab(ctx.m, ring(x, y, k * 0.3, 8), 9, 40, owner);
      ctx.piece('turret', [x, y, 40], (p) => {
        slab(p, ring(0, 0, k * 0.18, 6), 0, 16, C.pale);
        for (const yy of [-6, 6]) bar(p, [0, yy, 10], [k * 0.42, yy, 24], k * 0.06, C.dark);
      });
    });
  }
  if (look.sensor !== 'none' || look.lights > 0) {
    out.push((ctx, { x, y, s }) => {
      const h = look.sensor === 'long' ? 70 : 52, k = Math.min(s, 70);
      bar(ctx.m, [x, y, 9], [x, y, h], k * 0.14, C.pale);
      box(ctx.m, x, y, k * 0.3, k * 0.34, h, h + k * 0.22, look.lights > 0 ? C.amber : C.lens);
      ctx.glows.push({ at: [x, y, h + 8], colour: look.lights > 0 ? C.amber : C.lens, radius: k * 0.45 });
    });
  }
  return out;
}

function building(ctx: Ctx, parts: readonly string[], look: Look): void {
  const size = Math.max(1, Math.min(3, look.size));
  let lots = ground(ctx.m, look, size * 50);
  // A big works with two factories: two bays side by side along the front, and room behind for the rest.
  if (!look.shape && size === 3 && look.weapon === 'none' && look.factories > 1) {
    lots = [{ x: -70, y: 62, s: 118 }, { x: 70, y: 62, s: 118 }, { x: -88, y: -82, s: 110 }, { x: 10, y: -82, s: 110 }, { x: 98, y: -82, s: 100 }];
  }
  const things = fixtures(parts, look).slice(0, lots.length);
  // A lone thing takes the whole pad; with more, the main one moves back to leave the front corners free.
  if (!look.shape && things.length > 1 && lots[0].x === 0) {
    lots[0] = { x: 0, y: 0, s: lots[0].s * 0.82 };
    if (size === 1) for (let i = 1; i < lots.length; i++) lots[i] = { ...lots[i], x: lots[i].x * 1.2, y: lots[i].y * 1.2 };
  }
  things.forEach((thing, i) => thing(ctx, lots[i]));
  // A bare frame: a block in the owner's colour, as a wall.
  if (!things.length) for (const { x, y, s } of look.shape ? lots : lots.slice(0, 1)) box(ctx.m, x, y, s * 0.6, s * 0.6, 9, 40, C.steel, Surface.Plates);
}

// --- The model ----------------------------------------------------------------------------------

const packed = (of: Mesh): Mesh => ({ vertices: of.vertices.slice(), count: of.count });

function topOf(of: Mesh): number {
  const view = new DataView(of.vertices.buffer, of.vertices.byteOffset, of.vertices.byteLength);
  const stride = of.vertices.byteLength / Math.max(1, of.count);
  let top = 0;
  for (let i = 0; i < of.count; i++) top = Math.max(top, view.getFloat32(i * stride + 8, true));
  return top;
}

/**
 * `wreck` gives the cheap dead version: no lights and nothing that spins; a vehicle loses its gun, a building gets charred
 * plates across it. `broken` (bits as in `Wear.broken`) leaves off broken guns.
 */
export function buildSimpleModel(parts: readonly string[], wreck = false, broken = 0): UnitModel {
  const look = lookOf(parts);
  const glows: GlowSpot[] = [];
  const pieces: UnitPiece[] = [];
  const hullMesh = packed(mesh((m) => {
    const ctx: Ctx = {
      m,
      glows,
      piece: (kind, pivot, build, own = []) => {
        if (wreck && (kind === 'rotor' || kind === 'blur' || kind === 'dish' || (!look.structure && (kind === 'turret' || kind === 'arm')))) return;
        pieces.push({ kind, pivot, glows: wreck ? [] : own, mesh: packed(mesh(build)) });
      },
    };
    if (look.structure) building(ctx, parts, look);
    else vehicle(ctx, parts, look, broken);
    if (!wreck) return;
    glows.length = 0;
    // A dead vehicle is only its bare self.
    if (!look.structure) return;
    const r = Math.max(1, look.size) * 42;
    const top = 42;
    plate(m, r * 0.2, -r * 0.18, r * 0.7, r * 0.5, top, C.tyre);
    plate(m, -r * 0.34, r * 0.24, r * 0.5, r * 0.4, top + 1, C.dark);
    bar(m, [-r * 0.6, -r * 0.5, top * 0.6], [r * 0.3, r * 0.55, top + r * 0.3], r * 0.14, C.tyre);
  }));
  let height = topOf(hullMesh);
  for (const p of pieces) height = Math.max(height, p.pivot[2] + topOf(p.mesh));
  return { hull: hullMesh, glows, pieces, height, pattern: 0.6, structure: look.structure, flying: look.flying };
}
