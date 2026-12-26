/** The looks of the charging pad, close up and at play size. Pictured at w=960&h=640&ppt=48. */
import type { Sheet } from '../review';
import { mesh, type GlowSpot, type Instance } from '../scene';
import { C, block, owner } from '../units/kit';
import { CHARGER_LOOKS, chargingPad } from '../units/buildings/fittings';
import { BASE } from '../units/buildings/works';
import { BLUE, RED, ground } from '../units/ground';

const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, label }) => {
  const camera = { x: 0, y: 0, ppt, tilt };
  const big = { x: 0, y: 0, ppt: ppt * 2.4, tilt };
  const models = CHARGER_LOOKS.map((look) => {
    const glows: GlowSpot[] = [];
    const made = mesh((m) => {
      m.box(-48, -48, 48, 48, 0, BASE, { colour: C.mid, chamfer: 3 });
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) block(m, sx * 36, sy * 45, BASE - 1, BASE + 6, 22, 7, { colour: owner, chamfer: 2 });
      chargingPad({ m, glows, piece: () => {} }, { x: 0, y: 0, w: 76, d: 76 }, look);
    });
    return scene.add(made, { glows, pattern: 0.6 });
  });
  const at = (model: number, x: number, y: number, team: number): Instance => ({ model, x, y, z: 0, heading: 0, team });
  // Close up above, at play size below.
  const h = Math.round(height * 0.62);
  view(0, 0, width, h, big, [ground(scene), ...models.map((id, i) => at(id, (i - 1) * (width / big.ppt / 3), 0.2, i % 2 ? RED : BLUE))]);
  CHARGER_LOOKS.forEach((look, i) => label(width * (i + 0.5) / 3, h - 16, `${look}${i ? '' : ' (default)'}`));
  view(0, h, width, height - h, camera, [ground(scene), ...models.flatMap((id, i) => [at(id, (i - 1) * (width / ppt / 3) - 0.6, 0, BLUE), at(id, (i - 1) * (width / ppt / 3) + 0.6, 0, RED)])]);
};

export default sheet;
