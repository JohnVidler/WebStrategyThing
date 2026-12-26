/** What the vehicle review sheets share: a grid of designs on the plain ground, each labelled. */
import type { Sheet } from '../review';
import type { Instance } from '../scene';
import { ground } from './ground';
import { addUnit } from './place';

export interface Cell {
  /** The middle of the cell, tiles from the page's middle. */
  readonly x: number;
  readonly y: number;
  readonly parts: readonly string[];
  readonly colour: number;
  readonly label: string;
  /** How far below the middle the label goes, tiles. */
  readonly under: number;
}

export function draw(context: Parameters<Sheet>[0], cells: readonly Cell[], heading = 0.6, aim = -0.35): void {
  const { scene, ppt, tilt, width, height, view, labelAt } = context;
  const camera = { x: 0, y: 0, ppt, tilt };
  const items: Instance[] = [ground(scene)];
  for (const c of cells) {
    items.push(...addUnit(scene, c.parts).at(c.x, c.y, heading, c.colour, aim));
    labelAt(camera, c.x, c.y + c.under, 0, c.label);
  }
  view(0, 0, width, height, camera, items);
}

/** `n` equal cells, `columns` across, `w` by `h` tiles, centred on the page. */
export function grid(n: number, columns: number, w: number, h: number): { x: number; y: number }[] {
  const rows = Math.ceil(n / columns);
  return [...Array(n).keys()].map((i) => ({ x: ((i % columns) - (columns - 1) / 2) * w, y: (Math.floor(i / columns) - (rows - 1) / 2) * h }));
}
