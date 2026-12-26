/** Damage from 0 to 1 over a few units, by day (above) and night, and a rotor blur disc over a unit (right). */
import { HARVESTER_CLASS, SCOUT_CLASS, TANK_CLASS, WALKER_CLASS } from '@wst/engine';
import type { Sheet } from '../review';
import { mesh, type Instance } from '../scene';
import { addTerrain, buildTerrainModel } from '../terrain';
import { BLUE, RED } from '../units/ground';
import { addUnit } from '../units/place';
import { Terrain } from '@wst/engine';

const LEVELS = [0, 0.25, 0.5, 0.75, 1];

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, label }) => {
  const designs = [TANK_CLASS, HARVESTER_CLASS, WALKER_CLASS, SCOUT_CLASS].map((c) => addUnit(scene, c.parts));
  const disc = scene.add(mesh((m) => m.drum(0, 0, 55, 0, 2, { colour: 0x8b95a5, rim: false }, 32)), { blur: true });
  const ground = addTerrain(scene, buildTerrainModel(new Terrain(64, 64), 3)).all;
  const cell = Math.max(1.6, (width - 2) / ppt / 6), row = 1.5;
  const items: Instance[] = [...ground];
  const left = 32 - width / ppt / 2, top = 32 - height / ppt / 4;
  designs.forEach((design, r) => {
    LEVELS.forEach((damage, i) => {
      const pieces = design.at(left + 1 + i * cell, top + 0.9 + r * row, 0.35, r % 2 ? RED : BLUE, -0.3);
      for (const p of pieces) Object.assign(p, { damage, seed: r + 1 });
      items.push(...pieces);
    });
    const x = left + 1 + 5 * cell, y = top + 0.9 + r * row;
    items.push(...design.at(x, y, 0.35, r % 2 ? RED : BLUE, -0.3), { model: disc, x, y, z: 1.1, heading: r * 0.9, team: 0 });
  });
  const camera = { x: 32, y: 32, ppt, tilt };
  view(0, 0, width, height / 2, camera, items, 1);
  view(0, height / 2, width, height / 2, camera, items, 0);
  LEVELS.forEach((d, i) => label((1 + i * cell) * ppt, 10, String(d)));
};

export default sheet;
