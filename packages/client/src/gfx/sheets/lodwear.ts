/** Three units at each level of detail by wear 0 to 3 (a different seed each row). Picture at w=1200&h=380. */
import * as engine from '@wst/engine';
import { LodUnits, type Level } from '../lod/pick';
import type { Sheet } from '../review';
import { BLUE, RED, ground } from '../units/ground';

const NAMES = ['TANK', 'WALKER', 'HAWK'];
const DAMAGE = [0, 0.5, 0.8, 1];
/** Each level, the zoom it is drawn for and how much the picture is enlarged. */
const LEVELS: readonly [Level, number, number][] = [['full', 64, 1], ['simple', 28, 1], ['icon', 12, 1.6]];

const sheet: Sheet = ({ scene, tilt, width, height, view, label }) => {
  const units = new LodUnits(scene);
  const floor = ground(scene);
  const classes = engine as unknown as Record<string, { name: string; parts: readonly string[] }>;
  const w = width / LEVELS.length, h = (height - 30) / NAMES.length, cw = w / DAMAGE.length;
  LEVELS.forEach(([level, ppt, zoom], l) => {
    NAMES.forEach((key, row) => {
      const { parts } = classes[`${key}_CLASS`];
      DAMAGE.forEach((damage, col) => {
        units.begin(ppt, tilt);
        units.place(floor.model, 0, 0, 0, 0, 0);
        units.unit(parts, 0, 0, -0.5, row % 2 ? RED : BLUE, level, 0.35, 0.7, { damage, seed: row + 1 });
        const size = Math.min(cw, h) - 4;
        // The full and simple cells are scaled to the cell; the icon is shown at its own size, a little enlarged.
        const shown = level === 'icon' ? ppt * zoom : size / 1.9;
        view(l * w + col * cw + (cw - size) / 2, 30 + row * h, size, size, { x: 0, y: -0.1, ppt: shown, tilt }, units.instances.slice(0, units.count));
      });
    });
    DAMAGE.forEach((_, col) => label(l * w + (col + 0.5) * cw, 24, `wear ${col}`));
    label(l * w + w / 2, 8, level);
  });
  label(width / 2, height - 6, 'Tank, Walker, Hawk');
};

export default sheet;
