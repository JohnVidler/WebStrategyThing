/** Every piece of scenery and map feature: the four kinds in three variants, crystals as they are mined, the steam vent in use, and chasm lips. */
import { HARVESTER_CLASS, LIGHT_FACTORY_CLASS, SCOUT_CLASS, TANK_CLASS, Terrain } from '@wst/engine';
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { CRYSTAL_VARIANTS, addTerrain, buildTerrainModel, crystals, hall, ruin, shack, steamVent, tank, type Scenery } from '../terrain';
import { BLUE, RED } from '../units/ground';
import { addUnit } from '../units/place';

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  // A flat floor the size of the picture, with a chasm and a lake along the bottom.
  const cols = Math.ceil(width / ppt), rows = Math.ceil(height / ppt);
  const terrain = new Terrain(cols, rows);
  for (let x = 1; x < cols - 1; x++) {
    for (const y of [rows - 2, rows - 1]) {
      if (x >= 2 && x < 7) terrain.setElevation(x, y, -9);
      if (x >= cols - 6 && x < cols - 2) terrain.setElevation(x, y, -1);
    }
  }
  terrain.computeHeights(new Uint8Array(cols * rows));
  const camera = { x: cols / 2, y: rows / 2, ppt, tilt };
  const items: Instance[] = [...addTerrain(scene, buildTerrainModel(terrain, 3)).all];
  const left = (cols - width / ppt) / 2, top = (rows - height / ppt) / 2;
  const put = (s: Scenery, x: number, y: number): void => {
    items.push({ model: scene.add(s.mesh, { glows: s.glows }), x: left + x, y: top + y, z: 0, heading: 0, team: 0 });
  };
  const name = (x: number, y: number, text: string): void => labelAt(camera, left + x, top + y, 0, text);
  const kinds: [string, (variant: number) => Scenery, number, number][] = [['shack', shack, 1.6, 1.3], ['storage tank', tank, 1.6, 2.9], ['hall', hall, 6.6, 1.7], ['ruin', ruin, 6.6, 4.5]];
  for (const [label, make, x, y] of kinds) {
    const apart = x > 3 ? 2.7 : 1.3;
    for (let v = 0; v < 3; v++) put(make(v), x + v * apart, y);
    name(x + apart, y + (x > 3 ? 1.25 : 0.7), label);
  }
  [1, 0.7, 0.4, 0].forEach((fill, i) => {
    for (let v = 0; v < CRYSTAL_VARIANTS; v++) put(crystals(fill, v), 14.8 + i * 1.3, 1.2 + v * 1.3);
    name(14.8 + i * 1.3, 0.35, `fill ${fill}`);
  });
  put(steamVent(), 1.6, 6.2);
  put(steamVent(), 3.4, 6.2);
  put(steamVent(), 5.2, 6.2);
  put(steamVent(), 7, 6.2);
  name(4.3, 7.2, 'steam vent: open, driven over, beside a building');
  const cast = [[SCOUT_CLASS, 3.4, 6.2, -0.3, BLUE], [TANK_CLASS, 5.9, 6.4, 3.4, RED], [LIGHT_FACTORY_CLASS, 7, 6.2, 0, BLUE], [HARVESTER_CLASS, 13.4, 5.6, -1.2, BLUE]] as const;
  for (const [c, x, y, heading, team] of cast) items.push(...addUnit(scene, c.parts).at(left + x, top + y, heading, team));
  view(0, 0, width, height, camera, items);
};

export default sheet;
