/** The covered vehicles, large. Pictured at w=1600&h=900&ppt=150. */
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { BLUE, RED, UNIT_CLASSES, ground } from '../units/ground';
import { addUnit } from '../units/place';

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  // Where each stands (tiles at 150 px per tile on a 1600 x 900 page), its heading and its turret's aim.
  // Where each stands (tiles at 150 px per tile on a 1600 x 900 page), its heading, its turret's aim and its owner: the colossus
  // has the right-hand side to itself.
  const spots: readonly (readonly [number, number, number, number, number])[] = [
    [-4.2, -1.5, 0.5, -0.5, BLUE],
    [-2.0, -1.5, 0.75, 0, BLUE],
    [0.3, -1.5, 2.3, -0.7, RED],
    [-4.0, 1.25, 0.9, 0.6, BLUE],
    [-1.7, 0.95, 1.9, 0.5, RED],
    [0.5, 1.25, 0.35, 0.8, BLUE],
    [2.95, 0, 2.1, -0.5, RED],
  ];
  UNIT_CLASSES.forEach((cls, i) => {
    const [x, y, heading, aim, colour] = spots[i];
    items.push(...addUnit(scene, cls.parts).at(x, y, heading, colour, aim));
    labelAt(camera, x, i === 6 ? 2.6 : y + 1.15, 0, cls.name);
  });
  view(0, 0, width, height, camera, items);
};

export default sheet;
