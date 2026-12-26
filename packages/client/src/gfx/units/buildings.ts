/**
 * A building: a pad filling its footprint, and its modules on lots shared out over it (`buildings/layout.ts`). The main
 * job takes the biggest lot; its front faces +y, towards the viewer. Mostly-armour buildings are walls.
 */
import { PARTS } from '@wst/engine';
import { isWall, lookOf } from '../../art';
import { MeshBuilder, Surface, mesh, type GlowSpot, type Point } from '../scene';
import { C, WHOLE, beam, block, owner, type Ctx, type PieceExtra, type PieceKind, type Wear } from './kit';
import { antenna, chargingPad, crane, litter, repair, small, solar, steam, wind } from './buildings/fittings';
import { CELL, biteInside, breaking, chance, chunk, corner, crack, holeInside, jagged, rubble, ruin, soot, stump, within, type Breakage, type Region } from './buildings/damage';
import { PER_TILE, SLOT, footprint, pack, rectOf, type Footprint, type Rect, type Want } from './buildings/layout';
import { addWall } from './buildings/walls';
import { BASE, battery, bunker, compact, factory, silo, tower } from './buildings/works';

export { addSite, siteModel } from './buildings/site';
export { addWall, wallModel, wallTower, wallVariant, isStraight, WALL_VARIANTS, type WallModel } from './buildings/walls';
export { looseBuildingParts } from './buildings/damage';

/** A building's triangles stay under this: what would break it is drawn as a plain box instead, the least jobs first. */
const BUDGET = 3950;
const PLAIN = 80;
/** Most triangles a damaged building may come to. */
const HURT_BUDGET = 3990;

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

/** The pad, tile by tile, with owner-coloured blocks round every outer corner. Some are knocked off when it is hurt. */
function pad(ctx: Ctx, size: number, shape: readonly string[] | null): void {
  const { m } = ctx;
  const { level, seed } = ctx.wear ?? WHOLE;
  const half = size * 50;
  const covered = (col: number, row: number): boolean => col >= 0 && row >= 0 && col < size && row < size && (!shape || shape[row]?.[col] === 'X');
  let corners = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!covered(col, row)) continue;
      const x = col * 100 - half, y = row * 100 - half;
      // Neighbouring tiles of the same building meet; outer sides are set back.
      const w = covered(col - 1, row) ? 0 : 2, e = covered(col + 1, row) ? 0 : 2, n = covered(col, row - 1) ? 0 : 2, s = covered(col, row + 1) ? 0 : 2;
      m.box(x + w, y + n, x + 100 - e, y + 100 - s, 0, BASE, { colour: level === 3 ? 0x414957 : C.mid, surface: Surface.Deck, chamfer: 3 });
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        if (covered(col + sx, row) || covered(col, row + sy)) continue;
        const cx = x + 50 + sx * 49, cy = y + 50 + sy * 49;
        const n3 = corners++;
        // In a ruin only scraps are left; badly hurt, every third one is gone.
        if ((level === 3 && n3 % 3 !== 0) || (level === 2 && n3 % 3 === 1)) {
          chunk(m, cx - sx * 16, cy - sy * 14, BASE - 1, 13, seed + n3, owner);
          continue;
        }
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

/** The modules of a building that is not a wall, each with its lot (null: no room). */
function layout(parts: readonly string[]): { items: Item[]; ground: Footprint; rects: (Rect | null)[]; lots: ReturnType<typeof pack>; centred: boolean } {
  const look = lookOf(parts);
  const size = Math.max(1, Math.min(3, look.size));
  const ground = footprint(size, look.shape);
  const mods = parts.filter((id) => PARTS[id] && PARTS[id].slot !== 'chassis');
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
  return { items, ground, rects, lots, centred };
}

/** What the whole building came to, which the damaged ones are cut from: the same pieces fit, and as tall. */
interface Plan {
  /** By item: drawn as a plain box for want of triangles. */
  readonly plain: boolean[];
  /** By item: how high it stands. */
  readonly top: number[];
}

/** The highest point of the vertices from `from` on. */
function highest(m: MeshBuilder, from: number): number {
  const made = m.finish();
  const view = new DataView(made.buffer, made.byteOffset, made.byteLength);
  const stride = made.byteLength / Math.max(1, m.count);
  let top = BASE;
  for (let i = from; i < m.count; i++) top = Math.max(top, view.getFloat32(i * stride + 8, true));
  return top;
}

/** Jobs that carry a moving part: their supports stand whatever happens. */
const CARRIES: readonly Kind[] = ['weapon', 'generator', 'radar', 'crane', 'repair', 'defence'];
/** Jobs with a roof to put a hole in. */
const ROOFED: readonly Kind[] = ['factory', 'silo', 'battery', 'cpu', 'other', 'comms'];

/** The harm one item takes at this level: what is cut from it, and what is then drawn in the gaps. */
function harm(item: Item, at: Rect, top: number, wear: Wear, n: number, holed: boolean, bitten: boolean): { rules: Omit<Breakage, 'thrift'>; after: (m: MeshBuilder) => void } {
  const seed = wear.seed * 101 + n * 13 + 1;
  const short = Math.min(at.w, at.d);
  const high = top - BASE;
  const regions: Region[] = [];
  const extras: ((m: MeshBuilder) => void)[] = [];
  let bend: Breakage['bend'];
  const side = chance(seed, 2) < 0.5 ? -1 : 1;
  const mast = item.kind === 'antenna' || item.kind === 'tower';
  const colour = item.kind === 'silo' || item.kind === 'charger' ? C.white : owner;

  if (holed) {
    if (item.kind === 'silo' && Math.max(at.w, at.d) <= short * 1.5) {
      // The cap is blown off the tank.
      const r = short * 0.36, floor = top - Math.max(14, short * 0.18);
      regions.push(within(jagged(at.x, at.y, r * 1.5, seed), floor));
      extras.push((m) => {
        holeInside(m, at.x, at.y, r * 1.45, floor, floor + 10, seed);
        for (let i = 0; i < 3; i++) chunk(m, at.x + (i - 1) * r * 0.5, at.y + (i % 2) * r * 0.4, floor, r * 0.45, seed + i, C.ore);
        m.drum(at.x + side * short * 0.34, at.y + at.d * 0.44, short * 0.17, BASE - 1, BASE + 8, { colour: C.pale, chamfer: 3 }, 10);
      });
    } else {
      const r = Math.max(11, short * 0.32);
      const hx = at.x + side * at.w * 0.16, hy = at.y - at.d * 0.04;
      const floor = BASE + high * 0.55;
      regions.push(within(jagged(hx, hy, r, seed), floor));
      extras.push((m) => holeInside(m, hx, hy, r, floor, Math.max(floor + 8, top - 6), seed));
    }
  }
  if (item.kind === 'antenna' && wear.level === 1 && high > 40) bend = { z: BASE + high * 0.45, x: side * 0.45, y: 0.15 };
  if (item.kind === 'tower' && wear.level === 1) bend = { z: 172, x: side * 0.5, y: 0.2 };
  if (wear.level === 2 && mast && high > 40) {
    // Snapped short, with its head lying beside it.
    const floor = item.kind === 'tower' ? 104 : BASE + high * 0.5;
    const r = short * (item.kind === 'tower' ? 0.34 : 0.14);
    regions.push({ planes: [], floor });
    extras.push((m) => {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const x = at.x + Math.cos(a) * r, y = at.y + Math.sin(a) * r;
        beam(m, [x, y, floor - 6], [x + Math.cos(a) * 3, y + Math.sin(a) * 3, floor + 4 + chance(seed, i, 4) * 22], Math.max(3.5, r * 0.22), 3.5, { colour: i % 2 ? C.pale : C.mid });
      }
      if (item.kind === 'tower') {
        m.prism(jagged(at.x, at.y, r * 1.1, seed + 3), floor - 8, floor - 2, { colour: C.dark });
        m.drum(at.x + side * short * 0.3, at.y + at.d * 0.46, short * 0.22, BASE - 1, BASE + 14, { colour: owner, chamfer: 5 }, 8);
        beam(m, [at.x + side * short * 0.3, at.y + at.d * 0.46, BASE + 14], [at.x - side * short * 0.45, at.y + at.d * 0.55, BASE + 5], 4, 4, { colour: C.pale });
      } else {
        beam(m, [at.x - at.w * 0.3, at.y + at.d * 0.3, BASE + 4], [at.x + side * short * 0.5, at.y + at.d * 0.42, BASE + 7], 7, 7, { colour: C.pale });
        beam(m, [at.x + side * short * 0.3, at.y + at.d * 0.2, BASE + 4], [at.x + side * short * 0.3, at.y + at.d * 0.5, BASE + 4], 6, 5, { colour: owner });
      }
    });
  }
  const small = item.kind !== 'weapon' && short < 24;
  const panel = item.id === 'solar.panel';
  if ((wear.level === 2 || bitten) && !mast && !small) {
    const big = wear.level === 2;
    // Deep, and down to the ground floor when it is bad; a support keeps enough to stand on.
    const share = !big ? 0.55 : item.kind === 'weapon' ? 0.8 : CARRIES.includes(item.kind) && !panel ? 0.66 : 0.9;
    const floor = BASE + (panel || item.kind === 'charger' ? 3 : high * (big ? (CARRIES.includes(item.kind) ? 0.3 : 0.22) : 0.5));
    const region = corner(at, side, share, floor);
    regions.push(region);
    // Ragged: more bitten out along the line of the cut.
    for (const [j, t] of [0.24, 0.66].entries()) {
      const x = at.x + side * at.w * (0.5 - share + share * t), y = at.y + at.d * (0.5 - share * t);
      const r = short * (0.12 + chance(seed, j, 6) * 0.1);
      regions.push(within(jagged(x, y, r, seed + j), floor));
      extras.push((m) => m.prism(jagged(x, y, r, seed + j), BASE - 1, Math.max(BASE + 2, floor), { colour: C.dark, rim: false }));
    }
    extras.push((m) => biteInside(m, at, region, panel ? BASE + 14 : item.kind === 'generator' ? Math.min(top, BASE + short * 0.5) : Math.min(top, BASE + short * 0.9), seed, panel ? C.pale : colour));
  }
  if (wear.level === 2 && panel && chance(seed, 8) < 0.45) {
    // Knocked flat: the panel lies in pieces where it stood.
    regions.push({ planes: [], floor: BASE + 1 });
    extras.push((m) => {
      for (let i = 0; i < 3; i++) {
        const x = at.x + (i - 1) * at.w * 0.28, y = at.y + (chance(seed, i, 9) - 0.5) * at.d * 0.4;
        const a = chance(seed, i, 10) * 1.4 - 0.7;
        const l = at.w * 0.16, w = at.d * 0.22;
        const spot = (u: number, v: number, z: number): Point => [x + Math.cos(a) * l * u - Math.sin(a) * w * v, y + Math.sin(a) * l * u + Math.cos(a) * w * v, z];
        m.face([spot(-1, -1, BASE + 1), spot(1, -1, BASE + 4), spot(0.8, 1, BASE + 11), spot(-1, 0.7, BASE + 7)], [0, 0, 1], { colour: i === 1 ? C.pale : CELL });
      }
    });
  }
  if (item.kind === 'weapon') {
    // A plate of the bunker torn off and leaning on it, more when it is worse.
    extras.push((m) => {
      for (let i = 0; i < wear.level; i++) {
        const s = i ? -side : side;
        const x = at.x + s * short * 0.45, y = at.y + short * 0.45;
        m.face([[x - 13, y + 8, BASE + 1], [x + 12, y + 3, BASE + 1], [x + 9 - s * 5, y - 7, BASE + 24], [x - 8 - s * 5, y - 3, BASE + 17]], [0, 1, 1], { colour: C.pale, surface: Surface.Plates });
        soot(m, x, y - 4, short * 0.2, BASE + 0.7, seed + i);
      }
    });
  }
  const rules = { regions, bend, seed, dead: wear.level === 1 ? (panel ? 0.3 : 0.35) : 0.8 };
  return { rules, after: (m) => extras.forEach((draw) => draw(m)) };
}

/** Damage to a moving part, in its own space: a blade, the edge of a dish or the back of a turret goes. */
function pieceHarm(kind: PieceKind, whole: (p: MeshBuilder, g: GlowSpot[]) => void, wear: Wear, n: number, laser: boolean): { rules: Omit<Breakage, 'thrift'>; after: (m: MeshBuilder) => void } {
  // A laser is all thin forks and a lit lens: cut about, nothing is left to say it is a gun. It stays whole and lit, and
  // the bunker under it (and the scorching) shows the damage.
  if (laser && kind === 'turret') return { rules: { regions: [], seed: wear.seed * 17 + n, dead: 0 }, after: () => {} };
  const probe = new MeshBuilder();
  whole(probe, []);
  const made = probe.finish();
  const view = new DataView(made.buffer, made.byteOffset, made.byteLength);
  const stride = made.byteLength / Math.max(1, probe.count);
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0, z0 = 0, z1 = 0;
  for (let i = 0; i < probe.count; i++) {
    const x = view.getFloat32(i * stride, true), y = view.getFloat32(i * stride + 4, true), z = view.getFloat32(i * stride + 8, true);
    x0 = Math.min(x0, x), x1 = Math.max(x1, x), y0 = Math.min(y0, y), y1 = Math.max(y1, y), z0 = Math.min(z0, z), z1 = Math.max(z1, z);
  }
  const regions: Region[] = [];
  if (wear.level === 2) {
    if (kind === 'rotor') regions.push({ planes: [[1, 0, x1 * 0.42]], floor: z0 - 1 });
    else if (kind === 'dish') regions.push({ planes: [[0, 1, y1 * 0.2]], floor: z0 + (z1 - z0) * 0.45 });
    else if (kind === 'arm') regions.push({ planes: [[1, 0, x1 * 0.62]], floor: z0 - 1 });
    else {
      // The back of the turret torn open, and the end of the barrel gone.
      regions.push({ planes: [[-0.7, 0.7, (y1 - x0) * 0.2]], floor: z0 + (z1 - z0) * 0.2 }, { planes: [[1, 0, x1 * 0.68]], floor: z0 - 1 });
    }
  } else if (kind === 'turret') regions.push({ planes: [[-0.7, -0.7, (-y0 - x0) * 0.4]], floor: z0 + (z1 - z0) * 0.45 });
    // A turret also has a plate torn up off its back, more of it the worse it is: it breaks the outline.
  const after = (m: MeshBuilder): void => {
    if (kind !== 'turret') return;
    const long = x1 - x0, wide = y1 - y0, up = z0 + (z1 - z0) * 0.55;
    const side = chance(wear.seed, n, 7) < 0.5 ? -1 : 1;
    for (let i = 0; i < wear.level; i++) {
      const s = i ? -side : side;
      const x = x0 * 0.45, y = s * wide * 0.28;
      m.face([[x + long * 0.12, y - s * 3, up], [x - long * 0.06, y + s * 2, up], [x - long * 0.16, y + s * wide * 0.3, z1 + 9], [x + long * 0.06, y + s * wide * 0.24, z1 + 15]], [-0.3, s * 0.3, 1], { colour: C.pale, surface: Surface.Plates });
      soot(m, x + long * 0.06, y - s * wide * 0.06, Math.min(long, wide) * 0.17, z1 + 0.8, wear.seed + i);
    }
  };
  return { rules: { regions, seed: wear.seed * 17 + n, dead: wear.level === 1 ? 0.3 : 0.8 }, after };
}

type Held = { kind: PieceKind; pivot: Point; build: Parameters<Ctx['piece']>[2]; triangles: number; extra?: PieceExtra };

/**
 * Draws a building at the wear in `ctx`. Without a `plan` it decides what fits as it goes and returns that; with one it
 * keeps to it. For a damaged model over its triangles, `thrift` drops rims from faces smaller than it, and `bare` leaves
 * the bites unfilled.
 */
function compose(ctx: Ctx, parts: readonly string[], plan: Plan | null, thrift: number, bare = false): Plan {
  const wear = ctx.wear ?? WHOLE;
  const look = lookOf(parts);
  const size = Math.max(1, Math.min(3, look.size));
  const made: Plan = { plain: [], top: [] };
  // Pieces are held back until what they belong to is known to fit; their triangles count against the budget too.
  let moving = 0, pieceNumber = 0;
  const held: Held[] = [];
  const counted: Ctx = {
    m: ctx.m,
    glows: ctx.glows,
    wear,
    piece(kind, pivot, build, extra): void {
      let drawn = build;
      if (wear.level) {
        const { rules, after } = pieceHarm(kind, (p, g) => build(p, g), wear, pieceNumber++, parts.includes('laser.beam'));
        drawn = (p, g) => {
          breaking(p, g, { ...rules, thrift }, () => build(p, g));
          after(p);
        };
      }
      held.push({ kind, pivot, build: drawn, extra, triangles: mesh((p) => drawn(p, [])).count / 3 });
    },
  };
  const used3 = (): number => ctx.m.count / 3 + held.reduce((n, p) => n + p.triangles, moving);
  const commit = (): void => {
    for (const p of held.splice(0)) {
      moving += p.triangles;
      ctx.piece(p.kind, p.pivot, p.build, p.extra);
    }
  };
  pad(counted, size, look.shape);
  const { items, ground, rects, lots, centred } = layout(parts);
  const mods = parts.filter((id) => PARTS[id] && PARTS[id].slot !== 'chassis');
  plating(counted, ground, look.armour, mods.filter((id) => id === 'armor.heavy').length);

  const area = (i: number): number => (rects[i] ? rects[i]!.w * rects[i]!.d : 0);
  /** The biggest item of those that pass. */
  const biggest = (test: (item: Item) => boolean): number => items.reduce((best, item, i) => (rects[i] && test(item) && (best < 0 || area(i) > area(best)) ? i : best), -1);
  // At the first level: a hole in one roof, and a piece out of one other thing.
  const holed = biggest((i) => ROOFED.includes(i.kind));
  const bitten = biggest((i) => i !== items[holed] && i.kind !== 'antenna' && i.kind !== 'tower');

  let left = rects.filter(Boolean).length;
  items.forEach((item, i) => {
    const at = rects[i];
    if (!at) return;
    left--;
    const mark = ctx.m.count, lit = ctx.glows.length;
    const hurt = wear.level && plan ? harm(item, at, plan.top[i], wear, i, i === holed, i === bitten && (holed < 0 || CARRIES.includes(item.kind))) : null;
    const plain = (): void => {
      if (hurt) breaking(ctx.m, ctx.glows, { ...hurt.rules, thrift }, () => compact(counted, at, C.steel));
      else compact(counted, at, C.steel);
    };
    if (plan?.plain[i]) plain();
    else {
      if (hurt) breaking(ctx.m, ctx.glows, { ...hurt.rules, thrift }, () => draw(counted, at, item, look.sensor));
      else draw(counted, at, item, look.sensor);
      if (!plan && used3() + left * PLAIN > BUDGET) {
        // Too much: take it back and put a plain box there.
        ctx.m.count = mark;
        ctx.glows.length = lit;
        held.length = 0;
        made.plain[i] = true;
        plain();
      }
    }
    if (!plan) made.top[i] = highest(ctx.m, mark);
    if (!bare) hurt?.after(ctx.m);
    commit();
  });

  if (!centred) {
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
  return plan ?? made;
}

/** The tiles a building covers, by their near corner, model units. */
function tilesOf(size: number, shape: readonly string[] | null): [number, number][] {
  const out: [number, number][] = [];
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) if (!shape || shape[row]?.[col] === 'X') out.push([col * 100 - size * 50, row * 100 - size * 50]);
  return out;
}

/** What is left of a dead building: the pad, stumps of walls, twisted frames and heaps. No lights and nothing that moves. */
function wreck(ctx: Ctx, parts: readonly string[]): void {
  const { m } = ctx;
  const { seed } = ctx.wear!;
  const look = lookOf(parts);
  const size = Math.max(1, Math.min(3, look.size));
  const tiles = tilesOf(size, look.shape);
  pad(ctx, size, look.shape);
  tiles.forEach(([x, y], i) => {
    soot(m, x + 30 + chance(seed, i, 1) * 40, y + 30 + chance(seed, i, 2) * 40, 26, BASE + 0.4, seed + i);
    crack(m, x + 8, y + 10 + chance(seed, i, 3) * 80, x + 92, y + 10 + chance(seed, i, 4) * 80, BASE + 0.9, seed + i);
  });
  const { items, rects } = layout(parts);
  items.forEach((item, i) => {
    const at = rects[i];
    if (!at || m.count / 3 > 2400 || Math.min(at.w, at.d) < 18) return;
    const tall = item.kind === 'tower' ? 56 : item.kind === 'factory' || item.kind === 'silo' ? Math.min(40, 16 + Math.min(at.w, at.d) * 0.22) : 18;
    ruin(m, at, tall, seed * 101 + i * 13);
    if (item.kind === 'silo') m.drum(at.x, at.y, Math.min(at.w, at.d) * 0.36, BASE - 1, BASE + 12, { colour: C.steel, chamfer: 3 }, 8);
    if (item.id === 'solar.panel') {
      for (let k = 0; k < 3; k++) stump(m, at.x + (k - 1.6) * at.w * 0.22, at.y + (chance(seed, i, k) - 0.5) * at.d * 0.4, at.x + (k - 0.6) * at.w * 0.22, at.y + (chance(seed, i, k, 1) - 0.5) * at.d * 0.6, at.d * 0.3, BASE - 1, 3 + k * 3, 6, { colour: 0x3a2f55 });
    }
  });
  rubble(m, tiles, 6 + size * size * 3, seed, 1.15);
}

export function addBuilding(ctx: Ctx, parts: readonly string[]): void {
  const look = lookOf(parts);
  if (isWall(look)) return addWall(ctx, parts, 0);
  const wear = ctx.wear ?? WHOLE;
  if (wear.level === 0) {
    compose(ctx, parts, null, 0);
    return;
  }
  if (wear.level === 3) return wreck(ctx, parts);
  // The whole one first, to one side: what fits and how tall it all stands.
  const plan = compose({ m: new MeshBuilder(), glows: [], piece: () => {} }, parts, null, 0);
  const size = Math.max(1, Math.min(3, look.size));
  const tiles = tilesOf(size, look.shape);
  const mark = ctx.m.count, lit = ctx.glows.length;
  // Over the budget, try again with fewer rims.
  for (const [thrift, bare] of [[0, false], [500, false], [2500, false], [Infinity, false], [Infinity, true]] as const) {
    ctx.m.count = mark;
    ctx.glows.length = lit;
    const held: Parameters<Ctx['piece']>[] = [];
    let moving = 0;
    const trial: Ctx = {
      m: ctx.m,
      glows: ctx.glows,
      wear,
      piece(kind, pivot, build, extra): void {
        const drawn: typeof build = thrift ? (p, g) => breaking(p, g, { seed: wear.seed, thrift }, () => build(p, g)) : build;
        held.push([kind, pivot, drawn, extra]);
        moving += mesh((p) => drawn(p, [])).count / 3;
      },
    };
    // The rims come off what was not cut as well.
    if (thrift) breaking(ctx.m, ctx.glows, { seed: wear.seed, thrift }, () => compose(trial, parts, plan, thrift, bare));
    else compose(trial, parts, plan, thrift, bare);
    const over = (): boolean => ctx.m.count / 3 + moving > HURT_BUDGET - 400;
    if (over() && !bare) continue;
    // Rubble and marks on the pad, as far as there is room for them.
    const room3 = (): boolean => ctx.m.count / 3 + moving < HURT_BUDGET - 40;
    const lumps = wear.level === 1 ? 3 + size * 2 : 8 + size * size * 2 + size * 3;
    for (let i = 0; i < lumps && room3(); i++) rubble(ctx.m, tiles, 1, wear.seed * 977 + i, wear.level === 1 ? 1 : 1.2);
    tiles.forEach(([x, y], i) => {
      if ((wear.level === 2 || i === 0) && room3()) crack(ctx.m, x + 6, y + 70 + chance(wear.seed, i, 3) * 20, x + 70 + chance(wear.seed, i, 4) * 24, y + 96, BASE + 0.8, wear.seed + i);
    });
    for (const p of held) ctx.piece(...p);
    return;
  }
}
