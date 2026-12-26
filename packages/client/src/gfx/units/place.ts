/** Puts a `UnitModel` into a scene and makes the instances that draw one of it. */
import { placeChild, type GfxScene, type Instance } from '../scene';
import { buildUnitModel, type UnitModel, type UnitPiece } from './index';
import type { Wear } from './kit';

/** How one unit is at present. */
export interface UnitState {
  /** `Instance.damage`: scorching and lost paint, 0 to 1. */
  readonly damage?: number;
  /** `Instance.seed`: the unit's id will do, so that two units of one design wear differently. */
  readonly seed?: number;
  /** Rotors at rest show their blades; turning (the default), a see-through blur. */
  readonly stopped?: boolean;
}

export interface Placed {
  readonly model: UnitModel;
  /**
   * The instances for one unit: the hull, then its pieces. `aim` turns turrets (and arms) from the heading; `spin` turns dishes
   * and rotors. `walk` (radians, one stride each 2π) steps the legs, the two groups half a stride apart; without it they stand.
   */
  at(x: number, y: number, heading: number, team: number, aim?: number, spin?: number, walk?: number, state?: UnitState): Instance[];
}

/** How far a stepping leg swings about its hip (radians) and how high it lifts (model units). */
const SWING = 0.3;
const LIFT = 9;

export function addUnit(scene: GfxScene, parts: readonly string[], wear?: Wear): Placed {
  const model = buildUnitModel(parts, wear);
  const hull = scene.add(model.hull, { glows: model.glows, pattern: model.pattern });
  const pieces = model.pieces.map((p) => ({ ...p, id: scene.add(p.mesh, { glows: p.glows, pattern: model.pattern, ...(p.kind === 'blur' ? { blur: true, castShadow: false } : {}) }) }));
  const turnOf = (p: UnitPiece, aim: number, spin: number, i: number): number => (p.kind === 'turret' ? aim : p.kind === 'arm' ? aim * 0.4 : p.kind === 'leg' ? 0 : spin + i * 0.8);
  // Only a vehicle's rotors have a blur: a wind turbine's blades always show.
  const fast = pieces.some((p) => p.kind === 'blur');
  const turning = pieces.filter((p) => !fast || p.kind !== 'rotor');
  const still = pieces.filter((p) => p.kind !== 'blur');
  return {
    model,
    at(x, y, heading, team, aim = 0, spin = 0.5, walk, state) {
      const base: Instance = { model: hull, x, y, z: 0, heading, team, damage: state?.damage, seed: state?.seed };
      return [
        base,
        ...(state?.stopped ? still : turning).map((p, i) => {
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
