/** Every stock vehicle, the two owners alternating. Pictured at w=1600&h=1400&ppt=80. */
import * as engine from '@wst/engine';
import type { ClassTemplate } from '@wst/engine';
import type { Sheet } from '../review';
import { BLUE, RED } from '../units/ground';
import { draw } from '../units/sheetKit';

const sheet: Sheet = (context) => {
  const all = Object.entries(engine).filter(([name]) => name.endsWith('_CLASS')).map(([, value]) => value as ClassTemplate);
  const vehicles = all.filter((c) => !engine.PARTS[c.parts[0]].structure).sort((a, b) => (engine.PARTS[a.parts[0]].size ?? 0) - (engine.PARTS[b.parts[0]].size ?? 0));
  const tierOf = (c: ClassTemplate): number => engine.PARTS[c.parts[0]].size ?? 0;
  // The super-heavies and the colossus get a wider row of their own below the rest.
  const small = vehicles.filter((c) => tierOf(c) < 4), big = vehicles.filter((c) => tierOf(c) >= 4);
  const columns = 6, rows = Math.ceil(small.length / columns), h = 2.5, bigH = 4.4;
  const top = -(rows * h + bigH) / 2;
  const cell = (c: ClassTemplate, x: number, y: number, i: number, under: number) => ({ x, y, parts: c.parts, colour: i % 2 ? RED : BLUE, label: c.name, under });
  draw(context, [
    ...small.map((c, i) => cell(c, ((i % columns) - (columns - 1) / 2) * 3.2, top + (Math.floor(i / columns) + 0.45) * h, i + Math.floor(i / columns), 1.15)),
    ...big.map((c, i) => cell(c, (i - (big.length - 1) / 2) * 5.4, top + rows * h + bigH * 0.5, i, 2)),
  ], 0.6, -0.3);
};

export default sheet;
