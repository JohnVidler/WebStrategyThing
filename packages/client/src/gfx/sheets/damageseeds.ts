/** Damage varies by seed: the Tank and the Harvester at levels 1 and 2 for all four. Pictured at w=1300&h=900&ppt=110. */
import type { Sheet } from '../review';
import { BLUE, HARVESTER_CLASS, RED, TANK_CLASS } from '../units/ground';
import type { Instance } from '../scene';
import { ground } from '../units/ground';
import { addUnit } from '../units/place';

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const rows = [[TANK_CLASS, 1, BLUE], [TANK_CLASS, 2, BLUE], [HARVESTER_CLASS, 1, RED], [HARVESTER_CLASS, 2, RED]] as const;
  for (const [i, [cls, level, colour]] of rows.entries()) {
    const y = (i - 1.5) * 2;
    for (const seed of [0, 1, 2, 3]) items.push(...addUnit(scene, cls.parts, { level, seed }).at((seed - 1.5) * 2.5, y, 0.6, colour, -0.35, 0.5, undefined, { damage: level === 1 ? 0.35 : 0.75 }));
    labelAt(camera, -5.2, y, 0, `${cls.name} ${level}`);
  }
  view(0, 0, width, height, camera, items);
};

export default sheet;
