/** A hand-made patch of every kind of ground, at `?x=&y=` (tiles, default the middle). */
import { Terrain } from '@wst/engine';
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { addTerrain, buildTerrainModel, crystals, ruin, steamVent, tank, type Scenery } from '../terrain';
import { BLUE, RED, addVehicles } from '../terrain/demo';

// # rock, ^ cliff, ~ water, l lava, v chasm.
const MAP = [
  '......................',
  '..#####........^^^^...',
  '.########.....^^^^^^..',
  '.#########....^^^^^^^.',
  '.#########.....^^^^^^.',
  '..########......^^^...',
  '....####..............',
  '......................',
  '..................vv..',
  '..~~~~..........vvv...',
  '.~~~~~~~.......vvv....',
  '~~~~~~~~~..lll.vv.....',
  '~~~~~~~~~.lllll.......',
  '.~~~~~~~~..lll....##..',
  '..~~~~~~..........###.',
];

function demoTerrain(): Terrain {
  const w = MAP[0].length, h = MAP.length;
  const t = new Terrain(w, h);
  const cliff = new Uint8Array(w * h);
  const at = (x: number, y: number): string => MAP[Math.min(h - 1, Math.max(0, y))][Math.min(w - 1, Math.max(0, x))];
  /** True if every cell within r of (x, y) is the same as it. */
  const inside = (x: number, y: number, r: number): boolean => {
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (at(x + i, y + j) !== at(x, y)) return false;
    return true;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = at(x, y);
      if (c === '#' || c === '^') {
        t.setElevation(x, y, 1);
        cliff[y * w + x] = c === '^' ? 1 : 0;
      } else if (c === 'v') t.setElevation(x, y, -9);
      else if (c === 'l' || c === '~') {
        // Deeper the further from the shore.
        let d = 1;
        while (d < 3 && inside(x, y, d)) d++;
        t.setElevation(x, y, c === 'l' ? -(5 + d) : -(d * 2 - 1));
      }
    }
  }
  t.computeHeights(cliff);
  return t;
}

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view }) => {
  const query = new URLSearchParams(location.search);
  const items: Instance[] = [...addTerrain(scene, buildTerrainModel(demoTerrain(), 4)).all];
  const add = (s: Scenery): number => scene.add(s.mesh, { glows: s.glows });
  const put = (model: number, x: number, y: number, heading = 0): number => items.push({ model, x, y, z: 0, heading, team: 0 });
  const gem = add(crystals());
  for (const [x, y, heading] of [[11.5, 1.6, 0], [12.6, 2.4, 2], [11.3, 3.2, 4]]) put(gem, x, y, heading);
  put(add(steamVent()), 10.5, 7.5);
  put(add(tank()), 20, 7);
  put(add(ruin()), 13.6, 8.8);
  const vehicle = addVehicles(scene);
  for (const [x, y, heading] of [[2.5, 7.4, 0], [4.2, 7.9, 0.1], [6, 7.3, -0.2], [11.2, 5.4, 1.2]]) items.push(...vehicle(x, y, heading, BLUE));
  for (const [x, y, heading] of [[16.5, 6.8, 3.1], [18.3, 12.3, 3.6], [15.8, 13.6, 3.3], [20.3, 10.5, 2.6]]) items.push(...vehicle(x, y, heading, RED));
  view(0, 0, width, height, { x: Number(query.get('x') ?? 11), y: Number(query.get('y') ?? 7.5), ppt, tilt }, items);
};

export default sheet;
