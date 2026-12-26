/** Palette and shapes shared by the unit and building models. Model space: 100 units to a tile, x forward, y right, z up. */
import type { GlowSpot } from '../scene';
import { Surface, team, type BlockPaint, type Flat, type MeshBuilder, type Paint, type Point } from '../scene';

export const C = {
  white: 0xaab4c2,
  pale: 0xc6ced9,
  steel: 0x8b95a5,
  mid: 0x596373,
  dark: 0x262d37,
  tyre: 0x191d24,
  gold: 0xc9a227,
  ore: 0xd9962b,
  lens: 0x7fd4ff,
  green: 0x6dffa8,
  red: 0xff5a48,
  amber: 0xffc266,
  violet: 0xb78bff,
  /** Solar cells: near black with a violet cast, so that no panel is mistaken for the blue player's colour. */
  solar: 0x1d1728,
  solarLine: 0x4a3a63,
  bright: 0xe6edf7,
} as const;

export const owner = team(1);
export const ownerDim = team(0.72);

/** `blur` is the disc a fast rotor makes: drawn see-through (`ModelOptions.blur`) in place of its `rotor` while it turns. */
export type PieceKind = 'turret' | 'dish' | 'rotor' | 'blur' | 'arm' | 'leg';

/** How battered a model is: 0 whole, 1 damaged, 2 badly damaged, 3 a dead wreck. `seed` picks which parts suffer, so two units differ. */
export interface Wear {
  readonly level: 0 | 1 | 2 | 3;
  readonly seed: number;
  /** Bit `i` set: `parts[i]` is broken in the game (`Modules.broken`) and is left off the model. */
  readonly broken?: number;
}
export const WHOLE: Wear = { level: 0, seed: 0 };

/** What a piece needs besides its mesh: a leg's walking phase group, a turret's muzzle points (from its pivot). */
export interface PieceExtra {
  readonly group?: 0 | 1;
  readonly muzzles?: readonly Point[];
}

/** What is being built: the static mesh and its glows, and the moving pieces (their meshes are built around the pivot). */
export interface Ctx {
  readonly m: MeshBuilder;
  readonly glows: GlowSpot[];
  /** Left out for a whole one. */
  readonly wear?: Wear;
  piece(kind: PieceKind, pivot: Point, build: (m: MeshBuilder, glows: GlowSpot[]) => void, extra?: PieceExtra): void;
}

export function glow(glows: GlowSpot[], x: number, y: number, z: number, colour: number, radius: number, power = 1): void {
  glows.push({ at: [x, y, z], colour, radius, power });
}

/** A block given by its middle and size. */
export function block(m: MeshBuilder, x: number, y: number, z0: number, z1: number, length: number, width: number, paint: BlockPaint): void {
  m.box(x - length / 2, y - width / 2, x + length / 2, y + width / 2, z0, z1, paint);
}

/** A block whose half-width runs from `w0` at `x0` to `w1` at `x1`. */
export function wedge(m: MeshBuilder, x0: number, w0: number, x1: number, w1: number, z0: number, z1: number, paint: BlockPaint): void {
  const outline: Flat[] = [[x0, -w0], [x1, -w1], [x1, w1], [x0, w0]];
  // A chamfer wider than the shape would turn it inside out.
  const c = Math.min(paint.chamfer ?? 0, Math.abs(x1 - x0) * 0.3, Math.min(w0, w1) * 0.5);
  m.prism(outline, z0, z1, { ...paint, chamfer: c });
}

/** A square-section limb from `a` to `b`, rimmed and shaded as a block is (unlike `MeshBuilder.bar`), without its underside. */
export function beam(m: MeshBuilder, a: Point, b: Point, width: number, height: number, paint: Paint): void {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const flat = Math.hypot(d[0], d[1]);
  const s = flat < 1e-6 ? [1, 0, 0] : [-d[1] / flat, d[0] / flat, 0];
  let u = [(d[1] * s[2] - d[2] * s[1]) / len, (d[2] * s[0] - d[0] * s[2]) / len, (d[0] * s[1] - d[1] * s[0]) / len];
  if (u[2] < 0) u = u.map((v) => -v);
  const at = (p: Point, i: number, j: number): Point => [p[0] + (s[0] * i * width + u[0] * j * height) / 2, p[1] + (s[1] * i * width + u[1] * j * height) / 2, p[2] + (s[2] * i * width + u[2] * j * height) / 2];
  m.face([at(a, -1, 1), at(b, -1, 1), at(b, 1, 1), at(a, 1, 1)], [u[0], u[1], u[2]], paint);
  for (const i of [-1, 1]) m.face([at(a, i, -1), at(b, i, -1), at(b, i, 1), at(a, i, 1)], [s[0] * i, s[1] * i, s[2] * i], paint);
  for (const [p, way] of [[a, -1], [b, 1]] as const) m.face([at(p, -1, -1), at(p, 1, -1), at(p, 1, 1), at(p, -1, 1)], [d[0] * way, d[1] * way, d[2] * way], paint);
}

/** A convex outline in the x-z plane, extruded across from `y0` to `y1`: tracks, pontoons, blades. */
export function slabY(m: MeshBuilder, outline: readonly Flat[], y0: number, y1: number, paint: Paint): void {
  const n = outline.length;
  let cx = 0, cz = 0;
  for (const [x, z] of outline) {
    cx += x / n;
    cz += z / n;
  }
  m.face(outline.map(([x, z]): Point => [x, y0, z]), [0, y0 - y1, 0], paint);
  m.face(outline.map(([x, z]): Point => [x, y1, z]), [0, y1 - y0, 0], paint);
  for (let i = 0; i < n; i++) {
    const a = outline[i], b = outline[(i + 1) % n];
    const out: Point = [(a[0] + b[0]) / 2 - cx, 0, (a[1] + b[1]) / 2 - cz];
    // The underside is never seen.
    if (out[2] < 0 && Math.abs(out[2]) > Math.abs(out[0]) * 2) continue;
    m.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], out, paint);
  }
}

/** A round body lying along x (a barrel, a drum on its side) with closed ends. */
export function tube(m: MeshBuilder, x0: number, x1: number, y: number, z: number, r: number, paint: Paint, sides = 8): void {
  m.lathe(y, z, [[x0, 0], [x0, r], [x1, r], [x1, 0]], paint, sides, true);
}

/** A wheel: its axle lies across (y). `face` is the side the hub shows on. */
export function wheel(m: MeshBuilder, x: number, y: number, r: number, width: number, face: number): void {
  const sides = 10;
  const ring = (k: number, at: number, scale: number): Point => {
    const a = (k / sides) * Math.PI * 2;
    return [x + Math.cos(a) * r * scale, at, r + Math.sin(a) * r * scale];
  };
  const outer = y + (face * width) / 2, inner = y - (face * width) / 2;
  const all = [...Array(sides).keys()];
  m.face(all.map((k) => ring(k, outer, 1)), [0, face, 0], { colour: C.tyre });
  for (let k = 0; k < sides; k++) {
    const a = ((k + 0.5) / sides) * Math.PI * 2;
    // Every other face of the tread a shade lighter, so that a tyre reads as one from above.
    m.face([ring(k, outer, 1), ring(k + 1, outer, 1), ring(k + 1, inner, 1), ring(k, inner, 1)], [Math.cos(a), 0, Math.sin(a)], { colour: k % 2 ? 0x2b313b : C.tyre, rim: false });
  }
  m.face(all.map((k) => ring(k, outer + face * 1.2, 0.5)), [0, face, 0], { colour: C.pale });
}

/** A closed, ribbed cargo container strapped down in the owner's colour: how a fighting unit carries its load. */
export function crate(m: MeshBuilder, x0: number, x1: number, halfW: number, z0: number, height: number, gone: (i: number) => boolean = () => false): void {
  const l = x1 - x0;
  m.box(x0, -halfW, x1, halfW, z0, z0 + height, { colour: C.white, surface: Surface.Ribs, chamfer: Math.min(4, l * 0.1) });
  for (const [i, f] of [0.22, 0.78].entries()) if (!gone(i)) block(m, x0 + l * f, 0, z0 + height - 1, z0 + height + 3, l * 0.2, halfW * 2.04, { colour: owner, chamfer: 1.5 });
  if (!gone(2)) block(m, x0 + l * 0.5, 0, z0 + height - 1, z0 + height + 2, l * 0.18, halfW * 0.6, { colour: C.gold, surface: Surface.Hazard });
}

/** A ribbed, open-topped bin with loose ore in it. */
export function bin(m: MeshBuilder, x0: number, x1: number, halfW: number, z0: number, height: number, gone: (i: number) => boolean = () => false): void {
  const t = Math.max(3, halfW * 0.14);
  const wall: BlockPaint = { colour: C.white, surface: Surface.Ribs, chamfer: 1.5 };
  m.box(x0, -halfW, x1, halfW, z0, z0 + 3, { colour: C.tyre, rim: false });
  for (const s of [-1, 1]) m.box(x0, s < 0 ? -halfW : halfW - t, x1, s < 0 ? -halfW + t : halfW, z0, z0 + height, wall);
  m.box(x0, -halfW + t, x0 + t, halfW - t, z0, z0 + height, { colour: C.gold, surface: Surface.Hazard });
  m.box(x1 - t, -halfW + t, x1, halfW - t, z0, z0 + height, wall);
  const l = x1 - x0 - 2 * t, w = 2 * (halfW - t);
  const heap: readonly (readonly [number, number, number, number])[] = [[0.28, 0.3, 0.44, 0.7], [0.68, 0.62, 0.4, 0.85], [0.7, 0.2, 0.34, 0.5], [0.3, 0.75, 0.32, 0.55]];
  for (const [i, [fx, fy, size, high]] of heap.entries()) {
    if (gone(i)) continue;
    block(m, x0 + t + l * fx, -halfW + t + w * fy, z0 + 2, z0 + height * high, l * size, w * size, { colour: fx > 0.5 ? C.ore : C.gold, chamfer: Math.min(l, w) * 0.08 });
  }
}
