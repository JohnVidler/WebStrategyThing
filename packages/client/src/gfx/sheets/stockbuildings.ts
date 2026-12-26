/** Every stock building, labelled, with alternating owners. Pictured at w=1800&h=2000&ppt=80. */
import { PARTS, STARTER_CLASSES } from '@wst/engine';
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { BLUE, RED, ground } from '../units/ground';
import { addUnit } from '../units/place';

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const classes = STARTER_CLASSES.filter((c) => PARTS[c.parts[0]].structure);
  const cols = 5, rows = Math.ceil(classes.length / cols);
  const cw = width / ppt / cols, ch = height / ppt / rows;
  classes.forEach((cls, i) => {
    const x = ((i % cols) + 0.5 - cols / 2) * cw, y = (Math.floor(i / cols) + 0.5 - rows / 2) * ch + 0.25;
    items.push(...addUnit(scene, cls.parts).at(x, y, 0, i % 2 ? RED : BLUE, 0.9, -0.3));
    labelAt(camera, x, y + (PARTS[cls.parts[0]].footprint ?? 1) / 2 + 0.3, 0, cls.name);
  });
  view(0, 0, width, height, camera, items);
};

export default sheet;
