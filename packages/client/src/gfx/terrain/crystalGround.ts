/**
 * The ground round matter crystals: a crust of faintly lit green mineral with small shards, chips and low crusts on it, joined
 * between crystals close enough to read as one field (`crystalField.ts`). Pure. Split into square chunks, each with a `key`, so
 * that a change to one crystal rebuilds only the chunks it reaches.
 *
 * The crust is a see-through layer (`ModelOptions.decal`) over a grid of half tiles: each point carries how thick the mineral
 * is and how much life is left in it, and the shader breaks it into plates from the world position, so nothing repeats and
 * there is no seam. What lies on it is ordinary solid mesh, nowhere above 12 model units.
 */
import { FIELD_CORE, FIELD_SKIRT, buildField, scatterShards, type CrystalField } from '../../crystalField';
import type { Budget } from '../lod/budget';
import { mesh, type Flat, type GlowSpot, type Mesh, type MeshBuilder, type Point } from '../scene';
import { TerrainSurface, Writer, type Vertex } from './model';

/** Tiles to a side of a chunk, and between the grid points of the crust. */
export const CRYSTAL_CHUNK = 16;
const STEP = 0.5;

export interface CrystalChunk {
  /** Top left, tiles: where the instances of both meshes go (heading 0). */
  readonly x: number;
  readonly y: number;
  /** The same key means the same meshes. */
  readonly key: string;
  /** The crust: add with `{ decal: true }`. */
  readonly ground: Mesh;
  /** The shards, chips and crusts lying on it (may be empty). */
  readonly litter: Mesh;
  readonly glows: GlowSpot[];
}

export interface CrystalGround {
  readonly chunks: CrystalChunk[];
  /** The budget ran out: some chunks are as they were, or not there yet. */
  readonly pending: boolean;
}

export interface CrystalGroundOptions {
  /** True on tiles the crust may lie on (open ground); left out, everywhere. */
  readonly open?: (x: number, y: number) => boolean;
  /** An earlier result for the same seed and ground: chunks that have not changed are taken from it, the same objects. */
  readonly previous?: CrystalGround;
  /** Builds chunks only as far as this goes. */
  readonly budget?: Budget;
}

/** Outlines a patch can have: (waves round it, their height, where they start), two or three each. */
export const PATCH_VARIANTS: readonly (readonly (readonly [number, number, number])[])[] = [
  [[2, 0.16, 0.4], [5, 0.07, 1.9]],
  [[3, 0.17, 2.1], [7, 0.06, 0.3]],
  [[1, 0.14, 1.2], [4, 0.11, 4.0], [6, 0.05, 2.0]],
  [[2, 0.22, 5.0], [3, 0.08, 0.9]],
  [[4, 0.15, 0.2], [5, 0.08, 3.3]],
  [[1, 0.18, 3.9], [3, 0.12, 5.6], [8, 0.04, 1.0]],
];
/** A patch reaches no further than this many times `FIELD_SKIRT`. */
const BULGE = 1.35;

function hash(a: number, b: number, c: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** 1 at `from` and below, 0 at `to` and above, smoothly. */
function fall(d: number, from: number, to: number): number {
  const t = Math.min(1, Math.max(0, (d - from) / (to - from)));
  return 1 - t * t * (3 - 2 * t);
}

interface Node {
  readonly x: number;
  readonly y: number;
  readonly fill: number;
  readonly lone: boolean;
}

/** A piece of litter: where (tiles), how big (tiles), turned, and what is left in the crystal it came from. */
interface Bit {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly angle: number;
  readonly fill: number;
}

const ALONE: CrystalField = { links: new Int32Array(0), member: Uint8Array.of(1) };
const BRIDGE: CrystalField = { links: Int32Array.of(0, 1), member: Uint8Array.of(0, 0) };

/** `fill` is 0 to 1 for each crystal: what is left of it (0 leaves dead, dusty ground). */
export function buildCrystalField(xs: ArrayLike<number>, ys: ArrayLike<number>, fill: ArrayLike<number>, seed: number, options: CrystalGroundOptions = {}): CrystalGround {
  const { open, previous, budget } = options;
  let pending = false;
  const field = buildField(xs, ys);
  const nodes: Node[] = [];
  for (let i = 0; i < xs.length; i++) nodes.push({ x: xs[i], y: ys[i], fill: Math.min(1, Math.max(0, fill[i])), lone: !field.member[i] });

  // Which nodes and bridges reach into each chunk.
  const reach = FIELD_SKIRT * BULGE;
  const parts = new Map<string, { x: number; y: number; nodes: Node[]; links: [Node, Node][] }>();
  const touch = (x0: number, y0: number, x1: number, y1: number, add: (c: { nodes: Node[]; links: [Node, Node][] }) => void): void => {
    for (let cy = Math.floor((y0 - reach) / CRYSTAL_CHUNK); cy <= Math.floor((y1 + reach) / CRYSTAL_CHUNK); cy++) {
      for (let cx = Math.floor((x0 - reach) / CRYSTAL_CHUNK); cx <= Math.floor((x1 + reach) / CRYSTAL_CHUNK); cx++) {
        if (cx < 0 || cy < 0) continue;
        const k = `${cx},${cy}`;
        let c = parts.get(k);
        if (!c) parts.set(k, (c = { x: cx * CRYSTAL_CHUNK, y: cy * CRYSTAL_CHUNK, nodes: [], links: [] }));
        add(c);
      }
    }
  };
  for (const n of nodes) touch(n.x, n.y, n.x, n.y, (c) => c.nodes.push(n));
  for (let l = 0; l < field.links.length; l += 2) {
    const a = nodes[field.links[l]], b = nodes[field.links[l + 1]];
    touch(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y), (c) => c.links.push([a, b]));
  }

  const old = new Map(previous?.chunks.map((c) => [`${c.x / CRYSTAL_CHUNK},${c.y / CRYSTAL_CHUNK}`, c]));
  const chunks: CrystalChunk[] = [];
  for (const [at, part] of parts) {
    const name = (n: Node): string => `${n.x},${n.y},${n.fill.toFixed(3)},${n.lone ? 1 : 0}`;
    const key = `${seed}|${part.nodes.map(name).join(';')}|${part.links.map(([a, b]) => `${name(a)}-${name(b)}`).join(';')}`;
    const was = old.get(at);
    if (was?.key === key) chunks.push(was);
    else if (!budget) chunks.push(build(part.x, part.y, key, part.nodes, part.links));
    else if (budget.affords()) chunks.push(budget.run(() => build(part.x, part.y, key, part.nodes, part.links)));
    else {
      pending = true;
      if (was) chunks.push(was);
    }
  }
  return { chunks, pending };

  function build(cx: number, cy: number, key: string, near: Node[], links: [Node, Node][]): CrystalChunk {
    const side = CRYSTAL_CHUNK / STEP + 1;
    /** What is not crust, what is left in it (weighted) and the weights. */
    const bare = new Float32Array(side * side).fill(1), life = new Float32Array(side * side), weight = new Float32Array(side * side);
    /** Every grid point of the chunk within a box (tiles). */
    const over = (x0: number, y0: number, x1: number, y1: number, f: (i: number, x: number, y: number) => void): void => {
      const i0 = Math.max(0, Math.ceil((x0 - cx) / STEP)), i1 = Math.min(side - 1, Math.floor((x1 - cx) / STEP));
      const j0 = Math.max(0, Math.ceil((y0 - cy) / STEP)), j1 = Math.min(side - 1, Math.floor((y1 - cy) / STEP));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * side + i, cx + i * STEP, cy + j * STEP);
    };
    const lay = (i: number, thick: number, left: number): void => {
      if (thick <= 0) return;
      bare[i] *= 1 - Math.min(0.995, thick);
      life[i] += thick * left;
      weight[i] += thick;
    };
    for (const n of near) {
      const salt = Math.round(n.x * 8) * 977 + Math.round(n.y * 8);
      const waves = PATCH_VARIANTS[Math.floor(hash(salt, seed, 1) * PATCH_VARIANTS.length)];
      const turn = hash(salt, seed, 2) * Math.PI * 2, mirror = hash(salt, seed, 3) < 0.5 ? -1 : 1;
      const size = (n.lone ? 0.62 : 1) * (0.72 + 0.28 * n.fill);
      over(n.x - reach, n.y - reach, n.x + reach, n.y + reach, (i, x, y) => {
        const a = Math.atan2(y - n.y, x - n.x) * mirror + turn;
        let r = 1;
        for (const [k, high, from] of waves) r += high * Math.sin(k * a + from);
        const d = Math.hypot(x - n.x, y - n.y) / (r * size);
        lay(i, fall(d, FIELD_CORE * 0.55, FIELD_SKIRT) * (0.7 + 0.3 * n.fill), n.fill);
      });
    }
    for (const [a, b] of links) {
      const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
      const salt = Math.round((a.x + b.x) * 4) * 977 + Math.round((a.y + b.y) * 4);
      // Bowed to one side, so a row of crystals does not make straight edges.
      const bow = (hash(salt, seed, 4) - 0.5) * 1.1;
      over(Math.min(a.x, b.x) - reach, Math.min(a.y, b.y) - reach, Math.max(a.x, b.x) + reach, Math.max(a.y, b.y) + reach, (i, x, y) => {
        const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / len2));
        const s = (bow * Math.sin(Math.PI * t)) / Math.sqrt(len2);
        const d = Math.hypot(x - (a.x + dx * t - dy * s), y - (a.y + dy * t + dx * s));
        const left = a.fill + (b.fill - a.fill) * t;
        lay(i, fall(d, FIELD_CORE * 0.3, FIELD_SKIRT * 0.82) * (0.62 + 0.3 * left), left);
      });
    }

    const out = new Writer();
    const isOpen = (x: number, y: number): boolean => !open || open(Math.floor(x), Math.floor(y));
    const thick = new Float32Array(side * side);
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const x = cx + i * STEP, y = cy + j * STEP;
        // Nothing at a point that touches a tile it may not lie on.
        const clear = !open || (isOpen(x - 0.01, y - 0.01) && isOpen(x + 0.01, y - 0.01) && isOpen(x - 0.01, y + 0.01) && isOpen(x + 0.01, y + 0.01));
        thick[j * side + i] = clear ? 1 - bare[j * side + i] : 0;
      }
    }
    const vertex = (i: number, j: number): Vertex => {
      const at = j * side + i;
      return [i * STEP, j * STEP, 0.008, 0, thick[at], weight[at] > 0 ? life[at] / weight[at] : 0];
    };
    for (let j = 0; j + 1 < side; j++) {
      for (let i = 0; i + 1 < side; i++) {
        const at = j * side + i;
        if (thick[at] + thick[at + 1] + thick[at + side] + thick[at + side + 1] <= 0.01) continue;
        if (!isOpen(cx + (i + 0.5) * STEP, cy + (j + 0.5) * STEP)) continue;
        out.quad(vertex(i, j), vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1), TerrainSurface.Mineral, 0, 0, 1);
      }
    }

    const bits = litter(near, links).filter((b) => b.x >= cx && b.x < cx + CRYSTAL_CHUNK && b.y >= cy && b.y < cy + CRYSTAL_CHUNK && isOpen(b.x, b.y) && !near.some((n) => Math.hypot(n.x - b.x, n.y - b.y) < 0.6));
    const glows: GlowSpot[] = [];
    for (const n of near) {
      if (n.fill > 0 && n.x >= cx && n.x < cx + CRYSTAL_CHUNK && n.y >= cy && n.y < cy + CRYSTAL_CHUNK) glows.push({ at: [(n.x - cx) * 100, (n.y - cy) * 100, 6], colour: 0x3fd99f, radius: 130, power: 0.05 + 0.09 * n.fill });
    }
    return { x: cx, y: cy, key, ground: out.mesh(), litter: mesh((m) => { for (const b of bits) piece(m, (b.x - cx) * 100, (b.y - cy) * 100, b); }), glows };
  }

  /** `scatterShards` for one crystal and one bridge at a time, so that a shard's place depends on nothing else. */
  function litter(near: Node[], links: [Node, Node][]): Bit[] {
    const bits: Bit[] = [];
    const take = (s: ReturnType<typeof scatterShards>, left: (i: number) => number): void => {
      for (let i = 0; i < s.x.length; i++) bits.push({ x: s.x[i], y: s.y[i], size: s.size[i], angle: s.angle[i], fill: left(i) });
    };
    for (const n of near) {
      // A lone crystal has a smaller patch, and its litter lies closer. A mined-out one keeps a few dead bits.
      const s = scatterShards([n.x], [n.y], ALONE, [n.fill > 0 ? n.fill * (n.lone ? 0.6 : 1) : 0.45]);
      if (n.lone) for (let i = 0; i < s.x.length; i++) [s.x[i], s.y[i]] = [n.x + (s.x[i] - n.x) * 0.65, n.y + (s.y[i] - n.y) * 0.65];
      take(s, () => n.fill);
    }
    for (const [a, b] of links) {
      const left = (a.fill + b.fill) / 2;
      const s = scatterShards([a.x, b.x], [a.y, b.y], BRIDGE);
      for (let i = 0; i < s.x.length; i++) {
        // Thinned as the two are mined, always the same ones first.
        if (hash(i, Math.round(s.x[i] * 64), seed + 5) < 0.3 + 0.6 * left) bits.push({ x: s.x[i], y: s.y[i], size: s.size[i], angle: s.angle[i], fill: left });
      }
    }
    return bits;
  }
}

/** One bit of litter at (x, y) model units: a leaning shard, a knot of chips, a flat crust or a splinter lying down. */
function piece(m: MeshBuilder, x: number, y: number, b: Bit): void {
  const r = b.size * 88, c = Math.cos(b.angle), s = Math.sin(b.angle);
  const dead = b.fill <= 0;
  const body = dead ? 0x4b4d50 : 0x3f8f74, lit = dead ? 0x6a6b6d : 0x74c9a6, glow = dead ? 0 : 0.1 + 0.1 * b.fill;
  const at = (along: number, across: number, z: number): Point => [x + c * along - s * across, y + s * along + c * across, z];
  /** A small pointed crystal: `n` sides about its foot, its tip pushed off along its angle. */
  const spike = (px: number, py: number, radius: number, high: number, lean: number): void => {
    const tip: Point = [px + c * lean, py + s * lean, high];
    for (let k = 0; k < 4; k++) {
      const a0 = b.angle + (k / 4) * Math.PI * 2, a1 = b.angle + ((k + 1) / 4) * Math.PI * 2, mid = (a0 + a1) / 2;
      const p: Point = [px + Math.cos(a0) * radius, py + Math.sin(a0) * radius, 0], q: Point = [px + Math.cos(a1) * radius, py + Math.sin(a1) * radius, 0];
      m.face([p, q, tip], [Math.cos(mid), Math.sin(mid), 0.6], { colour: k % 2 ? body : lit, glow, rim: false });
    }
  };
  const kind = Math.floor((b.angle * 37) % 4);
  if (kind === 0) spike(x, y, r * 0.45, Math.min(12, r * 0.85), r * 0.55);
  else if (kind === 1) {
    for (const [along, across, k] of [[0, 0, 1], [0.8, 0.5, 0.65], [-0.3, 0.9, 0.5]]) {
      const [px, py] = at(along * r, across * r, 0);
      spike(px, py, r * 0.36 * k, Math.min(9, r * 0.55 * k), r * 0.2);
    }
  } else if (kind === 2) {
    const outline: Flat[] = [];
    for (let k = 0; k < 6; k++) {
      const a = b.angle + (k / 6) * Math.PI * 2, rr = r * (0.55 + 0.4 * ((k * 5) % 3) * 0.5);
      outline.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
    }
    m.prism(outline, 0, 3, { colour: dead ? 0x3c3d40 : 0x2c5d50, glow: glow * 0.5, rim: false });
    spike(x, y, r * 0.22, Math.min(8, r * 0.5), 0);
  } else {
    const a = at(-r, 0, 0.8), t = at(r * 1.1, 0, 1.5), l = at(-r * 0.2, -r * 0.34, 1), rr = at(-r * 0.2, r * 0.34, 1), top = at(-r * 0.1, 0, Math.min(7, r * 0.4));
    for (const [p, q, colour] of [[a, l, lit], [l, t, lit], [t, rr, body], [rr, a, body]] as const) m.face([p, q, top], [(p[0] + q[0]) / 2 - x, (p[1] + q[1]) / 2 - y, r], { colour, glow, rim: false });
  }
}
