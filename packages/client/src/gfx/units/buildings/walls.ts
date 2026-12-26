/**
 * Walls: a building that is mostly armour. Each tile runs to the sides that continue into another wall; corners, ends
 * and junctions have a tower (`wallTower`), and straight runs are clean sections with one now and then.
 */
import { PARTS } from '@wst/engine';
import { WALL_E, WALL_N, WALL_NE, WALL_NW, WALL_S, WALL_SE, WALL_SW, WALL_W, lookOf } from '../../../art';
import { STRIDE } from '../../../mothership/builder';
import { MeshBuilder, Surface, mesh, type Flat, type GlowSpot, type Mesh, type Paint } from '../../scene';
import { C, WHOLE, beam, block, glow, owner, type Ctx, type Wear } from '../kit';
import { fitting } from '../modules';
import { addLauncher, addTurret } from '../weapons';
import { breaking, chance, chunk, crack, stump, within, type Region } from './damage';

/** Sides then corners: the bit, and the way it lies. */
const SIDES: readonly (readonly [number, number, number])[] = [[WALL_N, 0, -1], [WALL_E, 1, 0], [WALL_S, 0, 1], [WALL_W, -1, 0]];
const CORNERS: readonly (readonly [number, number, number])[] = [[WALL_NE, 1, -1], [WALL_SE, 1, 1], [WALL_SW, -1, 1], [WALL_NW, -1, -1]];

/** How far a free arm reaches from the middle of its tile. */
const REACH = 44;
/** How many looks a clean section has. */
export const WALL_VARIANTS = 4;

/** A run going straight through its tile: two opposite neighbours and nothing else. */
export const isStraight = (joined: number): boolean => [WALL_N | WALL_S, WALL_E | WALL_W, WALL_NE | WALL_SW, WALL_SE | WALL_NW].includes(joined);

/**
 * Whether the wall on tile (x, y) has a tower. Corners, ends, junctions and lone pieces always; a straight run about one
 * tile in six. Only every fifth tile of a row, column or diagonal can have one, so no two are ever neighbours.
 */
export function wallTower(joined: number, x: number, y: number): boolean {
  if (!isStraight(joined)) return true;
  return (((x + 2 * y) % 5) + 5) % 5 === 0 && chance(x, y, 97) < 0.84;
}

/** Which of the clean looks the wall on tile (x, y) has. */
export const wallVariant = (x: number, y: number): number => Math.floor(chance(x, y, 5) * WALL_VARIANTS);

/** One arm of a tile's wall: from `t0` to `t1` along (ux, uy) from the tile's middle. */
interface Arm {
  readonly ux: number;
  readonly uy: number;
  readonly t0: number;
  readonly t1: number;
  /** Which ends meet a neighbouring tile. */
  readonly joins: readonly boolean[];
  readonly thick: number;
}

/**
 * Takes the ink rim off the edges of the faces drawn since `from` that lie where a neighbouring tile carries on, so that
 * no line shows at the joint.
 */
function seamless(m: MeshBuilder, from: number, ends: readonly ((x: number, y: number) => boolean)[]): void {
  const made = m.finish();
  const view = new DataView(made.buffer, made.byteOffset, made.byteLength);
  for (let i = from; i + 2 < m.count; i += 3) {
    // A rimmed triangle is its face's middle, then the two ends of one edge.
    if (view.getFloat32(i * STRIDE + 24, true) === 0) continue;
    const xy = (k: number): [number, number] => [view.getFloat32((i + k) * STRIDE, true), view.getFloat32((i + k) * STRIDE + 4, true)];
    if (ends.some((on) => on(...xy(1)) && on(...xy(2)))) for (let k = 0; k < 3; k++) view.setFloat32((i + k) * STRIDE + 24, 1e4, true);
  }
}

/** A block in an arm's own frame: `t` along it, `v` across. */
function part(m: MeshBuilder, cx: number, cy: number, a: Arm, t0: number, t1: number, v0: number, v1: number, z0: number, z1: number, paint: Paint): void {
  const at = (t: number, v: number): Flat => [cx + a.ux * t - a.uy * v, cy + a.uy * t + a.ux * v];
  m.prism([at(t0, v0), at(t1, v0), at(t1, v1), at(t0, v1)], z0, z1, paint);
}

/** What tells one clean section from another, all kept clear of the joints. */
function dress(ctx: Ctx, cx: number, cy: number, a: Arm, variant: number, high: number): void {
  const { m } = ctx;
  const full = a.thick;
  if (variant === 1) {
    // Ribbed: pale straps over the coping and down the faces.
    for (const t of [-24, 0, 24]) {
      part(m, cx, cy, a, t - 4, t + 4, -full - 2, full + 2, 9, high - 6, { colour: C.mid });
      part(m, cx, cy, a, t - 3.5, t + 3.5, -full * 0.72, full * 0.72, high + 3, high + 8, { colour: C.pale });
    }
  } else if (variant === 2) {
    // A service hatch.
    part(m, cx, cy, a, -19, 19, -full * 0.9, full * 0.9, high + 2, high + 8, { colour: C.gold, surface: Surface.Hazard });
    part(m, cx, cy, a, -12, 12, -full * 0.55, full * 0.55, high + 7, high + 10, { colour: C.dark });
  } else if (variant === 3) {
    // A conduit along the coping, clamped down, with a junction box.
    for (const side of [-1, 1]) part(m, cx, cy, a, -36, 36, side * full * 0.8 - 2.5, side * full * 0.8 + 2.5, high - 1, high + 4, { colour: C.pale });
    for (const t of [-24, 24]) part(m, cx, cy, a, t - 3, t + 3, -full * 0.98, full * 0.98, high - 2, high + 5, { colour: C.dark });
    part(m, cx, cy, a, -8, 8, full * 0.55, full * 1.15, high - 10, high + 6, { colour: C.mid });
    part(m, cx, cy, a, -3, 3, full * 1.1, full * 1.2, high - 5, high, { colour: C.amber, glow: 0.8 });
  }
}

/** Adds the wall for `parts`; `joined` holds the `WALL_*` bits of the neighbours it runs into. */
export function addWall(ctx: Ctx, parts: readonly string[], joined: number, tower = !isStraight(joined), variant = 0): void {
  const { m } = ctx;
  const wear = ctx.wear ?? WHOLE;
  const look = lookOf(parts);
  const size = Math.max(1, Math.min(3, look.size));
  const half = size * 50;
  const heavy = parts.includes('armor.heavy');
  // More armour, a thicker and taller wall.
  const full = 16 + Math.min(6, look.armour * 0.6) + (heavy ? 3 : 0);
  const high = 40 + Math.min(14, look.armour * 1.6) + (heavy ? 8 : 0);
  const hub = full * 1.45, top = high + 18;
  const rest = parts.filter((id) => PARTS[id] && PARTS[id].slot !== 'chassis' && PARTS[id].slot !== 'armor');
  const weapons = rest.filter((id) => PARTS[id].weapon).slice(0, Math.min(4, size * size));

  const arms = (i: number, j: number): { arms: Arm[]; mask: number } => {
    const inner = (j > 0 ? WALL_N : 0) | (i < size - 1 ? WALL_E : 0) | (j < size - 1 ? WALL_S : 0) | (i > 0 ? WALL_W : 0);
    // Diagonal neighbours only touch at a footprint corner.
    const corners = CORNERS.filter(([bit, sx, sy]) => joined & bit && (sx < 0 ? i === 0 : i === size - 1) && (sy < 0 ? j === 0 : j === size - 1));
    const sides = SIDES.filter(([bit]) => (joined | inner) & bit);
    const out: Arm[] = [];
    const add = (sx: number, sy: number, reach: number, joins: boolean, thick: number): void => {
      const len = Math.hypot(sx, sy);
      out.push({ ux: sx / len, uy: sy / len, t0: 0, t1: reach * len, joins: [false, joins], thick });
    };
    for (const [, sx, sy] of sides) add(sx, sy, 50, true, full);
    // Out to the corner, where the diagonal neighbour's arm meets it; no thicker than can cross it cleanly.
    for (const [, sx, sy] of corners) add(sx, sy, 50, true, Math.min(full, 17));
    if (!sides.length && corners.length === 1) add(-corners[0][1], -corners[0][2], 30, false, Math.min(full, 17));
    if (!sides.length && !corners.length) for (const [, sx, sy] of SIDES) add(sx, sy, REACH, false, full);
    // A free end of a straight piece is capped short of the tile's edge.
    if (sides.length === 1 && !corners.length) add(-sides[0][1], -sides[0][2], REACH, false, full);
    // Two arms in one line are one length of wall, with no joint in the middle.
    if (out.length === 2 && out[0].ux * out[1].ux + out[0].uy * out[1].uy < -0.99) {
      const [a, b] = out;
      return { arms: [{ ux: b.ux, uy: b.uy, t0: -a.t1, t1: b.t1, joins: [a.joins[1], b.joins[1]], thick: a.thick }], mask: sides.reduce((n, s) => n | s[0], 0) | corners.reduce((n, s) => n | s[0], 0) };
    }
    return { arms: out, mask: sides.reduce((n, s) => n | s[0], 0) | corners.reduce((n, s) => n | s[0], 0) };
  };

  const tiles: { cx: number; cy: number; arms: Arm[]; towered: boolean }[] = [];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const own = arms(i, j);
      const towered = rest.length > 0 || (tower && (size === 1 || !isStraight(own.mask)));
      tiles.push({ cx: -half + (i + 0.5) * 100, cy: -half + (j + 0.5) * 100, arms: own.arms, towered });
    }
  }

  const tops: [number, number][] = [];
  tiles.forEach(({ cx, cy, arms: own, towered }, n) => {
    const seed = wear.seed * 7 + n + joined * 11;
    // The one arm that takes the harm, and where along it.
    const hurt = own[Math.floor(chance(seed, 1) * own.length)];
    const tt = hurt.t0 < 0 ? (chance(seed, 2) < 0.5 ? -1 : 1) * 24 : Math.min(30, hurt.t1 - 14);
    const spot = (t: number, v: number): [number, number] => [cx + hurt.ux * t - hurt.uy * v, cy + hurt.uy * t + hurt.ux * v];
    const front = hurt.ux > 0 ? 1 : -1;
    const hole = (t: number, v: number, long: number, wide: number, floor: number): Region => within([spot(t - long, v - wide), spot(t + long * 0.6, v - wide * 0.7), spot(t + long, v + wide), spot(t - long * 0.6, v + wide)], floor);
    const regions: Region[] = [];
    if (wear.level >= 1 && wear.level < 3) regions.push(hole(tt, front * full * 0.6, 13, full * 0.75, high * 0.72));
    if (wear.level === 2) {
      regions.push(hole(tt, 0, 21, full * 1.7, high * 0.42));
      if (towered) regions.push(within([[cx - 4, cy - 2], [cx + hub + 6, cy - hub * 0.4], [cx + hub + 6, cy + hub + 6], [cx - hub * 0.6, cy + hub + 6]], high * 0.75));
    }
    if (wear.level === 3) {
      // Stumps: low and ragged, but standing full thickness at the joints.
      own.forEach((a, k) => {
        const steps = [a.t0, a.t0 + (a.t1 - a.t0) * 0.3, a.t0 + (a.t1 - a.t0) * 0.55, a.t0 + (a.t1 - a.t0) * 0.72, a.t1];
        const heights = steps.map((_, s) => ((s === 0 && a.joins[0]) || (s === 4 && a.joins[1]) ? 16 : 3 + chance(seed, k, s, 3) * 24));
        for (let s = 0; s < 4; s++) {
          const [x0, y0] = [cx + a.ux * steps[s], cy + a.uy * steps[s]];
          const [x1, y1] = [cx + a.ux * steps[s + 1], cy + a.uy * steps[s + 1]];
          // The footing is left, and ragged lengths of wall with gaps between.
          stump(m, x0, y0, x1, y1, a.thick * 2.2, 0, 4, 4, { colour: C.dark });
          if (s === 1 + (seed % 2)) continue;
          stump(m, x0, y0, x1, y1, a.thick * 1.5, 3, heights[s], heights[s + 1], { colour: s % 2 ? C.dark : C.mid });
          if (s % 3 === 0) part(m, cx, cy, a, steps[s] + 2, steps[s] + 12, -a.thick * 0.4, a.thick * 0.4, heights[s], heights[s] + 4, { colour: owner });
        }
        const [rx, ry] = [cx + a.ux * a.t1 * 0.6, cy + a.uy * a.t1 * 0.6];
        beam(m, [rx, ry, 8], [rx - a.uy * 14, ry + a.ux * 14, 30 + chance(seed, k, 9) * 16], 3, 3, { colour: C.pale });
      });
      for (let k = 0; k < 7; k++) chunk(m, cx + (chance(seed, k, 4) - 0.5) * 66, cy + (chance(seed, k, 5) - 0.5) * 66, k % 2 ? 0 : 10, 9 + chance(seed, k, 6) * 9, seed + k, k === 0 ? owner : C.mid);
      if (towered) {
        block(m, cx, cy, 0, 20, hub * 1.7, hub * 1.7, { colour: C.mid, chamfer: 6 });
        block(m, cx - 5, cy - 4, 19, 30, hub * 0.8, hub, { colour: C.dark, chamfer: 3 });
        block(m, cx + hub * 0.5, cy + hub * 0.4, 19, 23, hub * 0.7, hub * 0.6, { colour: owner, chamfer: 1 });
      }
      return;
    }
    breaking(m, ctx.glows, { regions, seed, dead: wear.level === 0 ? 0 : wear.level === 1 ? 0.4 : 0.85 }, () => {
      for (const a of own) {
        const from = m.count;
        const run = (thick: number, z0: number, z1: number, paint: Parameters<MeshBuilder['prism']>[3]): void => part(m, cx, cy, a, a.t0, a.t1, -thick, thick, z0, z1, paint);
        run(a.thick + 3, 0, 10, { colour: C.mid });
        run(a.thick, 9, high, { colour: C.steel, surface: Surface.Plates });
        run(a.thick * 0.62, high - 1, high + 6, { colour: owner });
        const on = (t: number) => (x: number, y: number): boolean => Math.abs((x - cx) * a.ux + (y - cy) * a.uy - t) < 0.05;
        seamless(m, from, [...(a.joins[0] ? [on(a.t0)] : []), ...(a.joins[1] ? [on(a.t1)] : [])]);
      }
      if (!towered) {
        if (own.length === 1) dress(ctx, cx, cy, own[0], variant, high);
        return;
      }
      block(m, cx, cy, 0, 11, hub * 2 + 6, hub * 2 + 6, { colour: C.mid, chamfer: 3 });
      block(m, cx, cy, 10, top, hub * 2, hub * 2, { colour: C.white, surface: Surface.Plates, chamfer: 5 });
      block(m, cx, cy, top - 1, top + 7, hub * 1.6, hub * 1.6, { colour: owner, chamfer: 3 });
      block(m, cx, cy + hub + 0.6, top - 16, top - 9, hub * 0.9, 1.6, { colour: C.amber, glow: 0.8, rim: false });
      if (!rest.length) {
        block(m, cx, cy, top + 6, top + 11, hub * 0.6, hub * 0.6, { colour: C.gold, surface: Surface.Hazard });
        glow(ctx.glows, cx, cy, top + 13, C.amber, hub * 0.55, 0.35);
      }
    });
    if (towered) tops.push([cx, cy]);
    if (!wear.level) return;
    // Rubble at the foot of the damage, and what shows inside it.
    for (let k = 0; k < (wear.level === 1 ? 3 : 9); k++) {
      const [fx, fy] = spot(tt + (chance(seed, k, 7) - 0.5) * 34, front * (full + 3 + chance(seed, k, 8) * 16));
      // Kept by its own tile.
      const x = Math.max(cx - 48, Math.min(cx + 48, fx)), y = Math.max(cy - 48, Math.min(cy + 48, fy));
      chunk(m, x, y, 0, 8 + chance(seed, k, 9) * 9, seed + k * 3, k % 4 === 0 ? owner : C.mid);
    }
    const [kx, ky] = spot(tt, front * full * 0.45);
    chunk(m, kx, ky, high * 0.72 - 3, 11, seed + 41, C.dark);
    crack(m, ...spot(tt - 26, -full * 0.4), ...spot(tt - 8, full * 0.4), high + 6.4, seed);
    if (wear.level === 2) {
      part(m, cx, cy, hurt, tt - 19, tt + 19, -full * 0.95, full * 0.95, 9, high * 0.42, { colour: C.dark });
      for (const k of [-1, 0, 1]) {
        const [x, y] = spot(tt + k * 11, -full * 0.3 * k);
        beam(m, [x, y, high * 0.4], [x + k * 6, y + 5, high * (0.75 + chance(seed, k, 10) * 0.3)], 3, 3, { colour: C.pale });
      }
      for (let k = 0; k < 5; k++) {
        const [x, y] = spot(tt + (k - 2) * 8, (chance(seed, k, 12) - 0.5) * full * 1.4);
        chunk(m, x, y, high * 0.42, 10, seed + k * 5, C.mid);
      }
    }
  });

  // Whatever else it carries stands on the towers.
  if (wear.level === 3) return;
  weapons.slice(0, tops.length).forEach((id, k) => {
    ctx.piece('turret', [tops[k][0], tops[k][1], top + 7], (p, glows) => (id.startsWith('missile.') ? addLauncher(p, hub * 0.6, 2) : addTurret(p, glows, id, hub * 0.55)));
  });
  rest.filter((id) => !PARTS[id].weapon).slice(0, Math.max(0, tops.length - weapons.length)).forEach((id, k) => {
    const [x, y] = tops[weapons.length + k];
    fitting(ctx, id, x, y, top + 7, hub * 2.4);
  });
}

export interface WallModel {
  readonly mesh: Mesh;
  readonly glows: readonly GlowSpot[];
}

/**
 * A wall's still mesh for one mask of joined neighbours (turrets on a wall come from `buildUnitModel`). In a match ask
 * `wallTower` and `wallVariant` of the tile for `tower` and `variant`; walls with modules have a tower whatever is asked.
 */
export function wallModel(parts: readonly string[], joined: number, tower?: boolean, variant = 0, wear: Wear = WHOLE): WallModel {
  const glows: GlowSpot[] = [];
  const built = mesh((m) => addWall({ m, glows, wear, piece: () => {} }, parts, joined, tower, variant));
  return { mesh: { vertices: built.vertices.slice(), count: built.count }, glows };
}
