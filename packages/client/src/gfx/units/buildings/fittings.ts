/** The rest of what a building can carry: generators, the charging pad, cranes, antennas and the small modules. */
import { Surface, type MeshBuilder, type Point } from '../../scene';
import { C, beam, block, glow, owner, tube, type Ctx } from '../kit';
import { sensorMast, workArm } from '../modules';
import { addTurret } from '../weapons';
import { CELL, chance, chunk, soot } from './damage';
import type { Rect } from './layout';
import { BASE } from './works';

/** A raked solar panel on two posts, pale framed, with the owner's colour along its high edge and back. */
export function solar(ctx: Ctx, at: Rect): void {
  const { m } = ctx;
  const { x, y } = at;
  const w = at.w * 0.96, d = at.d * 0.88;
  const low = BASE + 9, high = low + Math.min(30, d * 0.4);
  for (const s of [-1, 1]) block(m, x + s * w * 0.3, y, BASE - 1, (low + high) / 2, 5, 5, { colour: C.dark, rim: false });
  const at3 = (fx: number, fy: number, lift: number): Point => [x + (fx * w) / 2, y + (fy * d) / 2, low + ((1 - fy) / 2) * (high - low) + lift];
  const out: Point = [0, 0.4, 1];
  m.face([at3(-1, -1, 0), at3(1, -1, 0), at3(1, 1, 0), at3(-1, 1, 0)], out, { colour: C.pale });
  const cols = Math.max(1, Math.min(3, Math.round(w / 34)));
  for (let i = 0; i < cols; i++) {
    const a = -0.94 + (1.88 / cols) * i + 0.03, b = -0.94 + (1.88 / cols) * (i + 1) - 0.03;
    m.face([at3(a, -0.55, 0.8), at3(b, -0.55, 0.8), at3(b, 0.88, 0.8), at3(a, 0.88, 0.8)], out, { colour: CELL });
  }
  m.face([at3(-1, -1, 1.2), at3(1, -1, 1.2), at3(1, -0.62, 1.2), at3(-1, -0.62, 1.2)], out, { colour: owner });
  m.face([at3(-1, 1, 0), at3(1, 1, 0), [x + w / 2, y + d / 2, low - 6], [x - w / 2, y + d / 2, low - 6]], [0, 1, 0], { colour: C.steel });
}

/** A wind turbine: a tapered mast, and three broad blades that turn flat on top of it. */
export function wind(ctx: Ctx, at: Rect): void {
  const { m } = ctx;
  const { x, y } = at;
  const s = Math.min(at.w, at.d);
  const top = BASE + Math.min(150, 70 + s * 0.6);
  const r = Math.max(8, Math.min(18, s * 0.2));
  m.drum(x, y, Math.min(s * 0.42, r * 1.8), BASE - 1, BASE + 10, { colour: C.mid, chamfer: 3 }, 8);
  m.drum(x, y, r * 0.8, BASE + 9, top * 0.55, { colour: C.white, chamfer: 2 }, 8);
  m.drum(x, y, r * 0.55, top * 0.55 - 1, top, { colour: C.pale, chamfer: 2 }, 8);
  m.drum(x, y, r * 0.86, top * 0.55 - 4, top * 0.55 + 3, { colour: owner, rim: false }, 8);
  const reach = Math.max(44, Math.min(92, s * 0.7));
  ctx.piece('rotor', [x, y, top], (p) => {
    p.drum(0, 0, r, -2, 10, { colour: owner, chamfer: 3 }, 8);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const at3 = (l: number, side: number, z: number): Point => [Math.cos(a) * l - Math.sin(a) * side, Math.sin(a) * l + Math.cos(a) * side, z];
      p.face([at3(r * 0.6, -reach * 0.13, 5), at3(reach * 0.76, -reach * 0.13, 6), at3(reach * 0.76, reach * 0.13, 6), at3(r * 0.6, reach * 0.13, 5)], [0, 0, 1], { colour: C.pale });
      p.face([at3(reach * 0.76, -reach * 0.13, 6), at3(reach, -reach * 0.07, 6), at3(reach, reach * 0.07, 6), at3(reach * 0.76, reach * 0.13, 6)], [0, 0, 1], { colour: owner });
    }
    p.drum(0, 0, r * 0.4, 9, 16, { colour: C.gold, chamfer: 2 }, 8);
  });
}

/** A steam turbine: a banded casing lying across the lot, and a stack that steams. */
export function steam(ctx: Ctx, at: Rect): void {
  const { m } = ctx;
  const { x, y } = at;
  const r = Math.min(at.d * 0.3, at.w * 0.22);
  const z = BASE + r + 2, half = at.w * 0.46;
  const ty = y + at.d * 0.14;
  block(m, x, ty, BASE - 1, z - r * 0.5, half * 1.9, r * 1.8, { colour: C.dark, chamfer: 2 });
  tube(m, x - half, x + half * 0.5, ty, z, r, { colour: C.steel }, 10);
  for (const f of [-0.66, -0.2, 0.26]) tube(m, x + half * f, x + half * (f + 0.14), ty, z, r * 1.1, { colour: owner }, 10);
  block(m, x + half * 0.72, ty, BASE - 1, z + r * 0.5, half * 0.52, r * 1.9, { colour: C.white, surface: Surface.Ribs, chamfer: 3 });
  const sx = x - half * 0.56, sy = y - at.d * 0.26, sr = Math.min(at.d * 0.2, at.w * 0.14);
  const snapped = (ctx.wear?.level ?? 0) >= 2;
  const top = snapped ? BASE + sr * 1.3 : z + r + sr * 2.4;
  m.drum(sx, sy, sr, BASE - 1, top, { colour: C.mid, chamfer: 2 }, 10);
  if (snapped) {
    m.drum(sx, sy, sr * 0.75, top - 1, top + 1, { colour: C.tyre, rim: false }, 10);
    for (let i = 0; i < 4; i++) beam(m, [sx + Math.cos(i * 1.7) * sr * 0.85, sy + Math.sin(i * 1.7) * sr * 0.85, top - 2], [sx + Math.cos(i * 1.7) * sr, sy + Math.sin(i * 1.7) * sr, top + 4 + chance(i, sx) * 10], sr * 0.35, 3, { colour: C.mid });
    // The rest of the chimney, lying by it.
    tube(m, sx + sr, sx + sr * 3.4, sy - sr * 0.2, BASE + sr * 0.8, sr * 0.9, { colour: C.mid }, 8);
    tube(m, sx + sr * 2.5, sx + sr * 2.9, sy - sr * 0.2, BASE + sr * 0.8, sr, { colour: C.gold }, 8);
    soot(m, sx, sy, sr * 1.6, BASE + 0.8, 4);
    chunk(m, sx + sr * 1.5, sy + sr, BASE - 1, sr, 9, C.mid);
  } else {
    m.drum(sx, sy, sr * 1.14, top - sr, top - sr * 0.45, { colour: C.gold, rim: false }, 10);
    m.drum(sx, sy, sr * 0.7, top - 1, top + 2, { colour: C.tyre, rim: false }, 10);
    // Puffs, thinner as they rise.
    for (const [i, k] of [1, 0.8, 0.55].entries()) glow(ctx.glows, sx + i * sr * 0.7, sy - i * sr * 0.3, top + 8 + i * sr * 1.1, 0xdfe8f2, sr * (1.1 + i * 0.5), k * 0.75);
  }
  beam(m, [sx, sy + sr * 0.6, z], [sx, ty, z], r * 0.45, r * 0.45, { colour: C.pale });
}

/** A flat ring of winding or plate: between radii `r0` and `r1`, from `z0` up to `z1`. */
function ring(m: MeshBuilder, x: number, y: number, r0: number, r1: number, z0: number, z1: number, colour: number, sides = 12): void {
  const at = (k: number, r: number, z: number): Point => {
    const a = ((k + 0.5) / sides) * Math.PI * 2;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
  };
  for (let k = 0; k < sides; k++) {
    const a = ((k + 1) / sides) * Math.PI * 2;
    m.face([at(k, r0, z1), at(k, r1, z1), at(k + 1, r1, z1), at(k + 1, r0, z1)], [0, 0, 1], { colour, rim: false });
    m.face([at(k, r1, z0), at(k + 1, r1, z0), at(k + 1, r1, z1), at(k, r1, z1)], [Math.cos(a), Math.sin(a), 0], { colour, rim: false });
    m.face([at(k, r0, z0), at(k + 1, r0, z0), at(k + 1, r0, z1), at(k, r0, z1)], [-Math.cos(a), -Math.sin(a), 0], { colour: C.dark, rim: false });
  }
}

const COPPER = 0xd07a3c;

/** The looks a charging pad may have; the first is the one buildings use. */
export const CHARGER_LOOKS = ['coils', 'crown', 'cluster'] as const;
export type ChargerLook = (typeof CHARGER_LOOKS)[number];

/** An emitter mast from `foot` to `tip`, with its green light. Battle damage may bend it or snap it off. */
function mast(ctx: Ctx, foot: Point, tip: Point, thick: number, n: number): void {
  const { m } = ctx;
  const wear = ctx.wear;
  const luck = wear ? chance(wear.seed, foot[0], foot[1], 101) : 1;
  const level = wear?.level ?? 0;
  block(m, foot[0], foot[1], BASE - 1, foot[2] + 4, thick * 2.6, thick * 2.6, { colour: owner, chamfer: thick * 0.6 });
  const at = (f: number): Point => [foot[0] + (tip[0] - foot[0]) * f, foot[1] + (tip[1] - foot[1]) * f, foot[2] + (tip[2] - foot[2]) * f];
  if (level >= 2 && (n === 0 || luck < 0.6)) {
    // Snapped: a stub, and the rest lying on the pad.
    const stub = at(0.3);
    beam(m, foot, stub, thick, thick, { colour: C.pale });
    beam(m, [foot[0] * 0.8, foot[1] * 0.8 + 6, BASE + 6], [foot[0] * 0.8 - (tip[0] - foot[0]) * 1.4 - 12, foot[1] * 0.8 + 10, BASE + 5], thick * 0.8, thick * 0.8, { colour: C.steel });
    return;
  }
  // Knocked askew, and its lamp dead.
  const askew = level >= 1 && n === 1;
  const end: Point = askew ? [tip[0] + (tip[0] - foot[0]) * 0.2 + thick * 3, tip[1] + thick * 2, foot[2] + (tip[2] - foot[2]) * 0.55] : tip;
  beam(m, foot, end, thick, thick, { colour: C.pale });
  const k = thick * 1.7;
  const out = askew || (level >= 2 && luck < 0.85);
  block(m, end[0], end[1], end[2] - k * 0.3, end[2] + k, k, k, { colour: out ? C.dark : C.green, glow: out ? 0 : 1, chamfer: k * 0.25 });
  if (!out) glow(ctx.glows, end[0], end[1], end[2] + k, C.green, k * 2.4, 0.75);
}

/**
 * A charging pad: a wireless charging antenna, which feeds every unit in an area round it. Flat induction coils on a
 * raised core, ringed by emitter masts tipped with green.
 */
export function chargingPad(ctx: Ctx, at: Rect, look: ChargerLook = CHARGER_LOOKS[0]): void {
  const { m } = ctx;
  const { x, y } = at;
  const r = Math.min(at.w, at.d) / 2;
  const thick = Math.max(3.5, Math.min(7, r * 0.12));
  /** A core with a coil of `turns` windings round an emitter. */
  const coil = (cx: number, cy: number, cr: number, z: number, turns: number): void => {
    m.drum(cx, cy, cr, BASE - 1, z, { colour: C.dark, chamfer: 3 }, 12);
    const step = (cr * 0.7) / turns;
    for (let i = 0; i < turns; i++) {
      const outer = cr * 0.95 - i * step;
      ring(m, cx, cy, outer - step * 0.66, outer, z - 1, z + 3 + i * 1.5, i % 2 ? C.gold : COPPER);
    }
    m.drum(cx, cy, cr * 0.2, z - 1, z + 6 + turns * 1.5, { colour: C.mid, chamfer: 2 }, 8);
    m.drum(cx, cy, cr * 0.13, z + 5 + turns * 1.5, z + 9 + turns * 1.5, { colour: C.green, glow: 1, rim: false }, 8);
    glow(ctx.glows, cx, cy, z + 10 + turns * 1.5, C.green, cr * 0.55, 0.6);
  };
  const around = (n: number, from: number, rr: number): [number, number][] => [...Array(n).keys()].map((i) => {
    const a = from + (i / n) * Math.PI * 2;
    return [x + Math.cos(a) * rr, y + Math.sin(a) * rr];
  });
  if (look === 'coils') {
    // Three windings, and four masts at the corners leaning in over them.
    coil(x, y, r * 0.74, BASE + 9, r > 30 ? 3 : 2);
    around(4, Math.PI / 4, r * 1.06).forEach(([px, py], i) => {
      const tip: Point = [x + (px - x) * 0.66, y + (py - y) * 0.66, BASE + 24 + r * 0.55];
      mast(ctx, [px, py, BASE + 4], tip, thick, i);
    });
  } else if (look === 'crown') {
    // One broad coil, crowned by six masts leaning out.
    coil(x, y, r * 0.62, BASE + 14, 2);
    ring(m, x, y, r * 0.66, r * 0.82, BASE - 1, BASE + 7, owner);
    around(6, 0, r * 0.74).forEach(([px, py], i) => {
      mast(ctx, [px, py, BASE + 5], [x + (px - x) * 1.28, y + (py - y) * 1.28, BASE + 20 + r * 0.6], thick * 0.85, i);
    });
  } else {
    // Three small coils round one tall mast.
    m.drum(x, y, r * 0.95, BASE - 1, BASE + 4, { colour: C.mid, chamfer: 3 }, 8);
    around(3, Math.PI / 2, r * 0.52).forEach(([px, py]) => coil(px, py, r * 0.42, BASE + 10, 2));
    mast(ctx, [x, y - r * 0.15, BASE + 4], [x, y - r * 0.15, BASE + 40 + r * 0.7], thick * 1.2, 2);
  }
}

/** A build crane: a braced mast, and a jib with its counterweight and hook that swings. */
export function crane(ctx: Ctx, at: Rect): void {
  const { m } = ctx;
  const { x, y } = at;
  const s = Math.min(at.w, at.d);
  const top = BASE + Math.max(70, Math.min(130, s * 1.3));
  const k = Math.max(7, Math.min(15, s * 0.16));
  block(m, x, y, BASE - 1, BASE + 10, Math.min(at.w, k * 4), Math.min(at.d, k * 4), { colour: C.dark, chamfer: 3 });
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) block(m, x + dx * k, y + dy * k, BASE + 9, top, k * 0.45, k * 0.45, { colour: C.gold, rim: false });
  for (let i = 0; i < 3; i++) {
    const z0 = BASE + 10 + ((top - BASE - 10) / 3) * i, z1 = z0 + (top - BASE - 10) / 3;
    beam(m, [x + (i % 2 ? k : -k), y + k, z0], [x + (i % 2 ? -k : k), y + k, z1], k * 0.3, k * 0.3, { colour: C.gold });
  }
  const reach = Math.max(56, Math.min(110, s * 0.95));
  ctx.piece('arm', [x, y, top], (p) => {
    p.drum(0, 0, k * 1.5, -2, 6, { colour: C.dark, chamfer: 2 }, 8);
    block(p, 0, 0, 5, 5 + k * 1.8, k * 2.2, k * 2, { colour: owner, chamfer: 3 });
    block(p, reach * 0.42, 0, 6, 6 + k * 0.8, reach * 0.98, k * 0.9, { colour: C.gold, surface: Surface.Hazard });
    block(p, -reach * 0.34, 0, 2, 2 + k * 1.4, k * 2, k * 1.7, { colour: C.mid, chamfer: 2 });
    block(p, -reach * 0.18, 0, 8, 8 + k * 0.5, reach * 0.3, k * 0.6, { colour: C.gold, rim: false });
    block(p, reach * 0.82, 0, -16, 7, 2.5, 2.5, { colour: C.dark, rim: false });
    block(p, reach * 0.82, 0, -23, -15, 9, 9, { colour: C.pale, chamfer: 2 });
  });
}

/** A repair beam: a working arm on a plinth marked with a cross. */
export function repair(ctx: Ctx, at: Rect): void {
  const { m } = ctx;
  const { x, y } = at;
  const r = Math.min(at.w, at.d) / 2;
  m.drum(x, y, r * 0.92, BASE - 1, BASE + 10, { colour: C.white, chamfer: 4 }, 8);
  for (const [w, d] of [[r * 1.3, r * 0.36], [r * 0.36, r * 1.3]]) block(m, x, y, BASE + 9, BASE + 12, w, d, { colour: C.green, glow: 0.4, rim: false });
  workArm(ctx, x, y, BASE + 12, Math.max(30, Math.min(70, r * 1.3)), true);
}

/** A power antenna. Small is a pole with a crossbar, medium a taller one braced, large a four-legged pylon. */
export function antenna(ctx: Ctx, at: Rect, id: string): void {
  const { m } = ctx;
  const { x, y } = at;
  const s = Math.min(at.w, at.d);
  const insulator = (px: number, z: number, k: number): void => {
    for (let i = 0; i < 2; i++) m.drum(px, y, k * (1 - i * 0.2), z + i * k * 0.9, z + i * k * 0.9 + k * 0.6, { colour: C.white, chamfer: 1 }, 6);
    block(m, px, y, z + k * 1.7, z + k * 2.2, k * 0.8, k * 0.8, { colour: C.lens, glow: 1, rim: false });
    glow(ctx.glows, px, y, z + k * 2.1, C.lens, k * 2.4, 0.8);
  };
  const arm = (z: number, half: number, k: number): void => {
    block(m, x, y, z, z + k * 0.8, half * 2, k, { colour: owner });
    for (const side of [-1, 1]) insulator(x + side * (half - k * 0.8), z + k * 0.7, k);
  };
  if (id === 'antenna.large') {
    const foot = Math.min(36, s * 0.42), neck = foot * 0.28, top = BASE + Math.max(100, Math.min(165, s * 1.9));
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      block(m, x + dx * foot, y + dy * foot, BASE - 1, BASE + 6, 11, 11, { colour: C.dark, chamfer: 2 });
      beam(m, [x + dx * foot, y + dy * foot, BASE + 4], [x + dx * neck, y + dy * neck, top], 5.5, 5.5, { colour: C.pale });
    }
    for (const f of [0.34, 0.66]) {
      const half = foot + (neck - foot) * f, z = BASE + (top - BASE) * f;
      for (const side of [-1, 1]) {
        block(m, x, y + side * half, z, z + 4, half * 2, 3.5, { colour: C.steel, rim: false });
        block(m, x + side * half, y, z, z + 4, 3.5, half * 2, { colour: C.steel, rim: false });
      }
    }
    m.drum(x, y, neck * 1.5, top - 2, top + 8, { colour: C.gold, chamfer: 2 }, 8);
    arm(BASE + (top - BASE) * 0.74, Math.min(s * 0.62, 52), 8);
    arm(top + 6, Math.min(s * 0.46, 40), 7);
    return;
  }
  const medium = id === 'antenna.medium';
  const top = BASE + (medium ? Math.min(110, 50 + s * 0.8) : Math.min(60, 28 + s * 0.5));
  const k = medium ? 6.5 : 5;
  block(m, x, y, BASE - 1, BASE + 8, k * 3, k * 3, { colour: C.dark, chamfer: 2 });
  block(m, x, y, BASE + 7, top, k * 0.9, k * 0.9, { colour: C.pale });
  if (medium) for (const side of [-1, 1]) beam(m, [x + side * Math.min(s * 0.4, 26), y, BASE], [x, y, top * 0.66], 4, 4, { colour: C.steel });
  arm(top - 4, Math.max(11, Math.min(s * 0.48, medium ? 34 : 22)), k);
}

/** A small equipment hut, the base the little modules stand on. */
function hut(ctx: Ctx, at: Rect, h: number, colour: number): void {
  block(ctx.m, at.x, at.y, BASE - 1, BASE + h, at.w * 0.9, at.d * 0.9, { colour, chamfer: Math.min(at.w, at.d) * 0.1 });
}

/** A radar: a tilted eight-sided bowl of radius `r` on a post, which turns. */
function dish(ctx: Ctx, x: number, y: number, base: number, r: number): void {
  const top = base + r * 0.55;
  ctx.m.drum(x, y, r * 0.2, base - 1, top, { colour: C.steel }, 8);
  ctx.piece('dish', [x, y, top], (p, glows) => {
    // The bowl leans back: `u` runs across it, `v` up its face.
    const ring = (k: number, at: number, push: number): Point => {
      const a = ((k + 0.5) / 8) * Math.PI * 2;
      const u = Math.cos(a) * r * at, v = Math.sin(a) * r * at;
      return [push - v * 0.66, u, r * 0.6 + v * 0.75];
    };
    const out: Point = [0.75, 0, 0.66];
    for (let k = 0; k < 8; k++) {
      p.face([ring(k, 1, r * 0.12), ring(k + 1, 1, r * 0.12), ring(k + 1, 0.72, 0), ring(k, 0.72, 0)], out, { colour: k % 2 ? owner : C.white });
      p.face([ring(k, 1, r * 0.12), ring(k + 1, 1, r * 0.12), ring(k + 1, 0.4, -r * 0.3), ring(k, 0.4, -r * 0.3)], [-0.75, Math.cos(((k + 1) / 8) * Math.PI * 2), -0.2], { colour: C.mid, rim: false });
    }
    p.face([...Array(8).keys()].map((k) => ring(k, 0.72, 0)), out, { colour: C.pale });
    const horn: Point = [r * 0.7, 0, r * 1.05];
    for (const side of [-1, 1]) beam(p, ring(side < 0 ? 4 : 7, 0.95, r * 0.1), horn, r * 0.07, r * 0.07, { colour: C.dark });
    block(p, horn[0], 0, horn[2] - r * 0.1, horn[2] + r * 0.1, r * 0.2, r * 0.2, { colour: C.amber, glow: 0.8, rim: false });
    glow(glows, horn[0], 0, horn[2], C.amber, r * 0.5, 0.6);
  });
}

/** The small modules, each with its own shape. */
export function small(ctx: Ctx, at: Rect, id: string): void {
  const { m } = ctx;
  const { x, y, w, d } = at;
  const s = Math.min(w, d);
  const k = Math.min(30, s / 2);
  if (id.startsWith('cpu.')) {
    // A server cabinet: lit slits on the front, more of them the faster it is.
    const h = Math.min(34, s * 0.8);
    hut(ctx, at, h, C.dark);
    const n = id === 'cpu.basic' ? 2 : id === 'cpu.fast' ? 3 : 4;
    for (let i = 0; i < n; i++) block(m, x, y + d * 0.45, BASE + h * (0.15 + i * 0.18), BASE + h * (0.15 + i * 0.18) + 3, w * 0.6, 2, { colour: id === 'cpu.quantum' ? C.violet : C.green, glow: 0.9, rim: false });
    m.drum(x, y, k * 0.45, BASE + h - 1, BASE + h + 5, { colour: owner, chamfer: 2 }, 8);
  } else if (id.startsWith('mem.')) {
    // Blades standing side by side.
    const n = id === 'mem.large' ? 4 : 3;
    block(m, x, y, BASE - 1, BASE + 4, w * 0.9, d * 0.9, { colour: C.mid, chamfer: 2 });
    for (let i = 0; i < n; i++) {
      const bx = x - w * 0.36 + (w * 0.72 * i) / (n - 1);
      block(m, bx, y, BASE + 3, BASE + Math.min(24, s * 0.6), w * 0.13, d * 0.7, { colour: i % 2 ? C.steel : owner, chamfer: 1.5 });
      block(m, bx, y + d * 0.36, BASE + 8, BASE + 11, w * 0.07, 2, { colour: C.green, glow: 0.9, rim: false });
    }
  } else if (id.startsWith('sensor.')) {
    hut(ctx, at, 12, C.mid);
    sensorMast(ctx, x, y, BASE + 12, Math.max(34, Math.min(62, s * 0.9)), id === 'sensor.long');
  } else if (id === 'radar.pulse') {
    hut(ctx, at, Math.min(30, s * 0.35), C.white);
    block(m, x, y, BASE + Math.min(30, s * 0.35) - 1, BASE + Math.min(30, s * 0.35) + 4, w * 0.6, d * 0.6, { colour: owner, chamfer: 3 });
    dish(ctx, x, y, BASE + Math.min(30, s * 0.35) + 4, Math.max(16, Math.min(56, s * 0.55)));
  } else if (id === 'radio.basic') {
    hut(ctx, at, 16, C.steel);
    block(m, x, y, BASE + 15, BASE + 20, w * 0.5, d * 0.5, { colour: owner, chamfer: 2 });
    const top = BASE + 20 + Math.max(34, Math.min(70, s));
    block(m, x, y, BASE + 19, top, 3, 3, { colour: C.pale, rim: false });
    for (const [f, l] of [[0.72, 0.5], [0.88, 0.32]]) block(m, x, y, BASE + 20 + (top - BASE - 20) * f, BASE + 23 + (top - BASE - 20) * f, l * s, 3, { colour: C.pale, rim: false });
    block(m, x, y, top - 1, top + 5, 6, 6, { colour: C.amber, glow: 1, rim: false });
  } else if (id === 'radio.laser') {
    hut(ctx, at, 16, C.steel);
    block(m, x, y, BASE + 15, BASE + 28, k * 0.5, k * 0.5, { colour: C.dark, rim: false });
    tube(m, x - k * 0.7, x + k * 0.6, y, BASE + 28 + k * 0.35, k * 0.42, { colour: owner });
    block(m, x + k * 0.66, y, BASE + 28 + k * 0.15, BASE + 28 + k * 0.55, 3, k * 0.4, { colour: C.red, glow: 1, rim: false });
    glow(ctx.glows, x + k * 0.8, y, BASE + 28 + k * 0.35, C.red, k, 1);
  } else if (id === 'shield.emitter' || id === 'shield.dome') {
    // An arc of emitter pillars round a capacitor.
    m.drum(x, y, k * 0.96, BASE - 1, BASE + 8, { colour: C.dark, chamfer: 3 }, 8);
    m.drum(x, y, k * 0.46, BASE + 7, BASE + 8 + k * 0.6, { colour: owner, chamfer: 4 }, 8);
    for (const a of [-0.2, 0.55, 1.3, 1.85, 2.6, 3.34]) {
      const px = x + Math.cos(a) * k * 0.72, py = y + Math.sin(a) * k * 0.72;
      block(m, px, py, BASE + 7, BASE + 10 + k * 0.8, k * 0.2, k * 0.2, { colour: C.pale });
      block(m, px, py, BASE + 9 + k * 0.8, BASE + 10 + k * 1.05, k * 0.24, k * 0.24, { colour: C.lens, glow: 0.8, rim: false });
    }
    m.drum(x, y, k * 0.22, BASE + 8 + k * 0.6, BASE + 12 + k * 0.85, { colour: C.lens, glow: 1, rim: false }, 8);
    glow(ctx.glows, x, y, BASE + 10 + k, C.lens, k * 1.6, 0.9);
  } else if (id === 'light.spot') {
    block(m, x, y, BASE - 1, BASE + 8, k * 1.3, k * 1.3, { colour: C.dark, chamfer: 3 });
    const z = BASE + 14 + k * 1.3;
    block(m, x, y, BASE + 7, z - k * 0.5, k * 0.36, k * 0.36, { colour: C.pale });
    // The lamp looks to the front.
    block(m, x, y, z - k * 0.55, z + k * 0.55, k * 1.3, k * 0.8, { colour: owner, chamfer: k * 0.25 });
    block(m, x, y + k * 0.43, z - k * 0.4, z + k * 0.4, k * 1.05, 3, { colour: 0xfff0c2, glow: 1, rim: false });
    glow(ctx.glows, x, y + k * 0.8, z, C.amber, k * 2, 1.2);
  } else if (id === 'smoke.launcher') {
    hut(ctx, at, 9, C.mid);
    block(m, x, y - k * 0.3, BASE + 8, BASE + 16, k * 1.6, k * 0.8, { colour: owner, chamfer: 2 });
    for (const i of [-1, 0, 1]) {
      beam(m, [x + i * k * 0.36, y - k * 0.3, BASE + 14], [x + i * k * 0.66, y + k * 0.5, BASE + 14 + k], k * 0.3, k * 0.3, { colour: C.white });
      block(m, x + i * k * 0.66, y + k * 0.52, BASE + 11 + k, BASE + 16 + k, k * 0.24, k * 0.14, { colour: C.tyre, rim: false });
    }
  } else if (id === 'defence.point') {
    m.drum(x, y, k * 0.86, BASE - 1, BASE + 12, { colour: C.white, chamfer: 4 }, 8);
    ctx.piece('turret', [x, y, BASE + 12], (p, glows) => {
      p.drum(0, 0, k * 0.52, -1, k * 0.55, { colour: owner, chamfer: k * 0.2 }, 8);
      for (const side of [-1, 1]) block(p, k * 0.6, side * k * 0.22, k * 0.2, k * 0.36, k * 0.9, k * 0.14, { colour: C.dark, rim: false });
      block(p, -k * 0.1, 0, k * 0.5, k * 0.75, k * 0.3, k * 0.3, { colour: C.lens, glow: 0.7, rim: false });
      glow(glows, 0, 0, k * 0.7, C.lens, k * 0.7, 0.6);
    }, { muzzles: [[k * 1.05, 0, k * 0.28]] });
  } else if (id.startsWith('gun.') || id === 'hangar.bay') {
    addTurret(m, ctx.glows, id, k * 0.4);
  } else {
    hut(ctx, at, Math.min(18, s * 0.4), C.steel);
  }
}

/** Something for a bare patch of pad, so that an empty lot does not look unfinished. `n` picks which. */
export function litter(ctx: Ctx, x: number, y: number, n: number): void {
  const { m } = ctx;
  if (n % 3 === 0) {
    block(m, x - 7, y - 5, BASE - 1, BASE + 12, 20, 18, { colour: C.white, surface: Surface.Ribs, chamfer: 2 });
    block(m, x + 11, y + 9, BASE - 1, BASE + 8, 15, 15, { colour: C.gold, chamfer: 2 });
  } else if (n % 3 === 1) {
    block(m, x, y, BASE - 1, BASE + 4, 34, 30, { colour: C.dark, surface: Surface.Radiator, chamfer: 2 });
  } else {
    tube(m, x - 20, x + 20, y, BASE + 5, 5, { colour: C.steel }, 6);
    block(m, x, y, BASE - 1, BASE + 11, 9, 14, { colour: owner, chamfer: 2 });
  }
}
