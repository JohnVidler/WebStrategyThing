/** Part of a generated 128 x 128 map, at `?x=&y=` (tiles) and `?seed=`, labelled with the triangle count and build time. */
import { Rng, generateTerrain } from '@wst/engine';
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { addTerrain, buildTerrainModel } from '../terrain';
import { BLUE, RED, addVehicles } from '../terrain/demo';

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, label }) => {
  const query = new URLSearchParams(location.search);
  const seed = Number(query.get('seed') ?? 11);
  const terrain = generateTerrain(128, 128, new Rng(seed), [{ x: 12, y: 12, r: 8 }, { x: 64, y: 64, r: 6 }], 'standard', 2.5, false, { lakes: 2, lava: 1, chasms: 1 });
  const started = performance.now();
  const model = buildTerrainModel(terrain, seed);
  const took = performance.now() - started;
  const camera = { x: Number(query.get('x') ?? 40), y: Number(query.get('y') ?? 34), ppt, tilt };
  const items: Instance[] = addTerrain(scene, model).visible(camera, width, height);
  const vehicle = addVehicles(scene);
  // A few on whatever open ground is near fixed spots in the picture.
  [[-18, -8], [-15, -6], [-12, -9], [-3, 2], [1, 3], [10, -5], [13, 6], [17, 4], [-9, 10], [6, 11]].forEach(([dx, dy], i) => {
    const spot = terrain.nearestWalkable(Math.floor(camera.x + dx), Math.floor(camera.y + dy));
    if (spot) items.push(...vehicle(spot[0] + 0.5, spot[1] + 0.5, i * 0.9, i < 5 ? BLUE : RED));
  });
  view(0, 0, width, height, camera, items);
  label(width / 2, 14, `128 x 128, ${Math.round(model.triangles / 1000)}k triangles, built in ${took.toFixed(0)} ms`);
};

export default sheet;
