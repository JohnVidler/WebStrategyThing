import { MeshBuilder } from '../src/mothership/builder';

/** One block, bar, round body or face of a mesh: the points of a convex shape. */
export interface Piece {
  readonly kind: string;
  readonly points: readonly (readonly number[])[];
  readonly min: readonly number[];
  readonly max: readonly number[];
}

/** Runs a builder and returns the pieces its mesh was put together from. */
export function piecesOf(build: () => unknown): Piece[] {
  const proto = MeshBuilder.prototype as unknown as Record<string, (...args: unknown[]) => void>;
  const pieces: Piece[] = [];
  const kept: [string, (...args: unknown[]) => void][] = [];
  let points: number[][] | undefined;
  for (const kind of ['prism', 'bar', 'lathe', 'face']) {
    const own = proto[kind];
    kept.push([kind, own]);
    proto[kind] = function (this: unknown, ...args: unknown[]): void {
      const outer = points === undefined;
      points ??= [];
      if (kind === 'face') for (const p of args[0] as number[][]) points.push([...p]);
      own.apply(this, args);
      if (!outer) return;
      const all = [...new Map(points.map((p) => [p.map((v) => v.toFixed(2)).join(), p])).values()];
      points = undefined;
      const by = (pick: (...v: number[]) => number): number[] => [0, 1, 2].map((i) => pick(...all.map((p) => p[i])));
      pieces.push({ kind, points: all, min: by(Math.min), max: by(Math.max) });
    };
  }
  try {
    build();
  } finally {
    for (const [kind, own] of kept) proto[kind] = own;
  }
  return pieces;
}

const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The point of a simplex (1 to 4 points) nearest the origin, and the corners it lies between. */
function nearest(simplex: readonly number[][]): { at: number[]; corners: number[][] } {
  let best = { at: simplex[0], corners: [simplex[0]] }, least = Infinity;
  for (let mask = 1; mask < 1 << simplex.length; mask++) {
    const c = simplex.filter((_, i) => mask & (1 << i));
    // Least squares for the weights along the edges from the first corner, by Gauss elimination.
    const e = c.slice(1).map((p) => p.map((x, i) => x - c[0][i]));
    const m = e.map((u) => [...e.map((v) => dot(u, v)), -dot(u, c[0])]);
    let flat = false;
    for (let i = 0; i < m.length; i++) {
      const pivot = m.reduce((k, row, j) => (j >= i && Math.abs(row[i]) > Math.abs(m[k][i]) ? j : k), i);
      [m[i], m[pivot]] = [m[pivot], m[i]];
      if (Math.abs(m[i][i]) < 1e-7) { flat = true; break; }
      for (let j = 0; j < m.length; j++) if (j !== i) { const f = m[j][i] / m[i][i]; m[j] = m[j].map((x, k) => x - f * m[i][k]); }
    }
    if (flat) continue;
    const w = m.map((row, i) => row[m.length] / row[i]);
    if (w.some((x) => x < -1e-9) || w.reduce((t, x) => t + x, 0) > 1 + 1e-9) continue;
    const at = c[0].map((x, i) => x + w.reduce((t, k, j) => t + k * e[j][i], 0));
    const d = dot(at, at);
    if (d < least - 1e-12) { least = d; best = { at, corners: c }; }
  }
  return best;
}

/** Whether two convex pieces come within `slack` of each other (GJK). */
function touch(a: Piece, b: Piece, slack: number): boolean {
  for (let i = 0; i < 3; i++) if (a.min[i] > b.max[i] + slack || b.min[i] > a.max[i] + slack) return false;
  let at = a.points[0].map((x, i) => x - b.points[0][i]), corners = [at];
  for (let n = 0; n < 60; n++) {
    const len = Math.sqrt(dot(at, at));
    if (len <= slack) return true;
    let p = a.points[0], q = b.points[0], lo = Infinity, hi = -Infinity;
    for (const v of a.points) { const k = dot(v, at); if (k < lo) { lo = k; p = v; } }
    for (const v of b.points) { const k = dot(v, at); if (k > hi) { hi = k; q = v; } }
    if ((lo - hi) / len > slack) return false; // a plane fits between them
    ({ at, corners } = nearest([...corners, [p[0] - q[0], p[1] - q[1], p[2] - q[2]]]));
    if (corners.length === 4) return true;
  }
  return Math.sqrt(dot(at, at)) <= slack * 1.5;
}

/** The groups of pieces that hang together, largest first. */
export function groupsOf(pieces: readonly Piece[], slack = 1): Piece[][] {
  const parent = pieces.map((_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const order = pieces.map((_, i) => i).sort((i, j) => pieces[i].min[0] - pieces[j].min[0]);
  order.forEach((i, k) => {
    for (let l = k + 1; l < order.length && pieces[order[l]].min[0] <= pieces[i].max[0] + slack; l++) {
      const j = order[l];
      if (root(i) !== root(j) && touch(pieces[i], pieces[j], slack)) parent[root(i)] = root(j);
    }
  });
  const groups = new Map<number, Piece[]>();
  pieces.forEach((p, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), p]));
  return [...groups.values()].sort((a, b) => b.length - a.length);
}
