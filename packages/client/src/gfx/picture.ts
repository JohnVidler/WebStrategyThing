/**
 * Pictures of designs outside the match: the designer, the build list, the palette, the placement ghosts and the menu. One
 * off-screen scene is shared by all of them (browsers allow few graphics contexts); a picture is the model as the game views
 * it, cropped to itself and its shadow, on a transparent background. Small ones are the flat icon of `lod/icon.ts` instead.
 * Everything here returns undefined without WebGL2, and the caller draws the old art.
 */
import { IdleQueue, whenIdle } from './idle';
import { iconSvg } from './lod/icon';
import { SIMPLE_FROM } from './lod/pick';
import { GfxScene, SUN, UNITS_PER_TILE, type GlowSpot, type Instance, type Mesh } from './scene';
import { addUnit } from './units/place';

/** The view of the match. */
export const TILT = 0.35;
/** Picture px to a CSS px, for dense screens. */
export const DENSITY = 2;
/** A picture meant to be smaller than this (CSS px) is the flat icon. */
export const ICON_BELOW = 28;
/** The longest side of a picture, picture px: the shared canvas never grows past it. */
export const MAX_SIDE = 2048;
/** Clear px round a picture, so no edge is cut. */
const PAD = 2;
/** How dark the shadow on the (absent) ground is. */
const SHADE = 'rgba(0, 0, 0, 0.36)';
/** How far a shadow falls across the ground for each unit of height, as the scene's sun has it. */
const SHADOW_X = -SUN[0] / SUN[2], SHADOW_Y = -SUN[1] / SUN[2];
const STRIDE_FALLBACK = 36;

/** What is asked for, in CSS px: a length for the longest side to fit, or px to a map tile. */
export type PictureSize = { readonly fit: number } | { readonly ppt: number };

export function useIcon(size: PictureSize): boolean {
  return 'fit' in size ? size.fit < ICON_BELOW : size.ppt < SIMPLE_FROM;
}

/** One mesh of a picture, placed as its instance is. */
export interface Part {
  readonly mesh: Mesh;
  readonly at: Pick<Instance, 'x' | 'y' | 'z' | 'heading'>;
  readonly glows?: readonly GlowSpot[];
  /** A see-through rotor disc: it casts no shadow. */
  readonly blur?: boolean;
}

/** A box on the screen, in tiles from the model's origin on the ground. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Calls `each` with the three corners of every triangle of `part`, in world tiles. */
function triangles(part: Part, each: (p: Float64Array) => void): void {
  const { mesh, at } = part;
  const view = new DataView(mesh.vertices.buffer, mesh.vertices.byteOffset, mesh.vertices.byteLength);
  const stride = mesh.count ? mesh.vertices.byteLength / mesh.count : STRIDE_FALLBACK;
  const c = Math.cos(at.heading), s = Math.sin(at.heading), p = new Float64Array(9);
  for (let i = 0; i + 2 < mesh.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const o = (i + k) * stride;
      const x = view.getFloat32(o, true) / UNITS_PER_TILE, y = view.getFloat32(o + 4, true) / UNITS_PER_TILE;
      p[k * 3] = at.x + x * c - y * s;
      p[k * 3 + 1] = at.y + x * s + y * c;
      p[k * 3 + 2] = at.z + view.getFloat32(o + 8, true) / UNITS_PER_TILE;
    }
    each(p);
  }
}

/** The screen box of the parts, their glows and their shadows. */
export function pictureBox(parts: readonly Part[], tilt = TILT): Box {
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (x: number, y: number, r = 0): void => {
    box.x0 = Math.min(box.x0, x - r);
    box.y0 = Math.min(box.y0, y - r);
    box.x1 = Math.max(box.x1, x + r);
    box.y1 = Math.max(box.y1, y + r);
  };
  for (const part of parts) {
    triangles(part, (p) => {
      for (let o = 0; o < 9; o += 3) {
        grow(p[o], p[o + 1] - p[o + 2] * tilt);
        const up = Math.max(0, p[o + 2]);
        if (!part.blur) grow(p[o] + up * SHADOW_X, p[o + 1] + up * SHADOW_Y);
      }
    });
    const { at } = part;
    const c = Math.cos(at.heading), s = Math.sin(at.heading);
    for (const g of part.glows ?? []) {
      const x = at.x + (g.at[0] * c - g.at[1] * s) / UNITS_PER_TILE, y = at.y + (g.at[0] * s + g.at[1] * c) / UNITS_PER_TILE;
      // The halo fades out well before its radius.
      grow(x, y - (at.z + g.at[2] / UNITS_PER_TILE) * tilt, (g.radius * 0.6) / UNITS_PER_TILE);
    }
  }
  return box.x0 <= box.x1 ? box : { x0: 0, y0: 0, x1: 0, y1: 0 };
}

export interface Frame {
  /** Picture px. */
  readonly width: number;
  readonly height: number;
  /** Picture px to a tile. */
  readonly ppt: number;
  /** The ground point in the middle, tiles. */
  readonly x: number;
  readonly y: number;
  /** Where the model's origin on the ground is, picture px from the top left. */
  readonly anchorX: number;
  readonly anchorY: number;
}

/** The picture round `box` at `ppt` picture px to a tile, smaller if it would pass `MAX_SIDE`. */
export function frameOf(box: Box, ppt: number): Frame {
  const longest = Math.max(box.x1 - box.x0, box.y1 - box.y0, 1e-3);
  const k = Math.min(ppt, (MAX_SIDE - PAD * 2) / longest);
  const width = Math.max(1, Math.ceil((box.x1 - box.x0) * k) + PAD * 2), height = Math.max(1, Math.ceil((box.y1 - box.y0) * k) + PAD * 2);
  const x = (box.x0 + box.x1) / 2, y = (box.y0 + box.y1) / 2;
  return { width, height, ppt: k, x, y, anchorX: width / 2 - x * k, anchorY: height / 2 - y * k };
}

/** The most recently used entries, up to a number of them and a total weight. */
export class Lru<V> {
  private readonly map = new Map<string, V>();
  private total = 0;

  constructor(private readonly most: number, private readonly weight: number = Infinity, private readonly weigh: (v: V) => number = () => 1) {}

  get size(): number {
    return this.map.size;
  }

  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }

  set(key: string, value: V): void {
    const old = this.map.get(key);
    if (old !== undefined) {
      this.total -= this.weigh(old);
      this.map.delete(key);
    }
    this.map.set(key, value);
    this.total += this.weigh(value);
    for (const [k, v] of this.map) {
      if (this.map.size <= 1 || (this.map.size <= this.most && this.total <= this.weight)) break;
      this.map.delete(k);
      this.total -= this.weigh(v);
    }
  }
}

let shared: GfxScene | undefined;
/** Set where WebGL2 is missing, so it is not asked for again. */
let unsupported = false;

function scene(): GfxScene | undefined {
  if (shared && !shared.lost) return shared;
  shared = undefined;
  if (unsupported || typeof document === 'undefined') return undefined;
  const made: GfxScene | undefined = GfxScene.create(undefined, {
    maxDensity: 1,
    onLost: () => {
      made?.dispose();
      if (shared === made) shared = undefined;
    },
  });
  unsupported = !made;
  shared = made;
  return made;
}

export interface Picture extends Frame {
  readonly canvas: HTMLCanvasElement;
  /** Picture px to a CSS px. */
  readonly density: number;
}

/**
 * Draws the design's model. `pptFor` gets the box's size in tiles and returns CSS px to a tile; the picture has `density` px
 * to each. Vehicles face up the screen, buildings stand as they do on the map with their guns up, as the old art had them.
 */
export function drawPicture(parts: readonly string[], colour: number, pptFor: PptFor, density = DENSITY): Picture | undefined {
  const s = parts.length ? scene() : undefined;
  if (!s) return undefined;
  const ids = new Set<number>();
  try {
    const placed = addUnit(s, parts);
    const { model } = placed;
    const heading = model.structure ? 0 : -Math.PI / 2;
    const state = (stopped: boolean): Instance[] => placed.at(0, 0, heading, colour, model.structure ? -Math.PI / 2 : 0, undefined, undefined, { stopped });
    const instances = state(false);
    // The other state names the models this one leaves out, so that all of them are given back.
    for (const i of [...instances, ...state(true)]) ids.add(i.model);
    const fast = model.pieces.some((p) => p.kind === 'blur');
    const pieces = model.pieces.filter((p) => !fast || p.kind !== 'rotor');
    const meshes: Part[] = [
      { mesh: model.hull, glows: model.glows, at: instances[0] },
      ...pieces.map((p, i) => ({ mesh: p.mesh, glows: p.glows, blur: p.kind === 'blur', at: instances[i + 1] })),
    ];
    const box = pictureBox(meshes);
    const frame = frameOf(box, pptFor(box.x1 - box.x0, box.y1 - box.y0) * density);
    const canvas = document.createElement('canvas');
    canvas.width = frame.width;
    canvas.height = frame.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    drawShadow(ctx, meshes, frame);
    // Drawn and copied in one task: the scene's canvas is not kept after it.
    s.draw(frame.width, frame.height, { x: frame.x, y: frame.y, ppt: frame.ppt, tilt: TILT }, instances);
    if (s.lost || s.canvas.getContext('webgl2')?.isContextLost()) return undefined;
    ctx.drawImage(s.canvas, 0, 0);
    return { ...frame, canvas, density };
  } catch (err) {
    console.warn('No picture:', err);
    return undefined;
  } finally {
    for (const id of ids) s.remove(id);
  }
}

/** The shadow the model throws on the ground it stands on: the scene has no ground here to catch it. */
function drawShadow(ctx: CanvasRenderingContext2D, meshes: readonly Part[], f: Frame): void {
  const path = new Path2D();
  const q = new Float64Array(6);
  for (const part of meshes) {
    if (part.blur) continue;
    triangles(part, (p) => {
      for (let k = 0; k < 3; k++) {
        const up = Math.max(0, p[k * 3 + 2]);
        q[k * 2] = (p[k * 3] + up * SHADOW_X - f.x) * f.ppt + f.width / 2;
        q[k * 2 + 1] = (p[k * 3 + 1] + up * SHADOW_Y - f.y) * f.ppt + f.height / 2;
      }
      // All wound one way, so that overlapping ones add up to one flat shape and never cancel.
      const turn = (q[2] - q[0]) * (q[5] - q[1]) - (q[3] - q[1]) * (q[4] - q[0]);
      const [a, b] = turn < 0 ? [4, 2] : [2, 4];
      path.moveTo(q[0], q[1]);
      path.lineTo(q[a], q[a + 1]);
      path.lineTo(q[b], q[b + 1]);
      path.closePath();
    });
  }
  ctx.fillStyle = SHADE;
  ctx.fill(path);
}

/** The flat icon of a design as a data URL, its natural size `size` CSS px at `DENSITY`. */
export function iconUrl(parts: readonly string[], colour: number, size: number): string {
  const px = Math.max(1, Math.round(size * DENSITY));
  const svg = iconSvg(parts, colour).replace('width="100%" height="100%"', `width="${px}" height="${px}"`);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const urls = new Lru<string>(200, 16_000_000, (v) => v.length);

/** How a caller says a size in its own terms: CSS px to a tile for a box of `width` x `height` tiles. */
type PptFor = (width: number, height: number) => number;

const idFor = (parts: readonly string[], colour: number, size: PictureSize | PptFor, key?: string): string | undefined => {
  const sizeKey = typeof size === 'function' ? key : 'fit' in size ? `f${size.fit}` : `p${size.ppt}`;
  return sizeKey === undefined ? undefined : `${parts.join(',')}|${colour}|${sizeKey}`;
};

const pptOf = (size: PictureSize | PptFor): PptFor => (typeof size === 'function' ? size : 'ppt' in size ? () => size.ppt : (w, h) => size.fit / Math.max(w, h, 1e-3));

/** A canvas as a PNG data URL, encoded off the main thread. */
function encode(canvas: HTMLCanvasElement): Promise<string | undefined> {
  return new Promise((done) => {
    canvas.toBlob((blob) => {
      if (!blob) return done(undefined);
      const reader = new FileReader();
      reader.onload = () => done(reader.result as string);
      reader.onerror = () => done(undefined);
      reader.readAsDataURL(blob);
    }, 'image/png');
  });
}

const queue = new IdleQueue();
// Making the scene compiles its shaders, tens of ms in Firefox: done while the page loads, not at the first picture.
if (typeof document !== 'undefined') whenIdle(() => void scene());
/** Pictures being drawn, so that one asked for twice is drawn once. */
const coming = new Map<string, Promise<string | undefined>>();

/**
 * A design's picture as a data URL, drawn when there is a quiet moment: the icon if it is to be small, else the model, cached.
 * `key` names the size where `size` is a function. Undefined without WebGL2.
 */
export function pictureUrl(parts: readonly string[], colour: number, size: PictureSize | PptFor, key?: string): Promise<string | undefined> {
  if (!parts.length || typeof document === 'undefined') return Promise.resolve(undefined);
  const id = idFor(parts, colour, size, key);
  const known = id === undefined ? undefined : (urls.get(id) ?? coming.get(id));
  if (known !== undefined) return Promise.resolve(known);
  const made = queue
    .add(() => {
      // Without the scene every picture is the old art, icons too: one style at a time.
      if (!scene()) return undefined;
      if (typeof size !== 'function' && useIcon(size)) return iconUrl(parts, colour, 'fit' in size ? size.fit : size.ppt * 1.5);
      const picture = drawPicture(parts, colour, pptOf(size));
      return picture && encode(picture.canvas);
    })
    .then((url) => {
      if (url !== undefined && id !== undefined) urls.set(id, url);
      return url;
    })
    .finally(() => {
      if (id !== undefined) coming.delete(id);
    });
  if (id !== undefined) coming.set(id, made);
  return made;
}
