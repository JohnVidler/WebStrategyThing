/** A hand-made patch of every kind of ground, at `?x=&y=` (tiles, default the middle). */
import { Terrain, HARVESTER_CLASS, HAWK_CLASS, LASER_TURRET_CLASS, LIGHT_FACTORY_CLASS, SCOUT_CLASS, SKIMMER_CLASS, TANK_CLASS, WALKER_CLASS, type ClassTemplate } from '@wst/engine';
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { addTerrain, buildTerrainModel, crystals, ruin, shack, steamVent, tank, type Scenery } from '../terrain';
import { BLUE, RED } from '../units/ground';
import { addUnit } from '../units/place';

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
  [[11.5, 1.6, 1], [12.6, 2.4, 0.6], [11.3, 3.2, 0.2]].forEach(([x, y, fill], i) => put(add(crystals(fill, i)), x, y));
  put(add(steamVent()), 10.5, 7.5);
  put(add(steamVent()), 8.6, 7.2);
  put(add(tank()), 20.5, 6.5);
  put(add(shack()), 19.5, 7.5);
  put(add(ruin()), 14, 9);
  const cast: [ClassTemplate, number, number, number, number, number][] = [
    [LIGHT_FACTORY_CLASS, 8.5, 9.5, 0, BLUE, 0], [LASER_TURRET_CLASS, 11.5, 9.5, 0, BLUE, 0.5], [SCOUT_CLASS, 2.5, 7.4, 0, BLUE, 0.3], [TANK_CLASS, 4.4, 7.9, 0.1, BLUE, -0.2],
    [HARVESTER_CLASS, 12.7, 3.9, -2, BLUE, 0], [SCOUT_CLASS, 8.6, 7.2, -0.4, BLUE, 0], [WALKER_CLASS, 11.2, 5.6, 0.9, BLUE, -0.5], [HAWK_CLASS, 13.4, 6.2, 0.4, BLUE, 0], [SKIMMER_CLASS, 5.6, 11.4, 0.3, BLUE, 0.2],
    [TANK_CLASS, 16.5, 6.9, 3.1, RED, 0.2], [SCOUT_CLASS, 18.3, 12.3, 3.6, RED, 0], [WALKER_CLASS, 15.8, 13.6, 3.3, RED, 0.3], [TANK_CLASS, 20.3, 10.5, 2.6, RED, 0.5],
  ];
  for (const [c, x, y, heading, team, aim] of cast) items.push(...addUnit(scene, c.parts).at(x, y, heading, team, aim));
  view(0, 0, width, height, { x: Number(query.get('x') ?? 11), y: Number(query.get('y') ?? 7.5), ppt, tilt }, items);
};

export default sheet;
