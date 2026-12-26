/** Puts a `UnitModel` into a scene and makes the instances that draw one of it. */
import { placeChild, type GfxScene, type Instance } from '../scene';
import { buildUnitModel, type UnitModel, type UnitPiece } from './index';

export interface Placed {
  readonly model: UnitModel;
  /**
   * The instances for one unit: the hull, then its pieces. `aim` turns turrets (and arms) from the heading; `spin` turns dishes
   * and rotors. `walk` (radians, one stride each 2π) steps the legs, the two groups half a stride apart; without it they stand.
   */
  at(x: number, y: number, heading: number, team: number, aim?: number, spin?: number, walk?: number): Instance[];
}

/** How far a stepping leg swings about its hip (radians) and how high it lifts (model units). */
const SWING = 0.3;
const LIFT = 9;

export function addUnit(scene: GfxScene, parts: readonly string[]): Placed {
  const model = buildUnitModel(parts);
  const hull = scene.add(model.hull, { glows: model.glows, pattern: model.pattern });
  const pieces = model.pieces.map((p) => ({ ...p, id: scene.add(p.mesh, { glows: p.glows, pattern: model.pattern }) }));
  const turnOf = (p: UnitPiece, aim: number, spin: number, i: number): number => (p.kind === 'turret' ? aim : p.kind === 'arm' ? aim * 0.4 : p.kind === 'leg' ? 0 : spin + i * 0.8);
  return {
    model,
    at(x, y, heading, team, aim = 0, spin = 0.5, walk) {
      const base: Instance = { model: hull, x, y, z: 0, heading, team };
      return [
        base,
        ...pieces.map((p, i) => {
          let turn = turnOf(p, aim, spin, i), lift = 0;
          if (p.kind === 'leg' && walk !== undefined) {
            const phase = walk + (p.group ?? 0) * Math.PI;
            // Forward while lifted, back while planted: a positive turn moves a right-hand foot astern.
            turn = -Math.sign(p.pivot[1]) * SWING * Math.sin(phase);
            lift = Math.max(0, Math.cos(phase)) * LIFT * Math.min(2.5, model.height / 80);
          }
          return placeChild(base, [p.pivot[0], p.pivot[1], p.pivot[2] + lift], { model: p.id, x: 0, y: 0, z: 0, heading: 0, team: 0 }, turn);
        }),
      ];
    },
  };
}
