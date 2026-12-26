/**
 * 3D models of player designs, assembled from their part lists. A pure function of the parts: no DOM and no randomness.
 * Model space is 100 units to a tile, x forward, y right, z up, ground 0; owner colour is applied when drawing.
 */
import { lookOf } from '../../art';
import { MeshBuilder, type GlowSpot, type Mesh, type Paint, type Point } from '../scene';
import { addBuilding } from './buildings';
import { addVehicle } from './vehicle';
import type { Survey } from './damage';
import { WHOLE, type PieceExtra, type PieceKind, type Wear } from './kit';

/** A moving part, built around its own pivot: `turret` turns with the aim, `dish` and `rotor` spin, `arm` swings, `leg` steps. */
export interface UnitPiece extends PieceExtra {
  readonly kind: PieceKind;
  readonly mesh: Mesh;
  /** Where it mounts, in the model's units. */
  readonly pivot: Point;
  readonly glows: readonly GlowSpot[];
}

export interface UnitModel {
  readonly hull: Mesh;
  readonly glows: readonly GlowSpot[];
  readonly pieces: readonly UnitPiece[];
  /** The highest point of hull or piece, model units: where a health bar or label goes. */
  readonly height: number;
  /** The `pattern` to add the meshes with. */
  readonly pattern: number;
  readonly structure: boolean;
  readonly flying: boolean;
}

/**
 * A builder that leaves the ink rim off faces smaller than `least` (a rimmed face costs `n` triangles and a plain one `n - 2`)
 * and leaves out faces smaller than `drop` altogether. Only a design too crowded for its triangle budget is built this way, its
 * smallest fittings losing their rims first; only a crowded wreck ever loses faces.
 */
class Builder extends MeshBuilder {
  constructor(private readonly least: number, private readonly drop: number) {
    super();
  }

  override face(points: readonly Point[], out: Point, paint: Paint): void {
    let x = 0, y = 0, z = 0;
    for (let i = 0; this.least && i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      x += a[1] * b[2] - a[2] * b[1];
      y += a[2] * b[0] - a[0] * b[2];
      z += a[0] * b[1] - a[1] * b[0];
    }
    const area = Math.hypot(x, y, z) / 2;
    if (area < this.drop) return;
    super.face(points, out, this.least && area < this.least ? { ...paint, rim: false } : paint);
  }
}

/** The builder's own buffer is a megabyte or more, so only a copy of the vertices is kept. */
function build(least: number, drop: number, of: (m: MeshBuilder) => void): Mesh {
  const m = new Builder(least, drop);
  of(m);
  return { vertices: m.finish().slice(), count: m.count };
}

function topOf(of: Mesh): number {
  const view = new DataView(of.vertices.buffer, of.vertices.byteOffset, of.vertices.byteLength);
  const stride = of.vertices.byteLength / Math.max(1, of.count);
  let top = 0;
  for (let i = 0; i < of.count; i++) top = Math.max(top, view.getFloat32(i * stride + 8, true));
  return top;
}

/** Most triangles of a vehicle, by size tier. */
const BUDGET: readonly number[] = [2000, 2000, 3000, 3000, 5000, 5000];

/** How a whole vehicle is built: its trim, and how much rim its budget allows. A damaged one is built the same way. */
interface Whole {
  readonly survey: Survey;
  readonly least: number;
  readonly drop: number;
}
const wholes = new Map<string, Whole>();
const WHOLES = 256;

export function buildUnitModel(parts: readonly string[], wear: Wear = WHOLE): UnitModel {
  const look = lookOf(parts);
  const damaged = !look.structure && (wear.level > 0 || !!wear.broken);
  if (damaged) {
    const key = parts.join();
    if (!wholes.has(key)) buildUnitModel(parts);
    const whole = wholes.get(key)!;
    return assemble(parts, wear, look.structure, look.flying, whole.least, whole.drop, undefined, whole.survey);
  }
  // Rimless below these areas (square model units), in turn, until the design fits its budget.
  const r = look.radius * 100;
  const survey: Survey = { trim: [], owner: 0 };
  let used: readonly [number, number] = [0, 0];
  let model = assemble(parts, wear, look.structure, look.flying, 0, 0, survey);
  for (const [least, drop] of [[(r * 0.2) ** 2, 0], [(r * 0.4) ** 2, 0], [Infinity, 0], [Infinity, (r * 0.08) ** 2], [Infinity, (r * 0.13) ** 2]]) {
    const triangles = model.pieces.reduce((n, p) => n + p.mesh.count, model.hull.count) / 3;
    if (look.structure || triangles <= BUDGET[Math.max(0, Math.min(5, look.size))]) break;
    used = [least, drop];
    survey.trim.length = 0;
    model = assemble(parts, wear, look.structure, look.flying, least, drop, survey);
  }
  if (!look.structure) {
    survey.owner = ownerShown(model);
    if (wholes.size >= WHOLES) wholes.clear();
    wholes.set(parts.join(), { survey, least: used[0], drop: used[1] });
  }
  return model;
}

/** The owner-coloured area a model shows from above, square model units. */
export function ownerShown(model: UnitModel): number {
  let area = 0;
  for (const { vertices, count } of [model.hull, ...model.pieces.map((p) => p.mesh)]) {
    const view = new DataView(vertices.buffer, vertices.byteOffset, vertices.byteLength);
    const stride = vertices.byteLength / Math.max(1, count);
    for (let i = 0; i < count; i += 3) {
      // Position, normal, then the colour as RGBA bytes: magenta marks the owner's.
      const at = i * stride;
      const r = view.getUint8(at + 20), g = view.getUint8(at + 21), b = view.getUint8(at + 22);
      if (g !== 0 || r !== b || r === 0 || view.getInt8(at + 14) <= 64) continue;
      const x = (k: number): number => view.getFloat32(at + k * stride, true), y = (k: number): number => view.getFloat32(at + k * stride + 4, true);
      area += Math.abs((x(1) - x(0)) * (y(2) - y(0)) - (x(2) - x(0)) * (y(1) - y(0))) / 2;
    }
  }
  return area;
}

function assemble(parts: readonly string[], wear: Wear, structure: boolean, flying: boolean, least: number, drop: number, survey?: Survey, from?: Survey): UnitModel {
  const glows: GlowSpot[] = [];
  const pieces: UnitPiece[] = [];
  const hull = build(least, drop, (m) => {
    const ctx = {
      m,
      glows,
      wear,
      piece: (kind: PieceKind, pivot: Point, of: (p: MeshBuilder, g: GlowSpot[]) => void, extra?: PieceExtra): void => {
        const own: GlowSpot[] = [];
        pieces.push({ ...extra, kind, pivot, glows: own, mesh: build(least, drop, (p) => of(p, own)) });
      },
    };
    if (structure) addBuilding(ctx, parts);
    else addVehicle(ctx, parts, survey, from);
  });
  let height = topOf(hull);
  for (const p of pieces) height = Math.max(height, p.pivot[2] + topOf(p.mesh));
  return { hull, glows, pieces, height, pattern: 0.6, structure, flying };
}
