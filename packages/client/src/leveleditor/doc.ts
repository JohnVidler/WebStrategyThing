import { elevationChar, elevationOfChar, LEVEL_CAPS, LEVEL_FORMAT, LEVEL_VERSION, parseLevel, type LevelDoc, type LevelMeta } from '@wst/engine';

/** Pure document helpers for the level editor: no DOM, so tests drive them. Documents are never changed in place: every edit makes a new object that shares what did not change. */

export const MIN_SIZE: number = LEVEL_CAPS.minSize;
export const MAX_SIZE: number = LEVEL_CAPS.maxSize;
export const clampSize = (n: number): number => Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(Number.isFinite(n) ? n : MIN_SIZE)));

/** A new, empty level: open ground, one player faction dropped near the top left, the engine's defaults for everything else. */
export function newLevel(width: number, height: number, name = 'Untitled level'): LevelDoc {
  const w = clampSize(width);
  const h = clampSize(height);
  const row = '0'.repeat(w);
  const parsed = parseLevel({
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    meta: { name },
    terrain: { width: w, height: h, rows: Array.from({ length: h }, () => row) },
    factions: [{ slot: 1, name: 'You', colour: 0x4ea1ff, kind: 'player', team: 0, matter: 500, start: { type: 'drop', x: Math.min(8, w - 1), y: Math.min(8, h - 1) } }],
  });
  if (!parsed.doc) throw new Error(`The new level was refused: ${parsed.errors.join(' ')}`);
  return parsed.doc;
}

/** The signed elevation of every cell, row-major (rock height above 0, minus the liquid depth). */
export function gridOf(doc: LevelDoc): Int8Array {
  const { width, height, rows } = doc.terrain;
  const grid = new Int8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = rows[y];
    for (let x = 0; x < width; x++) grid[y * width + x] = elevationOfChar(row.charCodeAt(x));
  }
  return grid;
}

/** The document's terrain rows for a grid of elevations. */
export function rowsOf(grid: Int8Array, width: number, height: number): string[] {
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) row += elevationChar(grid[y * width + x]);
    rows.push(row);
  }
  return rows;
}

export const withRows = (doc: LevelDoc, rows: string[]): LevelDoc => ({ ...doc, terrain: { ...doc.terrain, rows } });

export const withMeta = (doc: LevelDoc, meta: LevelMeta): LevelDoc => ({ ...doc, meta });

/** The terrain of a level as a `width * height` list of characters, for comparing two documents' ground quickly. */
export const sameTerrain = (a: LevelDoc, b: LevelDoc): boolean => a.terrain.width === b.terrain.width && a.terrain.height === b.terrain.height && a.terrain.rows.every((r, i) => r === b.terrain.rows[i]);

/** The player's faction. */
export const playerOf = (doc: LevelDoc) => doc.factions.find((f) => f.kind === 'player');
