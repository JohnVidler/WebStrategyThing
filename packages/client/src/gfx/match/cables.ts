/**
 * The power links' cables and poles as models (their courses come from `../../cables.ts`). All of one owner's cables in a square
 * of the map are one mesh, so a big base is a few draws, and only squares where a cable has moved are built again.
 */
import { POLE_HEIGHT, type Cable } from '../../cables';
import { mesh, UNITS_PER_TILE, type GfxScene, type Instance, type Mesh, type MeshBuilder, type Point } from '../scene';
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

/** The cables' mesh, about the point (ox, oy). */
export function cableMesh(cables: readonly Cable[], ox: number, oy: number): Mesh {
  return mesh((m) => {
    for (const c of cables) {
      const last = c.points.length / 3 - 1;
      tube(m, c, ox, oy, 0, last, RADIUS, SHEATH);
      for (let i = Math.min(3, last >> 1); i < last; i += BAND_EVERY) tube(m, c, ox, oy, i, i + 1, RADIUS * 1.45, owner);
    }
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

interface Square {
  readonly cables: Cable[];
  instance?: Instance;
}

export class CableLayer {
  /** Cables (one per square and owner) and poles; `owner` goes with each, for its colour now. */
  readonly items: { readonly instance: Instance; readonly owner: number }[] = [];
  private squares = new Map<string, Square>();
  private pole: number | undefined;

  constructor(private readonly scene: GfxScene) {}

  update(list: readonly { readonly cable: Cable; readonly owner: number }[]): void {
    const next = new Map<string, Square & { owner: number; x: number; y: number }>();
    this.items.length = 0;
    for (const { cable, owner: by } of list) {
      const mid = (cable.points.length / 3 >> 1) * 3;
      const x = Math.floor(cable.points[mid] / SQUARE), y = Math.floor(cable.points[mid + 1] / SQUARE);
      const key = `${by},${x},${y}`;
      const square = next.get(key);
      if (square) square.cables.push(cable);
      else next.set(key, { cables: [cable], owner: by, x: (x + 0.5) * SQUARE, y: (y + 0.5) * SQUARE });
      for (const p of cable.poles) {
        this.pole ??= this.scene.add(poleMesh(), { pattern: 0.6 });
        this.items.push({ owner: by, instance: { model: this.pole, x: p.x, y: p.y, z: p.z, heading: p.heading, team: 0 } });
      }
    }
    for (const [key, square] of next) {
      const had = this.squares.get(key);
      if (had?.instance && had.cables.length === square.cables.length && had.cables.every((c, i) => c === square.cables[i])) {
        square.instance = had.instance;
        this.squares.delete(key);
      } else square.instance = { model: this.scene.add(cableMesh(square.cables, square.x, square.y)), x: square.x, y: square.y, z: 0, heading: 0, team: 0 };
      this.items.push({ owner: square.owner, instance: square.instance });
    }
    for (const old of this.squares.values()) if (old.instance) this.scene.remove(old.instance.model);
    this.squares = next;
  }

  remove(): void {
    for (const s of this.squares.values()) if (s.instance) this.scene.remove(s.instance.model);
    if (this.pole !== undefined) this.scene.remove(this.pole);
    this.pole = undefined;
    this.squares.clear();
    this.items.length = 0;
  }
}
