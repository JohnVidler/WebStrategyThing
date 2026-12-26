/**
 * A building: a pad filling its footprint, and its modules on lots shared out over it (`buildings/layout.ts`). The main
 * job takes the biggest lot; its front faces +y, towards the viewer. Mostly-armour buildings are walls.
 */
import { PARTS } from '@wst/engine';
import { isWall, lookOf } from '../../art';
import { Surface, mesh, type Point } from '../scene';
import { C, block, owner, type Ctx, type PieceKind } from './kit';
import { antenna, chargingPad, crane, litter, repair, small, solar, steam, wind } from './buildings/fittings';
import { PER_TILE, SLOT, footprint, pack, rectOf, type Footprint, type Rect, type Want } from './buildings/layout';
import { addWall } from './buildings/walls';
import { BASE, battery, bunker, compact, factory, silo, tower } from './buildings/works';

export { addSite, siteModel } from './buildings/site';
export { addWall, wallModel, type WallModel } from './buildings/walls';

/** A building's triangles stay under this: what would break it is drawn as a plain box instead, the least jobs first. */
const BUDGET = 3950;
const PLAIN = 80;

type Kind = 'factory' | 'tower' | 'weapon' | 'charger' | 'generator' | 'silo' | 'radar' | 'crane' | 'antenna' | 'battery' | 'shield' | 'light' | 'smoke' | 'defence' | 'repair' | 'sensor' | 'comms' | 'cpu' | 'memory' | 'other';
/** The order jobs are considered in: the first a building has is its main one. */
const JOBS: readonly Kind[] = ['factory', 'tower', 'weapon', 'charger', 'generator', 'silo', 'radar', 'crane', 'antenna', 'shield', 'light', 'smoke', 'defence', 'repair', 'battery', 'sensor', 'comms', 'cpu', 'memory', 'other'];

interface Item {
  readonly kind: Kind;
  readonly id: string;
}

function kindOf(id: string): Kind {
  const part = PARTS[id];
  if (part.slot === 'builder') return 'crane';
  if (part.slot === 'depot') return 'silo';
  return (JOBS as readonly string[]).includes(part.slot) ? (part.slot as Kind) : 'other';
}

/** Jobs that, alone on a single tile, stand in its middle with the other modules tucked into the corners. */
const CENTRED: readonly Kind[] = ['weapon', 'radar', 'crane', 'antenna', 'shield', 'light', 'smoke', 'defence', 'repair'];

/** The pad, tile by tile, with owner-coloured blocks round every outer corner. */
function pad(ctx: Ctx, size: number, shape: readonly string[] | null): void {
  const { m } = ctx;
  const half = size * 50;
  const covered = (col: number, row: number): boolean => col >= 0 && row >= 0 && col < size && row < size && (!shape || shape[row]?.[col] === 'X');
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!covered(col, row)) continue;
      const x = col * 100 - half, y = row * 100 - half;
      // Neighbouring tiles of the same building meet; outer sides are set back.
      const w = covered(col - 1, row) ? 0 : 2, e = covered(col + 1, row) ? 0 : 2, n = covered(col, row - 1) ? 0 : 2, s = covered(col, row + 1) ? 0 : 2;
      m.box(x + w, y + n, x + 100 - e, y + 100 - s, 0, BASE, { colour: C.mid, surface: Surface.Deck, chamfer: 3 });
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        if (covered(col + sx, row) || covered(col, row + sy)) continue;
        const cx = x + 50 + sx * 49, cy = y + 50 + sy * 49;
        block(m, cx - sx * 13, cy - sy * 4, BASE - 1, BASE + 8, 26, 8, { colour: owner, chamfer: 2 });
        block(m, cx - sx * 4, cy - sy * 17, BASE - 1, BASE + 8, 8, 20, { colour: owner, chamfer: 2 });
      }
    }
  }
}

/** Armour on a building that is not a wall: plates along its outer edges, one for each module, the front first. */
function plating(ctx: Ctx, ground: Footprint, count: number, heavy: number): void {
  const half = (ground.n * SLOT) / 2;
  const edges: { x: number; y: number; w: number; d: number; order: number }[] = [];
  for (let row = 0; row < ground.n; row += 2) {
    for (let col = 0; col < ground.n; col += 2) {
      if (!ground.covered(col, row)) continue;
      const x = (col + 1) * SLOT - half, y = (row + 1) * SLOT - half;
      if (!ground.covered(col, row + 2)) edges.push({ x, y: y + SLOT - 5, w: 36, d: 8, order: 0 });
      if (!ground.covered(col - 1, row)) edges.push({ x: x - SLOT + 5, y, w: 8, d: 36, order: 1 });
      if (!ground.covered(col + 2, row)) edges.push({ x: x + SLOT - 5, y, w: 8, d: 36, order: 2 });
      if (!ground.covered(col, row - 1)) edges.push({ x, y: y - SLOT + 5, w: 36, d: 8, order: 3 });
    }
  }
  edges.sort((a, b) => a.order - b.order);
  edges.slice(0, count).forEach((e, i) => block(ctx.m, e.x, e.y, BASE - 1, i < heavy ? BASE + 22 : BASE + 15, e.w, e.d, { colour: i < heavy ? C.pale : C.steel, surface: Surface.Plates, chamfer: 3 }));
}

/** How big a lot each job asks for, in slots, when it is the main job and when it is not. */
function room(item: Item, main: boolean, towered: boolean, across: number): Pick<Want, 'max' | 'min' | 'weight' | 'group'> {
  const { kind, id } = item;
  const want = (w: number, d: number, weight = 1, min = 1, group: string = kind): Pick<Want, 'max' | 'min' | 'weight' | 'group'> => ({ max: [w, d], min, weight, group });
  switch (kind) {
    case 'factory': {
      const tier = PARTS[id].factoryTier ?? 1;
      const side = [4, 6, 8, 12, 12, 12][tier] ?? 6;
      // Several bays stand side by side.
      return want(Math.min(side, across), towered ? 5 : Math.min(side, 8), 0.3, 2);
    }
    case 'tower': return want(4, 4, 0.35, 4);
    case 'weapon': return want(main ? 8 : 4, main ? 8 : 4, main ? 0.35 : 0.8);
    case 'charger': return want(12, 12, 0.3, 4);
    case 'generator': {
      if (id === 'solar.panel') return want(main ? 6 : 4, main ? 4 : 3, main ? 0.5 : 0.9, 1, 'solar');
      const side = main && across > 1 ? 8 : 4;
      return want(side, side, main ? 0.4 : 0.8, 1, id);
    }
    case 'silo': return want(main ? 8 : 4, main ? 8 : 4, main ? 0.5 : 0.8);
    case 'radar':
    case 'crane':
    case 'repair': return want(main ? 8 : 4, main ? 8 : 4, main ? 0.4 : 1);
    case 'antenna': return want(main ? 8 : 4, main ? 8 : 4, main ? 0.4 : 0.9);
    case 'battery': return want(main ? 6 : 4, main ? 4 : 2, main ? 0.7 : 1.2);
    case 'shield':
    case 'light':
    case 'smoke':
    case 'defence': return want(main ? 6 : 3, main ? 6 : 3, main ? 0.5 : 1);
    default: return want(2, 2, 1.5);
  }
}

/** Where the nth of a kind would like to be: across, then back (0) to front (1). */
function place({ kind, id }: Item, n: number): [number, number] {
  const side = [0, 1, 0.3, 0.7][n % 4];
  switch (kind) {
    case 'factory': return [[0.15, 0.85, 0.5][n % 3], 1];
    case 'tower': return [0.5, 0];
    case 'weapon': return [[0.5, 0], [0.5, 0], [1, 1], [0, 1]][n % 4] as [number, number];
    case 'charger': return [0.5, 0.8];
    case 'silo': return [n % 2 ? 0 : 0, n % 2 ? 0.5 : 0];
    // Turbines stand corner to corner, so their blades clear; panels fill in rows of two.
    case 'generator': return id === 'solar.panel' ? [n % 2, Math.floor(n / 2) / 3] : [[0, 1, 1, 0][n % 4], [0, 1, 0, 1][n % 4]];
    case 'battery': return [1 - side, 0.55];
    case 'cpu':
    case 'memory': return [side, 0.5];
    case 'sensor':
    case 'comms':
    case 'antenna': return [1 - side, 0];
    default: return [side, n % 2 ? 0 : 1];
  }
}

function draw(ctx: Ctx, at: Rect, item: Item, sensor: 'none' | 'short' | 'long'): void {
  const { id } = item;
  switch (item.kind) {
    case 'factory': return factory(ctx, at, PARTS[id].factoryTier ?? 1);
    case 'tower': return tower(ctx, at, sensor);
    case 'weapon': return bunker(ctx, at, id);
    case 'charger': return chargingPad(ctx, at);
    case 'generator': return id === 'solar.panel' ? solar(ctx, at) : id === 'wind.turbine' ? wind(ctx, at) : steam(ctx, at);
    case 'silo': return silo(ctx, at);
    case 'battery': return battery(ctx, at, id);
    case 'crane': return crane(ctx, at);
    case 'repair': return repair(ctx, at);
    case 'antenna': return antenna(ctx, at, id);
    default: return small(ctx, at, id);
  }
}

export function addBuilding(ctx: Ctx, parts: readonly string[]): void {
  const look = lookOf(parts);
  if (isWall(look)) return addWall(ctx, parts, 0);
  const size = Math.max(1, Math.min(3, look.size));
  // Pieces are held back until what they belong to is known to fit; their triangles count against the budget too.
  let moving = 0;
  const held: { kind: PieceKind; pivot: Point; build: Parameters<Ctx['piece']>[2]; triangles: number }[] = [];
  const counted: Ctx = {
    m: ctx.m,
    glows: ctx.glows,
    piece(kind, pivot, build): void {
      held.push({ kind, pivot, build, triangles: mesh((p) => build(p, [])).count / 3 });
    },
  };
  const used3 = (): number => ctx.m.count / 3 + held.reduce((n, p) => n + p.triangles, moving);
  const commit = (): void => {
    for (const p of held.splice(0)) {
      moving += p.triangles;
      ctx.piece(p.kind, p.pivot, p.build);
    }
  };
  pad(counted, size, look.shape);
  const ground = footprint(size, look.shape);
  const mods = parts.filter((id) => PARTS[id] && PARTS[id].slot !== 'chassis');
  plating(counted, ground, look.armour, mods.filter((id) => id === 'armor.heavy').length);

  let items: Item[] = mods.filter((id) => PARTS[id].slot !== 'armor').map((id) => ({ kind: kindOf(id), id }));
  // Making and storing under one roof is a headquarters: a command tower, which takes in the brains and the senses.
  const towered = size >= 2 && items.some((i) => i.kind === 'factory') && items.some((i) => i.kind === 'silo');
  if (towered) items = [{ kind: 'tower', id: '' }, ...items.filter((i) => !['cpu', 'memory', 'sensor', 'comms'].includes(i.kind))];
  let weapons = 0;
  items = items.filter((i) => i.kind !== 'weapon' || ++weapons <= 4);
  items.sort((a, b) => JOBS.indexOf(a.kind) - JOBS.indexOf(b.kind));
  const main = items[0]?.kind;

  const seen = new Map<Kind, number>();
  const count = (kind: Kind): number => items.filter((i) => i.kind === kind).length;
  // Bays and turbines share the width between them.
  const across = (item: Item): number => {
    const n = count(item.kind);
    if (item.kind === 'factory') return Math.max(2, Math.floor(ground.n / Math.min(n, 2)));
    return item.id === 'wind.turbine' && n > 1 ? 1 : ground.n;
  };
  const wants: Want[] = items.map((item) => {
    const n = seen.get(item.kind) ?? 0;
    seen.set(item.kind, n + 1);
    // One of everything is shown before a second of anything.
    return { ...room(item, item.kind === main, towered, across(item)), anchor: place(item, n), rank: (n ? 100 : 0) + JOBS.indexOf(item.kind) };
  });
  const centred = size === 1 && main !== undefined && CENTRED.includes(main) && count(main) === 1 && items.length <= 5;
  const lots = centred ? [] : pack(ground, wants);
  const rects: (Rect | null)[] = centred
    ? items.map((_, i) => (i === 0 ? { x: 0, y: 0, w: 72, d: 72 } : { x: [-32, 32, -32, 32][i - 1], y: [-32, -32, 32, 32][i - 1], w: 22, d: 22 }))
    : lots.map((lot) => lot && rectOf(ground, lot, 9, 2));
  let left = rects.filter(Boolean).length;
  items.forEach((item, i) => {
    const at = rects[i];
    if (!at) return;
    left--;
    const mark = ctx.m.count, lit = ctx.glows.length;
    draw(counted, at, item, look.sensor);
    if (used3() + left * PLAIN > BUDGET) {
      // Too much: take it back and put a plain box there.
      ctx.m.count = mark;
      ctx.glows.length = lit;
      held.length = 0;
      compact(counted, at, C.steel);
    }
    commit();
  });
  if (centred) return;

  // Bare quarters of tiles get a little litter, every other one.
  const used = (col: number, row: number): boolean => lots.some((l) => l && col >= l.col && col < l.col + l.w && row >= l.row && row < l.row + l.d);
  for (let row = 0; row < ground.n; row += PER_TILE / 2) {
    for (let col = 0; col < ground.n; col += PER_TILE / 2) {
      const bare = [[0, 0], [1, 0], [0, 1], [1, 1]].every(([c, r]) => ground.covered(col + c, row + r) && !used(col + c, row + r));
      const n = col / 2 + (row / 2) * 3;
      if (bare && (col / 2 + row / 2) % 2 === 0 && used3() < BUDGET - 200) litter(counted, (col + 1) * SLOT - size * 50, (row + 1) * SLOT - size * 50, n);
    }
  }
}
