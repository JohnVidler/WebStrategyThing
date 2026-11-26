import {
  BOT_SKILLS,
  LEVEL_CAPS,
  LEVEL_NAME,
  type FactionKind,
  type FactionStart,
  type FeatureName,
  type LevelBot,
  type LevelDoc,
  type LevelFaction,
  type LevelFeature,
  type LevelMarker,
  type LevelObject,
  type LevelPath,
  type LevelPlaced,
  type LevelPoint,
  type LevelRegion,
} from '@wst/engine';
import { classKnown, featureSize, footOf } from './footprint';
import { renameInScript } from './renames';

/**
 * Edits of a level document's placed things, as pure functions: objects (fields, units, buildings), features, regions,
 * markers, path points and factions. Each takes a document and returns a new one that shares what did not change, or the very
 * same document when nothing changed (the session ignores that, so a refused edit is never an undo step). No DOM, and the
 * editor commits each result as one undo step. These functions keep a document well formed (inside the map, within the caps,
 * names valid and unique); whether a spot is good ground is the footprint check's job (`footprint.ts`), which the mouse
 * tools ask before they call in here and which the Problems list asks again.
 */

export type ItemKind = 'object' | 'feature' | 'region' | 'marker' | 'path';
/** A thing in the document: which list it is in and where. Indices stay valid until the next edit. */
export interface Item {
  readonly kind: ItemKind;
  readonly i: number;
}
export const sameItem = (a: Item, b: Item): boolean => a.kind === b.kind && a.i === b.i;
export const itemKey = (it: Item): string => `${it.kind}:${it.i}`;

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Faction kinds, in the order the panel offers them. */
export const KINDS_OFFERED: readonly FactionKind[] = ['player', 'bot', 'scripted', 'neutral'];

const clampInt = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(n) ? n : lo)));
const inMap = (doc: LevelDoc, x: number, y: number): boolean => x >= 0 && y >= 0 && x < doc.terrain.width && y < doc.terrain.height;
const boxInMap = (doc: LevelDoc, b: Box): boolean => b.x >= 0 && b.y >= 0 && b.w >= 1 && b.h >= 1 && b.x + b.w <= doc.terrain.width && b.y + b.h <= doc.terrain.height;

// --- names -------------------------------------------------------------------------------------

/**
 * A name scripts can use as a constant. The level reader accepts a letter first, then letters, digits and underscores (32 at most),
 * so that is what the editor allows: a name with a space or a hyphen would be dropped when the level is saved and read back.
 */
export const isValidName = (name: string): boolean => LEVEL_NAME.test(name);

/** Turns what was typed into a valid name where it can: spaces and hyphens become underscores, other characters go. */
export function sanitiseName(raw: string): string {
  let name = raw.trim().replace(/[\s-]+/g, '_').replace(/[^A-Za-z0-9_]/g, '');
  name = name.replace(/^[^A-Za-z]+/, '');
  return name.slice(0, LEVEL_CAPS.nameLength);
}

/** Every name in the document (objects, regions, markers, paths), lower case, with what holds it. */
export function namesInUse(doc: LevelDoc): Map<string, Item> {
  const out = new Map<string, Item>();
  doc.objects.forEach((o, i) => o.type === 'unit' && o.name && !out.has(o.name.toLowerCase()) && out.set(o.name.toLowerCase(), { kind: 'object', i }));
  doc.regions.forEach((r, i) => out.has(r.name.toLowerCase()) || out.set(r.name.toLowerCase(), { kind: 'region', i }));
  doc.markers.forEach((m, i) => out.has(m.name.toLowerCase()) || out.set(m.name.toLowerCase(), { kind: 'marker', i }));
  doc.paths.forEach((p, i) => out.has(p.name.toLowerCase()) || out.set(p.name.toLowerCase(), { kind: 'path', i }));
  return out;
}

/** Why `name` cannot be used (for `except`, if it is already that item's name, it is fine), or undefined when it can. */
export function nameError(doc: LevelDoc, name: string, except?: Item): string | undefined {
  if (!isValidName(name)) return `A name starts with a letter and then uses letters, digits and underscores (up to ${LEVEL_CAPS.nameLength}). Names become constants in scripts, so they cannot hold spaces.`;
  const holder = namesInUse(doc).get(name.toLowerCase());
  if (holder && !(except && sameItem(holder, except))) return `"${name}" is already the name of a ${holder.kind === 'object' ? 'unit or building' : holder.kind}. Names are unique across the whole level (capitals do not count).`;
  return undefined;
}

/** `base` followed by the first number that makes it unused: Region1, Region2, ... */
export function freshName(doc: LevelDoc, base: string): string {
  const used = namesInUse(doc);
  const stem = sanitiseName(base) || 'Item';
  for (let n = 1; ; n++) {
    const name = `${stem.slice(0, LEVEL_CAPS.nameLength - String(n).length)}${n}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

// --- reading items -----------------------------------------------------------------------------

/** The box of tiles an object covers: a building's whole box (the tiles it covers sit inside it), a unit or field one tile. */
export function objectBox(doc: LevelDoc, o: LevelObject): Box {
  if (o.type === 'field') return { x: o.x, y: o.y, w: 1, h: 1 };
  const foot = footOf(doc, o.owner, o.class);
  const size = foot?.structure ? foot.size : 1;
  return { x: o.x, y: o.y, w: size, h: size };
}

export function itemBox(doc: LevelDoc, it: Item): Box | undefined {
  switch (it.kind) {
    case 'object': {
      const o = doc.objects[it.i];
      return o && objectBox(doc, o);
    }
    case 'feature': {
      const f = doc.features[it.i];
      return f && { x: f.x, y: f.y, w: featureSize(f.kind), h: featureSize(f.kind) };
    }
    case 'region':
      return doc.regions[it.i];
    case 'marker': {
      const m = doc.markers[it.i];
      return m && { x: m.x, y: m.y, w: 1, h: 1 };
    }
    case 'path': {
      const p = doc.paths[it.i];
      if (!p) return undefined;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const q of p.points) (x0 = Math.min(x0, q.x)), (y0 = Math.min(y0, q.y)), (x1 = Math.max(x1, q.x)), (y1 = Math.max(y1, q.y));
      return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    }
  }
}

const covers = (b: Box, x: number, y: number): boolean => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;

/** The thing under a tile: units and buildings first (the last placed on top), then features, markers, path points, and regions (the smallest) last. */
export function itemAt(doc: LevelDoc, x: number, y: number, layers: { objects: boolean; markup: boolean } = { objects: true, markup: true }): Item | undefined {
  if (layers.objects) {
    for (let i = doc.objects.length - 1; i >= 0; i--) if (doc.objects[i].type === 'unit' && covers(objectBox(doc, doc.objects[i]), x, y)) return { kind: 'object', i };
    for (let i = doc.objects.length - 1; i >= 0; i--) if (doc.objects[i].type === 'field' && doc.objects[i].x === x && doc.objects[i].y === y) return { kind: 'object', i };
    for (let i = doc.features.length - 1; i >= 0; i--) if (covers(itemBox(doc, { kind: 'feature', i })!, x, y)) return { kind: 'feature', i };
  }
  if (layers.markup) {
    for (let i = doc.markers.length - 1; i >= 0; i--) if (doc.markers[i].x === x && doc.markers[i].y === y) return { kind: 'marker', i };
    for (let i = doc.paths.length - 1; i >= 0; i--) if (doc.paths[i].points.some((p) => p.x === x && p.y === y)) return { kind: 'path', i };
    let best = -1;
    for (let i = 0; i < doc.regions.length; i++) if (covers(doc.regions[i], x, y) && (best < 0 || doc.regions[i].w * doc.regions[i].h <= doc.regions[best].w * doc.regions[best].h)) best = i;
    if (best >= 0) return { kind: 'region', i: best };
  }
  return undefined;
}

/** Everything whose box touches the rectangle of tiles (x0, y0) to (x1, y1) inclusive (a box select). A region counts only when it lies wholly inside, so a box over a base does not grab the map-sized region under it. */
export function itemsInBox(doc: LevelDoc, x0: number, y0: number, x1: number, y1: number, layers: { objects: boolean; markup: boolean } = { objects: true, markup: true }): Item[] {
  const lx = Math.min(x0, x1);
  const hx = Math.max(x0, x1);
  const ly = Math.min(y0, y1);
  const hy = Math.max(y0, y1);
  const touches = (b: Box) => b.x <= hx && b.x + b.w - 1 >= lx && b.y <= hy && b.y + b.h - 1 >= ly;
  const out: Item[] = [];
  if (layers.objects) {
    doc.objects.forEach((o, i) => touches(objectBox(doc, o)) && out.push({ kind: 'object', i }));
    doc.features.forEach((_, i) => touches(itemBox(doc, { kind: 'feature', i })!) && out.push({ kind: 'feature', i }));
  }
  if (layers.markup) {
    doc.regions.forEach((r, i) => r.x >= lx && r.y >= ly && r.x + r.w - 1 <= hx && r.y + r.h - 1 <= hy && out.push({ kind: 'region', i }));
    doc.markers.forEach((m, i) => m.x >= lx && m.x <= hx && m.y >= ly && m.y <= hy && out.push({ kind: 'marker', i }));
    doc.paths.forEach((p, i) => p.points.some((q) => q.x >= lx && q.x <= hx && q.y >= ly && q.y <= hy) && out.push({ kind: 'path', i }));
  }
  return out;
}

/** The union box of some items, or undefined for none. */
export function boxOfItems(doc: LevelDoc, items: readonly Item[]): Box | undefined {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const it of items) {
    const b = itemBox(doc, it);
    if (!b) continue;
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return x0 === Infinity ? undefined : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// --- adding ------------------------------------------------------------------------------------

const withObjects = (doc: LevelDoc, objects: LevelObject[]): LevelDoc => ({ ...doc, objects });

/** A resource field on a tile. Refused (same document) off the map, or past the cap. */
export function addField(doc: LevelDoc, x: number, y: number, amount = 3000): LevelDoc {
  if (!inMap(doc, x, y) || doc.objects.length >= LEVEL_CAPS.objects) return doc;
  return withObjects(doc, [...doc.objects, { type: 'field', x, y, amount: clampInt(amount, 1, LEVEL_CAPS.amount) }]);
}

/**
 * A unit or building of a faction: refused for a faction or class that does not exist, a spot whose box leaves the map, or past the cap.
 * Full health and energy; the class decides whether it is a building (`x`, `y` is then its top-left tile).
 */
export function addPlaced(doc: LevelDoc, owner: number, className: string, x: number, y: number, extra: Partial<Pick<LevelPlaced, 'hp' | 'energy' | 'site' | 'cargo'>> = {}): LevelDoc {
  if (!doc.factions.some((f) => f.slot === owner) || !classKnown(doc, owner, className) || doc.objects.length >= LEVEL_CAPS.objects) return doc;
  const foot = footOf(doc, owner, className);
  if (!foot || !boxInMap(doc, { x, y, w: foot.size, h: foot.size })) return doc;
  const placed: LevelPlaced = { type: 'unit', owner, class: className, x, y, hp: extra.hp ?? 100, energy: extra.energy ?? 100 };
  if (extra.site && foot.structure) placed.site = true;
  if (extra.cargo !== undefined) placed.cargo = clampInt(extra.cargo, 0, LEVEL_CAPS.amount);
  return withObjects(doc, [...doc.objects, placed]);
}

export function addFeature(doc: LevelDoc, kind: FeatureName, x: number, y: number): LevelDoc {
  const size = featureSize(kind);
  if (!boxInMap(doc, { x, y, w: size, h: size }) || doc.features.length >= LEVEL_CAPS.features) return doc;
  return { ...doc, features: [...doc.features, { kind, x, y }] };
}

/** A region from two corner tiles (either way round), named `name` or the next free RegionN. */
export function addRegion(doc: LevelDoc, ax: number, ay: number, bx: number, by: number, name?: string): LevelDoc {
  const x = Math.max(0, Math.min(ax, bx));
  const y = Math.max(0, Math.min(ay, by));
  const w = Math.min(doc.terrain.width - 1, Math.max(ax, bx)) - x + 1;
  const h = Math.min(doc.terrain.height - 1, Math.max(ay, by)) - y + 1;
  if (w < 1 || h < 1 || doc.regions.length >= LEVEL_CAPS.regions) return doc;
  const given = name === undefined ? freshName(doc, 'Region') : name;
  if (name !== undefined && nameError(doc, given)) return doc;
  return { ...doc, regions: [...doc.regions, { name: given, x, y, w, h }] };
}

export function addMarker(doc: LevelDoc, x: number, y: number, name?: string): LevelDoc {
  if (!inMap(doc, x, y) || doc.markers.length >= LEVEL_CAPS.markers) return doc;
  const given = name === undefined ? freshName(doc, 'Marker') : name;
  if (name !== undefined && nameError(doc, given)) return doc;
  return { ...doc, markers: [...doc.markers, { name: given, x, y }] };
}

/** A path from its points (at least one, all on the map), named `name` or the next free PathN. */
export function addPath(doc: LevelDoc, points: readonly LevelPoint[], name?: string): LevelDoc {
  if (!points.length || points.length > LEVEL_CAPS.pathPoints || points.some((p) => !inMap(doc, p.x, p.y)) || doc.paths.length >= LEVEL_CAPS.paths) return doc;
  const given = name === undefined ? freshName(doc, 'Path') : name;
  if (name !== undefined && nameError(doc, given)) return doc;
  return { ...doc, paths: [...doc.paths, { name: given, points: points.map((p) => ({ x: p.x, y: p.y })) }] };
}

/** Adds a point at the end of a path (or inserts it at `at`). */
export function addPathPoint(doc: LevelDoc, path: number, x: number, y: number, at?: number): LevelDoc {
  const p = doc.paths[path];
  if (!p || !inMap(doc, x, y) || p.points.length >= LEVEL_CAPS.pathPoints) return doc;
  const points = p.points.slice();
  points.splice(at === undefined ? points.length : Math.max(0, Math.min(points.length, at)), 0, { x, y });
  return { ...doc, paths: doc.paths.map((q, i) => (i === path ? { ...q, points } : q)) };
}

/** Removes one point of a path; a path left with none is removed. */
export function removePathPoint(doc: LevelDoc, path: number, point: number): LevelDoc {
  const p = doc.paths[path];
  if (!p || point < 0 || point >= p.points.length) return doc;
  if (p.points.length === 1) return { ...doc, paths: doc.paths.filter((_, i) => i !== path) };
  return { ...doc, paths: doc.paths.map((q, i) => (i === path ? { ...q, points: q.points.filter((_, k) => k !== point) } : q)) };
}

// --- moving, deleting, duplicating -------------------------------------------------------------

/** Item indices grouped by list, as sets. */
function grouped(items: readonly Item[]): Record<ItemKind, Set<number>> {
  const g: Record<ItemKind, Set<number>> = { object: new Set(), feature: new Set(), region: new Set(), marker: new Set(), path: new Set() };
  for (const it of items) g[it.kind].add(it.i);
  return g;
}

/** Would the items still be wholly on the map after moving by (dx, dy)? */
export function canMoveBy(doc: LevelDoc, items: readonly Item[], dx: number, dy: number): boolean {
  for (const it of items) {
    const b = itemBox(doc, it);
    if (!b) return false;
    if (it.kind === 'path') {
      if (doc.paths[it.i].points.some((p) => !inMap(doc, p.x + dx, p.y + dy))) return false;
    } else if (!boxInMap(doc, { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h })) return false;
  }
  return true;
}

/** Moves the items by (dx, dy) tiles. All or nothing: if any would leave the map the document is returned unchanged. */
export function moveItems(doc: LevelDoc, items: readonly Item[], dx: number, dy: number): LevelDoc {
  if ((dx === 0 && dy === 0) || !items.length || !canMoveBy(doc, items, dx, dy)) return doc;
  const g = grouped(items);
  const shift = <T extends LevelPoint>(list: readonly T[], set: Set<number>): T[] => (set.size ? list.map((o, i) => (set.has(i) ? { ...o, x: o.x + dx, y: o.y + dy } : o)) : (list as T[]));
  return {
    ...doc,
    objects: shift(doc.objects, g.object),
    features: shift(doc.features, g.feature),
    regions: shift(doc.regions, g.region),
    markers: shift(doc.markers, g.marker),
    paths: g.path.size ? doc.paths.map((p, i) => (g.path.has(i) ? { ...p, points: p.points.map((q) => ({ x: q.x + dx, y: q.y + dy })) } : p)) : doc.paths,
  };
}

/** Removes the items. */
export function deleteItems(doc: LevelDoc, items: readonly Item[]): LevelDoc {
  if (!items.length) return doc;
  const g = grouped(items);
  const keep = <T>(list: readonly T[], set: Set<number>): T[] => (set.size ? list.filter((_, i) => !set.has(i)) : (list as T[]));
  const next = { ...doc, objects: keep(doc.objects, g.object), features: keep(doc.features, g.feature), regions: keep(doc.regions, g.region), markers: keep(doc.markers, g.marker), paths: keep(doc.paths, g.path) };
  return next.objects === doc.objects && next.features === doc.features && next.regions === doc.regions && next.markers === doc.markers && next.paths === doc.paths ? doc : next;
}

/** Things copied out of a document, ready to paste: relative to the top-left of what was copied. */
export interface Clip {
  readonly objects: readonly LevelObject[];
  readonly features: readonly LevelFeature[];
  readonly regions: readonly LevelRegion[];
  readonly markers: readonly LevelMarker[];
  readonly paths: readonly LevelPath[];
  /** Top-left tile of the copied things where they were. */
  readonly x: number;
  readonly y: number;
}

export function copyItems(doc: LevelDoc, items: readonly Item[]): Clip | undefined {
  const box = boxOfItems(doc, items);
  if (!box) return undefined;
  const g = grouped(items);
  const pick = <T>(list: readonly T[], set: Set<number>): T[] => list.filter((_, i) => set.has(i));
  return { objects: pick(doc.objects, g.object), features: pick(doc.features, g.feature), regions: pick(doc.regions, g.region), markers: pick(doc.markers, g.marker), paths: pick(doc.paths, g.path), x: box.x, y: box.y };
}

/** A copy of an object with its script name left behind (names are unique). */
const unnamed = (o: LevelObject): LevelObject => {
  if (o.type !== 'unit' || o.name === undefined) return o;
  const { name: _gone, ...rest } = o;
  return rest;
};

/**
 * Adds a clip so its top-left corner lands on (x, y). Pieces that would leave the map, or whose faction or class is gone, are left out
 * (and the paste is refused outright when none fits). Copies of named things get fresh names; named objects lose theirs. Returns the new
 * document and the pasted items (appended at the end of their lists).
 */
export function pasteClip(doc: LevelDoc, clip: Clip, x: number, y: number): { doc: LevelDoc; items: Item[] } {
  const dx = x - clip.x;
  const dy = y - clip.y;
  const items: Item[] = [];
  let next = doc;
  const objects = next.objects.slice();
  for (const o of clip.objects) {
    if (objects.length >= LEVEL_CAPS.objects) break;
    const moved = { ...unnamed(o), x: o.x + dx, y: o.y + dy } as LevelObject;
    if (moved.type === 'unit' && (!next.factions.some((f) => f.slot === moved.owner) || !classKnown(next, moved.owner, moved.class))) continue;
    if (!boxInMap(next, objectBox(next, moved))) continue;
    items.push({ kind: 'object', i: objects.length });
    objects.push(moved);
  }
  next = { ...next, objects };
  const features = next.features.slice();
  for (const f of clip.features) {
    const size = featureSize(f.kind);
    if (features.length >= LEVEL_CAPS.features || !boxInMap(next, { x: f.x + dx, y: f.y + dy, w: size, h: size })) continue;
    items.push({ kind: 'feature', i: features.length });
    features.push({ ...f, x: f.x + dx, y: f.y + dy });
  }
  next = { ...next, features };
  for (const r of clip.regions) {
    if (next.regions.length >= LEVEL_CAPS.regions || !boxInMap(next, { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h })) continue;
    items.push({ kind: 'region', i: next.regions.length });
    next = { ...next, regions: [...next.regions, { ...r, x: r.x + dx, y: r.y + dy, name: freshName(next, r.name.replace(/\d+$/, '') || 'Region') }] };
  }
  for (const m of clip.markers) {
    if (next.markers.length >= LEVEL_CAPS.markers || !inMap(next, m.x + dx, m.y + dy)) continue;
    items.push({ kind: 'marker', i: next.markers.length });
    next = { ...next, markers: [...next.markers, { ...m, x: m.x + dx, y: m.y + dy, name: freshName(next, m.name.replace(/\d+$/, '') || 'Marker') }] };
  }
  for (const p of clip.paths) {
    const points = p.points.map((q) => ({ x: q.x + dx, y: q.y + dy }));
    if (next.paths.length >= LEVEL_CAPS.paths || points.some((q) => !inMap(next, q.x, q.y))) continue;
    items.push({ kind: 'path', i: next.paths.length });
    next = { ...next, paths: [...next.paths, { name: freshName(next, p.name.replace(/\d+$/, '') || 'Path'), points }] };
  }
  return items.length ? { doc: next, items } : { doc, items: [] };
}

/** Copies the items and pastes the copies `dx, dy` away (Alt+drag). The result's items are the copies. */
export function duplicateItems(doc: LevelDoc, items: readonly Item[], dx: number, dy: number): { doc: LevelDoc; items: Item[] } {
  const clip = copyItems(doc, items);
  return clip ? pasteClip(doc, clip, clip.x + dx, clip.y + dy) : { doc, items: [] };
}

// --- properties --------------------------------------------------------------------------------

export interface ObjectPatch {
  owner?: number;
  class?: string;
  hp?: number;
  energy?: number;
  /** `null` takes the cargo setting away. */
  cargo?: number | null;
  site?: boolean;
  /** A field's amount. */
  amount?: number;
}

/**
 * Changes properties of objects (one or several: the shared fields of a multi-selection). Values are clamped to the format's ranges.
 * An owner or class the object may not have, a site flag on a unit and a cargo or amount on the wrong kind are skipped for that
 * object only. The document is returned unchanged when nothing actually changes.
 */
export function patchObjects(doc: LevelDoc, indices: readonly number[], patch: ObjectPatch): LevelDoc {
  const set = new Set(indices);
  let changed = false;
  const objects = doc.objects.map((o, i) => {
    if (!set.has(i)) return o;
    if (o.type === 'field') {
      if (patch.amount === undefined) return o;
      const amount = clampInt(patch.amount, 1, LEVEL_CAPS.amount);
      if (amount === o.amount) return o;
      changed = true;
      return { ...o, amount };
    }
    const next: LevelPlaced = { ...o };
    const owner = patch.owner ?? o.owner;
    const cls = patch.class ?? o.class;
    if ((patch.owner !== undefined || patch.class !== undefined) && (owner !== o.owner || cls !== o.class)) {
      const foot = footOf(doc, owner, cls);
      if (!doc.factions.some((f) => f.slot === owner) || !classKnown(doc, owner, cls) || !foot || !boxInMap(doc, { x: o.x, y: o.y, w: foot.size, h: foot.size })) return o;
      next.owner = owner;
      next.class = cls;
      if (next.site && !foot.structure) delete next.site;
    }
    if (patch.hp !== undefined) next.hp = clampInt(patch.hp, 1, 100);
    if (patch.energy !== undefined) next.energy = clampInt(patch.energy, 0, 100);
    if (patch.cargo === null) delete next.cargo;
    else if (patch.cargo !== undefined) next.cargo = clampInt(patch.cargo, 0, LEVEL_CAPS.amount);
    if (patch.site !== undefined && footOf(doc, next.owner, next.class)?.structure) {
      if (patch.site) next.site = true;
      else delete next.site;
    }
    if (JSON.stringify(next) === JSON.stringify(o)) return o;
    changed = true;
    return next;
  });
  return changed ? withObjects(doc, objects) : doc;
}

/** Moves one item to an exact tile (the inspector's X and Y fields). A region keeps its size. Refused when the item would leave the map. */
export function setItemTile(doc: LevelDoc, item: Item, x: number, y: number): LevelDoc {
  const b = itemBox(doc, item);
  return b ? moveItems(doc, [item], x - b.x, y - b.y) : doc;
}

/** Gives (or takes away, with an empty name) the script name of an item. Regions, markers and paths must have one. */
export function renameItem(doc: LevelDoc, item: Item, raw: string): { doc: LevelDoc; error?: string } {
  const name = raw.trim();
  if (item.kind === 'object') {
    const o = doc.objects[item.i];
    if (!o || o.type !== 'unit') return { doc, error: 'Only units and buildings have names.' };
    if (name === '') {
      if (o.name === undefined) return { doc };
      const { name: _gone, ...rest } = o;
      return { doc: withObjects(doc, doc.objects.map((q, i) => (i === item.i ? (rest as LevelPlaced) : q))) };
    }
    const error = nameError(doc, name, item);
    if (error) return { doc, error };
    if (o.name === name) return { doc };
    const named = withObjects(doc, doc.objects.map((q, i) => (i === item.i ? { ...o, name } : q)));
    return { doc: o.name === undefined ? named : renameInScript(named, 'object', o.name, name) };
  }
  if (item.kind === 'feature') return { doc, error: 'Features have no names.' };
  if (name === '') return { doc, error: `A ${item.kind} needs a name.` };
  const error = nameError(doc, name, item);
  if (error) return { doc, error };
  const rename = <T extends { name: string }>(list: readonly T[]): T[] => list.map((q, i) => (i === item.i ? { ...q, name } : q));
  if (item.kind === 'region' && doc.regions[item.i]?.name !== name) return { doc: renameInScript({ ...doc, regions: rename(doc.regions) }, 'region', doc.regions[item.i].name, name) };
  if (item.kind === 'marker' && doc.markers[item.i]?.name !== name) return { doc: renameInScript({ ...doc, markers: rename(doc.markers) }, 'marker', doc.markers[item.i].name, name) };
  if (item.kind === 'path' && doc.paths[item.i]?.name !== name) return { doc: renameInScript({ ...doc, paths: rename(doc.paths) }, 'path', doc.paths[item.i].name, name) };
  return { doc };
}

/** Sets a region's rectangle (dragging an edge, or the inspector). Clipped to the map, at least one tile each way. */
export function setRegionRect(doc: LevelDoc, index: number, x: number, y: number, w: number, h: number): LevelDoc {
  const r = doc.regions[index];
  if (!r) return doc;
  const nx = clampInt(x, 0, doc.terrain.width - 1);
  const ny = clampInt(y, 0, doc.terrain.height - 1);
  const nw = clampInt(w, 1, doc.terrain.width - nx);
  const nh = clampInt(h, 1, doc.terrain.height - ny);
  if (nx === r.x && ny === r.y && nw === r.w && nh === r.h) return doc;
  return { ...doc, regions: doc.regions.map((q, i) => (i === index ? { ...q, x: nx, y: ny, w: nw, h: nh } : q)) };
}

// --- factions ----------------------------------------------------------------------------------

const DEFAULT_COLOURS = [0x8a8f98, 0x4ea1ff, 0xff6b5b, 0x5bd68a, 0xf5c542, 0xc77dff, 0x4fd1c5, 0xff9f43];
export const defaultColour = (slot: number): number => DEFAULT_COLOURS[slot === 0 ? 0 : 1 + ((slot - 1) % (DEFAULT_COLOURS.length - 1))];
export const factionOf = (doc: LevelDoc, slot: number): LevelFaction | undefined => doc.factions.find((f) => f.slot === slot);
export const hexOfColour = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
export const colourOfHex = (hex: string): number | undefined => (/^#[0-9a-fA-F]{6}$/.test(hex) ? parseInt(hex.slice(1), 16) : undefined);

/** The lowest free faction slot (1 to the format's maximum), or undefined when all are taken. */
export function freeSlot(doc: LevelDoc): number | undefined {
  for (let s = 1; s <= LEVEL_CAPS.maxSlot; s++) if (!doc.factions.some((f) => f.slot === s)) return s;
  return undefined;
}

/** Adds a faction of `kind` (default scripted) in the lowest free slot, with that slot's default colour, nothing placed and no start. */
export function addFaction(doc: LevelDoc, kind: FactionKind = 'scripted'): LevelDoc {
  const slot = freeSlot(doc);
  if (slot === undefined || (kind === 'player' && doc.factions.some((f) => f.kind === 'player'))) return doc;
  const faction: LevelFaction = { slot, name: freshFactionName(doc, kind, slot), colour: defaultColour(slot), kind, team: 0, matter: 0, start: { type: 'none' } };
  if (kind === 'bot') faction.bot = { skill: 2, pace: 1 };
  return { ...doc, factions: [...doc.factions, faction].sort((a, b) => a.slot - b.slot) };
}

function freshFactionName(doc: LevelDoc, kind: FactionKind, slot: number): string {
  const base = kind === 'bot' ? 'Rival' : kind === 'player' ? 'You' : kind === 'neutral' ? 'Neutral' : 'Faction';
  const taken = (name: string) => doc.factions.some((f) => f.name.toLowerCase() === name.toLowerCase());
  for (let n = slot; ; n++) {
    const name = kind === 'player' && n === slot && !taken(base) ? base : `${base} ${n}`;
    if (!taken(name)) return name;
  }
}

export interface FactionPatch {
  name?: string;
  kind?: FactionKind;
  colour?: number;
  team?: number;
  matter?: number;
  start?: FactionStart;
  bot?: Omit<Partial<LevelBot>, 'home'> & { home?: LevelPoint | null };
}

/**
 * Edits a faction. Refused with a message when the change would break a rule: slot 0 stays neutral (any other slot may be made neutral: it then has no start), a level
 * has exactly one player, starts and home tiles are on the map, the name is not empty. Numbers are clamped to the format's ranges.
 */
export function editFaction(doc: LevelDoc, slot: number, patch: FactionPatch): { doc: LevelDoc; error?: string } {
  const f = factionOf(doc, slot);
  if (!f) return { doc, error: 'There is no such faction.' };
  const next: LevelFaction = { ...f };
  if (patch.name !== undefined) {
    const name = patch.name.trim().slice(0, LEVEL_CAPS.titleLength);
    if (!name) return { doc, error: 'A faction needs a name.' };
    if (doc.factions.some((o) => o.slot !== slot && o.name.toLowerCase() === name.toLowerCase())) return { doc, error: `Another faction is already called "${name}".` };
    next.name = name;
  }
  if (patch.kind !== undefined && patch.kind !== f.kind) {
    if (slot === 0) return { doc, error: 'The neutral faction stays neutral.' };
    if (patch.kind === 'player' && doc.factions.some((o) => o.kind === 'player')) return { doc, error: 'A level has exactly one player. Change the current player to another kind first.' };
    if (f.kind === 'player') return { doc, error: 'A level has exactly one player. Make another faction the player first.' };
    next.kind = patch.kind;
    if (next.kind === 'neutral') next.start = { type: 'none' }; // a neutral faction has no start
  }
  if (patch.colour !== undefined) next.colour = clampInt(patch.colour, 0, 0xffffff);
  if (patch.team !== undefined) next.team = clampInt(patch.team, 0, LEVEL_CAPS.maxSlot);
  if (patch.matter !== undefined) next.matter = clampInt(patch.matter, 0, LEVEL_CAPS.matter);
  if (patch.start !== undefined) {
    if (patch.start.type !== 'none' && (!inMap(doc, patch.start.x, patch.start.y) || next.kind === 'neutral')) return { doc, error: 'A start needs a tile on the map, and a neutral faction has none.' };
    next.start = patch.start.type === 'none' ? { type: 'none' } : { type: patch.start.type, x: patch.start.x, y: patch.start.y };
  }
  if (next.kind === 'bot') {
    const bot: LevelBot = { skill: next.bot?.skill ?? 2, pace: next.bot?.pace ?? 1, ...(next.bot?.home && { home: next.bot.home }) };
    if (patch.bot?.skill !== undefined) bot.skill = clampInt(patch.bot.skill, 0, BOT_SKILLS.length - 1);
    if (patch.bot?.pace !== undefined) bot.pace = Math.min(8, Math.max(0.25, Number.isFinite(patch.bot.pace) ? patch.bot.pace : 1));
    if (patch.bot?.home === null) delete bot.home;
    else if (patch.bot?.home) {
      if (!inMap(doc, patch.bot.home.x, patch.bot.home.y)) return { doc, error: 'The home tile must be on the map.' };
      bot.home = { x: patch.bot.home.x, y: patch.bot.home.y };
    }
    next.bot = bot;
  } else delete next.bot;
  if (JSON.stringify(next) === JSON.stringify(f)) return { doc };
  const edited = { ...doc, factions: doc.factions.map((o) => (o.slot === slot ? next : o)) };
  return { doc: next.name === f.name ? edited : renameInScript(edited, 'faction', f.name, next.name) };
}

/** What removing a faction takes with it. */
export interface Orphans {
  /** Placed units, buildings (the faction's own; fields are nobody's). */
  readonly objects: number;
  /** Level classes only this faction has. */
  readonly classes: number;
}

export function orphansOfFaction(doc: LevelDoc, slot: number): Orphans {
  return { objects: doc.objects.filter((o) => o.type === 'unit' && o.owner === slot).length, classes: doc.classes.filter((c) => c.owners.length > 0 && c.owners.every((s) => s === slot)).length };
}

/**
 * Removes a faction. With `cascade` false it is refused (with a message that says what would be orphaned) when it still owns placed things
 * or classes; with `cascade` true those go with it, all in the one new document, so one undo brings everything back. The neutral faction and
 * the player cannot be removed.
 */
export function removeFaction(doc: LevelDoc, slot: number, cascade: boolean): { doc: LevelDoc; error?: string } {
  const f = factionOf(doc, slot);
  if (!f) return { doc, error: 'There is no such faction.' };
  if (slot === 0) return { doc, error: 'The neutral faction cannot be removed.' };
  if (f.kind === 'player') return { doc, error: 'A level needs its player. Make another faction the player before removing this one.' };
  const orphans = orphansOfFaction(doc, slot);
  if (!cascade && (orphans.objects || orphans.classes)) {
    const parts = [orphans.objects ? `${orphans.objects} placed unit${orphans.objects === 1 ? '' : 's'} and buildings` : '', orphans.classes ? `${orphans.classes} class${orphans.classes === 1 ? '' : 'es'} of its own` : ''].filter(Boolean);
    return { doc, error: `${f.name} still owns ${parts.join(' and ')}. Remove those too, or move them to another faction first.` };
  }
  return {
    doc: {
      ...doc,
      factions: doc.factions.filter((o) => o.slot !== slot),
      objects: doc.objects.filter((o) => o.type !== 'unit' || o.owner !== slot),
      classes: doc.classes
        .filter((c) => !(c.owners.length > 0 && c.owners.every((s) => s === slot)))
        .map((c) => (c.owners.includes(slot) ? { ...c, owners: c.owners.filter((s) => s !== slot) } : c)),
    },
  };
}
