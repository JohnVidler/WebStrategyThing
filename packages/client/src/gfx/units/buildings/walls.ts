/** Walls: a building that is mostly armour. A plus in each tile whose arms run to the sides that continue into another wall. */
import { PARTS } from '@wst/engine';
import { WALL_E, WALL_N, WALL_NE, WALL_NW, WALL_S, WALL_SE, WALL_SW, WALL_W, lookOf } from '../../../art';
import { Surface, mesh, type Flat, type GlowSpot, type Mesh } from '../../scene';
import { C, block, glow, owner, type Ctx } from '../kit';
import { fitting } from '../modules';
import { addLauncher, addTurret } from '../weapons';

/** Sides then corners: the bit, and the way it lies. */
const SIDES: readonly (readonly [number, number, number])[] = [[WALL_N, 0, -1], [WALL_E, 1, 0], [WALL_S, 0, 1], [WALL_W, -1, 0]];
const CORNERS: readonly (readonly [number, number, number])[] = [[WALL_NE, 1, -1], [WALL_SE, 1, 1], [WALL_SW, -1, 1], [WALL_NW, -1, -1]];

/** How far a free arm reaches from the middle of its tile. */
const REACH = 44;

/** Adds the wall for `parts`; `joined` holds the `WALL_*` bits of the neighbours it runs into. */
export function addWall(ctx: Ctx, parts: readonly string[], joined: number): void {
  const { m } = ctx;
  const look = lookOf(parts);
  const size = Math.max(1, Math.min(3, look.size));
  const half = size * 50;
  const heavy = parts.includes('armor.heavy');
  // More armour, a thicker and taller wall.
  const full = 16 + Math.min(6, look.armour * 0.6) + (heavy ? 3 : 0);
  const high = 40 + Math.min(14, look.armour * 1.6) + (heavy ? 8 : 0);
  const hub = full * 1.4, top = high + 12;

  /** A run of wall from (x0, y0) to (x1, y1), along x or y or aslant: footing, body and the owner's coping. */
  const run = (x0: number, y0: number, x1: number, y1: number, thick = full): void => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const dx = (x1 - x0) / len, dy = (y1 - y0) / len;
    const strip = (w: number): Flat[] => [[x0 - dy * w, y0 + dx * w], [x1 - dy * w, y1 + dx * w], [x1 + dy * w, y1 - dx * w], [x0 + dy * w, y0 - dx * w]];
    m.prism(strip(thick + 3), 0, 10, { colour: C.mid, chamfer: 2 });
    m.prism(strip(thick), 9, high, { colour: C.steel, surface: Surface.Plates });
    m.prism(strip(thick * 0.62), high - 1, high + 6, { colour: owner });
  };
  /** A pillar where runs meet. */
  const post = (x: number, y: number): void => {
    block(m, x, y, 0, 11, hub * 2 + 6, hub * 2 + 6, { colour: C.mid, chamfer: 3 });
    block(m, x, y, 10, top, hub * 2, hub * 2, { colour: C.white, surface: Surface.Plates, chamfer: 5 });
    block(m, x, y, top - 1, top + 6, hub * 1.5, hub * 1.5, { colour: owner, chamfer: 3 });
  };

  const hubs: [number, number][] = [];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const cx = -half + (i + 0.5) * 100, cy = -half + (j + 0.5) * 100;
      const inner = (j > 0 ? WALL_N : 0) | (i < size - 1 ? WALL_E : 0) | (j < size - 1 ? WALL_S : 0) | (i > 0 ? WALL_W : 0);
      // Diagonal neighbours only touch at a footprint corner.
      const corners = CORNERS.filter(([bit, sx, sy]) => joined & bit && (sx < 0 ? i === 0 : i === size - 1) && (sy < 0 ? j === 0 : j === size - 1));
      const sides = SIDES.filter(([bit]) => (joined | inner) & bit);
      for (const [, sx, sy] of sides) run(cx, cy, cx + sx * 50, cy + sy * 50);
      // Out to the corner, where the diagonal neighbour's arm meets it; no thicker than can cross it cleanly.
      for (const [, sx, sy] of corners) run(cx, cy, cx + sx * 50, cy + sy * 50, Math.min(full, 17));
      if (!sides.length && corners.length === 1) run(cx, cy, cx - corners[0][1] * 30, cy - corners[0][2] * 30);
      if (!sides.length && !corners.length) for (const [, sx, sy] of SIDES) run(cx, cy, cx + sx * REACH, cy + sy * REACH);
      // A free end of a straight piece is capped short of the tile's edge.
      if (sides.length === 1 && !corners.length) run(cx, cy, cx - sides[0][1] * REACH, cy - sides[0][2] * REACH);
      post(cx, cy);
      hubs.push([cx, cy]);
    }
  }

  // Whatever else it carries stands on the pillars.
  const rest = parts.filter((id) => PARTS[id] && PARTS[id].slot !== 'chassis' && PARTS[id].slot !== 'armor');
  const weapons = rest.filter((id) => PARTS[id].weapon).slice(0, Math.min(4, hubs.length));
  weapons.forEach((id, k) => {
    ctx.piece('turret', [hubs[k][0], hubs[k][1], top + 6], (p, glows) => (id.startsWith('missile.') ? addLauncher(p, hub * 0.6, 2) : addTurret(p, glows, id, hub * 0.55)));
  });
  rest.filter((id) => !PARTS[id].weapon).slice(0, Math.max(0, hubs.length - weapons.length)).forEach((id, k) => {
    const [x, y] = hubs[weapons.length + k];
    fitting(ctx, id, x, y, top + 6, hub * 2.4);
  });
  if (!weapons.length && rest.length === 0) {
    for (const [x, y] of hubs) {
      block(m, x, y, top + 5, top + 10, hub * 0.55, hub * 0.55, { colour: C.gold, surface: Surface.Hazard });
      glow(ctx.glows, x, y, top + 12, C.amber, hub * 0.5, 0.3);
    }
  }
}

export interface WallModel {
  readonly mesh: Mesh;
  readonly glows: readonly GlowSpot[];
}

/** A wall's still mesh for one mask of joined neighbours (turrets on a wall come from `buildUnitModel`). */
export function wallModel(parts: readonly string[], joined: number): WallModel {
  const glows: GlowSpot[] = [];
  const built = mesh((m) => addWall({ m, glows, piece: () => {} }, parts, joined));
  return { mesh: { vertices: built.vertices.slice(), count: built.count }, glows };
}
