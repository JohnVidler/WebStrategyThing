/** Every stock class as an SVG icon at 16, 24 and 48 px. Picture at w=1600&h=1000. */
import * as engine from '@wst/engine';
import { iconSvg } from '../lod/icon';
import type { Sheet } from '../review';
import { BLUE, RED } from '../units/ground';

const sheet: Sheet = ({ width, height, label }) => {
  const classes = Object.entries(engine as unknown as Record<string, { name: string; parts: readonly string[] }>).filter(([key]) => key.endsWith('_CLASS'));
  const columns = 6, rows = Math.ceil(classes.length / columns);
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
};

export default sheet;
