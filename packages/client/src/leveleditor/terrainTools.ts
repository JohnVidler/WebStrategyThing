import { FEATURE_KIND_OF, FEATURES, generateTerrain, Rng, type LevelDoc, type LiquidSpec, type TerrainLayout } from '@wst/engine';
import { clampSize, gridOf, rowsOf, withRows } from './doc';

/**
 * The editor's terrain tools, as pure functions over a grid of elevations (`Int8Array`, row-major, rock above 0 and liquid
 * below, as in `Terrain.setElevation`). Each tool writes the cells it changed into `out` as flat [index, elevation, ...]
 * pairs: exactly what a `terrainPatch` carries, so the view can patch the terrain in place. Nothing here allocates per
 * cell, so a drag over a big map stays cheap.
 */

/** What the palette paints: the same elevations the Dev Options terrain painter offers. */
export interface TerrainKind {
  readonly id: string;
  readonly label: string;
  readonly elevation: number;
  readonly title: string;
}

export const TERRAIN_KINDS: readonly TerrainKind[] = [
  { id: 'ground', label: 'Ground', elevation: 0, title: 'Open dry ground' },
  ...Array.from({ length: 9 }, (_, i): TerrainKind => ({ id: `rock${i + 1}`, label: `Rock ${i + 1}`, elevation: i + 1, title: `Rock ${i + 1} high: walls and cliffs` })),
  { id: 'shallow', label: 'Shallow water', elevation: -1, title: 'Shallow water: ground units wade it, slowly' },
  { id: 'deep', label: 'Deep water', elevation: -4, title: 'Deep water: only amphibious and hover drives cross it' },
  { id: 'lava', label: 'Lava', elevation: -7, title: 'Lava: only hover drives cross it, and they are scorched' },
  { id: 'void', label: 'Void', elevation: -9, title: 'A drop with no floor: only fliers cross it' },
];

export type MirrorMode = 'off' | '2way' | '4way';
export const MAX_BRUSH = 20;

/** Brush size 1 is a single cell; each step adds a ring (the disc rule of the developer terrain painter). */
export const brushRadius = (size: number): number => Math.max(0, Math.min(MAX_BRUSH, Math.floor(size) - 1));

/** True if (dx, dy) from the brush centre is inside the brush of radius `r`. */
export const inDisc = (dx: number, dy: number, r: number): boolean => dx * dx + dy * dy <= r * r + r;

/** Distance from the centre to the rim of a brush of radius `r` (the farthest the disc rule reaches). */
const rimOf = (r: number): number => Math.sqrt(r * r + r);

/** Radius of the full-height middle of a brush of radius `r` with `feather` rings of fall-off (0 = no feathering: all of it). */
export function featherCore(r: number, feather: number): number {
  return feather > 0 ? Math.max(0, rimOf(r) - feather) : Infinity;
}

/** True if (dx, dy) is in the full-height middle of the feathered brush (the rest of the disc is the feathered rim). */
export const inFeatherCore = (dx: number, dy: number, core: number): boolean => dx * dx + dy * dy <= core * core;

/**
 * What a feathered brush paints at (dx, dy): `e` in the middle, stepping down to 1 (rock) or -1 (liquid) at the rim. Ground
 * (0) is never feathered.
 */
export function featheredElevation(dx: number, dy: number, r: number, core: number, e: number): number {
  if (e === 0 || core === Infinity) return e;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d <= core) return e;
  const t = Math.min(1, (d - core) / Math.max(0.5, rimOf(r) - 0.5 - core));
  const edge = e > 0 ? 1 : -1;
  return Math.round(e + (edge - e) * t);
}

/** Sets one cell if it differs, recording the change. With `soft`, rock or liquid already past `e` (higher, or deeper) stays. */
function put(grid: Int8Array, w: number, h: number, x: number, y: number, e: number, out: number[], soft = false): void {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const i = y * w + x;
  if (grid[i] === e) return;
  if (soft && ((e > 0 && grid[i] > e) || (e < 0 && grid[i] < e))) return;
  grid[i] = e;
  out.push(i, e);
}

/** Sets a cell and its mirror images. */
function putMirrored(grid: Int8Array, w: number, h: number, x: number, y: number, e: number, mirror: MirrorMode, out: number[], soft = false): void {
  put(grid, w, h, x, y, e, out, soft);
  if (mirror === 'off') return;
  put(grid, w, h, w - 1 - x, y, e, out, soft);
  if (mirror === '4way') {
    put(grid, w, h, x, h - 1 - y, e, out, soft);
    put(grid, w, h, w - 1 - x, h - 1 - y, e, out, soft);
  }
}

/** Writes the cell and its mirror images that a click at (x, y) covers into `into` (x, y pairs, duplicates removed); returns how many points. */
export function mirrorPoints(x: number, y: number, w: number, h: number, mirror: MirrorMode, into: number[]): number {
  into.length = 0;
  const add = (px: number, py: number) => {
    for (let i = 0; i < into.length; i += 2) if (into[i] === px && into[i + 1] === py) return;
    into.push(px, py);
  };
  add(x, y);
  if (mirror !== 'off') add(w - 1 - x, y);
  if (mirror === '4way') {
    add(x, h - 1 - y);
    add(w - 1 - x, h - 1 - y);
  }
  return into.length / 2;
}

/**
 * Paints a disc (brush) at (cx, cy). With `feather` rings (see `featherCore`) the height falls away from `e` in the middle to 1
 * (liquid: -1) at the rim, and a feathered dab never lowers rock (or shallows liquid) already past what it would paint there.
 */
export function paintDisc(grid: Int8Array, w: number, h: number, cx: number, cy: number, r: number, e: number, mirror: MirrorMode, out: number[], feather = 0): void {
  const soft = feather > 0 && e !== 0;
  const core = soft ? featherCore(r, feather) : Infinity;
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) if (inDisc(x - cx, y - cy, r)) putMirrored(grid, w, h, x, y, soft ? featheredElevation(x - cx, y - cy, r, core, e) : e, mirror, out, soft);
}

/** Paints discs along the line from (x0, y0) to (x1, y1), so a fast drag leaves no gaps. */
export function paintLine(grid: Int8Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number, r: number, e: number, mirror: MirrorMode, out: number[], feather = 0): void {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let s = 0; s <= steps; s++) paintDisc(grid, w, h, Math.round(x0 + ((x1 - x0) * s) / steps), Math.round(y0 + ((y1 - y0) * s) / steps), r, e, mirror, out, feather);
}

/** Fills the rectangle with corners (x0, y0) and (x1, y1), inclusive, in any order. */
export function paintRect(grid: Int8Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number, e: number, mirror: MirrorMode, out: number[]): void {
  const ax = Math.max(0, Math.min(x0, x1));
  const bx = Math.min(w - 1, Math.max(x0, x1));
  const ay = Math.max(0, Math.min(y0, y1));
  const by = Math.min(h - 1, Math.max(y0, y1));
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) putMirrored(grid, w, h, x, y, e, mirror, out);
}

/** Flood fill: every cell joined (up, down, left, right) to (sx, sy) with the same elevation takes `e`; with mirroring, the mirror images of the start are filled too. */
export function fillFrom(grid: Int8Array, w: number, h: number, sx: number, sy: number, e: number, mirror: MirrorMode, out: number[]): void {
  const seeds: number[] = [];
  mirrorPoints(sx, sy, w, h, mirror, seeds);
  const stack: number[] = [];
  for (let s = 0; s < seeds.length; s += 2) {
    const x0 = seeds[s];
    const y0 = seeds[s + 1];
    if (x0 < 0 || y0 < 0 || x0 >= w || y0 >= h) continue;
    const target = grid[y0 * w + x0];
    if (target === e) continue;
    stack.length = 0;
    stack.push(y0 * w + x0);
    grid[y0 * w + x0] = e;
    out.push(y0 * w + x0, e);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0 && grid[i - 1] === target) (grid[i - 1] = e), out.push(i - 1, e), stack.push(i - 1);
      if (x < w - 1 && grid[i + 1] === target) (grid[i + 1] = e), out.push(i + 1, e), stack.push(i + 1);
      if (y > 0 && grid[i - w] === target) (grid[i - w] = e), out.push(i - w, e), stack.push(i - w);
      if (y < h - 1 && grid[i + w] === target) (grid[i + w] = e), out.push(i + w, e), stack.push(i + w);
    }
  }
}

// --- resize ------------------------------------------------------------------------------------

export const ANCHORS = ['nw', 'n', 'ne', 'w', 'c', 'e', 'sw', 's', 'se'] as const;
export type Anchor = (typeof ANCHORS)[number];

/** How far the old map's top-left corner moves when the canvas goes from `oldSize` to `newSize` held at `anchor` (per axis: 0 start, 1 middle, 2 end). */
const shiftOf = (side: 0 | 1 | 2, oldSize: number, newSize: number): number => (side === 0 ? 0 : side === 2 ? newSize - oldSize : Math.floor((newSize - oldSize) / 2));
const sidesOf = (a: Anchor): [0 | 1 | 2, 0 | 1 | 2] => [a.includes('w') ? 0 : a.includes('e') ? 2 : 1, a.includes('n') ? 0 : a.includes('s') ? 2 : 1];

/**
 * Resizes the canvas, holding the old map at `anchor` (northwest, north, ..., southeast). New ground is open; what falls off
 * the edge is cut. Everything placed on the map moves with the ground, and what ends up outside is dropped (a region is
 * clipped, a faction's start is pulled back inside).
 */
export function resizeLevel(doc: LevelDoc, newWidth: number, newHeight: number, anchor: Anchor): LevelDoc {
  const w = clampSize(newWidth);
  const h = clampSize(newHeight);
  const { width: ow, height: oh } = doc.terrain;
  if (w === ow && h === oh) return doc;
  const [sx, sy] = sidesOf(anchor);
  const dx = shiftOf(sx, ow, w);
  const dy = shiftOf(sy, oh, h);
  const old = gridOf(doc);
  const grid = new Int8Array(w * h);
  for (let y = 0; y < oh; y++) {
    const ny = y + dy;
    if (ny < 0 || ny >= h) continue;
    for (let x = 0; x < ow; x++) {
      const nx = x + dx;
      if (nx >= 0 && nx < w) grid[ny * w + nx] = old[y * ow + x];
    }
  }
  const inside = (x: number, y: number, size = 1) => x >= 0 && y >= 0 && x + size <= w && y + size <= h;
  const clampPoint = (p: { x: number; y: number }) => ({ x: Math.max(0, Math.min(w - 1, p.x + dx)), y: Math.max(0, Math.min(h - 1, p.y + dy)) });
  return {
    ...doc,
    terrain: { width: w, height: h, rows: rowsOf(grid, w, h) },
    features: doc.features.map((f) => ({ ...f, x: f.x + dx, y: f.y + dy })).filter((f) => inside(f.x, f.y, FEATURES[FEATURE_KIND_OF[f.kind]].size)),
    factions: doc.factions.map((f) => ({
      ...f,
      start: f.start.type === 'none' ? f.start : { type: f.start.type, ...clampPoint(f.start) },
      ...(f.bot && { bot: { ...f.bot, ...(f.bot.home && { home: clampPoint(f.bot.home) }) } }),
    })),
    objects: doc.objects.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy })).filter((o) => inside(o.x, o.y)),
    regions: doc.regions
      .map((r) => {
        const x0 = Math.max(0, r.x + dx);
        const y0 = Math.max(0, r.y + dy);
        const x1 = Math.min(w, r.x + dx + r.w);
        const y1 = Math.min(h, r.y + dy + r.h);
        return { ...r, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      })
      .filter((r) => r.w > 0 && r.h > 0),
    markers: doc.markers.map((m) => ({ ...m, x: m.x + dx, y: m.y + dy })).filter((m) => inside(m.x, m.y)),
    paths: doc.paths.map((p) => ({ ...p, points: p.points.map((q) => ({ x: q.x + dx, y: q.y + dy })).filter((q) => inside(q.x, q.y)) })).filter((p) => p.points.length > 0),
  };
}

// --- generate ----------------------------------------------------------------------------------

export const LAYOUTS: readonly { id: TerrainLayout; label: string }[] = [
  { id: 'standard', label: 'Standard' },
  { id: 'open', label: 'Open' },
  { id: 'scattered', label: 'Scattered' },
  { id: 'ridges', label: 'Ridges' },
  { id: 'dense', label: 'Dense' },
  { id: 'citadel', label: 'Citadel' },
];

/** Water, lava and chasms to add on top of a layout (the numbers the built-in maps use). */
export const LIQUID_PRESETS: readonly { id: string; label: string; spec?: LiquidSpec }[] = [
  { id: 'none', label: 'Dry' },
  { id: 'lakes', label: 'Lakes', spec: { lakes: 4, size: 3 } },
  { id: 'rivers', label: 'Rivers', spec: { rivers: 2, bridges: 2, lakes: 2, free: true } },
  { id: 'lava', label: 'Lava', spec: { lava: 4, lakes: 2, size: 3 } },
  { id: 'chasms', label: 'Chasms', spec: { chasms: 4, size: 3 } },
];

/**
 * Fills the document's terrain with what the game's map generator makes for a layout and seed (the same call the
 * server's maps use), keeping ground open round the player's start and joined to the middle. Resource fields and features the
 * generator would scatter are not added: place them by hand. The size and everything else in the document stay.
 */
export function generateRows(doc: LevelDoc, layout: TerrainLayout, seed: number, liquid = 'none'): string[] {
  const { width, height } = doc.terrain;
  const start = doc.factions.find((f) => f.kind === 'player')?.start;
  const clear = start && start.type !== 'none' ? [{ x: start.x, y: start.y, r: 8 }] : [];
  const density = Math.max(0.5, (width * height) / 4096);
  const spec = LIQUID_PRESETS.find((p) => p.id === liquid)?.spec;
  const terrain = generateTerrain(width, height, new Rng((seed | 0) ^ 0x51ed), clear, layout, density, true, spec);
  return terrain.encode().match(new RegExp(`.{${width}}`, 'g')) ?? [];
}

export const generateLevel = (doc: LevelDoc, layout: TerrainLayout, seed: number, liquid = 'none'): LevelDoc => withRows(doc, generateRows(doc, layout, seed, liquid));
