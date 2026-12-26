/** What each design throws off when it is damaged or dies. Pictured at w=1200&h=900&ppt=110. */
import { COLOSSUS_CLASS } from '@wst/engine';
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { looseParts } from '../units/damage';
import { BLUE, HARVESTER_CLASS, HAWK_CLASS, RED, SKIMMER_CLASS, TANK_CLASS, WALKER_CLASS, ground } from '../units/ground';

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  for (const [i, cls] of [TANK_CLASS, HARVESTER_CLASS, SKIMMER_CLASS, WALKER_CLASS, HAWK_CLASS, COLOSSUS_CLASS].entries()) {
    const y = (i - 2.5) * 1.3;
    for (const [j, of] of looseParts(cls.parts, i + 1).entries()) items.push({ model: scene.add(of, { pattern: 0.6 }), x: (j - 2.5) * 1.4, y, z: 0, heading: 0.5 + j, team: i % 2 ? RED : BLUE });
    labelAt(camera, -4.7, y, 0, cls.name);
  }
  view(0, 0, width, height, camera, items);
};

export default sheet;
