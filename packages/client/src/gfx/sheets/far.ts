/** An army from far off: simple models (ppt 24), icons (12) and grouped icons (4). Picture at w=900&h=780. */
import { Clusters } from '../lod/cluster';
import { LodUnits, type Level } from '../lod/pick';
import type { Sheet } from '../review';
import { BLUE, HARVESTER_CLASS, HAWK_CLASS, RED, SCOUT_CLASS, SKIMMER_CLASS, TANK_CLASS, WALKER_CLASS, ground } from '../units/ground';

const sheet: Sheet = ({ scene, tilt, width, view, label }) => {
  const units = new LodUnits(scene);
  const floor = ground(scene);
  const kinds = [SCOUT_CLASS, TANK_CLASS, WALKER_CLASS, SKIMMER_CLASS, HARVESTER_CLASS, HAWK_CLASS];
  const columns = [[0, 3, 0, 0, 3], [1, 1, 2, 1, 1], [2, 5, 1, 5, 2], [4, 0, 4, 5, 4]];
  interface Unit { kind: number; x: number; y: number; heading: number; team: number }
  const army = (cx: number, cy: number, seed: number): Unit[] => {
    const out: Unit[] = [];
    let n = seed;
    for (const side of [-1, 1]) {
      columns.forEach((column, c) => {
        column.forEach((kind, row) => {
          // A fixed scatter, so the ranks are not ruled.
          const j = (k: number): number => (((n * 37 + k * 17) % 11) - 5) / 22;
          n++;
          out.push({ kind, x: cx + side * (1.1 + c * 1.35) + j(1), y: cy + (row - 2) * 1.4 + (c % 2) * 0.35 + j(2), heading: (side < 0 ? 0 : Math.PI) + j(3), team: side < 0 ? BLUE : RED });
        });
      });
    }
    return out;
  };
  const show = (top: number, h: number, ppt: number, level: Level, list: readonly Unit[], text: string): void => {
    units.begin(ppt, tilt);
    units.place(floor.model, 0, 0, 0, 0, 0);
    for (const u of list) units.unit(kinds[u.kind].parts, u.x, u.y, u.heading, u.team, level, 0.3, 1);
    view(0, top, width, h, { x: 0, y: 0, ppt, tilt }, units.instances.slice(0, units.count));
    label(width / 2, top + h - 10, text);
  };
  show(0, 230, 24, 'simple', army(0, 0, 0), '40 units, simple models, 24 px per tile');
  show(234, 140, 12, 'icon', army(0, 0, 0), 'the same as icons, 12 px per tile');

  // A large map far off: several armies, first as plain icons and then grouped.
  const crowd: Unit[] = [];
  [[-60, -8], [-42, 6], [-14, -4], [4, 7], [36, -6], [56, 4]].forEach(([x, y], i) => crowd.push(...army(x, y, i * 13)));
  show(378, 150, 4, 'icon', crowd, '240 units as single icons, 4 px per tile');

  const ppt = 4;
  const groups = new Clusters();
  groups.begin(ppt);
  crowd.forEach((u, i) => groups.add(i, u.x, u.y, u.team, u.kind));
  groups.finish();
  units.begin(ppt, tilt);
  units.place(floor.model, 0, 0, 0, 0, 0);
  for (let i = 0; i < groups.count; i++) {
    const g = groups.list[i];
    const lead = crowd[g.lead];
    units.unit(kinds[lead.kind].parts, g.x, g.y, lead.heading, g.team, 'icon');
    units.badge(g.count);
  }
  view(0, 532, width, 150, { x: 0, y: 0, ppt, tilt }, units.instances.slice(0, units.count));
  label(width / 2, 692, `the same grouped: ${groups.count} icons with counts`);
};

export default sheet;
