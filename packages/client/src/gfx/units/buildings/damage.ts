/**
 * Battle damage for buildings, general to whatever is being built. A builder's faces are cut as they are made: a
 * "region" (a convex shape in plan, above a floor) is taken out of them, lamps go dead, tall things bend. What the cut
 * opens is then filled with floors, ribs and rubble. Pure and seeded: what breaks at level 1 stays broken at level 2.
 */
import { PARTS } from '@wst/engine';
import { MeshBuilder, Surface, mesh, type Flat, type GlowSpot, type Mesh, type Paint, type Point } from '../../scene';
import { C, beam, block, owner, ownerDim, tube, wedge } from '../kit';
import { BASE } from './works';

/** Solar cells on a building: near black with a violet cast. They shatter. */
export const CELL = 0x261d3a;
const SOOT = 0x171a20;

/** A number in 0..1 that depends only on what it is given. */
export function chance(...ns: readonly number[]): number {
  let h = 2166136261;
  for (const n of ns) {
    h = Math.imul(h ^ Math.round(n), 16777619);
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return (h >>> 0) / 4294967296;
}

/** The inside is where `nx * x + ny * y > k`. */
export type Plane = readonly [number, number, number];

/** What is taken away: everything above `floor` that is inside all the planes. */
export interface Region {
  readonly planes: readonly Plane[];
  readonly floor: number;
}

export interface Breakage {
  readonly regions?: readonly Region[];
  /** Above `z`, everything leans over by so much along x and y for each unit of height. */
  readonly bend?: { readonly z: number; readonly x: number; readonly y: number };
  /** The share of lamps that are out, 0..1. */
  readonly dead?: number;
  readonly seed: number;
  /** Faces smaller than this lose their ink rim, to save triangles. */
  readonly thrift?: number;
}

/** The part of a convex polygon where `f` is not negative. */
function clip(points: readonly Point[], f: (p: Point) => number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa > 0 && fb < 0) || (fa < 0 && fb > 0)) {
      const t = fa / (fa - fb);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

function subtract(points: Point[], { planes, floor }: Region): Point[][] {
  if (points.every((p) => p[2] <= floor) || planes.some(([nx, ny, k]) => points.every((p) => nx * p[0] + ny * p[1] <= k + 1e-6))) return [points];
  const out: Point[][] = [];
  let rest = points;
  for (const [nx, ny, k] of planes) {
    const outside = clip(rest, (p) => k - nx * p[0] - ny * p[1]);
    if (outside.length > 2) out.push(outside);
    rest = clip(rest, (p) => nx * p[0] + ny * p[1] - k);
    if (rest.length < 3) return out;
  }
  const under = clip(rest, (p) => floor - p[2]);
  if (under.length > 2 && under.some((p) => p[2] < floor - 1e-6)) out.push(under);
  return out;
}

const inRegion = (p: Point, r: Region): boolean => p[2] > r.floor && r.planes.every(([nx, ny, k]) => nx * p[0] + ny * p[1] > k);

function area(points: readonly Point[]): number {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    x += a[1] * b[2] - a[2] * b[1];
    y += a[2] * b[0] - a[0] * b[2];
    z += a[0] * b[1] - a[1] * b[0];
  }
  return Math.hypot(x, y, z) / 2;
}

/** Runs `draw` with `m` breaking as it goes, and breaks the glows it adds to match. */
export function breaking(m: MeshBuilder, glows: GlowSpot[], rules: Breakage, draw: () => void): void {
  const { regions = [], bend, dead = 0, seed, thrift = 0 } = rules;
  const bent = (p: Point): Point => (bend && p[2] > bend.z ? [p[0] + (p[2] - bend.z) * bend.x, p[1] + (p[2] - bend.z) * bend.y, p[2]] : p);
  const whole = m.face;
  const lit = glows.length;
  const put = (points: readonly Point[], out: Point, paint: Paint): void => {
    let polys: Point[][] = [points.map(bent)];
    for (const r of regions) polys = polys.flatMap((p) => subtract(p, r));
    for (const p of polys) whole.call(m, p, out, thrift && area(p) < thrift ? { ...paint, rim: false } : paint);
  };
  m.face = (points: readonly Point[], out: Point, paint: Paint): void => {
    let x = 0, y = 0, z = 0;
    for (const p of points) {
      x += p[0] / points.length;
      y += p[1] / points.length;
      z += p[2] / points.length;
    }
    if (paint.colour === CELL && chance(seed, x, y, 11) < dead) {
      // A shattered cell: black, with a pale crack across it.
      put(points, out, { ...paint, colour: 0x08070c });
      const at = (i: number, f: number): Point => {
        const a = points[i % points.length];
        return [x + (a[0] - x) * f, y + (a[1] - y) * f, z + (a[2] - z) * f + 0.8];
      };
      put([at(0, 1), at(1, 0.3), at(2, 0.9), at(1, 0.05)], out, { colour: C.pale, rim: false });
      return;
    }
    const out_ = (paint.glow ?? 0) > 0 && chance(seed, x, y, z, 3) < dead;
    put(points, out, out_ ? { ...paint, colour: C.dark, glow: 0 } : paint);
  };
  try {
    draw();
  } finally {
    m.face = whole;
  }
  const kept = glows.splice(lit).filter((g) => chance(seed, g.at[0], g.at[1], g.at[2], 3) >= dead && !regions.some((r) => inRegion(g.at, r)));
  for (const g of kept) glows.push({ ...g, at: bent(g.at) });
}

/** The outline of a jagged hole round (x, y), about `r` across each way. */
export function jagged(x: number, y: number, r: number, seed: number, sides = 6): Flat[] {
  return [...Array(sides).keys()].map((i) => {
    const a = ((i + chance(seed, i, 21) * 0.5) / sides) * Math.PI * 2;
    const l = r * (0.85 + chance(seed, i, 22) * 0.3);
    return [x + Math.cos(a) * l, y + Math.sin(a) * l] as const;
  });
}

/** The region inside a convex outline (given going round with x turning towards y), above `floor`. */
export function within(outline: readonly Flat[], floor: number): Region {
  return {
    planes: outline.map((a, i): Plane => {
      const b = outline[(i + 1) % outline.length];
      const nx = a[1] - b[1], ny = b[0] - a[0];
      const len = Math.hypot(nx, ny) || 1;
      return [nx / len, ny / len, (nx * a[0] + ny * a[1]) / len];
    }),
    floor,
  };
}

/** What shows down a hole: a black floor under a jagged lip, with two girders across and something loose inside. */
export function holeInside(m: MeshBuilder, x: number, y: number, r: number, floor: number, top: number, seed: number): void {
  const paint = { colour: SOOT, rim: false };
  m.prism(jagged(x, y, r * 1.02, seed), Math.min(floor - 3, BASE), floor + 0.5, paint);
  for (const s of [-0.34, 0.34]) beam(m, [x + s * r, y - r * 0.9, top - 3], [x + s * r * 0.6, y + r * 0.9, top - 3 - chance(seed, s * 100, 5) * (top - floor) * 0.6], 3.5, 3, { colour: C.steel });
  for (let i = 0; i < 4; i++) {
    const a = chance(seed, i, 31) * Math.PI * 2;
    const px = x + Math.cos(a) * r * 0.95, py = y + Math.sin(a) * r * 0.95;
    // Plates of the roof, torn up round the edge.
    beam(m, [px, py, top - 2], [px + Math.cos(a) * r * 0.22, py + Math.sin(a) * r * 0.22, top + 5 + chance(seed, i, 32) * 8], r * 0.34, 2, { colour: i % 2 ? C.pale : C.mid });
  }
  block(m, x + r * 0.2, y - r * 0.1, floor, floor + 6, r * 0.5, r * 0.4, { colour: C.mid });
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly d: number;
}

/** A big bite out of a front corner of `at`: everything within `share` of the way in from the corner, down to `floor`. */
export function corner(at: Box, side: number, share: number, floor: number): Region {
  // The cut runs from a point on the front edge to a point on the side edge.
  const nx = side / at.w, ny = 1 / at.d;
  const len = Math.hypot(nx, ny);
  const k = (nx * at.x + ny * at.y + 1 - share) / len;
  return { planes: [[nx / len, ny / len, k]], floor };
}

/** The floors, ribs and broken edge that a corner bite lays open. `top` is the height the piece stood to. */
export function biteInside(m: MeshBuilder, at: Box, region: Region, top: number, seed: number, colour: number): void {
  const [nx, ny, k] = region.planes[0];
  // A little short of the piece's own size, so that round things do not show corners.
  const rect: Point[] = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([sx, sy]): Point => [at.x + sx * at.w * 0.44, at.y + sy * at.d * 0.44, 0]);
  const open = clip(rect, (p) => nx * p[0] + ny * p[1] - k);
  if (open.length < 3) return;
  const floor = Math.max(BASE + 2, region.floor);
  m.prism(open.map((p): Flat => [p[0], p[1]]), BASE - 1, floor, { colour: SOOT, rim: false });
  // Where the cut line crosses the piece.
  const edge = open.filter((p) => Math.abs(nx * p[0] + ny * p[1] - k) < 0.01);
  if (edge.length < 2) return;
  const [a, b] = edge;
  const along = (t: number, out = 0): [number, number] => [a[0] + (b[0] - a[0]) * t + nx * out, a[1] + (b[1] - a[1]) * t + ny * out];
  const high = Math.max(8, top - floor);
  const reach = Math.min(at.w, at.d) * 0.2;
  // Floors, jutting out into the gap, ragged.
  for (const [f, deep, from, to] of high > 30 ? [[0.3, 1.2, 0.04, 0.55], [0.66, 0.7, 0.5, 0.96]] : [[0.4, 0.8, 0.1, 0.6]]) {
    const z = floor + high * f;
    m.prism([along(from), along(to), along(to - 0.12, reach * deep), along(from + 0.15, reach * deep * 0.5)], z - 3, z, { colour: C.steel, side: { colour: C.pale } });
  }
  // The girders of the frame, standing bare across the gap: seen from above, this is what says it is torn open.
  const far = reach * 1.7;
  for (let i = 0; i < 3; i++) {
    const t = 0.2 + i * 0.3;
    const z = floor + high * (0.45 + chance(seed, i, 42) * 0.3);
    const drop = chance(seed, i, 41);
    beam(m, [...along(t, -2), z], [...along(t + (drop - 0.5) * 0.3, far * (0.6 + drop * 0.5)), floor + (z - floor) * (drop < 0.5 ? 0.3 : 0.9)], 4, 4, { colour: i % 2 ? C.pale : C.steel });
  }
  beam(m, [...along(0.05, far * 0.45), floor + high * 0.35], [...along(0.8, far * 0.5), floor + high * 0.5], 3.5, 3.5, { colour: C.mid });
  // The torn edge of the skin, peeled up.
  for (let i = 0; i < 4; i++) {
    const [x, y] = along(0.1 + i * 0.26, -3);
    const z = floor + high * (0.5 + chance(seed, i, 43) * 0.6);
    const out = (chance(seed, i, 47) - 0.3) * reach;
    beam(m, [x, y, floor + high * 0.4], [x + nx * out, y + ny * out, z], Math.min(at.w, at.d) * 0.1, 3, { colour: i % 2 ? colour : C.mid });
  }
  // What fell, heaped at the foot.
  for (let i = 0; i < 6; i++) {
    const [x, y] = along(0.1 + chance(seed, i, 44) * 0.8, reach * chance(seed, i, 45) * 1.1);
    chunk(m, x, y, floor - 1, 6 + chance(seed, i, 46) * 8, seed + i * 7, colour);
  }
}

/** A lump of broken building. */
export function chunk(m: MeshBuilder, x: number, y: number, z: number, size: number, seed: number, colour: number): void {
  const pick = chance(seed, 51);
  const paint = { colour: pick < 0.22 ? C.steel : pick < 0.55 ? C.mid : pick < 0.62 ? C.pale : pick < 0.86 ? C.dark : colour };
  const a = chance(seed, 52) * Math.PI;
  const l = size * 0.7, w = size * (0.25 + chance(seed, 53) * 0.25);
  const at = (i: number, j: number): Flat => [x + Math.cos(a) * l * i - Math.sin(a) * w * j, y + Math.sin(a) * l * i + Math.cos(a) * w * j];
  m.prism([at(-1, -1), at(1, -0.5), at(0.6, 1), at(-0.8, 0.8)], z, z + size * (0.25 + chance(seed, 54) * 0.4), paint);
}

/** `count` lumps about the pad, most of them near the edges of the tiles. The first ones are the same whatever the count. */
export function rubble(m: MeshBuilder, tiles: readonly (readonly [number, number])[], count: number, seed: number, scale = 1): void {
  for (let i = 0; i < count; i++) {
    const [tx, ty] = tiles[Math.floor(chance(seed, i, 61) * tiles.length)];
    const a = chance(seed, i, 62) * 2 - 1, b = (chance(seed, i, 63) < 0.5 ? -1 : 1) * (0.55 + chance(seed, i, 64) * 0.45);
    const flip = chance(seed, i, 65) < 0.5;
    const x = tx + 50 + 38 * (flip ? b : a), y = ty + 50 + 38 * (flip ? a : b);
    const size = (7 + chance(seed, i, 66) * 11) * scale;
    chunk(m, x, y, BASE - 1, size, seed * 31 + i, owner);
    if (i % 4 === 1) beam(m, [x - size, y + size * 0.3, BASE + 1], [x + size, y - size * 0.4, BASE + 6 + size * 0.4], 3, 3, { colour: C.pale });
  }
}

/** A flat, ragged burn mark. */
export function soot(m: MeshBuilder, x: number, y: number, r: number, z: number, seed: number): void {
  m.face(jagged(x, y, r, seed, 7).map((p): Point => [p[0], p[1], z]), [0, 0, 1], { colour: SOOT, rim: false });
}

/** A jagged dark crack on a flat top, from one point to another. */
export function crack(m: MeshBuilder, x0: number, y0: number, x1: number, y1: number, z: number, seed: number): void {
  const n = 4;
  const at = (i: number): [number, number] => {
    const t = i / n, off = i === 0 || i === n ? 0 : (chance(seed, i, 71) - 0.5) * 16;
    return [x0 + (x1 - x0) * t + off, y0 + (y1 - y0) * t - off];
  };
  for (let i = 0; i < n; i++) {
    const a = at(i), b = at(i + 1);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const sx = (-(b[1] - a[1]) / len) * 1.8, sy = ((b[0] - a[0]) / len) * 1.8;
    m.face([[a[0] + sx, a[1] + sy, z], [b[0] + sx, b[1] + sy, z], [b[0] - sx, b[1] - sy, z], [a[0] - sx, a[1] - sy, z]], [0, 0, 1], { colour: SOOT, rim: false });
  }
}

/** A stub of wall or frame, its top broken off on the slant. */
export function stump(m: MeshBuilder, x0: number, y0: number, x1: number, y1: number, thick: number, z: number, high0: number, high1: number, paint: Paint): void {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const sx = (-(y1 - y0) / len) * thick * 0.5, sy = ((x1 - x0) / len) * thick * 0.5;
  const foot: Point[] = [[x0 + sx, y0 + sy, z], [x1 + sx, y1 + sy, z], [x1 - sx, y1 - sy, z], [x0 - sx, y0 - sy, z]];
  const heights = [high0, high1, high1, high0];
  const top = foot.map((p, i): Point => [p[0], p[1], z + heights[i]]);
  const outs: Point[] = [[sx, sy, 0], [x1 - x0, y1 - y0, 0], [-sx, -sy, 0], [x0 - x1, y0 - y1, 0]];
  for (let i = 0; i < 4; i++) m.face([foot[i], foot[(i + 1) % 4], top[(i + 1) % 4], top[i]], outs[i], paint);
  m.face(top, [0, 0, 1], { colour: C.mid });
}

/** What is left of a piece of a building after it is wrecked: broken walls round its lot, bent frames and a heap. */
export function ruin(m: MeshBuilder, at: Box, tall: number, seed: number): void {
  const { x, y, w, d } = at;
  const hw = w * 0.44, hd = d * 0.44;
  const sides: readonly (readonly [number, number, number, number])[] = [[-1, -1, 1, -1], [-1, -1, -1, 1], [1, -1, 1, 1], [-1, 1, 1, 1]];
  soot(m, x, y, Math.min(w, d) * 0.5, BASE + 0.6, seed);
  sides.forEach(([ax, ay, bx, by], i) => {
    if (chance(seed, i, 81) < 0.22) return;
    const from = chance(seed, i, 82) * 0.3, to = 0.6 + chance(seed, i, 83) * 0.4;
    const at2 = (t: number): [number, number] => [x + hw * (ax + (bx - ax) * t), y + hd * (ay + (by - ay) * t)];
    const [x0, y0] = at2(from), [x1, y1] = at2(to);
    // The front wall lies lowest, so that the inside shows.
    const high = tall * (i === 3 ? 0.4 : 1);
    stump(m, x0, y0, x1, y1, Math.min(9, Math.min(w, d) * 0.14), BASE - 1, high * (0.3 + chance(seed, i, 84) * 0.7), high * (0.15 + chance(seed, i, 85) * 0.5), { colour: i % 2 ? C.mid : C.dark });
  });
  // Frames, twisted over.
  for (let i = 0; i < 2; i++) {
    const sx = i ? 1 : -1;
    const px = x + sx * hw * 0.8, py = y - hd * 0.7;
    const top = BASE + tall * (1 + chance(seed, i, 86) * 0.6);
    const mx = px - sx * hw * chance(seed, i, 87) * 0.9, my = py + hd * chance(seed, i, 88);
    beam(m, [px, py, BASE], [(px + mx) / 2, (py + my) / 2, top], 4.5, 4.5, { colour: C.steel });
    beam(m, [(px + mx) / 2, (py + my) / 2, top], [mx, my, BASE + tall * 0.4], 3.5, 3.5, { colour: C.mid });
  }
  for (let i = 0; i < 5; i++) {
    chunk(m, x + (chance(seed, i, 89) - 0.5) * w * 0.6, y + (chance(seed, i, 90) - 0.5) * d * 0.6, BASE - 1 + (i % 2) * 3, Math.min(20, Math.min(w, d) * (0.16 + chance(seed, i, 91) * 0.16)), seed + i * 13, i === 0 ? ownerDim : C.dark);
  }
}

/** Three to six small loose meshes that match a building, each about its own middle and lying on z = 0: what flies off it. */
export function looseBuildingParts(parts: readonly string[], seed: number): Mesh[] {
  const mods = parts.map((id) => PARTS[id]).filter((d) => d && d.slot !== 'chassis');
  const has = (test: (slot: string, id: string) => boolean): boolean => mods.some((d) => test(d.slot, d.id));
  const panel = (colour: number) => (m: MeshBuilder): void => {
    m.prism([[-16, -11], [13, -12], [17, 8], [2, 13], [-15, 9]], 0, 4, { colour, surface: Surface.Plates });
    beam(m, [-12, 2, 5], [10, -5, 5], 2.5, 2.5, { colour: C.pale });
  };
  const girder = (m: MeshBuilder): void => {
    beam(m, [-24, 0, 3], [6, 0, 3], 6, 6, { colour: C.steel });
    beam(m, [6, 0, 3], [22, 7, 9], 5, 5, { colour: C.pale });
    for (const x of [-18, -6]) beam(m, [x, -7, 3], [x + 6, 7, 3], 3, 3, { colour: C.mid });
  };
  const own: ((m: MeshBuilder) => void)[] = [];
  if (has((_, id) => id === 'solar.panel')) {
    own.push((m) => {
      m.box(-18, -12, 16, 12, 0, 3, { colour: C.pale });
      m.box(-15, -9, -1, 9, 2, 4, { colour: CELL });
      m.box(2, -9, 13, 9, 2, 4, { colour: CELL });
    });
  }
  if (has((slot) => slot === 'depot')) {
    own.push((m) => {
      m.drum(0, 0, 15, 0, 6, { colour: C.pale, chamfer: 4 }, 10);
      m.drum(0, 0, 7, 5, 10, { colour: C.ore, chamfer: 2 }, 8);
    });
  }
  if (has((slot, id) => slot === 'factory' || id.startsWith('steam'))) {
    own.push((m) => {
      tube(m, -15, 13, 0, 9, 9, { colour: C.mid }, 8);
      tube(m, -4, 3, 0, 9, 10.5, { colour: C.gold }, 8);
    });
  }
  if (has((slot) => slot === 'radar')) own.push((m) => m.prism([[-14, -6], [2, -14], [15, -3], [8, 11], [-8, 9]], 0, 4, { colour: C.white, chamfer: 2 }));
  if (has((slot) => slot === 'antenna' || slot === 'charger' || slot === 'comms')) {
    own.push((m) => {
      beam(m, [-20, 0, 3], [14, 0, 3], 5, 5, { colour: C.pale });
      block(m, 16, 0, 0, 7, 8, 8, { colour: has((slot) => slot === 'charger') ? C.green : C.lens });
    });
  }
  if (has((slot) => slot === 'weapon')) {
    own.push((m) => {
      tube(m, -18, 18, 0, 5, 5, { colour: C.dark }, 8);
      block(m, -16, 0, 0, 11, 12, 13, { colour: owner, chamfer: 3 });
    });
  }
  const list: ((m: MeshBuilder) => void)[] = [panel(owner), girder, ...own, panel(C.steel), (m) => chunk(m, 0, 0, 0, 24, seed + 5, C.mid)];
  const count = Math.max(3, Math.min(6, 3 + Math.floor(chance(seed, 95) * 4)));
  // The first two always: owner colour and a girder; then what suits the design.
  return list.slice(0, count).map((draw) => {
    const made = mesh(draw);
    return { vertices: made.vertices.slice(), count: made.count };
  });
}
