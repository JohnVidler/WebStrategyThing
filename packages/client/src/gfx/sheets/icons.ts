/** Every stock class as an SVG icon at 16, 24 and 48 px, then damage marks. Picture at w=1100&h=940. */
import * as engine from '@wst/engine';
import { iconSvg } from '../lod/icon';
import type { Sheet } from '../review';
import { BLUE, RED } from '../units/ground';

const sheet: Sheet = ({ width, height, label }) => {
  const classes = Object.entries(engine as unknown as Record<string, { name: string; parts: readonly string[] }>).filter(([key]) => key.endsWith('_CLASS'));
  const columns = 6, rows = Math.ceil(classes.length / columns) + 1;
  const w = width / columns, h = (height - 10) / rows;
  const back = document.createElement('div');
  back.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;background:#2a313b`;
  document.body.append(back);
  classes.forEach(([, c], i) => {
    const left = (i % columns) * w, top = Math.floor(i / columns) * h + 4;
    let x = left + 10;
    for (const px of [16, 24, 48]) {
      // The box holds the biggest tier, so the frame of a light unit comes out about `px` across.
      const box = Math.round(px * 1.5);
      const div = document.createElement('div');
      div.style.cssText = `position:absolute;left:${x}px;top:${top + (72 - box) / 2}px;width:${box}px;height:${box}px`;
      div.innerHTML = iconSvg(c.parts, i % 7 === 3 ? RED : BLUE);
      document.body.append(div);
      x += box + 14;
    }
    label(left + 80, top + 78, c.name);
  });
  // Damage, on one unit at 16 and 24 px: whole, damaged, badly damaged, wreck.
  const tank = classes.find(([key]) => key === 'TANK_CLASS')![1];
  for (const wear of [0, 1, 2, 3] as const) {
    for (const [px, dx] of [[16, 10], [24, 46], [48, 90]]) {
      const box = Math.round(px * 1.5);
      const div = document.createElement('div');
      div.style.cssText = `position:absolute;left:${wear * w * 1.4 + dx}px;top:${(rows - 1) * h + 4 + (72 - box) / 2}px;width:${box}px;height:${box}px`;
      div.innerHTML = iconSvg(tank.parts, BLUE, wear);
      document.body.append(div);
    }
    label(wear * w * 1.4 + 80, (rows - 1) * h + 82, ['whole', 'damaged', 'badly damaged', 'wreck'][wear]);
  }
};

export default sheet;
