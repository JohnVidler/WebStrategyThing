/** Two armies in loose formation, to judge how units read in play. Pictured at ppt=24 and ppt=48. */
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { BLUE, HARVESTER_CLASS, HAWK_CLASS, RED, SCOUT_CLASS, SKIMMER_CLASS, TANK_CLASS, WALKER_CLASS, ground } from '../units/ground';
import { addUnit, type Placed } from '../units/place';

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, label }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const kinds: Placed[] = [SCOUT_CLASS, TANK_CLASS, WALKER_CLASS, SKIMMER_CLASS, HARVESTER_CLASS, HAWK_CLASS].map((c) => addUnit(scene, c.parts));
  // Columns from the front line back: which kind each row of a column is.
  const columns = [[0, 3, 0, 0, 3], [1, 1, 2, 1, 1], [2, 5, 1, 5, 2], [4, 0, 4, 5, 4]];
  let n = 0;
  for (const side of [-1, 1]) {
    columns.forEach((column, c) => {
      column.forEach((kind, row) => {
        // A fixed scatter, so the ranks are not ruled.
        const j = (k: number): number => (((n * 37 + k * 17) % 11) - 5) / 22;
        n++;
        if (c === 3 && row === 3) return;
        const x = side * (1.1 + c * 1.35) + j(1), y = (row - 2) * 1.4 + (c % 2) * 0.35 + j(2);
        const heading = (side < 0 ? 0 : Math.PI) + j(3);
        items.push(...kinds[kind].at(x, y, heading, side < 0 ? BLUE : RED, j(4) * 1.6, j(5) * 6));
      });
    });
  }
  view(0, 0, width, height, camera, items);
  label(width / 2, height - 14, `${(n - 2).toString()} units, ${ppt} px per tile`);
};

export default sheet;
