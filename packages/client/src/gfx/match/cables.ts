/**
 * The power links' cables and poles as models (their courses come from `../../cables.ts`). All of one owner's cables in a square
 * of the map are one mesh, so a big base is a few draws, and only squares where a cable has changed are joined up again. A cable
 * being laid is a mesh of its own, built a part at a time, until it is whole.
 */
import { POLE_HEIGHT, type Cable } from '../../cables';
import type { CableWorks } from '../../cableWorks';
import { STRIDE } from '../../mothership/builder';
import { Budget } from '../lod/budget';
import { mesh, MeshBuilder, UNITS_PER_TILE, type GfxScene, type Instance, type Mesh, type Point } from '../scene';
import { beam, block, C, owner } from '../units/kit';

/** Tiles to a side of a square. */
const SQUARE = 16;
/** A cable's half thickness, model units. */
const RADIUS = 4.5;
const SHEATH = 0x39424f;
/** Points between the bands of the owner's colour. */
const BAND_EVERY = 6;
/** The faces of a cable, as angles round it: its underside is never seen. */
const ROUND = [-0.35, 0.9, Math.PI - 0.9, Math.PI + 0.35];

function tube(m: MeshBuilder, c: Cable, ox: number, oy: number, from: number, to: number, r: number, colour: number): void {
  const { points } = c;
  const last = points.length / 3 - 1;
  let was: Point[] | undefined;
  for (let i = from; i <= to; i++) {
    const a = Math.max(0, i - 1) * 3, b = Math.min(last, i + 1) * 3;
    const dx = points[b] - points[a], dy = points[b + 1] - points[a + 1], l = Math.hypot(dx, dy) || 1;
    const x = (points[i * 3] - ox) * UNITS_PER_TILE, y = (points[i * 3 + 1] - oy) * UNITS_PER_TILE, z = points[i * 3 + 2] * UNITS_PER_TILE + RADIUS * 0.6;
    const ring = ROUND.map((w): Point => [x - (dy / l) * Math.cos(w) * r, y + (dx / l) * Math.cos(w) * r, z + Math.sin(w) * r]);
    if (was) {
      for (let k = 0; k + 1 < ring.length; k++) {
        const w = (ROUND[k] + ROUND[k + 1]) / 2;
        m.face([was[k], ring[k], ring[k + 1], was[k + 1]], [-(dy / l) * Math.cos(w), (dx / l) * Math.cos(w), Math.sin(w)], { colour, rim: false });
      }
    }
    was = ring;
  }
}

/** The part of one cable between two of its points. Parts laid end to end make the whole of it. */
function part(m: MeshBuilder, c: Cable, ox: number, oy: number, from: number, to: number): void {
  const last = c.points.length / 3 - 1;
  tube(m, c, ox, oy, from, to, RADIUS, SHEATH);
  for (let i = Math.min(3, last >> 1); i < to; i += BAND_EVERY) if (i >= from) tube(m, c, ox, oy, i, i + 1, RADIUS * 1.45, owner);
}

/** The cables' mesh, about the point (ox, oy). */
export function cableMesh(cables: readonly Cable[], ox: number, oy: number): Mesh {
  return mesh((m) => {
    for (const c of cables) part(m, c, ox, oy, 0, c.points.length / 3 - 1);
  });
}

/** A pole with its foot at the origin, for a cable running along x. It goes on down a little, into water or uneven rock. */
export function poleMesh(): Mesh {
  const top = POLE_HEIGHT * UNITS_PER_TILE;
  return mesh((m) => {
    m.drum(0, 0, 16, -40, 7, { colour: C.mid, chamfer: 3 }, 8);
    for (const side of [-1, 1]) beam(m, [0, side * 13, 5], [0, side * 3, top * 0.62], 5, 5, { colour: C.steel });
    block(m, 0, 0, 5, top - 9, 9, 9, { colour: C.pale });
    block(m, 0, 0, top * 0.6, top * 0.6 + 8, 14, 14, { colour: owner, chamfer: 1.5 });
    block(m, 0, 0, top - 16, top - 9, 9, 42, { colour: owner });
    for (const y of [-16, 16]) m.drum(0, y, 5, top - 10, top - 3, { colour: C.white, chamfer: 1 }, 6);
    m.drum(0, 0, 5.5, top - 10, top - 1, { colour: C.white, chamfer: 1.5 }, 6);
  });
}

/** Time a frame may spend building cables' meshes, ms (one part is always built). */
export const MESH_MS = 2;

/** One cable's mesh as far as it has been laid. */
interface Run {
  readonly cable: Cable;
  readonly owner: number;
  readonly square: Square;
  vertices: Uint8Array<ArrayBuffer>;
  bytes: number;
  /** The last point meshed. */
  upto: number;
  /** All of it is meshed: it belongs to its square's mesh. */
  done: boolean;
  /** While it is being laid: its own mesh. */
  growing?: Instance;
}

interface Square {
  readonly owner: number;
  readonly x: number;
  readonly y: number;
  readonly runs: Set<Run>;
  instance?: Instance;
  dirty: boolean;
}

/** The last point of a cable that lies within `shown` tiles of its start. */
function front(c: Cable, shown: number): number {
  const last = c.along.length - 1;
  if (shown >= c.length) return last;
  let i = 0;
  while (i < last && c.along[i + 1] <= shown) i++;
  return i;
}

export class CableLayer {
  /** Cables (one per square and owner, and each being laid) and poles; `owner` goes with each, for its colour now. */
  readonly items: { readonly instance: Instance; readonly owner: number }[] = [];
  private readonly squares = new Map<string, Square>();
  private readonly runs = new Map<number, Run>();
  private pole: number | undefined;
  private scratch: MeshBuilder | undefined;
  private version = -1;
  private behind = false;

  constructor(private readonly scene: Pick<GfxScene, 'add' | 'remove'>, private readonly budget = new Budget(MESH_MS)) {}

  /** Call each frame: brings the meshes up to what `works` shows, as far as there is time. */
  update(works: CableWorks): void {
    if (works.version === this.version && !this.behind) return;
    this.version = works.version;
    this.behind = false;
    this.budget.begin();
    for (const [id, run] of this.runs) {
      if (works.links.has(id)) continue;
      this.drop(run);
      this.runs.delete(id);
    }
    for (const [id, link] of works.links) {
      const cable = link.cable;
      if (!cable) continue;
      let run = this.runs.get(id);
      const stale = !run || run.cable !== cable || run.owner !== link.owner;
      const to = front(cable, link.shown);
      if (!stale && (run!.done || (to <= run!.upto && !link.complete))) continue;
      if (!this.budget.affords()) {
        // What is there stays until there is time.
        this.behind = true;
        continue;
      }
      this.budget.run(() => {
        if (stale) {
          if (run) this.drop(run);
          run = { cable, owner: link.owner, square: this.square(cable, link.owner), vertices: new Uint8Array(0), bytes: 0, upto: 0, done: false };
          this.runs.set(id, run);
        }
        this.extend(run!, to);
        if (link.complete) {
          run!.done = true;
          run!.square.runs.add(run!);
          run!.square.dirty = true;
        } else if (to > 0) {
          if (run!.growing) this.scene.remove(run!.growing.model);
          run!.growing = this.stand(run!.vertices.subarray(0, run!.bytes), run!.square);
        }
      });
    }
    for (const [key, square] of this.squares) {
      if (square.dirty) this.join(square);
      if (!square.runs.size) this.squares.delete(key);
    }
    this.list();
  }

  remove(): void {
    for (const run of this.runs.values()) if (run.growing) this.scene.remove(run.growing.model);
    for (const s of this.squares.values()) if (s.instance) this.scene.remove(s.instance.model);
    if (this.pole !== undefined) this.scene.remove(this.pole);
    this.pole = undefined;
    this.squares.clear();
    this.runs.clear();
    this.items.length = 0;
    this.version = -1;
  }

  private square(c: Cable, by: number): Square {
    const mid = (c.points.length / 3 >> 1) * 3;
    const x = Math.floor(c.points[mid] / SQUARE), y = Math.floor(c.points[mid + 1] / SQUARE);
    const key = `${by},${x},${y}`;
    let square = this.squares.get(key);
    if (!square) this.squares.set(key, (square = { owner: by, x: (x + 0.5) * SQUARE, y: (y + 0.5) * SQUARE, runs: new Set(), dirty: false }));
    return square;
  }

  private extend(run: Run, to: number): void {
    if (to <= run.upto) return;
    const m = (this.scratch ??= new MeshBuilder());
    m.count = 0;
    part(m, run.cable, run.square.x, run.square.y, run.upto, to);
    const more = m.finish();
    if (run.bytes + more.length > run.vertices.length) {
      // Room for the rest of it, at what a point has cost so far.
      const points = run.cable.along.length - 1;
      const grown = new Uint8Array(Math.max(run.bytes + more.length, Math.ceil(((run.bytes + more.length) / to) * points)));
      grown.set(run.vertices.subarray(0, run.bytes));
      run.vertices = grown;
    }
    run.vertices.set(more, run.bytes);
    run.bytes += more.length;
    run.upto = to;
  }

  private stand(vertices: Uint8Array<ArrayBuffer>, at: Square): Instance {
    return { model: this.scene.add({ vertices, count: vertices.length / STRIDE }), x: at.x, y: at.y, z: 0, heading: 0, team: 0 };
  }

  /** Makes a square's one mesh again from its cables; those that were still on their own give that up. */
  private join(square: Square): void {
    square.dirty = false;
    let bytes = 0;
    for (const run of square.runs) bytes += run.bytes;
    const was = square.instance;
    square.instance = undefined;
    if (bytes) {
      const all = new Uint8Array(bytes);
      let at = 0;
      for (const run of square.runs) {
        all.set(run.vertices.subarray(0, run.bytes), at);
        at += run.bytes;
        if (run.growing) this.scene.remove(run.growing.model);
        run.growing = undefined;
      }
      square.instance = this.stand(all, square);
    }
    if (was) this.scene.remove(was.model);
  }

  private drop(run: Run): void {
    if (run.growing) this.scene.remove(run.growing.model);
    run.growing = undefined;
    if (run.square.runs.delete(run)) run.square.dirty = true;
  }

  private list(): void {
    this.items.length = 0;
    for (const s of this.squares.values()) if (s.instance) this.items.push({ owner: s.owner, instance: s.instance });
    for (const run of this.runs.values()) {
      if (run.growing) this.items.push({ owner: run.owner, instance: run.growing });
      const c = run.cable;
      for (const p of c.poles) {
        // Its poles go up as the cable reaches them.
        if (!run.done && Math.hypot(p.x - c.points[0], p.y - c.points[1]) > c.along[run.upto]) continue;
        this.pole ??= this.scene.add(poleMesh(), { pattern: 0.6 });
        this.items.push({ owner: run.owner, instance: { model: this.pole, x: p.x, y: p.y, z: p.z, heading: p.heading, team: 0 } });
      }
    }
  }
}
