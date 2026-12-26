/**
 * Crystal ground on real terrain: a lone crystal, a pair, a field of mixed fill and a mined-out one, with a Harvester and a
 * Tank for scale, and every cluster variant along the bottom. Designed for 20 x 13 tiles.
 */
import { HARVESTER_CLASS, TANK_CLASS, Terrain } from '@wst/engine';
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { CRYSTAL_VARIANTS, addCrystalLayer, addTerrain, buildTerrainModel, crystals } from '../terrain';
import { BLUE, RED } from '../units/ground';
import { addUnit } from '../units/place';

/** x, y, fill; offsets from the middle of the picture. */
const NODES: readonly (readonly [number, number, number])[] = [
  // A lone one, and a pair.
  [-7.5, -4, 1], [-2.6, -4.3, 1], [-0.2, -3.2, 0.75],
  // A big field.
  [-7, 1.2, 1], [-5, -0.1, 0.5], [-4.6, 2.6, 0.75], [-2.4, 1.3, 1], [-0.4, 0.3, 0.25], [-0.6, 3, 1], [1.8, 1.6, 0.75], [3.6, 0.2, 1], [3.9, 2.8, 0.5], [6, 1.4, 1], [7.8, 2.9, 0.25], [6.6, -0.6, 0],
  // Mined out, alone.
  [7, -4, 0],
];

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view }) => {
  const mx = 32, my = 32;
  const terrain = new Terrain(64, 64);
  for (let x = mx + 2; x < mx + 6; x++) for (let y = my - 7; y < my - 3; y++) terrain.setElevation(x, y, x === mx + 2 && y === my - 4 ? 0 : 1);
  terrain.computeHeights(new Uint8Array(64 * 64));
  const items: Instance[] = [...addTerrain(scene, buildTerrainModel(terrain, 7)).all];
  const layer = addCrystalLayer(scene, 7, (x, y) => terrain.heightAt(x, y) === 0 && terrain.depthAt(x, y) === 0);
  layer.update(NODES.map((n) => mx + n[0]), NODES.map((n) => my + n[1]), NODES.map((n) => n[2]));
  items.push(...layer.instances);
  const add = (x: number, y: number, fill: number, variant: number): void => {
    const s = crystals(fill, variant);
    items.push({ model: scene.add(s.mesh, { glows: s.glows }), x: mx + x, y: my + y, z: 0, heading: 0, team: 0 });
  };
  NODES.forEach(([x, y, fill], i) => add(x, y, fill, i));
  for (let v = 0; v < CRYSTAL_VARIANTS; v++) add(-6 + v * 2.2, 5.4, 1, v);
  items.push(...addUnit(scene, HARVESTER_CLASS.parts).at(mx - 3.4, my + 0.6, 0.6, BLUE));
  items.push(...addUnit(scene, TANK_CLASS.parts).at(mx + 2.4, my - 0.6, 2.5, RED, 0.2));
  view(0, 0, width, height, { x: mx, y: my, ppt, tilt }, items);
};

export default sheet;
