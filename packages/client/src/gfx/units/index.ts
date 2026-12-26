/**
 * 3D models of player designs, assembled from their part lists. A pure function of the parts: no DOM and no randomness.
 * Model space is 100 units to a tile, x forward, y right, z up, ground 0; owner colour is applied when drawing.
 */
import { lookOf } from '../../art';
import { mesh, type GlowSpot, type Mesh, type Point } from '../scene';
import { addBuilding } from './buildings';
import { addVehicle } from './vehicle';
import type { PieceKind } from './kit';

/** A moving part, built around its own pivot: `turret` turns with the aim, `dish` and `rotor` spin, `arm` swings. */
export interface UnitPiece {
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

/** A copy of just the vertices: the builder's own buffer is a megabyte or more. */
const packed = (of: Mesh): Mesh => ({ vertices: of.vertices.slice(), count: of.count });

function topOf(of: Mesh): number {
  const view = new DataView(of.vertices.buffer, of.vertices.byteOffset, of.vertices.byteLength);
  const stride = of.vertices.byteLength / Math.max(1, of.count);
  let top = 0;
  for (let i = 0; i < of.count; i++) top = Math.max(top, view.getFloat32(i * stride + 8, true));
  return top;
}

export function buildUnitModel(parts: readonly string[]): UnitModel {
  const look = lookOf(parts);
  const glows: GlowSpot[] = [];
  const pieces: UnitPiece[] = [];
  const hull = packed(mesh((m) => {
    const ctx = {
      m,
      glows,
      piece: (kind: PieceKind, pivot: Point, build: (p: typeof m, g: GlowSpot[]) => void): void => {
        const own: GlowSpot[] = [];
        pieces.push({ kind, pivot, glows: own, mesh: packed(mesh((p) => build(p, own))) });
      },
    };
    if (look.structure) addBuilding(ctx, parts);
    else addVehicle(ctx, parts);
  }));
  let height = topOf(hull);
  for (const p of pieces) height = Math.max(height, p.pivot[2] + topOf(p.mesh));
  return { hull, glows, pieces, height, pattern: 0.6, structure: look.structure, flying: look.flying };
}
