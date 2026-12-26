/** Shares a building's footprint out between its pieces: a grid of quarter-tile slots, and a rectangle of them for each. */

/** Slots along one tile, and the side of a slot in model units. */
export const PER_TILE = 4;
export const SLOT = 100 / PER_TILE;

/** A rectangle on the ground: its middle and size, model units. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly d: number;
}

/** A rectangle of slots. */
export interface Lot {
  readonly col: number;
  readonly row: number;
  readonly w: number;
  readonly d: number;
}

export interface Want {
  /** Pieces of one group share a size. */
  readonly group: string;
  /** Widest and deepest it cares to be, and the least it needs, in slots. */
  readonly max: readonly [number, number];
  readonly min: number;
  /** Where it would like its middle, 0..1 across and from back to front. */
  readonly anchor: readonly [number, number];
  /** Low keeps its size longer when room is short. */
  readonly weight: number;
  /** Low is placed first among equals, and dropped last. */
  readonly rank: number;
}

export interface Footprint {
  /** Slots along a side of the box. */
  readonly n: number;
  covered(col: number, row: number): boolean;
}

export function footprint(size: number, shape: readonly string[] | null): Footprint {
  const n = size * PER_TILE;
  return {
    n,
    covered: (col, row) => col >= 0 && row >= 0 && col < n && row < n && (!shape || shape[Math.floor(row / PER_TILE)]?.[Math.floor(col / PER_TILE)] === 'X'),
  };
}

/** The sizes a want may be cut to, biggest first: nothing longer than three times its breadth. */
function sizes(want: Want): [number, number][] {
  const out: [number, number][] = [];
  for (let w = 1; w <= want.max[0]; w++) for (let d = 1; d <= want.max[1]; d++) if (w * d >= want.min && w <= d * 3 && d <= w * 2) out.push([w, d]);
  return out.sort((a, b) => b[0] * b[1] - a[0] * a[1] || Math.abs(a[0] - a[1]) - Math.abs(b[0] - b[1]) || b[0] - a[0]);
}

/**
 * A lot for every want, none overlapping and all on covered slots. When they do not fit, the biggest groups are cut down
 * first; what still has no room at its smallest is left out (null), last ranks first.
 */
export function pack(ground: Footprint, wants: readonly Want[]): (Lot | null)[] {
  const n = ground.n;
  const bare: number[] = [];
  for (let row = 0; row < n; row++) {
    let bits = 0;
    for (let col = 0; col < n; col++) if (!ground.covered(col, row)) bits |= 1 << col;
    bare.push(bits);
  }
  const options = new Map<string, [number, number][]>();
  for (const w of wants) if (!options.has(w.group)) options.set(w.group, sizes(w));
  const level = new Map<string, number>([...options.keys()].map((k) => [k, 0]));
  const sizeOf = (i: number): [number, number] => options.get(wants[i].group)![level.get(wants[i].group)!];
  let active = wants.map((_, i) => i);
  for (;;) {
    const lots: (Lot | null)[] = wants.map(() => null);
    const taken = bare.slice();
    const order = [...active].sort((a, b) => sizeOf(b)[0] * sizeOf(b)[1] - sizeOf(a)[0] * sizeOf(a)[1] || wants[a].rank - wants[b].rank);
    let fits = true;
    for (const i of order) {
      const [w, d] = sizeOf(i);
      const [ax, ay] = wants[i].anchor;
      let best: Lot | null = null, least = Infinity;
      for (let row = 0; row + d <= n; row++) {
        for (let col = 0; col + w <= n; col++) {
          const mask = ((1 << w) - 1) << col;
          let free = true;
          for (let r = row; r < row + d && free; r++) free = (taken[r] & mask) === 0;
          if (!free) continue;
          const dx = (col + w / 2) / n - ax, dy = (row + d / 2) / n - ay;
          const far = dx * dx + dy * dy;
          if (far < least - 1e-9) {
            least = far;
            best = { col, row, w, d };
          }
        }
      }
      if (!best) {
        fits = false;
        break;
      }
      lots[i] = best;
      for (let r = best.row; r < best.row + d; r++) taken[r] |= ((1 << w) - 1) << best.col;
    }
    if (fits) return lots;
    let cut: string | null = null, most = 0;
    for (const i of active) {
      const { group, weight } = wants[i];
      const [w, d] = sizeOf(i);
      if (level.get(group)! + 1 < options.get(group)!.length && w * d * weight > most) {
        most = w * d * weight;
        cut = group;
      }
    }
    if (cut !== null) level.set(cut, level.get(cut)! + 1);
    else {
      const last = active.reduce((a, b) => (wants[b].rank >= wants[a].rank ? b : a));
      active = active.filter((i) => i !== last);
    }
  }
}

/** The ground a lot covers, held back `outer` units from the footprint's edge and `inner` from its neighbours. */
export function rectOf(ground: Footprint, lot: Lot, outer: number, inner: number): Rect {
  const open = (cols: number[], rows: number[]): boolean => cols.some((c) => rows.some((r) => !ground.covered(c, r)));
  const across = [...Array(lot.w).keys()].map((i) => lot.col + i), down = [...Array(lot.d).keys()].map((i) => lot.row + i);
  const half = (ground.n * SLOT) / 2;
  const x0 = lot.col * SLOT - half + (open([lot.col - 1], down) ? outer : inner);
  const x1 = (lot.col + lot.w) * SLOT - half - (open([lot.col + lot.w], down) ? outer : inner);
  const y0 = lot.row * SLOT - half + (open(across, [lot.row - 1]) ? outer : inner);
  const y1 = (lot.row + lot.d) * SLOT - half - (open(across, [lot.row + lot.d]) ? outer : inner);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, d: y1 - y0 };
}
