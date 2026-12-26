/** Every weapon on a chassis it fits, turned off-axis. Pictured at w=1600&h=1200&ppt=100. */
import type { Sheet } from '../review';
import { BLUE, RED } from '../units/ground';
import { draw, grid } from '../units/sheetKit';

const WEAPONS: readonly (readonly [string, string])[] = [
  ['gun.light', 'light'], ['gun.cannon', 'medium'], ['cannon.siege', 'superheavy'], ['gun.rotary', 'superheavy'],
  ['laser.beam', 'medium'], ['tesla.coil', 'medium'], ['flak.cannon', 'medium'], ['flame.projector', 'medium'],
  ['rail.gun', 'heavy'], ['ion.gun', 'medium'], ['mortar.lob', 'medium'], ['howitzer.lob', 'superheavy'],
  ['missile.small', 'medium'], ['missile.medium', 'medium'], ['missile.large', 'heavy'], ['missile.huge', 'heavy'],
];

const sheet: Sheet = (context) => {
  const places = grid(WEAPONS.length, 4, 3.9, 2.9);
  draw(context, WEAPONS.map(([id, size], i) => ({ ...places[i], parts: [`chassis.${size}`, 'cpu.basic', 'motor.large', id], colour: (i + Math.floor(i / 4)) % 2 ? RED : BLUE, label: `${id} (${size})`, under: 1.3 })), 0.45, -0.5);
};

export default sheet;
