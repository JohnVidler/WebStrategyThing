/** One design changed a step at a time, as in the designer. Pictured at w=1600&h=800&ppt=150. */
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { BLUE, ground } from '../units/ground';
import { addUnit } from '../units/place';

const medium = ['chassis.medium', 'cpu.basic'];
const STEPS: readonly (readonly [string, readonly string[]])[] = [
  ['1. medium chassis', medium],
  ['2. + small motor', [...medium, 'motor.small']],
  ['3. + sensor', [...medium, 'motor.small', 'sensor.short']],
  ['4. + gun', [...medium, 'motor.small', 'sensor.short', 'gun.light']],
  ['5. gun > cannon', [...medium, 'motor.small', 'sensor.short', 'gun.cannon']],
  ['6. + armour x2', [...medium, 'motor.small', 'sensor.short', 'gun.cannon', 'armor.plate', 'armor.plate']],
  ['7. + cargo bay', [...medium, 'motor.small', 'sensor.short', 'gun.cannon', 'armor.plate', 'armor.plate', 'cargo.bay']],
  ['8. motor > heavy legs', [...medium, 'legs.heavy', 'sensor.short', 'gun.cannon', 'armor.plate', 'armor.plate', 'cargo.bay']],
  ['9. chassis > heavy', ['chassis.heavy', 'cpu.basic', 'legs.heavy', 'sensor.short', 'gun.cannon', 'armor.plate', 'armor.plate', 'cargo.bay']],
  ['10. + batteries, repair arm', ['chassis.heavy', 'cpu.basic', 'legs.heavy', 'sensor.short', 'gun.cannon', 'armor.plate', 'armor.plate', 'cargo.bay', 'battery.cell', 'battery.cell', 'repair.beam']],
];

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  STEPS.forEach(([text, parts], i) => {
    const x = ((i % 5) - 2) * 2.1, y = i < 5 ? -1.3 : 1.3;
    items.push(...addUnit(scene, parts).at(x, y, 0.65, BLUE, -0.25));
    labelAt(camera, x, y + 1.08, 0, text);
  });
  view(0, 0, width, height, camera, items);
};

export default sheet;
