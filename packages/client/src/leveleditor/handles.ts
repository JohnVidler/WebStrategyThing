import type { LevelDoc } from '@wst/engine';
import { setRegionRect } from './objects';

/**
 * Dragging a region's edges and corners, and single path points: pure rules with no DOM. A handle is chosen on pointer
 * down; the result for any pointer tile is a whole new document (or the same one when the drop is not allowed), so the
 * editor can preview it while dragging and commit it as one undo step.
 */

/** Which edges a region drag holds: -1 the left (top) edge, 1 the right (bottom) edge, 0 that axis stays. */
export interface RegionHandle {
  readonly ex: -1 | 0 | 1;
  readonly ey: -1 | 0 | 1;
}

/** Regions smaller than this each way have no edge handles (every tile would be an edge), so they just move. */
export const MIN_HANDLE_SIZE = 3;

/** The edge or corner of region `index` under tile (x, y), or undefined for the inside, outside or a region too small for handles. */
export function regionHandleAt(doc: LevelDoc, index: number, x: number, y: number): RegionHandle | undefined {
  const r = doc.regions[index];
  if (!r || r.w < MIN_HANDLE_SIZE || r.h < MIN_HANDLE_SIZE) return undefined;
  if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) return undefined;
  const ex = x === r.x ? -1 : x === r.x + r.w - 1 ? 1 : 0;
  const ey = y === r.y ? -1 : y === r.y + r.h - 1 ? 1 : 0;
  return ex === 0 && ey === 0 ? undefined : { ex, ey };
}

/**
 * The document with the held edges of region `index` pulled to tile (x, y). The edge may not cross the opposite one (the
 * region keeps one tile) and stays on the map. Same document when nothing changes.
 */
export function resizeRegion(doc: LevelDoc, index: number, h: RegionHandle, x: number, y: number): LevelDoc {
  const r = doc.regions[index];
  if (!r) return doc;
  let x0 = r.x;
  let y0 = r.y;
  let x1 = r.x + r.w - 1;
  let y1 = r.y + r.h - 1;
  if (h.ex < 0) x0 = Math.min(x, x1);
  else if (h.ex > 0) x1 = Math.max(x, x0);
  if (h.ey < 0) y0 = Math.min(y, y1);
  else if (h.ey > 0) y1 = Math.max(y, y0);
  return setRegionRect(doc, index, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

/** The index of the point of path `index` at tile (x, y), or -1. */
export function pathPointAt(doc: LevelDoc, index: number, x: number, y: number): number {
  const p = doc.paths[index];
  return p ? p.points.findIndex((q) => q.x === x && q.y === y) : -1;
}

/** The document with point `k` of path `index` moved to tile (x, y). Refused (same document) off the map, or onto the point's own neighbour in the path. */
export function movePathPoint(doc: LevelDoc, index: number, k: number, x: number, y: number): LevelDoc {
  const p = doc.paths[index];
  const q = p?.points[k];
  if (!p || !q || (q.x === x && q.y === y)) return doc;
  if (x < 0 || y < 0 || x >= doc.terrain.width || y >= doc.terrain.height) return doc;
  const next = (a: number): { x: number; y: number } | undefined => p.points[a];
  for (const n of [next(k - 1), next(k + 1)]) if (n && n.x === x && n.y === y) return doc;
  return { ...doc, paths: doc.paths.map((s, i) => (i === index ? { ...s, points: s.points.map((pt, j) => (j === k ? { x, y } : pt)) } : s)) };
}
