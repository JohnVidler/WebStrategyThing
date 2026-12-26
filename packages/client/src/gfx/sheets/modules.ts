/** Each module that is not a weapon or a drive, alone on a chassis. Pictured at w=1600&h=1250&ppt=100. */
import type { Sheet } from '../review';
import { BLUE, RED } from '../units/ground';
import { draw, grid } from '../units/sheetKit';

const MODULES = [
  'cpu.basic', 'cpu.fast', 'cpu.quantum', 'mem.small', 'mem.large',
  'sensor.short', 'sensor.long', 'radar.pulse', 'radio.basic', 'radio.laser',
  'armor.plate', 'armor.heavy', 'cargo.bay', 'cargo.hold', 'battery.cell',
  'battery.large', 'build.arm', 'repair.beam', 'shield.emitter', 'light.spot',
  'smoke.launcher', 'defence.point', 'hangar.bay', 'solar.panel',
];

const sheet: Sheet = (context) => {
  const places = grid(MODULES.length, 5, 3.1, 2.4);
  draw(context, MODULES.map((id, i) => {
    const heavy = ['armor.heavy', 'cargo.hold', 'battery.large', 'hangar.bay'].includes(id);
    const count = id === 'solar.panel' || id === 'armor.plate' || id === 'armor.heavy' ? 2 : 1;
    return { ...places[i], parts: [`chassis.${heavy ? 'heavy' : 'medium'}`, ...(id.startsWith('cpu.') ? [] : ['cpu.basic']), 'motor.large', ...Array<string>(count).fill(id)], colour: i % 2 ? RED : BLUE, label: id, under: 1.05 };
  }), 0.55);
};

export default sheet;
