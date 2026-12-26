/**
 * Battle damage for vehicles. Three tools, so that no module needs a hand-made broken form:
 * - `choose`: which fittings are broken, from the seed, so that damage only ever adds up from one level to the next;
 * - `warped`: builds anything with its points bent and its paint scorched (knocked askew, toppled, drooping, slumped);
 * - pieces of wreckage (torn hole, hanging plate, snapped stub, dangling cable, burst cell) and the loose parts thrown off.
 */
import { lookOf } from '../../art';
import { Surface, mesh, team, type Flat, type Mesh, type MeshBuilder, type Paint, type Point } from '../scene';
import { C, beam, block, owner, tube, type Ctx, type Wear } from './kit';

/** A number in [0, 1) that depends only on the seed and the name. */
export function roll(seed: number, key: string): number {
  let h = 0x811c9dc5 ^ seed;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

export interface Damage {
  readonly level: 0 | 1 | 2 | 3;
  readonly seed: number;
  /** A number in [0, 1) for this seed. */
  roll(key: string): number;
  /** Whether the fitting of this name (one of those given to `damageOf`) is broken. */
  hit(key: string): boolean;
  /** Whether part `i` of `n` of the running gear is wrecked: none at level 1, one or two at level 2, all on a dead wreck. */
  drive(i: number, n: number): boolean;
}

/** Level 1 breaks one or two of the fittings (and `more` on a big hull), level 2 most of them, always starting with the same ones. */
export function damageOf(wear: Wear | undefined, fittings: readonly string[], more = 0, design = ''): Damage {
  const level = wear?.level ?? 0, seed = wear?.seed ?? 0;
  // The design goes into it too, so that a column of mixed units is not all broken on the same side.
  const of = (key: string): number => roll(seed, `${design}|${key}`);
  const order = [...fittings].sort((a, b) => of(a) - of(b));
  const first = Math.min(order.length, (of('one') < 0.5 ? 1 : 2) + more);
  const count = level === 0 ? 0 : level === 1 ? first : level === 2 ? Math.max(first, Math.ceil(order.length * 0.7)) : order.length;
  const broken = new Set(order.slice(0, count));
  return {
    level,
    seed,
    roll: of,
    hit: (key) => broken.has(key),
    drive(i, n) {
      if (level < 2) return false;
      if (level === 3) return true;
      const a = Math.floor(of('drive') * n);
      return i === a || (n > 4 && i === (a + Math.floor(n / 2)) % n);
    },
  };
}

export type Warp = (p: Point) => Point;
export type Repaint = (paint: Paint, at: Point) => Paint;

const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Turns `p` about the horizontal or upright axis through `o`: `axis` 0 rolls (about x), 1 pitches (positive dips +x), 2 yaws. */
export function turned(p: Point, o: Point, axis: 0 | 1 | 2, angle: number): Point {
  const d = sub(p, o), c = Math.cos(angle), s = Math.sin(angle);
  const q: Point = axis === 0 ? [d[0], d[1] * c - d[2] * s, d[1] * s + d[2] * c] : axis === 1 ? [d[0] * c + d[2] * s, d[1], d[2] * c - d[0] * s] : [d[0] * c - d[1] * s, d[0] * s + d[1] * c, d[2]];
  return add(o, q);
}

const isTeam = (colour: number): boolean => ((colour >> 8) & 0xff) === 0 && colour >> 16 === (colour & 0xff) && colour > 0;
const mix = (a: number, b: number, t: number): number => {
  const ch = (k: number): number => Math.round(((a >> k) & 0xff) * (1 - t) + ((b >> k) & 0xff) * t) << k;
  return ch(16) | ch(8) | ch(0);
};
const SOOT = 0x14161a;

/** Burnt paint with the lights out. `much` is 0..1. */
export const scorched = (much: number): Repaint => (paint) => ({ ...paint, glow: 0, colour: isTeam(paint.colour) ? team(((paint.colour & 0xff) / 255) * (1 - much * 0.6)) : mix(paint.colour, SOOT, much) });

/** A dead wreck: everything sooty, and only patches of the owner's colour left. */
const burnt = (seed: number): Repaint => (paint, at) => {
  if (!isTeam(paint.colour)) return { ...paint, glow: paint.glow && paint.colour === C.amber ? 0.5 : 0, colour: paint.colour === C.amber && paint.glow ? paint.colour : mix(paint.colour, SOOT, 0.12) };
  const left = roll(seed, `paint${Math.round(at[0] / 9)},${Math.round(at[1] / 9)}`) < 0.45;
  return { ...paint, glow: 0, colour: left ? team(0.8) : C.mid };
};

/** Makes every face `m` builds (at `origin` in the model) go through `warp` and `repaint`; returns the undo. */
function patch(m: MeshBuilder, warp: Warp, repaint: Repaint | undefined, origin: Point): () => void {
  const own = Object.prototype.hasOwnProperty.call(m, 'face') ? m.face : undefined;
  const face = m.face;
  // Nothing goes under the ground, however it is bent.
  const move = (p: Point): Point => {
    const q = warp(add(p, origin));
    return sub([q[0], q[1], Math.max(0, q[2])], origin);
  };
  m.face = (points: readonly Point[], out: Point, paint: Paint): void => {
    let c: Point = [0, 0, 0];
    for (const p of points) c = add(c, [p[0] / points.length, p[1] / points.length, p[2] / points.length]);
    const step = 2 / (Math.hypot(...out) || 1);
    const tip = move(add(c, [out[0] * step, out[1] * step, out[2] * step]));
    face.call(m, points.map(move), sub(tip, move(c)), repaint ? repaint(paint, add(c, origin)) : paint);
  };
  return () => {
    if (own) m.face = own;
    else delete (m as { face?: unknown }).face;
  };
}

/**
 * Runs `build` with everything it makes, pieces included, bent by `warp` (a function of model space) and repainted. Pivots stay
 * where they are, so that a damaged model swaps in for a whole one. `dark` puts out the lights it would have had.
 */
export function warped(ctx: Ctx, warp: Warp, repaint: Repaint | undefined, dark: boolean, build: () => void): void {
  const piece = ctx.piece, glows = ctx.glows.length;
  ctx.piece = (kind, pivot, of, extra) =>
    piece.call(ctx, kind, pivot, (p, own) => {
      const undo = patch(p, warp, repaint, pivot);
      of(p, dark ? [] : own);
      undo();
    }, extra);
  const undo = patch(ctx.m, warp, repaint, [0, 0, 0]);
  build();
  undo();
  ctx.piece = piece;
  if (dark) ctx.glows.length = glows;
}

/** The same for a piece's own builder, in the piece's space. */
export function bent(p: MeshBuilder, warp: Warp, repaint: Repaint | undefined, build: () => void): void {
  const undo = patch(p, warp, repaint, [0, 0, 0]);
  build();
  undo();
}

/**
 * A fitting standing on `base`, about `r` big: whole, or broken in one of two general ways, knocked askew on its seat or
 * toppled over from just above it, with a burnt patch and a loose cable under it.
 */
export function fitted(ctx: Ctx, d: Damage, key: string, base: Point, r: number, build: () => void): void {
  if (!d.hit(key)) return build();
  const way = d.roll(`${key}.way`), side = d.roll(`${key}.side`) < 0.5 ? -1 : 1;
  const axis = d.roll(`${key}.axis`) < 0.5 ? 0 : 1;
  const hinge: Point = way < 0.5 ? base : [base[0], base[1], base[2] + r * 0.16];
  const angle = side * (way < 0.5 ? 0.6 : 1.35);
  scar(ctx.m, base[0], base[1], base[2], r * 0.34, d.roll(`${key}.scar`));
  warped(ctx, (p) => (way >= 0.5 && p[2] <= hinge[2] ? p : turned(turned(p, hinge, 2, way < 0.5 ? side * 0.45 : 0), hinge, axis, angle)), scorched(0.4), true, build);
  cable(ctx.m, [base[0], base[1], base[2] + r * 0.14], [base[0] - side * r * 0.42, base[1] + side * r * 0.3, base[2] + 1], r);
}

/** A ragged outline of seven corners round (x, y). */
function ragged(x: number, y: number, rx: number, ry: number, seed: number, jag: number): Flat[] {
  return [0, 1, 2, 3, 4, 5, 6].map((i): Flat => {
    const a = ((i + seed * 7) / 7) * Math.PI * 2, k = 1 + jag * (roll(Math.floor(seed * 997), `v${i}`) - 0.5);
    return [x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k];
  });
}

/** A burnt patch lying on the deck. */
export function scar(m: MeshBuilder, x: number, y: number, z: number, r: number, seed: number): void {
  m.prism(ragged(x, y, r, r * 0.8, seed, 0.7), z - 1, z + 0.8, { colour: SOOT, rim: false });
}

/** A deck panel blown off: a dark bay with its ribs and a bent cover still hanging on by one edge. */
export function openPanel(m: MeshBuilder, x: number, y: number, z: number, l: number, w: number, way: number): void {
  block(m, x, y, z - 2, z + 1.5, l * 1.16, w * 1.16, { colour: SOOT, rim: false });
  block(m, x, y, z - 2, z + 2, l, w, { colour: 0x07080a });
  for (const f of [-0.28, 0, 0.28]) block(m, x + l * f, y, z + 1, z + 3.5, l * 0.09, w * 0.9, { colour: C.steel, rim: false });
  beam(m, [x - l * 0.45, y + way * w * 0.55, z + 1], [x - l * 0.7, y + way * w * 1.15, z + w * 0.6], l * 0.85, 3, { colour: C.white });
}

/** A hole torn in the hull: black inside, ribs across it, something smouldering, and the plate peeled back round the edge. */
export function hole(m: MeshBuilder, x: number, y: number, z: number, rx: number, ry: number, seed: number): void {
  const rim = ragged(x, y, rx, ry, seed, 0.55);
  m.prism(ragged(x, y, rx * 1.3, ry * 1.3, seed, 0.6), z - 2, z + 1, { colour: SOOT, rim: false });
  m.prism(rim, z - 2, z + 2, { colour: 0x07080a });
  for (const f of [-0.45, 0.1, 0.6]) beam(m, [x + rx * f, y - ry * 0.85, z + 2.5], [x + rx * f, y + ry * 0.85, z + 2.5], Math.max(2, rx * 0.13), 2, { colour: C.pale });
  m.prism(ragged(x + rx * 0.3, y - ry * 0.2, rx * 0.3, ry * 0.28, seed, 0.8), z + 2, z + 3.6, { colour: 0xff7a2a, glow: 0.9, rim: false });
  // Petals of plate standing up and out from every other edge.
  for (let i = 0; i < 7; i += 2) {
    const a = rim[i], b = rim[(i + 1) % 7];
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const tip: Point = [mx + (mx - x) * 0.55, my + (my - y) * 0.55, z + Math.max(rx, ry) * (0.45 + 0.3 * roll(i, `petal${seed}`))];
    m.face([[a[0], a[1], z + 1], [b[0], b[1], z + 1], tip], [mx - x, my - y, 1], { colour: i % 4 ? C.steel : C.white });
  }
}

/** A plate come loose, hinged along x at (x, y, z) and reaching `out` sideways and `rise` up or down. */
export function hangingPlate(m: MeshBuilder, x: number, y: number, z: number, length: number, out: number, rise: number, paint: Paint, twist = 0): void {
  beam(m, [x, y, z], [x + twist, y + out, Math.max(2, z + rise)], length, Math.max(2.5, Math.abs(out) * 0.16), paint);
}

/** Where a plate was bolted on: a bare dark strip with its bolts standing. */
export function boltScar(m: MeshBuilder, x: number, y: number, z: number, length: number, width: number): void {
  block(m, x, y, z - 1, z + 1, length, width, { colour: SOOT, rim: false });
  for (const f of [-0.38, -0.1, 0.2, 0.4]) block(m, x + length * f, y, z, z + width * 0.45, width * 0.28, width * 0.28, { colour: C.bright, rim: false });
}

/** A post broken off short, with a jagged end. */
export function stub(m: MeshBuilder, x: number, y: number, z: number, h: number, w: number): void {
  block(m, x, y, z - 1, z + h, w, w, { colour: C.mid, chamfer: 1 });
  for (const [dx, dy, up] of [[-0.3, -0.2, 0.7], [0.3, 0.25, 0.4]]) beam(m, [x + dx * w, y + dy * w, z + h - 1], [x + dx * w * 2.4, y + dy * w * 2.4, z + h * (1 + up)], w * 0.3, w * 0.3, { colour: C.bright });
}

/** A cable hanging in a loop from `a` to `b`, with a bare copper end. */
export function cable(m: MeshBuilder, a: Point, b: Point, r: number): void {
  const mid: Point = [(a[0] + b[0]) / 2 + (b[1] - a[1]) * 0.3, (a[1] + b[1]) / 2 - (b[0] - a[0]) * 0.3, Math.max(a[2], b[2]) + r * 0.1];
  const w = Math.max(1.6, r * 0.055);
  m.bar(a, mid, w, { colour: C.tyre });
  m.bar(mid, b, w, { colour: C.tyre });
  block(m, b[0], b[1], Math.max(0, b[2] - w), b[2] + w, w * 2, w * 1.4, { colour: C.ore, glow: 0.35, rim: false });
}

/** A battery burst open: swollen black casing, spilled cells and a green leak. */
export function burst(m: MeshBuilder, x: number, y: number, z: number, r: number): void {
  m.prism(ragged(x, y, r * 0.34, r * 0.4, 0.3, 0.8), Math.max(0, z - 1), z + r * 0.12, { colour: SOOT, chamfer: 2 });
  for (const [dx, dy, a] of [[-0.2, -0.3, 0.3], [0.05, 0.25, -0.5]]) beam(m, [x + dx * r, y + dy * r, z + r * 0.14], [x + (dx + 0.2) * r, y + (dy + a * 0.3) * r, z + r * 0.34], r * 0.13, r * 0.13, { colour: C.gold });
  m.prism(ragged(x - r * 0.12, y, r * 0.16, r * 0.14, 0.7, 1), z + r * 0.11, z + r * 0.15, { colour: C.green, glow: 0.35, rim: false });
}

/** An empty frame where a cargo lid or wall has been torn away. */
export function crumpled(m: MeshBuilder, x: number, y: number, z: number, l: number, w: number): void {
  beam(m, [x - l / 2, y - w / 2, z], [x + l * 0.3, y + w * 0.15, z + l * 0.35], w * 0.45, 3, { colour: C.white });
  beam(m, [x + l / 2, y + w / 2, z], [x + l * 0.1, y + w * 0.62, z + l * 0.2], l * 0.4, 3, { colour: owner });
}

/**
 * A dead wreck: the whole design slumped, askew and burnt, with no moving pieces and no lights. `floor` is the underside of the
 * body; a flyer lies where it fell, its outer parts sagging to the ground.
 */
export function deadWreck(ctx: Ctx, seed: number, r: number, floor: number, drive: 'flying' | 'legs' | 'ground', build: () => void): void {
  const side = roll(seed, 'list') < 0.5 ? -1 : 1;
  const slump: Warp = (p) => {
    let [x, y, z] = p;
    if (drive === 'flying') {
      z -= floor - r * 0.12;
      const far = Math.max(0, Math.hypot(x, y) - r * 0.6);
      z = Math.max(2, z - far * 0.6) + y * side * 0.22 + (y * side < 0 ? Math.max(0, -y * side - r * 0.5) * 0.25 : 0);
    } else if (drive === 'legs') {
      z = z * 0.45 + y * side * 0.16;
      if (Math.abs(y) > r * 0.6) y += Math.sign(y) * (Math.abs(y) - r * 0.6) * 0.25;
    } else {
      z = z * 0.74 + y * side * 0.17 - x * 0.04;
    }
    return turned([x, y, z], [0, 0, 0], 2, side * 0.06);
  };
  const real = ctx.piece;
  const merged: Ctx['piece'] = (kind, pivot, of) => {
    if (kind === 'blur') return;
    const turn = roll(seed, `${kind}${pivot[0]},${pivot[1]}`);
    const way = turn < 0.5 ? -1 : 1;
    const move: Warp = (p) => {
      let q = add(p, pivot);
      if (kind === 'turret') {
        // The barrel droops, and the turret sits off its ring, turned and tilted.
        if (p[0] > r * 0.3) q = turned(q, add(pivot, [r * 0.3, 0, p[2]]), 1, 0.5);
        q = turned(turned(q, pivot, 2, way * (0.5 + turn * 0.8)), pivot, 0, way * 0.3);
        return add(q, [-r * 0.12, way * r * 0.2, 0]);
      }
      if (kind === 'dish') return turned(q, pivot, 0, way * 1.45);
      if (kind === 'arm') return turned(turned(q, pivot, 1, 0.9), pivot, 2, way * 0.8);
      if (kind === 'rotor') return turned(turned(q, pivot, 2, turn * 3), pivot, 0, way * 0.45);
      return turned(q, pivot, 2, (way * 0.3 + (pivot[0] > 0 ? 0.2 : -0.2)) * Math.sign(pivot[1]) * -1);
    };
    const undo = patch(ctx.m, move, undefined, [0, 0, 0]);
    of(ctx.m, []);
    undo();
  };
  ctx.piece = merged;
  // `warped` wraps the merged one, whose faces go to the hull and so are already bent: only the outer patch applies.
  const glows = ctx.glows.length;
  const undo = patch(ctx.m, slump, burnt(seed), [0, 0, 0]);
  build();
  undo();
  ctx.piece = real;
  ctx.glows.length = glows;
}

/** Badly damaged engines: about half the lights are out. */
export function failing(ctx: Ctx, d: Damage, build: () => void): void {
  if (d.level !== 2) return build();
  const piece = ctx.piece, from = ctx.glows.length;
  const keep = <T>(list: T[], start: number, name: string): void => {
    const lit = list.slice(start).filter((_, i) => d.roll(`${name}${i}`) < 0.45);
    list.length = start;
    list.push(...lit);
  };
  ctx.piece = (kind, pivot, of, extra) =>
    piece.call(ctx, kind, pivot, (p, own) => {
      of(p, own);
      keep(own, 0, `${kind}glow`);
    }, extra);
  build();
  ctx.piece = piece;
  keep(ctx.glows, from, 'glow');
}

/**
 * Three to six small meshes off this design, to be thrown off when it crosses a damage level or dies. Each is built round its
 * own middle, resting on z = 0.
 */
export function looseParts(parts: readonly string[], seed: number): Mesh[] {
  const look = lookOf(parts);
  // A little over life size, and never too small to see.
  const r = Math.max(34, look.radius * 130);
  const kit: ((m: MeshBuilder) => void)[] = [];
  const panel = (m: MeshBuilder): void => {
    m.prism(ragged(0, 0, r * 0.36, r * 0.28, roll(seed, 'panel'), 0.7), 0, r * 0.09, { colour: owner });
    block(m, r * 0.06, 0, r * 0.08, r * 0.12, r * 0.3, r * 0.07, { colour: C.gold, surface: Surface.Hazard, rim: false });
  };
  kit.push(panel);
  if (look.motor === 'small') {
    // A wheel lying on its side.
    kit.push((m) => {
      m.drum(0, 0, r * 0.34, 0, r * 0.22, { colour: C.tyre, chamfer: r * 0.07 }, 10);
      m.drum(0, 0, r * 0.18, r * 0.21, r * 0.25, { colour: C.pale }, 10);
    });
  }
  else if (look.motor === 'large' || look.motor === 'huge') {
    kit.push((m) => {
      for (let i = -2; i <= 2; i++) {
        block(m, i * r * 0.16, i * i * r * 0.02, 0, r * 0.1, r * 0.14, r * 0.36, { colour: C.tyre });
        block(m, i * r * 0.16, i * i * r * 0.02, r * 0.09, r * 0.13, r * 0.08, r * 0.38, { colour: C.steel, rim: false });
      }
    });
  } else if (look.motor === 'legs') {
    kit.push((m) => {
      beam(m, [-r * 0.4, 0, r * 0.1], [r * 0.25, 0, r * 0.14], r * 0.26, r * 0.12, { colour: owner });
      beam(m, [r * 0.2, 0, r * 0.1], [r * 0.5, r * 0.22, r * 0.08], r * 0.14, r * 0.14, { colour: C.white });
    });
  } else if (look.motor === 'rotor') {
    kit.push((m) => {
      m.bar([-r * 0.55, 0, r * 0.05], [r * 0.5, 0, r * 0.05], r * 0.11, { colour: C.pale });
      block(m, -r * 0.55, 0, 0, r * 0.14, r * 0.16, r * 0.16, { colour: C.dark, chamfer: 1 });
    });
  }
  if (parts.some((id) => id.startsWith('armor.'))) {
    kit.push((m) => {
      block(m, 0, 0, 0, r * 0.13, r * 0.6, r * 0.32, { colour: C.steel, chamfer: r * 0.05 });
      for (const x of [-0.2, 0.2]) block(m, x * r, 0, r * 0.12, r * 0.18, r * 0.09, r * 0.09, { colour: C.tyre, rim: false });
    });
  }
  if (look.weapons) {
    kit.push((m) => {
      tube(m, -r * 0.38, r * 0.38, 0, r * 0.11, r * 0.11, { colour: C.bright });
      tube(m, r * 0.2, r * 0.42, 0, r * 0.11, r * 0.14, { colour: C.dark });
    });
  }
  if (look.sensor !== 'none' || look.radar || parts.some((id) => id.startsWith('radio.') || id.startsWith('antenna.'))) {
    kit.push((m) => {
      m.bar([-r * 0.45, 0, r * 0.05], [r * 0.3, 0, r * 0.05], r * 0.08, { colour: C.pale });
      block(m, r * 0.36, 0, 0, r * 0.14, r * 0.18, r * 0.34, { colour: C.white, chamfer: r * 0.04 });
    });
  }
  if (look.cargo) kit.push((m) => block(m, 0, 0, 0, r * 0.24, r * 0.36, r * 0.36, { colour: look.weapons ? C.white : C.ore, chamfer: r * 0.07 }));
  // Always at least three.
  kit.push((m) => m.prism(ragged(0, 0, r * 0.26, r * 0.2, roll(seed, 'chunk'), 0.9), 0, r * 0.12, { colour: C.steel, surface: Surface.Plates }));
  kit.push((m) => stub(m, 0, 0, 1, r * 0.22, r * 0.14));
  const keep = 3 + Math.floor(roll(seed, 'count') * 4);
  return kit
    // The panel in the owner's colour and the piece of running gear always go; the rest by lot.
    .map((of, i) => ({ of, at: i < 2 ? i - 2 : roll(seed, `loose${i}`) }))
    .sort((a, b) => a.at - b.at)
    .slice(0, keep)
    .map(({ of }) => mesh(of));
}
