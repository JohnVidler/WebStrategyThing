/** Every chassis on every drive it may carry. Pictured at w=1400&h=2150&ppt=56. */
import { PARTS } from '@wst/engine';
import type { Sheet } from '../review';
import { BLUE, RED } from '../units/ground';
import { draw, type Cell } from '../units/sheetKit';

/** [chassis, column width in tiles] */
const CHASSIS: readonly (readonly [string, number])[] = [
  ['micro', 1.1], ['drone', 1.5], ['light', 1.4], ['long.light', 1.8], ['medium', 1.8], ['long.medium', 2.4], ['heavy', 2.2], ['long.heavy', 3], ['superheavy', 3.1], ['colossus', 4.2],
];
/** [drive, row height in tiles] */
const DRIVES: readonly (readonly [string, number])[] = [
  ['motor.small', 3.5], ['motor.turbo', 3.5], ['motor.large', 3.5], ['motor.huge', 3.5], ['motor.amphibious', 3.5], ['motor.hover', 3.5], ['rotor', 4], ['legs.light', 3.8], ['legs.heavy', 4], ['legs.colossus', 4],
];

const sheet: Sheet = (context) => {
  const total = (list: readonly (readonly [string, number])[]): number => list.reduce((n, [, v]) => n + v, 0);
  const cells: Cell[] = [];
  let y = -total(DRIVES) / 2;
  for (const [drive, h] of DRIVES) {
    let x = -total(CHASSIS) / 2;
    for (const [i, [name, w]] of CHASSIS.entries()) {
      const frame = PARTS[`chassis.${name}`];
      if ((frame.size ?? 0) >= (PARTS[drive].minSize ?? 0)) {
        cells.push({ x: x + w / 2, y: y + h * 0.45, parts: [frame.id, 'cpu.basic', drive], colour: i % 2 ? RED : BLUE, label: `${name} ${drive.replace('motor.', '').replace('amphibious', 'amph').replace('legs.light', 'legs L').replace('legs.heavy', 'legs H').replace('legs.colossus', 'legs C')}`, under: h * 0.46 });
      }
      x += w;
    }
    y += h;
  }
  draw(context, cells);
};

export default sheet;
