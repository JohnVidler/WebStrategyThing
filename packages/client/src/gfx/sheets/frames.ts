/** Every frame shape with a mix of modules (two mixes each). Pictured at w=1800&h=1100&ppt=75. */
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { BLUE, RED, ground } from '../units/ground';
import { addUnit } from '../units/place';

const FRAMES = ['small', 'medium', 'large', 'l', 't', 'plus', 'u', 'h'];
const WORKS = ['factory.medium', 'silo', 'silo', 'battery.bank', 'solar.panel', 'solar.panel', 'radar.pulse', 'cpu.fast', 'mem.large', 'shield.emitter', 'build.crane'];
const FORT = ['gun.cannon', 'missile.medium', 'wind.turbine', 'antenna.large', 'steam.turbine', 'light.spot', 'defence.point', 'repair.beam', 'armor.plate', 'armor.plate', 'radio.basic', 'smoke.launcher', 'sensor.long', 'battery.large'];

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const cw = width / ppt / 4, ch = height / ppt / 4;
  [WORKS, FORT].forEach((mix, m) => {
    FRAMES.forEach((frame, i) => {
      const x = ((i % 4) - 1.5) * cw, y = (m * 2 + Math.floor(i / 4) - 1.5) * ch + 0.1;
      const count = frame === 'small' ? (m ? 4 : 3) : mix.length;
      const parts = [`frame.${frame}`, ...mix.slice(0, count)];
      items.push(...addUnit(scene, parts).at(x, y, 0, i % 2 ? RED : BLUE, 0.9, -0.3));
      labelAt(camera, x, y + (frame === 'small' ? 0.5 : frame === 'medium' ? 1 : 1.5) + 0.25, 0, frame);
    });
  });
  view(0, 0, width, height, camera, items);
};

export default sheet;
