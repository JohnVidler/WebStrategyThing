/**
 * A level's terrain as meshes for the scene renderer. Pure: the same terrain and seed give the same bytes, and nothing here
 * needs a DOM, so it runs in Node tests.
 *
 * Every cell is a polygon on one shared lattice of points (cell corners, edge middles). Points on a boundary between unlike
 * cells are nudged (corners cut, straight runs made uneven, staircases turned into diagonals) by less than a quarter tile,
 * so the shapes follow the grid without looking like it, and the end of anything one cell wide is blunted. Where two neighbours differ in height a wall joins them: a bevelled
 * crest, then the face. Cells with nothing to say are merged into rectangles. Stone, ground and liquid detail is drawn by
 * the shader from the world position (`shaders.ts`), so it costs no triangles.
 *
 * The coarse version, for far zooms: two steps of rock, only cells' corners (cut to turn staircases into diagonals),
 * upright walls joined into long runs with a pale crest, and no rubble, boulders, pebbles or contour lines.
 */
import { CLIFF_HEIGHT, liquidKind, type Terrain } from '@wst/engine';
import { contourSegments } from '../../contours';
import { STRIDE } from '../../mothership/builder';
import type { GlowSpot, Mesh } from '../scene';

/** Tiles to a side of a chunk. */
export const CHUNK = 32;
/** Surfaces the mesh shader draws for terrain, after the mothership's own. */
export const TerrainSurface = { Ground: 9, Rock: 10, Wall: 11, Water: 12, Lava: 13, Void: 14, Mineral: 15 } as const;

export interface TerrainChunk {
  /** Top left, tiles: where an instance of the mesh goes (heading 0). */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly mesh: Mesh;
  /** In the mesh's model units. */
  readonly glows: GlowSpot[];
}

export interface TerrainModel {
  readonly chunks: TerrainChunk[];
  readonly triangles: number;
}

export type TerrainDetail = 'full' | 'coarse';

export interface TerrainOptions {
  readonly detail?: TerrainDetail;
}

/** The detail to draw at `ppt` CSS px per tile. Give the one in use, so that it does not flicker at the threshold. */
export function terrainDetail(ppt: number, was?: TerrainDetail): TerrainDetail {
  return ppt < (was === 'coarse' ? 15 : was === 'full' ? 13 : 14) ? 'coarse' : 'full';
}

// Levels, in order of height: void, water, lava, open ground, then four steps of rock.
const VOID = -3, WATER = -2, LAVA = -1, GROUND = 0;
/** Drawn height of each level in tiles, from VOID up. Rock of height 1 is a low step; a cliff's edge stands at level 3. */
const HEIGHT = [-0.9, -0.3, -0.2, 0, 0.34, 0.64, 0.94, 1.2];
export const levelHeight = (level: number): number => HEIGHT[level - VOID];
/** Rock height (1..9) to level. */
export const rockLevel = (h: number): number => (h <= 1 ? 1 : h === 2 ? 2 : h <= 4 ? 3 : 4);

export const COLOURS = {
  ground: 0x252e39,
  contour: 0x354157,
  rock: [0x404856, 0x4c5566, 0x586274, 0x657085],
  edge: 0x8a9bb5,
  cliff: 0xc8b48c,
  cliffWall: 0x6a6157,
  wall: 0x465061,
  bank: 0x4a535c,
  chasmLip: 0x868d9a,
  chasmWall: 0x5c6370,
  foot: 0x0b0f15,
} as const;

/** A vertex: tiles from the chunk's corner, colour, two numbers for the shader. */
export type Vertex = readonly [x: number, y: number, z: number, colour: number, u: number, v: number];

export class Writer {
  private buffer = new ArrayBuffer(1 << 18);
  private view = new DataView(this.buffer);
  count = 0;

  mesh(): Mesh {
    return { vertices: new Uint8Array(this.buffer.slice(0, this.count * STRIDE)), count: this.count };
  }

  /** `ox, oy, oz` points out of the face. */
  tri(a: Vertex, b: Vertex, c: Vertex, surface: number, ox: number, oy: number, oz: number, glow = 0): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-7) return;
    const k = (nx * ox + ny * oy + nz * oz < 0 ? -127 : 127) / len;
    nx *= k;
    ny *= k;
    nz *= k;
    if ((this.count + 3) * STRIDE > this.buffer.byteLength) {
      const bigger = new ArrayBuffer(this.buffer.byteLength * 2);
      new Uint8Array(bigger).set(new Uint8Array(this.buffer));
      this.buffer = bigger;
      this.view = new DataView(bigger);
    }
    const d = this.view;
    for (const p of [a, b, c]) {
      const o = this.count++ * STRIDE;
      for (let i = 0; i < 3; i++) d.setFloat32(o + i * 4, p[i] * 100, true);
      d.setInt8(o + 12, Math.round(nx));
      d.setInt8(o + 13, Math.round(ny));
      d.setInt8(o + 14, Math.round(nz));
      d.setInt8(o + 15, surface);
      d.setInt8(o + 16, 127);
      d.setUint8(o + 20, (p[3] >> 16) & 255);
      d.setUint8(o + 21, (p[3] >> 8) & 255);
      d.setUint8(o + 22, p[3] & 255);
      d.setUint8(o + 23, Math.round(glow * 255));
      // No ink rim: far from every edge.
      d.setFloat32(o + 24, 1e4, true);
      d.setFloat32(o + 28, p[4], true);
      d.setFloat32(o + 32, p[5], true);
    }
  }

  quad(a: Vertex, b: Vertex, c: Vertex, d: Vertex, surface: number, ox: number, oy: number, oz: number, glow = 0): void {
    this.tri(a, b, c, surface, ox, oy, oz, glow);
    this.tri(a, c, d, surface, ox, oy, oz, glow);
  }
}

function hash(a: number, b: number, c: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const mix = (a: number, b: number, t: number): number => {
  let out = 0;
  for (const s of [16, 8, 0]) out |= Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s;
  return out;
};

const surfaceOf = (level: number): number =>
  level === VOID ? TerrainSurface.Void : level === WATER ? TerrainSurface.Water : level === LAVA ? TerrainSurface.Lava : level === GROUND ? TerrainSurface.Ground : TerrainSurface.Rock;
const colourOf = (level: number): number => (level > 0 ? COLOURS.rock[level - 1] : level === GROUND ? COLOURS.ground : level === WATER ? 0x2f8a9b : level === LAVA ? 0x3a1712 : 0x05070a);

export function buildTerrainModel(terrain: Terrain, seed: number, options: TerrainOptions = {}): TerrainModel {
  const builder = new TerrainBuilder(terrain, seed, options);
  builder.update();
  const chunks = Array.from({ length: builder.count }, (_, i) => builder.chunk(i));
  return { chunks, triangles: chunks.reduce((n, c) => n + c.mesh.count / 3, 0) };
}

/** How far from a changed cell anything drawn may follow it, tiles. */
const REACH = 2;

/**
 * The same model a chunk at a time, for a match: `update` reads the terrain and says which chunks no longer match it, and
 * `chunk` builds one. Each is the same, byte for byte, as `buildTerrainModel` makes it.
 */
export class TerrainBuilder {
  /** How many chunks there are. */
  readonly count: number;
  private readonly across: number;
  private readonly make: (out: Writer, glows: GlowSpot[], cx: number, cy: number, w: number, h: number) => void;
  private readonly read: () => number[] | 'all' | undefined;
  private readonly relay: (changed: number[] | 'all') => void;

  constructor(private readonly terrain: Terrain, seed: number, options: TerrainOptions = {}) {
    const coarse = options.detail === 'coarse';
    const W = terrain.width, H = terrain.height;
    this.across = Math.ceil(W / CHUNK);
    this.count = this.across * Math.ceil(H / CHUNK);
    const levels = new Int8Array(W * H);
    const depths = new Uint8Array(W * H);
    let built = false;
    /** The cells that are not as last read; 'all' the first time. */
    this.read = () => {
      const changed: number[] = [];
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = y * W + x, d = terrain.depthAt(x, y), kind = liquidKind(d), rise = kind ? 0 : terrain.heightAt(x, y);
          let lv = kind === 4 ? VOID : kind === 3 ? LAVA : kind ? WATER : rise > 0 ? rockLevel(rise) : GROUND;
          if (coarse && lv > 0) lv = lv <= 2 ? 1 : 3;
          if (lv === levels[i] && d === depths[i]) continue;
          depths[i] = d;
          levels[i] = lv;
          if (built) changed.push(i);
        }
      }
      if (!built) {
        built = true;
        return 'all';
      }
      return changed.length ? changed : undefined;
    };
    const clamp = (v: number, hi: number) => (v < 0 ? 0 : v > hi ? hi : v);
    /** The level of a cell; off the map it carries on as at the edge. */
    const level = (x: number, y: number): number => levels[clamp(y, H - 1) * W + clamp(x, W - 1)];

    // The lattice: point (i, j) is at (i / 2, j / 2) tiles, then nudged.
    const LW = 2 * W + 1, LH = 2 * H + 1;
    const nudge = new Float32Array(LW * LH * 2);
    const boundary = new Uint8Array(LW * LH);
    /** The cells that touch point (i, j), as [x, y, x, y, ...]. */
    const around = (i: number, j: number): number[] => {
      const xs = i % 2 ? [(i - 1) / 2] : [i / 2 - 1, i / 2];
      const ys = j % 2 ? [(j - 1) / 2] : [j / 2 - 1, j / 2];
      const out: number[] = [];
      for (const y of ys) for (const x of xs) out.push(x, y);
      return out;
    };
    const levelsAt = (i: number, j: number): number[] => {
      const cells = around(i, j);
      const out: number[] = [];
      for (let c = 0; c < cells.length; c += 2) out.push(level(cells[c], cells[c + 1]));
      return out;
    };
    /** Which split shapes a point: rock against the rest, else dry against liquid, else the highest step. */
    const cutOf = (here: number[]): number => {
      const top = Math.max(...here), low = Math.min(...here);
      return top > 0 && low <= 0 ? 1 : low < 0 && top >= 0 ? 0 : top;
    };
    // The map's own edge stays straight.
    const set = (i: number, j: number, dx: number, dy: number): void => {
      nudge[(j * LW + i) * 2] = i === 0 || i === LW - 1 ? 0 : dx;
      nudge[(j * LW + i) * 2 + 1] = j === 0 || j === LH - 1 ? 0 : dy;
    };
    const clear = (i: number, j: number): void => {
      const at = j * LW + i;
      nudge[at * 2] = nudge[at * 2 + 1] = boundary[at] = 0;
    };
    // Cells' corners first: cut one that sticks out, fill one that goes in.
    const corner = (i: number, j: number): void => {
      clear(i, j);
      // Most points have the same all round: seen without making any lists.
      const x = i / 2, y = j / 2, one = level(x, y);
      if (level(x - 1, y - 1) === one && level(x, y - 1) === one && level(x - 1, y) === one) return;
      const here = levelsAt(i, j);
      boundary[j * LW + i] = 1;
      const cut = cutOf(here);
      const inside = here.map((l) => l >= cut);
      const n = inside.filter(Boolean).length;
      if (n === 1 || n === 3) {
        const odd = inside.indexOf(n === 1);
        // A filled corner may go further than a cut one and stay as close to the true cells.
        const reach = (n === 1 ? 0.15 : 0.21) + hash(i, j, seed + 1) * (n === 1 ? 0.025 : 0.035);
        set(i, j, (odd % 2 ? 1 : -1) * reach, (odd > 1 ? 1 : -1) * reach);
      } else if (n === 2 && !coarse) {
        const wob = (hash(i, j, seed) - 0.5) * 0.18;
        if (inside[0] === inside[1]) set(i, j, 0, wob);
        else if (inside[0] === inside[2]) set(i, j, wob, 0);
      }
    };
    // Then the middles of the edges, which follow from their two ends.
    const middle = (i: number, j: number): void => {
      clear(i, j);
      const flat = i % 2 === 1;
      if (flat ? level((i - 1) / 2, j / 2 - 1) === level((i - 1) / 2, j / 2) : level(i / 2 - 1, (j - 1) / 2) === level(i / 2, (j - 1) / 2)) return;
      const here = levelsAt(i, j);
      boundary[j * LW + i] = 1;
      const cut = cutOf(here);
      /** The first of the two cells: the one above, or to the left. */
      const first = here[0] >= cut;
      const ax = flat ? i - 1 : i, ay = flat ? j : j - 1, bx = flat ? i + 1 : i, by = flat ? j : j + 1;
      const count = (x: number, y: number): number => levelsAt(x, y).filter((l) => l >= cut).length;
      const na = count(ax, ay), nb = count(bx, by);
      const k = flat ? 1 : 0;
      const ea = nudge[(ay * LW + ax) * 2 + k], eb = nudge[(by * LW + bx) * 2 + k];
      const wob = hash(i, j, seed) - 0.5;
      let d: number;
      // The end of a nub or of an inlet one cell wide is drawn back towards the middle, so it is blunt and not a point.
      if (na === 1 && nb === 1) d = first ? -0.16 : 0.16;
      else if (na === 3 && nb === 3) d = first ? 0.16 : -0.16;
      else if (ea || eb) d = (ea + eb) / 2 + wob * 0.07;
      else d = wob * 0.24;
      set(i, j, flat ? 0 : d, flat ? d : 0);
    };
    this.relay = (changed) => {
      if (changed === 'all') {
        for (let j = 0; j < LH; j += 2) for (let i = 0; i < LW; i += 2) corner(i, j);
        for (let j = 0; j < LH && !coarse; j++) for (let i = (j + 1) % 2; i < LW; i += 2) middle(i, j);
        return;
      }
      // Every corner the changed cells touch, then every middle that follows one of them.
      for (const c of changed) {
        const x = c % W, y = (c - x) / W;
        for (let j = 2 * y; j <= 2 * y + 2; j += 2) for (let i = 2 * x; i <= 2 * x + 2; i += 2) corner(i, j);
      }
      for (const c of changed) {
        if (coarse) break;
        const x = c % W, y = (c - x) / W;
        for (let j = Math.max(0, 2 * y - 1); j <= Math.min(LH - 1, 2 * y + 3); j++) {
          for (let i = Math.max(0, 2 * x - 1); i <= Math.min(LW - 1, 2 * x + 3); i++) if ((i + j) % 2) middle(i, j);
        }
      }
    };

    /** Unit direction from point (i, j) into the cells at `lv` or higher, or [0, 0] where nothing lower touches it. */
    const inward = (i: number, j: number, lv: number): [number, number] => {
      const cells = around(i, j);
      let x = 0, y = 0, lower = false;
      for (let c = 0; c < cells.length; c += 2) {
        const s = level(cells[c], cells[c + 1]) >= lv ? 1 : -1;
        if (s < 0) lower = true;
        x += s * Math.sign(cells[c] + 0.5 - i / 2);
        y += s * Math.sign(cells[c + 1] + 0.5 - j / 2);
      }
      const len = Math.hypot(x, y);
      return lower && len > 0 ? [x / len, y / len] : [0, 0];
    };
    /** How far the edge of a level stands back from its foot: climbable rock slopes, a cliff is nearly sheer. */
    const lean = (lv: number): number => (lv <= 0 ? 0.1 : lv === 1 ? 0.13 : lv === 2 ? 0.12 : 0.09);
    /** Where point (i, j) is for a cell of level `lv`. */
    const place = (i: number, j: number, lv: number): [number, number, number] => {
      const at = j * LW + i;
      let x = i / 2 + nudge[at * 2], y = j / 2 + nudge[at * 2 + 1], z = levelHeight(lv);
      if (boundary[at] && !coarse) {
        const [ix, iy] = inward(i, j, lv);
        if (i > 0 && i < LW - 1) x += ix * lean(lv);
        if (j > 0 && j < LH - 1) y += iy * lean(lv);
        // Rock edges are uneven in height too, which facets the tops beside them.
        if (lv > 0) z += (hash(i, j, seed + 7 + lv) - 0.5) * 0.1;
      }
      return [x, y, z];
    };

    /** Depth at a point (mean of the liquid cells touching it) and whether it is on a shore. */
    const liquidAt = (i: number, j: number, lv: number): [number, number] => {
      const cells = around(i, j);
      let sum = 0, n = 0, shore = 0;
      for (let c = 0; c < cells.length; c += 2) {
        if (level(cells[c], cells[c + 1]) === lv) {
          sum += depths[clamp(cells[c + 1], H - 1) * W + clamp(cells[c], W - 1)];
          n++;
        } else shore = 1;
      }
      return [n ? sum / n : 1, shore];
    };

    const bare = (x: number, y: number): boolean => level(Math.floor(x), Math.floor(y)) === GROUND;
    // The lines follow from the seed and the size alone; which of them show is asked of each as its chunk is built.
    const contours = coarse ? new Float32Array(0) : contourSegments(W, H, seed, () => true);
    const lines: number[][] = Array.from({ length: this.count }, () => []);
    for (let s = 0; s < contours.length; s += 4) {
      const mx = (contours[s] + contours[s + 2]) / 2, my = (contours[s + 1] + contours[s + 3]) / 2;
      if (mx >= 0 && my >= 0 && mx < W && my < H) lines[Math.floor(my / CHUNK) * this.across + Math.floor(mx / CHUNK)].push(s);
    }
    this.make = (out, glows, cx, cy, w, h) => {
      cells(out, glows, cx, cy, w, h);
      if (coarse) runs(out, cx, cy, w, h);
      else {
        walls(out, cx, cy, w, h);
        boulders(out, cx, cy, w, h);
        pebbles(out, cx, cy, w, h);
      }
      for (const s of lines[(cy / CHUNK) * this.across + cx / CHUNK]) {
        const [ax, ay, bx, by] = [contours[s], contours[s + 1], contours[s + 2], contours[s + 3]];
        // A line lies at ground height, so no part of it may hang over a pit or run into a wall's foot.
        if (![0, 0.25, 0.5, 0.75, 1].every((t) => bare(ax + (bx - ax) * t, ay + (by - ay) * t))) continue;
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const nx = (-(by - ay) / len) * 0.014, ny = ((bx - ax) / len) * 0.014;
        const v = (x: number, y: number): Vertex => [x - cx, y - cy, 0.002, COLOURS.contour, 0, 0];
        out.quad(v(ax + nx, ay + ny), v(bx + nx, by + ny), v(bx - nx, by - ny), v(ax - nx, ay - ny), TerrainSurface.Ground, 0, 0, 1);
      }
    };

    /** Every cell's top: merged rectangles where nothing is nudged, else a fan round its middle. */
    function cells(out: Writer, glows: GlowSpot[], cx: number, cy: number, w: number, h: number): void {
      const key = new Int32Array(w * h).fill(-1);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const gx = cx + x, gy = cy + y, lv = level(gx, gy), depth = depths[gy * W + gx];
          if (lv === LAVA && hash(gx, gy, seed + 3) < (coarse ? 0.1 : 0.4)) glows.push({ at: [(x + 0.5) * 100, (y + 0.5) * 100, levelHeight(LAVA) * 100 + 5], colour: 0xff6a20, radius: coarse ? 220 : 120, power: 0.3 });
          let plain = true;
          for (let j = 2 * gy; j <= 2 * gy + 2 && plain; j++) {
            for (let i = 2 * gx; i <= 2 * gx + 2; i++) {
              const at = j * LW + i;
              // Coarse straight edges are not nudged, so cells along them merge too; and it has no edge middles.
              if (coarse ? nudge[at * 2] !== 0 || nudge[at * 2 + 1] !== 0 : boundary[at]) plain = false;
              else if ((lv === WATER || lv === LAVA) && !(coarse && (i % 2 || j % 2)) && liquidAt(i, j, lv)[0] !== depth) plain = false;
            }
          }
          if (plain) key[y * w + x] = (lv - VOID) * 16 + (lv === WATER || lv === LAVA ? depth : 0);
          else fan(out, gx, gy, cx, cy, lv);
        }
      }
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const k = key[y * w + x];
          if (k < 0) continue;
          let across = 1, down = 1;
          while (x + across < w && key[y * w + x + across] === k) across++;
          grow: for (; y + down < h; down++) for (let i = 0; i < across; i++) if (key[(y + down) * w + x + i] !== k) break grow;
          for (let j = 0; j < down; j++) key.fill(-1, (y + j) * w + x, (y + j) * w + x + across);
          const lv = Math.floor(k / 16) + VOID;
          const v = (px: number, py: number): Vertex => [px, py, levelHeight(lv), colourOf(lv), k % 16, 0];
          out.quad(v(x, y), v(x + across, y), v(x + across, y + down), v(x, y + down), surfaceOf(lv), 0, 0, 1);
        }
      }
    }

    function fan(out: Writer, gx: number, gy: number, cx: number, cy: number, lv: number): void {
      const liquid = lv === WATER || lv === LAVA;
      if (coarse) {
        const c = (i: number, j: number): Vertex => {
          const [x, y, z] = place(i, j, lv);
          return [x - cx, y - cy, z, colourOf(lv), liquid ? liquidAt(i, j, lv)[0] : 0, 0];
        };
        out.quad(c(2 * gx, 2 * gy), c(2 * gx + 2, 2 * gy), c(2 * gx + 2, 2 * gy + 2), c(2 * gx, 2 * gy + 2), surfaceOf(lv), 0, 0, 1);
        return;
      }
      const v = (i: number, j: number): Vertex => {
        const [x, y, z] = place(i, j, lv);
        const [d, shore] = liquid ? liquidAt(i, j, lv) : [0, 0];
        return [x - cx, y - cy, z, colourOf(lv), d, shore];
      };
      const i = 2 * gx, j = 2 * gy;
      const round = [v(i, j), v(i + 1, j), v(i + 2, j), v(i + 2, j + 1), v(i + 2, j + 2), v(i + 1, j + 2), v(i, j + 2), v(i, j + 1)];
      // An edge's middle point that lies on the straight line between its corners adds nothing (the neighbour finds the same).
      const ring = round.filter((p, k) => {
        if (k % 2 === 0) return true;
        const a = round[k - 1], b = round[(k + 1) % 8];
        return [0, 1, 2, 4, 5].some((n) => Math.abs((a[n] as number) + (b[n] as number) - 2 * (p[n] as number)) > 1e-6);
      });
      // Rock is faceted round an off-centre, raised or sunk middle, so the facets do not line up as squares.
      const facet = lv > 0 ? 1 : 0;
      const centre: Vertex = [
        gx + 0.5 - cx + (hash(gx, gy, seed + 41) - 0.5) * 0.3 * facet,
        gy + 0.5 - cy + (hash(gx, gy, seed + 43) - 0.5) * 0.3 * facet,
        levelHeight(lv) + (hash(gx, gy, seed + 5) - 0.4) * 0.065 * facet,
        colourOf(lv),
        depths[gy * W + gx],
        0,
      ];
      for (let k = 0; k < ring.length; k++) out.tri(centre, ring[k], ring[(k + 1) % ring.length], surfaceOf(lv), 0, 0, 1);
    }

    /** Faces between cells of different levels, their crests, the shade or lip on the ground beside them, and rubble. */
    function walls(out: Writer, cx: number, cy: number, w: number, h: number): void {
      for (let gy = cy; gy < cy + h; gy++) {
        for (let gx = cx; gx < cx + w; gx++) {
          const here = level(gx, gy);
          for (const [dx, dy] of [[1, 0], [0, 1]]) {
            if (gx + dx >= W || gy + dy >= H) continue;
            const there = level(gx + dx, gy + dy);
            if (there === here) continue;
            const high = Math.max(here, there), low = Math.min(here, there);
            // From the high side to the low one.
            const ox = here > there ? dx : -dx, oy = here > there ? dy : -dy;
            const i = 2 * gx + (dx ? 2 : 0), j = 2 * gy + (dy ? 2 : 0);
            for (let s = 0; s < 2; s++) {
              const a: [number, number] = dx ? [i, j + s] : [i + s, j];
              const b: [number, number] = dx ? [i, j + s + 1] : [i + s + 1, j];
              face(out, cx, cy, a, b, high, low, ox, oy);
            }
          }
        }
      }
    }

    /** The pale edge and the face of a step from `high` down to `low`. */
    function dress(high: number, low: number) {
      const cliff = high >= rockLevel(CLIFF_HEIGHT) && low <= 0;
      const rim = high > 0 && low <= 0;
      let crest: number, stone: number, glow = 0, sink = 0.1, share = 0.75;
      if (cliff) [crest, stone, glow, sink, share] = [COLOURS.cliff, COLOURS.cliffWall, 0.14, 0.09, 0.85];
      else if (rim) [crest, stone, glow, sink, share] = [COLOURS.edge, COLOURS.wall, 0.08, 0.11, 0.65];
      else if (high > 0) [crest, stone] = [mix(COLOURS.rock[high - 1], COLOURS.edge, 0.35), COLOURS.rock[high - 1]];
      else if (low === VOID) [crest, stone, glow, sink, share] = [COLOURS.chasmLip, COLOURS.chasmWall, 0.05, 0.035, 0.45];
      else if (low === LAVA) [crest, stone] = [0x2b1a17, 0x3a241e];
      else if (low === WATER) [crest, stone] = [0x56625f, COLOURS.bank];
      else [crest, stone] = [COLOURS.bank, COLOURS.bank];
      return { cliff, rim, crest, stone, glow, sink, share, deep: low === VOID ? 0x020304 : mix(stone, COLOURS.foot, 0.25) };
    }

    /** Coarse walls: upright faces and a flat pale crest, with straight stretches joined into one. */
    function runs(out: Writer, cx: number, cy: number, w: number, h: number): void {
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const lines = dx ? w : h, along = dx ? h : w;
        for (let a = 0; a < lines; a++) {
          let from = 0, to = 0, high = 0, low = 0, sign = 0;
          const flush = (): void => {
            if (!sign) return;
            const i = 2 * ((dx ? cx + a : cy + a) + 1);
            if (dx) strip(out, cx, cy, i, 2 * (cy + from), i, 2 * (cy + to), high, low, sign, 0);
            else strip(out, cx, cy, 2 * (cx + from), i, 2 * (cx + to), i, high, low, 0, sign);
            sign = 0;
          };
          for (let b = 0; b < along; b++) {
            const gx = dx ? cx + a : cx + b, gy = dx ? cy + b : cy + a;
            if (gx + dx >= W || gy + dy >= H) continue;
            const here = level(gx, gy), there = level(gx + dx, gy + dy);
            if (here === there) {
              flush();
              continue;
            }
            const up = Math.max(here, there), down = Math.min(here, there), towards = here > there ? 1 : -1;
            const i0 = 2 * (gx + dx), j0 = 2 * (gy + dy), i1 = 2 * (gx + 1), j1 = 2 * (gy + 1);
            const p = (j0 * LW + i0) * 2, q = (j1 * LW + i1) * 2;
            const straight = !nudge[p] && !nudge[p + 1] && !nudge[q] && !nudge[q + 1];
            if (straight && sign === towards && high === up && low === down && to === b) {
              to = b + 1;
              continue;
            }
            flush();
            if (straight) [from, to, high, low, sign] = [b, b + 1, up, down, towards];
            else strip(out, cx, cy, i0, j0, i1, j1, up, down, dx * towards, dy * towards);
          }
          flush();
        }
      }
    }

    /** One coarse wall from point (i0, j0) to (i1, j1); (ox, oy) points from the high side to the low one. */
    function strip(out: Writer, cx: number, cy: number, i0: number, j0: number, i1: number, j1: number, high: number, low: number, ox: number, oy: number): void {
      const { rim, crest, stone, glow, deep } = dress(high, low);
      const a = place(i0, j0, high), b = place(i1, j1, high);
      const v = (p: readonly number[], z: number, colour: number, inward = 0): Vertex => [p[0] - ox * inward - cx, p[1] - oy * inward - cy, z, colour, 0, 0];
      const bottom = levelHeight(low);
      out.quad(v(a, a[2], stone), v(b, b[2], stone), v(b, bottom, deep), v(a, bottom, deep), TerrainSurface.Wall, ox, oy, 0.2);
      if (!rim && low >= 0) return;
      const top = high > 0 ? TerrainSurface.Rock : TerrainSurface.Ground;
      const z = a[2] + 0.004;
      out.quad(v(a, z, crest), v(b, z, crest), v(b, z, crest, 0.14), v(a, z, crest, 0.14), top, 0, 0, 1, glow);
    }

    function face(out: Writer, cx: number, cy: number, a: [number, number], b: [number, number], high: number, low: number, ox: number, oy: number): void {
      const { cliff, rim, crest, stone, glow, sink, share, deep } = dress(high, low);
      const drop = Math.min(sink, (levelHeight(high) - levelHeight(low)) * 0.45);
      const ends = [a, b].map(([i, j]) => {
        const top = place(i, j, high), foot = place(i, j, low);
        const mx = top[0] + (foot[0] - top[0]) * share, my = top[1] + (foot[1] - top[1]) * share;
        const into = inward(i, j, high);
        return { i, j, top, foot, mx, my, mz: top[2] - drop, into };
      });
      const [p, q] = ends;
      const v = (x: number, y: number, z: number, colour: number): Vertex => [x - cx, y - cy, z, colour, 0, 0];
      const top = high > 0 ? TerrainSurface.Rock : TerrainSurface.Ground;
      out.quad(v(p.top[0], p.top[1], p.top[2], crest), v(q.top[0], q.top[1], q.top[2], crest), v(q.mx, q.my, q.mz, crest), v(p.mx, p.my, p.mz, crest), top, ox * 0.5, oy * 0.5, 1, glow);
      out.quad(v(p.mx, p.my, p.mz, stone), v(q.mx, q.my, q.mz, stone), v(q.foot[0], q.foot[1], q.foot[2], deep), v(p.foot[0], p.foot[1], p.foot[2], deep), TerrainSurface.Wall, ox, oy, 0.2);

      // The ground beside it: shaded at the foot of rock, a lip at the edge of a pit.
      if (high === GROUND && low === VOID) {
        // A crumbling pale slab with a hard, ragged edge and a crack behind it: no blending, so it stays crisp.
        const edge = (from: number, to: number, colour: number): void => {
          const row = ends.map((e) => {
            const wide = 0.05 + hash(e.i, e.j, seed + 11) * 0.11;
            return [from, to].map((t) => v(e.top[0] + e.into[0] * (wide * t + (t > 1 ? 0.012 : 0)), e.top[1] + e.into[1] * (wide * t + (t > 1 ? 0.012 : 0)), 0.004, colour));
          });
          out.quad(row[0][0], row[1][0], row[1][1], row[0][1], TerrainSurface.Ground, 0, 0, 1);
        };
        edge(0, 1, mix(COLOURS.chasmLip, COLOURS.ground, 0.35));
        edge(1, 1.3, 0x11161e);
      } else if (low === GROUND || high === GROUND) {
        const lip = high === GROUND;
        const strip = ends.map((e) => {
          const from = lip ? e.top : e.foot;
          const s = lip ? 1 : -1;
          const wide = !lip ? 0.3 : 0.1 + hash(e.i, e.j, seed + 11) * 0.12;
          const tint = !lip ? COLOURS.foot : low === LAVA ? 0x4a1d10 : 0x0e1a20;
          return [v(from[0], from[1], 0.004, tint), v(from[0] + e.into[0] * s * wide, from[1] + e.into[1] * s * wide, 0.004, COLOURS.ground)] as const;
        });
        out.quad(strip[0][0], strip[1][0], strip[1][1], strip[0][1], TerrainSurface.Ground, 0, 0, 1);
      }

      if (low > 0) {
        const tone = COLOURS.rock[low - 1];
        const strip = ends.map((e) => [v(e.foot[0], e.foot[1], e.foot[2] + 0.004, mix(tone, COLOURS.foot, 0.55)), v(e.foot[0] - e.into[0] * 0.22, e.foot[1] - e.into[1] * 0.22, e.foot[2] + 0.004, tone)] as const);
        out.quad(strip[0][0], strip[1][0], strip[1][1], strip[0][1], TerrainSurface.Rock, 0, 0, 1);
      }

      const chance = hash(a[0] + b[0], a[1] + b[1], seed + 13);
      if ((rim || low === VOID) && chance < (cliff || low === VOID ? 0.36 : 0.24)) {
        const t = hash(a[0] + b[0], a[1] + b[1], seed + 14);
        const base = low === VOID ? [p.top, q.top] : [p.foot, q.foot];
        const s = low === VOID ? 1 : -1;
        const off = 0.04 + chance * 0.3;
        const x = base[0][0] + (base[1][0] - base[0][0]) * t + p.into[0] * s * off;
        const y = base[0][1] + (base[1][1] - base[0][1]) * t + p.into[1] * s * off;
        stoneAt(out, x - cx, y - cy, low === VOID ? 0 : levelHeight(low), 0.05 + t * 0.09, mix(stone, COLOURS.edge, 0.15), a[0] * 977 + a[1] + b[0]);
      }
    }

    /** Loose lumps of stone lying on the rock, so wide tops are not bare. */
    function boulders(out: Writer, cx: number, cy: number, w: number, h: number): void {
      for (let gy = cy; gy < cy + h; gy++) {
        for (let gx = cx; gx < cx + w; gx++) {
          const lv = level(gx, gy);
          if (lv <= 0 || hash(gx, gy, seed + 31) > 0.09) continue;
          const r = 0.09 + hash(gx, gy, seed + 32) * 0.16;
          const x = gx + 0.3 + hash(gx, gy, seed + 33) * 0.4, y = gy + 0.3 + hash(gx, gy, seed + 34) * 0.4;
          stoneAt(out, x - cx, y - cy, levelHeight(lv) - 0.02, r, COLOURS.rock[lv - 1], gx * 191 + gy);
        }
      }
    }

    /** A small five-sided lump. */
    function stoneAt(out: Writer, x: number, y: number, z: number, r: number, colour: number, key: number): void {
      const n = 5;
      const turn = hash(key, 1, seed) * 6.3;
      const ring: Vertex[] = [];
      for (let i = 0; i < n; i++) {
        const a = turn + (i / n) * Math.PI * 2, k = r * (0.7 + hash(key, i, seed + 2) * 0.6);
        ring.push([x + Math.cos(a) * k, y + Math.sin(a) * k, z + 0.006, colour, 0, 0]);
      }
      const peak: Vertex = [x - r * 0.15, y - r * 0.1, z + r * 0.9, colour, 0, 0];
      for (let i = 0; i < n; i++) {
        const p = ring[i], q = ring[(i + 1) % n];
        out.tri(peak, p, q, TerrainSurface.Rock, (p[0] + q[0]) / 2 - x, (p[1] + q[1]) / 2 - y, r);
      }
    }

    function pebbles(out: Writer, cx: number, cy: number, w: number, h: number): void {
      for (let gy = cy; gy < cy + h; gy++) {
        for (let gx = cx; gx < cx + w; gx++) {
          if (level(gx, gy) !== GROUND || hash(gx, gy, seed + 17) > 0.06) continue;
          const n = 1 + Math.floor(hash(gx, gy, seed + 18) * 3);
          for (let k = 0; k < n; k++) {
            const x = gx + 0.25 + hash(gx, gy, seed + 19 + k) * 0.5, y = gy + 0.25 + hash(gx, gy, seed + 23 + k) * 0.5;
            stoneAt(out, x - cx, y - cy, 0, 0.025 + hash(gx, gy, seed + 29 + k) * 0.035, 0x3b4453, gx * 131 + gy * 7 + k);
          }
        }
      }
    }
  }

  /** Reads the terrain again: the chunks that are not as they were, all of them the first time. */
  update(): number[] {
    const changed = this.read();
    if (!changed) return [];
    this.relay(changed);
    if (changed === 'all') return Array.from({ length: this.count }, (_, i) => i);
    const W = this.terrain.width, rows = this.count / this.across, dirty = new Set<number>();
    for (const c of changed) {
      const x = c % W, y = (c - x) / W;
      for (let cy = Math.max(0, Math.floor((y - REACH) / CHUNK)); cy <= Math.min(rows - 1, Math.floor((y + REACH) / CHUNK)); cy++) {
        for (let cx = Math.max(0, Math.floor((x - REACH) / CHUNK)); cx <= Math.min(this.across - 1, Math.floor((x + REACH) / CHUNK)); cx++) dirty.add(cy * this.across + cx);
      }
    }
    return [...dirty].sort((a, b) => a - b);
  }

  /** Top left of chunk `i`, tiles. */
  at(i: number): { x: number; y: number; width: number; height: number } {
    const x = (i % this.across) * CHUNK, y = Math.floor(i / this.across) * CHUNK;
    return { x, y, width: Math.min(CHUNK, this.terrain.width - x), height: Math.min(CHUNK, this.terrain.height - y) };
  }

  /** Chunk `i` as the terrain was last read. */
  chunk(i: number): TerrainChunk {
    const { x, y, width, height } = this.at(i);
    const out = new Writer();
    const glows: GlowSpot[] = [];
    this.make(out, glows, x, y, width, height);
    return { x, y, width, height, mesh: out.mesh(), glows };
  }
}
