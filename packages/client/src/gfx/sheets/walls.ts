/** Wall joints: straight, corner, T, cross, diagonal, a gate-sized gap, ends and a thick wall. Pictured at w=1400&h=900&ppt=70. */
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { BLUE, RED, ground } from '../units/ground';
import { wallModel } from '../units/buildings';

/** Rows of tiles, '#' a wall. Neighbours join as in a match: by sides, else by corners. */
const PLAN = [
  '#####..###..#...#',
  '.......#........#',
  '.###...#..#....#.',
  '.#.....#..#...#..',
  '.#....###.###....',
  '..........#......',
  '##..##....#...#.#',
  '...............#.',
  '#..#..........#.#',
];

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, label }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const is = (c: number, r: number): boolean => PLAN[r]?.[c] === '#';
  const models = new Map<number, number>();
  PLAN.forEach((line, r) => {
    [...line].forEach((_, c) => {
      if (!is(c, r)) return;
      let joined = (is(c, r - 1) ? 1 : 0) | (is(c + 1, r) ? 2 : 0) | (is(c, r + 1) ? 4 : 0) | (is(c - 1, r) ? 8 : 0);
      ([[1, -1], [1, 1], [-1, 1], [-1, -1]] as const).forEach(([sx, sy], k) => {
        if (is(c + sx, r + sy) && !is(c + sx, r) && !is(c, r + sy)) joined |= 16 << k;
      });
      let id = models.get(joined);
      if (id === undefined) {
        const wall = wallModel(['frame.small', 'armor.plate', 'armor.plate'], joined);
        id = scene.add(wall.mesh, { glows: wall.glows, pattern: 0.6 });
        models.set(joined, id);
      }
      items.push({ model: id, x: c - (line.length - 1) / 2, y: r - (PLAN.length - 1) / 2, z: 0, heading: 0, team: c > 9 ? RED : BLUE });
    });
  });
  view(0, 0, width, height, camera, items);
  label(width / 2, height - 20, 'straight, T, cross, corners, gate gap, diagonals, lone piece');
};

export default sheet;
