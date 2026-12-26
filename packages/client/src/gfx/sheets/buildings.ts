/** The covered buildings, with a Scout for scale. Pictured at w=1600&h=800&ppt=140. */
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { BLUE, BUILDING_CLASSES, RED, SCOUT_CLASS, ground } from '../units/ground';
import { addUnit } from '../units/place';

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const spots: readonly (readonly [number, number, number])[] = [[-3.85, -0.2, BLUE], [-0.75, -0.2, BLUE], [1.5, -0.2, RED], [3.9, -0.2, BLUE]];
  BUILDING_CLASSES.forEach((cls, i) => {
    const [x, y, colour] = spots[i];
    items.push(...addUnit(scene, cls.parts).at(x, y, 0, colour, 0.9, -0.3));
    labelAt(camera, x, y + 2.05, 0, cls.name);
  });
  items.push(...addUnit(scene, SCOUT_CLASS.parts).at(0.6, 1.35, 1.0, BLUE, -0.3));
  labelAt(camera, 0.6, 2.05, 0, 'Scout (scale)');
  view(0, 0, width, height, camera, items);
};

export default sheet;
