/** Puts a `UnitModel` into a scene and makes the instances that draw one of it. */
import { placeChild, type GfxScene, type Instance, type Point } from '../scene';
import type { PieceKind } from './kit';
import { buildUnitModel, type UnitModel } from './index';

export interface Placed {
  readonly model: UnitModel;
  /** The instances for one unit: the hull, then its pieces. `aim` turns turrets (and arms) from the heading; `spin` turns dishes and rotors. */
  at(x: number, y: number, heading: number, team: number, aim?: number, spin?: number): Instance[];
}

export function addUnit(scene: GfxScene, parts: readonly string[]): Placed {
  const model = buildUnitModel(parts);
  const hull = scene.add(model.hull, { glows: model.glows, pattern: model.pattern });
  const pieces: { id: number; kind: PieceKind; pivot: Point }[] = model.pieces.map((p) => ({ id: scene.add(p.mesh, { glows: p.glows, pattern: model.pattern }), kind: p.kind, pivot: p.pivot }));
  return {
    model,
    at(x, y, heading, team, aim = 0, spin = 0.5) {
      const base: Instance = { model: hull, x, y, z: 0, heading, team };
      return [base, ...pieces.map((p, i) => placeChild(base, p.pivot, { model: p.id, x: 0, y: 0, z: 0, heading: 0, team: 0 }, p.kind === 'turret' ? aim : p.kind === 'arm' ? aim * 0.4 : spin + i * 0.8))];
    },
  };
}
