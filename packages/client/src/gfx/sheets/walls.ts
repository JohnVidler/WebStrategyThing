/** Walls: a long run, corners, junctions, diagonals, ends and lone pieces. Pictured at w=1300&h=800&ppt=64 (48 to judge play size). */
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { BLUE, RED, ground } from '../units/ground';
import { wallModel, wallTower, wallVariant } from '../units/buildings';

/** Rows of tiles, '#' a wall. Neighbours join as in a match: by sides, else by corners. */
const PLAN = [
  '##################.#',
  '#..................#',
  '#..####..###...#..#.',
  '#.....#........#.#..',
  '####..#...#...###...',
  '......#..###...#....',
  '##.##.....#.....#...',
  '...............#.#..',
  '.#....#...#...#...#.',
  '......##.##.#.......',
];

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, label }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const is = (c: number, r: number): boolean => PLAN[r]?.[c] === '#';
  const models = new Map<string, number>();
  PLAN.forEach((line, r) => {
    [...line].forEach((_, c) => {
      if (!is(c, r)) return;
      let joined = (is(c, r - 1) ? 1 : 0) | (is(c + 1, r) ? 2 : 0) | (is(c, r + 1) ? 4 : 0) | (is(c - 1, r) ? 8 : 0);
      ([[1, -1], [1, 1], [-1, 1], [-1, -1]] as const).forEach(([sx, sy], k) => {
        if (is(c + sx, r + sy) && !is(c + sx, r) && !is(c, r + sy)) joined |= 16 << k;
      });
      const tower = wallTower(joined, c, r), variant = tower ? 0 : wallVariant(c, r);
      const key = `${joined} ${tower} ${variant}`;
      let id = models.get(key);
      if (id === undefined) {
        const wall = wallModel(['frame.small', 'armor.plate', 'armor.plate'], joined, tower, variant);
        id = scene.add(wall.mesh, { glows: wall.glows, pattern: 0.6 });
        models.set(key, id);
      }
      items.push({ model: id, x: c - (line.length - 1) / 2, y: r - (PLAN.length - 1) / 2, z: 0, heading: 0, team: c > 12 ? RED : BLUE });
    });
  });
  view(0, 0, width, height, camera, items);
  label(width / 2, height - 14, 'long run, corners, T, cross, gate gaps, diagonals, ends, lone pieces');
};

export default sheet;
