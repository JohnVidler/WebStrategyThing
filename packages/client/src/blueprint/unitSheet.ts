/** Blueprints of a selection of ground units: plan, side and front of each from its game model, and all of them beside a drop pod at one scale. */
import { COLOSSUS_CLASS, HARVESTER_CLASS, HOWITZER_CLASS, PARTS, ROCKET_CLASS, SCOUT_CLASS, SKIMMER_CLASS, TANK_CLASS, WALKER_CLASS } from '@wst/engine';
import { UNITS_PER_TILE } from '../gfx/scene';
import { buildUnitModel, type UnitModel } from '../gfx/units';
import { STRIDE, type Point } from '../mothership/builder';
import { METRES } from '../mothership/plan';
import { buildDropPod } from '../mothership/pod';
import { TILE_METRES } from './podSheet';
import { FAINT, LINE, NOTE, paper, printer, type Part, type Print } from './print';

/** Small to large; add a class here to print it. */
export const UNITS = [SCOUT_CLASS, SKIMMER_CLASS, HARVESTER_CLASS, TANK_CLASS, WALKER_CLASS, ROCKET_CLASS, HOWITZER_CLASS, COLOSSUS_CLASS];
/** Metres to one of the models' units. */
export const UNIT = TILE_METRES / UNITS_PER_TILE;
const MOVES: Partial<Record<string, string>> = { turret: 'turret', arm: 'arm', dish: 'dish', leg: 'hip' };

export const partsOf = (model: UnitModel): Part[] => [model.hull, ...model.pieces.filter((p) => p.kind !== 'blur').map((p) => ({ ...p.mesh, at: p.pivot }))];

/** The least and greatest x, y and z of all the parts. */
function extent(parts: readonly Part[]): [Point, Point] {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const { vertices, count, at = [0, 0, 0] } of parts) {
    const view = new DataView(vertices.buffer, vertices.byteOffset, vertices.byteLength);
    for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
      const v = view.getFloat32(i * STRIDE + k * 4, true) + at[k];
      low[k] = Math.min(low[k], v);
      high[k] = Math.max(high[k], v);
    }
  }
  return [low as unknown as Point, high as unknown as Point];
}

export async function unitSheet(): Promise<void> {
  const { text, stroke, measure, lay } = await paper();
  text('GROUND UNITS', 90, 100, 58);
  text('A selection, drawn from the game’s own unit models (gfx/units). Each is drawn to its own scale; the row at the bottom has them all at one. Amber: what turns or steps, and where it is mounted.', 90, 156, 26, FAINT);
  const m = (units: number): string => `${(units * UNIT).toFixed(1)} m`;
  const all = UNITS.map((unit) => {
    const model = buildUnitModel(unit.parts), parts = partsOf(model), [low, high] = extent(parts), size = Math.max(high[0] - low[0], high[1] - low[1]);
    return { unit, model, low, high, print: printer(parts, size / 110) };
  });
  type One = (typeof all)[number];
  const views = ({ low, high }: One) => {
    const middle: Point = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2], pad = 1.02;
    const [l, w, h] = [0, 1, 2].map((i) => ((high[i] - low[i]) / 2) * pad);
    return {
      l, w, h, middle,
      top: { ahead: [0, 0, -1], right: [1, 0, 0], up: [0, -1, 0], middle, half: [l, w] },
      side: { ahead: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1], middle, half: [l, h] },
      front: { ahead: [-1, 0, 0], right: [0, -1, 0], up: [0, 0, 1], middle, half: [w, h] },
    } as const;
  };
  const CELL_W = 1012, CELL_H = 1040;
  all.forEach((one, i) => {
    const { unit, model, low, high, print } = one, v = views(one);
    const left = 76 + (i % 4) * CELL_W, up = 200 + Math.floor(i / 4) * CELL_H;
    stroke([[left, up], [left + CELL_W, up], [left + CELL_W, up + CELL_H], [left, up + CELL_H], [left, up]], FAINT, 2);
    text(unit.name.toUpperCase(), left + 28, up + 44, 38);
    // Plan at the top left; the side below it in line, and the front beside the side, standing on the same ground.
    const k = Math.min((CELL_W - 250) / (2 * v.l + 2 * v.w), 540 / (2 * v.l), 740 / (2 * v.w + 2 * v.h), 480 / (2 * v.h));
    const px = left + 110 + v.l * k, py = up + 90 + v.w * k, ground = up + 880, sy = ground - v.h * k, fx = left + CELL_W - 50 - v.w * k;
    lay(print(v.top, k), px, py);
    lay(print(v.side, k), px, sy);
    lay(print(v.front, k), fx, sy);
    stroke([[left + 90, ground], [left + CELL_W - 30, ground]], LINE, 2);
    const x0 = px + (low[0] - v.middle[0]) * k, x1 = px + (high[0] - v.middle[0]) * k;
    measure(x0, ground + 44, x1, ground + 44, m(high[0] - low[0]));
    measure(fx - v.w * k, ground + 44, fx + v.w * k, ground + 44, m(high[1] - low[1]));
    measure(left + 56, ground - (high[2] - low[2]) * k, left + 56, ground, m(high[2] - low[2]));
    // Where the moving parts are mounted.
    const named = new Set<string>();
    for (const p of model.pieces) {
      const name = MOVES[p.kind];
      if (!name) continue;
      const X = px + (p.pivot[0] - v.middle[0]) * k, Y = py + (p.pivot[1] - v.middle[1]) * k;
      stroke([[X - 13, Y], [X + 13, Y]], NOTE, 3);
      stroke([[X, Y - 13], [X, Y + 13]], NOTE, 3);
      if (named.has(name)) continue;
      named.add(name);
      text(name, X + (name === 'hip' ? -18 : 18), Y - 18, 22, NOTE, name === 'hip' ? 'right' : 'left');
    }
    // What it is made of, by the names players see.
    const count = new Map<string, number>();
    for (const id of unit.parts) count.set(PARTS[id].name, (count.get(PARTS[id].name) ?? 0) + 1);
    const tx = left + CELL_W - 330;
    [...count].forEach(([name, n], j) => text(n > 1 ? `${name} x${n}` : name, tx, up + 100 + j * 34, 23));
    const bar = 1 / UNIT;
    stroke([[left + 28, up + CELL_H - 34], [left + 28 + bar * k, up + CELL_H - 34]], LINE, 5);
    text('1 m', left + 40 + bar * k, up + CELL_H - 34, 22, FAINT);
  });

  // ---- All of them, at one scale ----
  const ground = 2830, scale = 40; // px to a metre
  text('SIDE BY SIDE, WITH THE POD THAT BRINGS THE HQ', 100, 2330, 30);
  stroke([[90, ground], [4110, ground]], LINE, 2);
  const line = (print: Print, view: Parameters<Print>[0], x: number, metres: number, label: string): number => {
    const picture = print(view, scale * metres);
    lay(picture, x + picture.width / 2, ground - picture.height / 2);
    text(label, x + picture.width / 2, ground + 34, 24, LINE, 'center');
    return x + picture.width;
  };
  const shown = all.map((one) => ({ one, view: views(one) })), pod = [buildDropPod({ closed: true, detail: true })], [low, high] = extent(pod);
  const podLong = (high[0] - low[0]) * METRES * scale, total = shown.reduce((sum, { view }) => sum + view.l * 2 * UNIT * scale, podLong), gap = (4110 - 90 - 60 - total) / UNITS.length;
  let x = 120;
  for (const { one, view } of shown) x = line(one.print, view.side, x, UNIT, one.unit.name) + gap;
  line(printer(pod, 2.5), { ahead: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1], middle: [(low[0] + high[0]) / 2, 0, (low[2] + high[2]) / 2], half: [(high[0] - low[0]) / 2 + 1, (high[2] - low[2]) / 2 + 1] }, x, METRES, 'Drop pod');
}
