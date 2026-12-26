/** The construction state of each frame, and one with its building half risen. Pictured at w=1600&h=800&ppt=80. */
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { HQ_CLASS } from '@wst/engine';
import { BLUE, RED, ground } from '../units/ground';
import { siteModel } from '../units/buildings';
import { addUnit } from '../units/place';

const FRAMES = ['small', 'medium', 'large', 'l', 't', 'plus', 'u', 'h'];

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  const cw = width / ppt / 5, ch = height / ppt / 2;
  [...FRAMES, 'rising'].forEach((frame, i) => {
    const x = ((i % 5) - 2) * cw, y = (Math.floor(i / 5) - 0.5) * ch + 0.2;
    const parts = frame === 'rising' ? HQ_CLASS.parts : [`frame.${frame}`];
    const team = i % 2 ? RED : BLUE;
    const site = scene.add(siteModel(parts), { pattern: 0.6 });
    items.push({ model: site, x, y, z: 0, heading: 0, team });
    // The real model rises out of the pad: here it is, a little over half way up.
    if (frame === 'rising') items.push(...addUnit(scene, parts).at(x, y, 0, team).map((it) => ({ ...it, z: it.z - 0.3, brightness: 0.8 })));
    labelAt(camera, x, y + 1.75, 0, frame);
  });
  view(0, 0, width, height, camera, items);
};

export default sheet;
