/**
 * Battle damage: six vehicles, each whole, at level 1, at level 1 with a gun broken, at level 2 with two modules broken and
 * dead. Pictured at w=1900&h=1360&ppt=80, and at w=1140&h=816&ppt=48.
 */
import { COLOSSUS_CLASS, PARTS } from '@wst/engine';
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { VEHICLE_WEAR, WRECK_SHADE } from '../lod/pick';
import { BLUE, HARVESTER_CLASS, HAWK_CLASS, RED, SKIMMER_CLASS, TANK_CLASS, WALKER_CLASS, ground } from '../units/ground';
import { addUnit } from '../units/place';

/** The bits of `Wear.broken` for the first of each of these slots that the design has, one module a name. */
function bits(parts: readonly string[], slots: readonly (readonly string[])[], most: number): number {
  let mask = 0, n = 0;
  for (const any of slots) {
    const i = parts.findIndex((id, at) => !((mask >>> at) & 1) && any.includes(PARTS[id]?.slot));
    if (i < 0 || n >= most) continue;
    mask |= 1 << i;
    n++;
  }
  return mask;
}

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt, label }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const rows = [[TANK_CLASS, -6.6, BLUE], [HARVESTER_CLASS, -4.4, RED], [SKIMMER_CLASS, -2.2, BLUE], [WALKER_CLASS, 0.1, RED], [HAWK_CLASS, 2.6, BLUE], [COLOSSUS_CLASS, 6, RED]] as const;
  const gun = [['weapon'], ['cargo']], two = [['weapon'], ['sensor', 'radar', 'cargo', 'armor'], ['battery', 'armor', 'cargo', 'sensor', 'cpu']];
  for (const [cls, y, colour] of rows) {
    const states = [
      { level: 0, seed: 1 },
      { level: 1, seed: 1 },
      { level: 1, seed: 1, broken: bits(cls.parts, gun, 1) },
      { level: 2, seed: 1, broken: bits(cls.parts, two, 2) },
      { level: 3, seed: 1 },
    ] as const;
    for (const [i, wear] of states.entries()) {
      const hurt = [0, 0.5, 0.5, 0.8, 1][i];
      const unit = addUnit(scene, cls.parts, wear).at((i - 2) * 4.3, y, 0.6, colour, -0.35, 0.5, undefined, { damage: hurt * VEHICLE_WEAR });
      items.push(...unit.map((it) => ({ ...it, brightness: i === 4 ? WRECK_SHADE : 1 })));
    }
    labelAt(camera, -10.9, y, 0, cls.name);
  }
  for (const [i, text] of ['whole', 'level 1', 'level 1, gun broken', 'level 2, two broken', 'wreck'].entries()) label(width / 2 + (i - 2) * 4.3 * ppt - 30, 6, text);
  view(0, 0, width, height, camera, items);
};

export default sheet;
