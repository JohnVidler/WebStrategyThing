/**
 * The pure sums of the scene renderer (`scene.ts`): projection, placing pieces on pieces, packing instances and fitting the
 * sun's shadow map. World space is in tiles (x right, y down, z up); model space is 100 units to a tile (x forward, y right).
 */

export const UNITS_PER_TILE = 100;

/** Towards the sun: up and to the left on the screen, as `mothership/ship.ts` has it. Normalised. */
export const SUN: readonly [number, number, number] = (() => {
  const l = Math.hypot(-0.46, -0.6, 0.655);
  return [-0.46 / l, -0.6 / l, 0.655 / l];
})();

export interface Camera {
  /** The ground point in the middle of the picture, tiles. */
  readonly x: number;
  readonly y: number;
  /** CSS px per tile. */
  readonly ppt: number;
  /** How far up the screen height moves a point: 0 looks straight down. */
  readonly tilt: number;
}

export interface Instance {
  /** What `GfxScene.add` returned. */
  model: number;
  x: number;
  y: number;
  z: number;
  /** 0 points right, positive turns clockwise. */
  heading: number;
  scale?: number;
  /** Owner colour, 0xrrggbb, for faces painted with `team()`. */
  team: number;
  brightness?: number;
  /** How strongly its glows burn: 0 (off) to 1. */
  lights?: number;
  /** 0 (whole, the default) to 1 (burnt out): scorching, lost paint, bare metal and hot cracks laid over the model by the shader. */
  damage?: number;
  /** Which wear pattern `damage` shows, so that two units of one design differ: the unit's id will do. The model's id when left out. */
  seed?: number;
  /** 0 to 1: how much of it is built. Nothing above that share of its height is drawn; 1 or left out draws all of it. */
  built?: number;
  /** For `built`: the height the share is of, tiles above the ground. Left out, the model's own height. */
  top?: number;
}

/** Where a world point (tiles) lands, in CSS px from the top left of a `width` x `height` picture. */
export function project(c: Camera, width: number, height: number, x: number, y: number, z: number): [number, number] {
  return [(x - c.x) * c.ppt + width / 2, (y - z * c.tilt - c.y) * c.ppt + height / 2];
}

/** Puts `child` on `parent` at `pivot` (the parent's model units), turned `turn` from the parent's heading. */
export function placeChild(parent: Instance, pivot: readonly [number, number, number], child: Instance, turn = 0): Instance {
  const s = (parent.scale ?? 1) / UNITS_PER_TILE;
  const c = Math.cos(parent.heading), n = Math.sin(parent.heading);
  child.x = parent.x + (pivot[0] * c - pivot[1] * n) * s;
  child.y = parent.y + (pivot[0] * n + pivot[1] * c) * s;
  child.z = parent.z + pivot[2] * s;
  child.heading = parent.heading + turn;
  child.scale = parent.scale;
  child.team = parent.team;
  child.brightness = parent.brightness;
  child.lights = parent.lights;
  child.damage = parent.damage;
  child.seed = parent.seed;
  return child;
}

/**
 * Floats per instance, four texels of the instance texture: position (3), cos, sin, scale, team (0xrrggbb), brightness,
 * lights, the model's pattern scale, the model's height (model units), damage, seed, built, top, unused.
 */
export const INSTANCE_FLOATS = 16;

/** What of a model goes along with each of its instances. */
export interface ModelNumbers {
  readonly pattern: number;
  readonly top: number;
}

/**
 * Writes the first `count` instances into `out`, grouped by model. `counts` and `starts` (one per model) receive how many
 * each model has and where its run begins. `models` gives their numbers; left out, pattern 1 and height 0.
 */
export function packInstances(instances: readonly Instance[], count: number, out: Float32Array, counts: Int32Array, starts: Int32Array, models?: readonly (ModelNumbers | undefined)[]): void {
  counts.fill(0);
  for (let i = 0; i < count; i++) counts[instances[i].model]++;
  for (let m = 0, at = 0; m < counts.length; m++) {
    starts[m] = at;
    at += counts[m];
    counts[m] = 0;
  }
  for (let i = 0; i < count; i++) {
    const it = instances[i];
    const o = (starts[it.model] + counts[it.model]++) * INSTANCE_FLOATS;
    const model = models?.[it.model];
    out[o] = it.x;
    out[o + 1] = it.y;
    out[o + 2] = it.z;
    out[o + 3] = Math.cos(it.heading);
    out[o + 4] = Math.sin(it.heading);
    out[o + 5] = it.scale ?? 1;
    out[o + 6] = it.team & 0xffffff;
    out[o + 7] = it.brightness ?? 1;
    out[o + 8] = it.lights ?? 1;
    out[o + 9] = model?.pattern ?? 1;
    out[o + 10] = model?.top ?? 0;
    out[o + 11] = it.damage ?? 0;
    out[o + 12] = it.seed ?? it.model;
    out[o + 13] = it.built ?? 1;
    out[o + 14] = it.top ?? 0;
  }
}

/** Floats kept of each caster to tell whether its shadow has moved. */
export const CASTER_FLOATS = 8;

/** Writes what a caster's shadow depends on into `kept` at caster `i`; true if that differs from what was there. */
export function casterMoved(it: Instance, i: number, kept: Float32Array): boolean {
  const o = i * CASTER_FLOATS;
  const x = Math.fround(it.x), y = Math.fround(it.y), z = Math.fround(it.z), h = Math.fround(it.heading), k = Math.fround(it.scale ?? 1);
  const built = Math.fround(it.built ?? 1), top = Math.fround(it.top ?? 0);
  if (kept[o] === it.model && kept[o + 1] === x && kept[o + 2] === y && kept[o + 3] === z && kept[o + 4] === h && kept[o + 5] === k && kept[o + 6] === built && kept[o + 7] === top) return false;
  kept[o] = it.model;
  kept[o + 1] = x;
  kept[o + 2] = y;
  kept[o + 3] = z;
  kept[o + 4] = h;
  kept[o + 5] = k;
  kept[o + 6] = built;
  kept[o + 7] = top;
  return true;
}

/** Shadow maps grow in these steps, px, between the two bounds: a finer fit than the next power of two. */
const SHADOW_STEP = 256;
const SHADOW_LEAST = 1024;
const SHADOW_MOST = 2048;

/** The side of the shadow map for an area of `want` px. */
export function shadowPixelsFor(want: number): number {
  return Math.min(SHADOW_MOST, Math.max(SHADOW_LEAST, Math.ceil(want / SHADOW_STEP) * SHADOW_STEP));
}

/** How far a shadow falls across the ground, tiles for each tile of height. */
const SHADOW_X = -SUN[0] / SUN[2], SHADOW_Y = -SUN[1] / SUN[2];

/** What a model takes up round its own origin, tiles. */
export interface Bounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  /** The furthest it reaches from the upright through its origin, whichever way it is turned. */
  reach: number;
}

export function emptyBounds(): Bounds {
  return { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0, reach: 0 };
}

/** Widens `b` to hold a ball of radius `r` at (x, y, z), all in tiles. */
export function growBounds(b: Bounds, x: number, y: number, z: number, r = 0): void {
  b.x0 = Math.min(b.x0, x - r);
  b.x1 = Math.max(b.x1, x + r);
  b.y0 = Math.min(b.y0, y - r);
  b.y1 = Math.max(b.y1, y + r);
  b.z0 = Math.min(b.z0, z - r);
  b.z1 = Math.max(b.z1, z + r);
  b.reach = Math.max(b.reach, Math.hypot(x, y) + r);
}

/** True if the instance, or the shadow it throws on the ground, can show in a picture reaching `halfWidth`, `halfHeight` tiles from the camera. */
export function inView(b: Bounds, it: Instance, c: Camera, halfWidth: number, halfHeight: number): boolean {
  const k = it.scale ?? 1, turned = it.heading !== 0, r = b.reach * k;
  const top = Math.max(0, it.z + b.z1 * k), bottom = it.z + b.z0 * k;
  return (
    it.x + (turned ? r : b.x1 * k) + top * SHADOW_X >= c.x - halfWidth &&
    it.x + (turned ? -r : b.x0 * k) <= c.x + halfWidth &&
    it.y + (turned ? r : b.y1 * k) + Math.max(top * SHADOW_Y, -bottom * c.tilt) >= c.y - halfHeight &&
    it.y + (turned ? -r : b.y0 * k) - top * c.tilt <= c.y + halfHeight
  );
}

/** The world box the shadow map has to cover, tiles. */
export interface ShadowArea {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The highest thing in the scene. */
  top: number;
}

/** The ground that can be seen, stretched down the screen by what stands tall enough to lean into view. */
export function shadowArea(c: Camera, width: number, height: number, top: number, out: ShadowArea): ShadowArea {
  const hw = width / 2 / c.ppt, hh = height / 2 / c.ppt;
  out.x0 = c.x - hw - 0.5;
  out.x1 = c.x + hw + 0.5;
  out.y0 = c.y - hh - 0.5;
  out.y1 = c.y + hh + top * c.tilt + 0.5;
  out.top = top;
  return out;
}

// The sun camera's axes: across (level), up, and towards the sun.
const LEVEL = Math.hypot(SUN[0], SUN[1]);
const U = [-SUN[1] / LEVEL, SUN[0] / LEVEL, 0] as const;
const V = [SUN[1] * U[2] - SUN[2] * U[1], SUN[2] * U[0] - SUN[0] * U[2], SUN[0] * U[1] - SUN[1] * U[0]] as const;

/**
 * Fills `matrix` (column major, world to shadow clip space) to fit the area, snapped to whole texels so edges do not crawl
 * as the camera pans. Returns the size of a texel and the depth range, both in tiles.
 */
export function fitShadow(area: ShadowArea, pixels: number, matrix: Float32Array, out: { texel: number; depth: number }): { texel: number; depth: number } {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, d0 = Infinity, d1 = -Infinity;
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? area.x1 : area.x0, y = i & 2 ? area.y1 : area.y0, z = i & 4 ? area.top : -0.5;
    const u = x * U[0] + y * U[1] + z * U[2], v = x * V[0] + y * V[1] + z * V[2], d = x * SUN[0] + y * SUN[1] + z * SUN[2];
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
    d0 = Math.min(d0, d);
    d1 = Math.max(d1, d);
  }
  // Casters outside the box on the sun's side.
  d1 += (area.top + 0.5) / SUN[2];
  // One square map: the larger side decides, padded so that snapping cannot lose an edge.
  const side = Math.ceil(Math.max(u1 - u0, v1 - v0)) + 1;
  const texel = side / pixels;
  const um = Math.round((u0 + u1) / 2 / texel) * texel, vm = Math.round((v0 + v1) / 2 / texel) * texel;
  const h = side / 2, dh = (d1 - d0) / 2, dm = (d0 + d1) / 2;
  for (let i = 0; i < 3; i++) {
    matrix[i * 4] = U[i] / h;
    matrix[i * 4 + 1] = V[i] / h;
    matrix[i * 4 + 2] = -SUN[i] / dh;
    matrix[i * 4 + 3] = 0;
  }
  matrix[12] = -um / h;
  matrix[13] = -vm / h;
  matrix[14] = dm / dh;
  matrix[15] = 1;
  out.texel = texel;
  out.depth = d1 - d0;
  return out;
}
