/**
 * Where the cables of the power links lie. Pure: the look is `gfx/match/cables.ts` (3D) and `Renderer.drawLinks` (flat).
 *
 * A link only says which two buildings are joined. The cable finds its own way with the units' pathfinder, on a small piece of
 * the map round the two, so it goes round other buildings, rock and liquid, and lies in loose bends where there is room.
 * Where there is no dry way of a sensible length it is strung straight across on poles instead. Only for show: the links and
 * what they carry are the engine's (`powerLinks`). All positions are in tiles; `z` is height above the ground.
 */
import { DRY, findPath, liquidKind, Terrain } from '@wst/engine';
import { levelHeight, rockLevel } from './gfx/terrain/model';

/** One of the two buildings: its footprint, and how high a raised cable is fixed if it has a mast (else its wall is used). */
export interface CableEnd {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly shape?: readonly string[] | null;
  readonly mast?: number;
}

export interface Pole {
  readonly x: number;
  readonly y: number;
  /** Its foot. */
  readonly z: number;
  /** The way the cable runs. */
  readonly heading: number;
}

export interface Cable {
  /** x, y, z of each point, from the first building to the second. */
  readonly points: Float32Array;
  /** How far along the cable (seen from above) each point is. */
  readonly along: Float32Array;
  readonly length: number;
  /** Strung on poles rather than lying on the ground. */
  readonly raised: boolean;
  readonly poles: readonly Pole[];
}

/** Tiles of map round the two buildings that a cable may use: it bounds the search, however big the map. */
const MARGIN = 3;
/** Tiles between the points of a cable. */
const STEP = 0.2;
/** A way round longer than this many times the straight line, plus a little, is not taken: the cable goes over. */
const DETOUR = 2;
const DETOUR_EXTRA = 2;
/** How far a loose cable strays from its path, at most, and what it keeps clear of anything beside it. */
const SLACK = 0.42;
const CLEARANCE = 0.14;
/** Points a cable runs on under the edge of a building, so that it meets the model. */
const TUCK = 2;
/** The height of a pole's insulator above its foot, the distance between poles, and what is left under a cable over rock. */
export const POLE_HEIGHT = 0.9;
const SPAN = 2.6;
const HEADROOM = 0.15;
/** How high a raised cable leaves a building without a mast, and what is allowed for a building in the way. */
const WALL_HEIGHT = 0.3;
const ROOF = 0.6;

const inside = (e: CableEnd, x: number, y: number): boolean => {
  const i = Math.floor(x) - e.x, j = Math.floor(y) - e.y;
  return i >= 0 && j >= 0 && i < e.size && j < e.size && (!e.shape || e.shape[j][i] === 'X');
};
const touching = (a: CableEnd, b: CableEnd): boolean => a.x <= b.x + b.size && b.x <= a.x + a.size && a.y <= b.y + b.size && b.y <= a.y + a.size;

function hash(a: number, b: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The piece of the map the search for a cable looks at. */
function windowOf(t: Terrain, a: CableEnd, b: CableEnd): { x0: number; y0: number; x1: number; y1: number } {
  return {
    x0: Math.max(0, Math.min(a.x, b.x) - MARGIN),
    y0: Math.max(0, Math.min(a.y, b.y) - MARGIN),
    x1: Math.min(t.width, Math.max(a.x + a.size, b.x + b.size) + MARGIN),
    y1: Math.min(t.height, Math.max(a.y + a.size, b.y + b.size) + MARGIN),
  };
}

/** A number for everything a cable depends on: while it stays the same the cable need not be laid again. */
export function cableKey(t: Terrain, a: CableEnd, b: CableEnd): number {
  let h = 17;
  for (const e of [a, b]) h = hash(hash(h, e.x * 4096 + e.y), e.size * 256 + Math.round((e.mast ?? 0) * 50));
  if (touching(a, b)) return h;
  const { x0, y0, x1, y1 } = windowOf(t, a, b);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * t.width + x;
      h = (Math.imul(h, 31) + (t.occupied[i] ? 1 : 0) + t.passable[i] * 2 + t.depth[i] * 4 + t.heights[i] * 64) | 0;
    }
  }
  return h;
}

/** A copy of the window without the two buildings, so that a path can start and end in the middle of them. */
function crop(t: Terrain, a: CableEnd, b: CableEnd): { map: Terrain; x0: number; y0: number } {
  const { x0, y0, x1, y1 } = windowOf(t, a, b);
  const w = x1 - x0, h = y1 - y0;
  const passable = new Uint8Array(w * h), heights = new Uint8Array(w * h), depth = new Uint8Array(w * h);
  const map = new Terrain(w, h, passable, heights, depth);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (y + y0) * t.width + x + x0, to = y * w + x;
      passable[to] = t.passable[from];
      heights[to] = t.heights[from];
      depth[to] = t.depth[from];
      const own = inside(a, x + x0, y + y0) || inside(b, x + x0, y + y0);
      map.occupied[to] = !own && t.occupied[from] ? 1 : 0;
    }
  }
  return { map, x0, y0 };
}

const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** Points `STEP` apart along the corners given (x, y, ...), each corner rounded off by at most half a tile. */
function resample(corners: readonly number[]): number[] {
  const line: number[] = [corners[0], corners[1]];
  for (let i = 2; i + 3 < corners.length; i += 2) {
    const x = corners[i], y = corners[i + 1];
    const cut = (ox: number, oy: number): [number, number] => {
      const l = Math.hypot(ox - x, oy - y) || 1, k = Math.min(0.5, l / 2) / l;
      return [x + (ox - x) * k, y + (oy - y) * k];
    };
    const [ax, ay] = cut(corners[i - 2], corners[i - 1]), [bx, by] = cut(corners[i + 2], corners[i + 3]);
    for (let k = 0; k <= 4; k++) {
      const t = k / 4, u = 1 - t;
      line.push(u * u * ax + 2 * u * t * x + t * t * bx, u * u * ay + 2 * u * t * y + t * t * by);
    }
  }
  line.push(corners[corners.length - 2], corners[corners.length - 1]);
  let total = 0;
  for (let i = 2; i < line.length; i += 2) total += Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]);
  const n = Math.max(1, Math.round(total / STEP)), step = total / n;
  const out: number[] = [line[0], line[1]];
  let done = 0, want = step;
  for (let i = 2; i < line.length; i += 2) {
    const dx = line[i] - line[i - 2], dy = line[i + 1] - line[i - 1], l = Math.hypot(dx, dy);
    while (l > 0 && want <= done + l + 1e-9 && out.length / 2 < n) {
      const t = (want - done) / l;
      out.push(line[i - 2] + dx * t, line[i - 1] + dy * t);
      want += step;
    }
    done += l;
  }
  out.push(line[line.length - 2], line[line.length - 1]);
  return out;
}

function finish(points: Float32Array, raised: boolean, poles: readonly Pole[]): Cable {
  const n = points.length / 3;
  const along = new Float32Array(n);
  for (let i = 1; i < n; i++) along[i] = along[i - 1] + Math.hypot(points[i * 3] - points[i * 3 - 3], points[i * 3 + 1] - points[i * 3 - 2]);
  return { points, along, length: along[n - 1], raised, poles };
}

/** Lays loose bends into a path, as wide as what lies beside it allows. */
function slacken(path: number[], free: (x: number, y: number) => boolean, seed: number): Float32Array {
  const n = path.length / 2;
  const total = (n - 1) * STEP;
  const amplitude = Math.min(SLACK, total * 0.12);
  const p1 = ((seed & 1023) / 1024) * Math.PI * 2, p2 = (((seed >>> 10) & 1023) / 1024) * Math.PI * 2;
  const wave = 3.2 + ((seed >>> 20) & 255) / 200;
  const offset = new Float32Array(n), nx = new Float32Array(n), ny = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1) * 2, b = Math.min(n - 1, i + 1) * 2;
    const dx = path[b] - path[a], dy = path[b + 1] - path[a + 1], l = Math.hypot(dx, dy) || 1;
    nx[i] = -dy / l;
    ny[i] = dx / l;
    const s = i * STEP;
    const want = amplitude * smooth(Math.min(s, total - s) / 0.9 - 0.15) * (0.75 * Math.sin((s / wave) * Math.PI * 2 + p1) + 0.35 * Math.sin((s / wave) * Math.PI * 3.1 + p2));
    // As far that way as it is clear, with a little to spare.
    const way = Math.sign(want), far = Math.abs(want);
    let room = 0;
    while (room < far && free(path[i * 2] + nx[i] * way * (room + 0.05 + CLEARANCE), path[i * 2 + 1] + ny[i] * way * (room + 0.05 + CLEARANCE))) room += 0.05;
    offset[i] = way * Math.min(room, far);
  }
  // Where it was held back, ease into it: no point is further out than the slope from its neighbours allows.
  for (let i = 1; i < n; i++) offset[i] = Math.min(Math.max(offset[i], offset[i - 1] - 0.18), offset[i - 1] + 0.18);
  for (let i = n - 2; i >= 0; i--) offset[i] = Math.min(Math.max(offset[i], offset[i + 1] - 0.18), offset[i + 1] + 0.18);
  // And round off what that leaves.
  for (let pass = 0; pass < 3; pass++) {
    let was = offset[0];
    for (let i = 1; i + 1 < n; i++) {
      const here = offset[i];
      offset[i] = (was + 2 * here + offset[i + 1]) / 4;
      was = here;
    }
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let x = path[i * 2] + nx[i] * offset[i], y = path[i * 2 + 1] + ny[i] * offset[i];
    if (!free(x, y)) {
      x = path[i * 2];
      y = path[i * 2 + 1];
    }
    out[i * 3] = x;
    out[i * 3 + 1] = y;
  }
  return out;
}

/** How high the ground or whatever is on it stands at a point, for a cable passing over. */
function groundAt(t: Terrain, x: number, y: number): number {
  const h = t.heightAt(x, y);
  return h > 0 ? levelHeight(rockLevel(h)) : t.occupied[y * t.width + x] ? ROOF : 0;
}

/** A foot for a pole on this tile, or undefined where none can stand: on a building, in lava or over a drop. */
function footAt(t: Terrain, x: number, y: number): number | undefined {
  if (!t.inBounds(x, y) || t.occupied[y * t.width + x]) return undefined;
  const h = t.heightAt(x, y);
  if (h > 0) return levelHeight(rockLevel(h));
  return liquidKind(t.depthAt(x, y)) > 2 ? undefined : 0;
}

/** A taut cable straight across, on poles wherever they can stand. */
function string(t: Terrain, a: CableEnd, b: CableEnd): Cable {
  const ax = a.x + a.size / 2, ay = a.y + a.size / 2, bx = b.x + b.size / 2, by = b.y + b.size / 2;
  const whole = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / whole, uy = (by - ay) / whole;
  // From the mast, or from just inside the wall.
  const wall = (e: CableEnd): number => Math.max(0, e.size / 2 / Math.max(Math.abs(ux), Math.abs(uy)) - 0.2);
  const from = a.mast === undefined ? wall(a) : 0, to = whole - (b.mast === undefined ? wall(b) : 0);
  const heading = Math.atan2(uy, ux);

  const wanted: number[] = [];
  const first = wall(a) + 0.7, last = whole - wall(b) - 0.7;
  const spans = Math.max(1, Math.ceil((last - first) / SPAN));
  for (let i = 0; i <= spans; i++) wanted.push(first + ((last - first) * i) / spans);
  const poles: Pole[] = [];
  const holds: [number, number][] = [[from, a.mast ?? WALL_HEIGHT]];
  let before = from;
  wanted.forEach((want, i) => {
    // A mast close by does the work of the first or the last pole.
    if ((i === 0 && a.mast !== undefined) || (i === spans && b.mast !== undefined)) return;
    for (let k = 0; k < 13; k++) {
      const d = want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.15;
      const x = ax + ux * d, y = ay + uy * d;
      if (d < before + (i ? 0.9 : 0.3) || d > to - 0.3) continue;
      const z = footAt(t, Math.floor(x), Math.floor(y));
      if (z === undefined) continue;
      poles.push({ x, y, z, heading });
      holds.push([d, z + POLE_HEIGHT]);
      before = d;
      return;
    }
  });
  holds.push([to, b.mast ?? WALL_HEIGHT]);

  const out: number[] = [];
  for (let h = 0; h + 1 < holds.length; h++) {
    const [d0, z0] = holds[h], [d1, z1] = holds[h + 1];
    const span = d1 - d0, n = Math.max(1, Math.round(span / STEP)), sag = Math.min(0.3, span * span * 0.012);
    for (let i = h ? 1 : 0; i <= n; i++) {
      const k = i / n, d = d0 + span * k;
      const x = ax + ux * d, y = ay + uy * d;
      let z = z0 + (z1 - z0) * k - sag * 4 * k * (1 - k);
      if (i > 0 && i < n && !inside(a, x, y) && !inside(b, x, y)) z = Math.max(z, groundAt(t, Math.floor(x), Math.floor(y)) + HEADROOM);
      out.push(x, y, z);
    }
  }
  return finish(new Float32Array(out), true, poles);
}

/** The cable between two linked buildings. The same buildings on the same ground always get the same one. */
export function layCable(t: Terrain, a: CableEnd, b: CableEnd): Cable {
  const ax = a.x + a.size / 2, ay = a.y + a.size / 2, bx = b.x + b.size / 2, by = b.y + b.size / 2;
  if (touching(a, b)) {
    // Side by side: a short hump of cable over the seam, where the two share the most of it.
    const mid = (p: number, s: number, q: number, r: number): number => (Math.max(p, q) + Math.min(p + s, q + r)) / 2;
    const sx = mid(a.x, a.size, b.x, b.size), sy = mid(a.y, a.size, b.y, b.size);
    const l = Math.hypot(bx - ax, by - ay) || 1;
    const sideways = Math.max(a.x, b.x) === Math.min(a.x + a.size, b.x + b.size), upright = Math.max(a.y, b.y) === Math.min(a.y + a.size, b.y + b.size);
    const ux = sideways === upright ? (bx - ax) / l : sideways ? Math.sign(bx - ax) : 0, uy = sideways === upright ? (by - ay) / l : upright ? Math.sign(by - ay) : 0;
    const out = new Float32Array(7 * 3);
    for (let i = 0; i < 7; i++) {
      const k = i / 3 - 1;
      out.set([sx + ux * k * 0.4, sy + uy * k * 0.4, 0.1 + 0.16 * (1 - k * k)], i * 3);
    }
    return finish(out, false, []);
  }

  const { map, x0, y0 } = crop(t, a, b);
  const cx = Math.floor(ax) - x0, cy = Math.floor(ay) - y0, gx = Math.floor(bx) - x0, gy = Math.floor(by) - y0;
  const way = findPath(map, cx, cy, gx, gy, DRY);
  if (way.length && way[way.length - 2] === gx && way[way.length - 1] === gy) {
    const corners = [ax, ay];
    for (let i = 0; i + 2 < way.length; i += 2) corners.push(way[i] + x0 + 0.5, way[i + 1] + y0 + 0.5);
    corners.push(bx, by);
    const line = resample(corners);
    const n = line.length / 2;
    let first = 0, last = n - 1;
    for (let i = 0; i < n; i++) if (inside(a, line[i * 2], line[i * 2 + 1])) first = i;
    for (let i = n - 1; i > first; i--) if (inside(b, line[i * 2], line[i * 2 + 1])) last = i;
    const gapX = Math.max(0, b.x - a.x - a.size, a.x - b.x - b.size), gapY = Math.max(0, b.y - a.y - a.size, a.y - b.y - b.size);
    if ((last - first) * STEP <= Math.hypot(gapX, gapY) * DETOUR + DETOUR_EXTRA) {
      const path = line.slice(Math.max(0, first - TUCK) * 2, (Math.min(n - 1, last + TUCK) + 1) * 2);
      const free = (x: number, y: number): boolean => map.enterable(Math.floor(x) - x0, Math.floor(y) - y0, 0, 0);
      return finish(slacken(path, free, hash(a.x * 4096 + a.y, b.x * 4096 + b.y)), false, []);
    }
  }
  return string(t, a, b);
}

/** The point `d` tiles along a cable, into `out`. */
export function pointAt(c: Cable, d: number, out: { x: number; y: number; z: number }): void {
  const { points, along } = c;
  let lo = 0, hi = along.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (along[mid] <= d) lo = mid;
    else hi = mid;
  }
  const span = along[hi] - along[lo];
  const k = span > 0 ? Math.min(1, Math.max(0, (d - along[lo]) / span)) : 0;
  out.x = points[lo * 3] + (points[hi * 3] - points[lo * 3]) * k;
  out.y = points[lo * 3 + 1] + (points[hi * 3 + 1] - points[lo * 3 + 1]) * k;
  out.z = points[lo * 3 + 2] + (points[hi * 3 + 2] - points[lo * 3 + 2]) * k;
}
