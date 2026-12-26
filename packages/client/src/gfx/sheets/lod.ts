/** The three levels of detail side by side, at the size each is used and enlarged. Picture at w=1600&h=1500. */
import * as engine from '@wst/engine';
import { LodUnits, type Level } from '../lod/pick';
import type { Sheet } from '../review';
import { BLUE, RED, ground } from '../units/ground';

const NAMES = ['SCOUT', 'TANK', 'WALKER', 'HARVESTER', 'BUILDER', 'HAWK', 'SKIMMER', 'COLOSSUS', 'HQ', 'LIGHT_FACTORY', 'LASER_TURRET', 'SOLAR'];
/** Each level's zoom at real size. */
const REAL: readonly [Level, number][] = [['full', 48], ['simple', 24], ['icon', 10]];

const sheet: Sheet = ({ scene, tilt, width, height, view, label }) => {
  const units = new LodUnits(scene);
  const floor = ground(scene);
  const classes = engine as unknown as Record<string, { name: string; parts: readonly string[] }>;
  const columns = 2, rows = Math.ceil(NAMES.length / columns);
  const w = width / columns, h = height / rows;
  NAMES.forEach((key, i) => {
    const { name, parts } = classes[`${key}_CLASS`];
    const left = (i % columns) * w, top = Math.floor(i / columns) * h;
    const structure = parts.some((p) => p.startsWith('frame.'));
    const footprint = parts.includes('frame.large') ? 3 : parts.includes('frame.medium') ? 2 : 1;
    const tiles = structure ? footprint + 0.6 : parts.includes('chassis.colossus') ? 4.8 : 1.7;
    const draw = (x: number, cell: number, level: Level, ppt: number, zoom: number): void => {
      units.begin(ppt, tilt);
      units.place(floor.model, 0, 0, 0, 0, 0);
      units.unit(parts, 0, 0, structure ? 0 : -0.5, i % 2 ? RED : BLUE, level, 0.35, 0.7);
      // `zoom` enlarges the picture without changing what is drawn.
      view(x, top + (h - cell) / 2, cell, cell, { x: 0, y: -0.1, ppt: ppt * zoom, tilt }, units.instances.slice(0, units.count));
    };
    let x = left + 6;
    for (const [level, ppt] of REAL) {
      const cell = Math.max(30, Math.round(ppt * tiles));
      draw(x, Math.min(cell, h - 8), level, ppt, 1);
      x += Math.min(cell, h - 8) + 6;
    }
    // Enlarged: full and simple at one scale, so that they line up.
    const big = Math.min(h - 8, 118), scale = big / tiles;
    let bx = left + w - 3 * (big + 4);
    draw(bx, big, 'full', scale, 1);
    draw((bx += big + 4), big, 'simple', scale, 1);
    draw((bx += big + 4), big, 'icon', 10, structure ? big / (footprint * 10 + 22) : big / 34);
    label(left + 60, top + 10, name);
  });
  label(width / 2, height - 8, 'left of each block: real size (full 48, simple 24, icon 10 px per tile); right: the same three enlarged');
};

export default sheet;
