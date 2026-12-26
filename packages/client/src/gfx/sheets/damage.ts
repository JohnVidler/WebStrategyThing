/** Battle damage: six vehicles, each whole and at damage levels 1 to 3. Pictured at w=1600&h=1360&ppt=80, and at w=960&h=816&ppt=48. */
import { COLOSSUS_CLASS } from '@wst/engine';
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { BLUE, HARVESTER_CLASS, HAWK_CLASS, RED, SKIMMER_CLASS, TANK_CLASS, WALKER_CLASS, ground } from '../units/ground';
import { addUnit } from '../units/place';

/** `Instance.damage` shown with each level. */
const BURN = [0, 0.35, 0.75, 1];

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const rows = [[TANK_CLASS, -6.6, BLUE], [HARVESTER_CLASS, -4.4, RED], [SKIMMER_CLASS, -2.2, BLUE], [WALKER_CLASS, 0.1, RED], [HAWK_CLASS, 2.6, BLUE], [COLOSSUS_CLASS, 6, RED]] as const;
  for (const [cls, y, colour] of rows) {
    for (const level of [0, 1, 2, 3] as const) {
      const x = (level - 1.5) * 4.8;
      items.push(...addUnit(scene, cls.parts, { level, seed: 1 }).at(x, y, 0.6, colour, -0.35, 0.5, undefined, { damage: BURN[level] }));
    }
    labelAt(camera, -9.2, y, 0, cls.name);
  }
  view(0, 0, width, height, camera, items);
};

export default sheet;
