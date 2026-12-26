/**
 * The fog of war as a picture, for the renderer to stretch over the map with smoothing. The picture has a few pixels per
 * tile (`fogScale`), and its edge is cut from smooth fields of "in view" and "seen before" with a steep curve, so the
 * boundary of what you can see is a clean, curved line a fraction of a tile wide (no stair steps, no wide fade), with a
 * thin dark rim just outside it. Ground in view is fully clear; everything else is clearly dimmed.
 */

export const FOG_COLOUR = [3, 5, 9] as const;
/** How dark (0..1) tiles are: ones seen before, and ones never seen. In view is clear. */
export const FOG_SEEN_ALPHA = 0.58;
export const FOG_UNSEEN_ALPHA = 0.88;

/** Darkness 0..1 of a tile from its vision level (2 in view now, 1 seen before, anything else never seen). */
export function fogDarkness(level: number): number {
  return level === 2 ? 0 : level === 1 ? FOG_SEEN_ALPHA : FOG_UNSEEN_ALPHA;
}

/**
 * Never-seen ground gets darker the further it is from anything seen or in view, until the map cannot be made out at all.
 * `FOG_DEEP_ALPHA` is the darkness (0..1) it reaches (1 = black), `FOG_DEEP_START` the distance in tiles from known ground
 * before it starts to deepen, `FOG_DEEP_FALLOFF` how many more tiles it takes to reach full depth (smaller = quicker), and
 * `FOG_DEEP_CURVE` the shape (1 = steady, above 1 = slow at first then sharp, below 1 = quick at first then gentle).
 */
export const FOG_DEEP_ALPHA = 1;
export const FOG_DEEP_START = 2;
export const FOG_DEEP_FALLOFF = 10;
export const FOG_DEEP_CURVE = 1;

/** The colour fogged ground turns in mist: a pale grey-white instead of near black. */
export const MIST_FOG_COLOUR = [196, 205, 212] as const;

/** How much darker (0..1, added) the ground is right outside the edge of your view, fading out over about half a tile. */
export const FOG_RIM_ALPHA = 0.14;
/** Half the width of the edge in the blurred "in view" field (0.5 is the contour): small is crisp. Mist widens it towards `FOG_EDGE_MIST`. */
export const FOG_EDGE = 0.07;
export const FOG_EDGE_MIST = 0.5;

/** Pixels per tile for a map of this size: as sharp as it can be while the picture stays under about a quarter of a million pixels. */
export function fogScale(width: number, height: number): number {
  return Math.max(2, Math.min(4, Math.floor(Math.sqrt(262144 / Math.max(1, width * height)))));
}

/** Seconds for a tile that drops out of view to fade fully back into the fog (tiles coming into view clear at once). */
export const FOG_FADE_SECONDS = 1.2;

let viewMask = new Float32Array(0); // how much each tile counts as "in view" now (0..1): rises at once, drains over FOG_FADE_SECONDS
let viewMaskFor = -1; // tile count the mask is valid for

/**
 * Moves the per-tile "in view" level towards the current vision: up at once, down at `1 / FOG_FADE_SECONDS` per second,
 * so the edge of your sight trails behind moving units instead of flickering. `instant` (Reduce motion, or a new map)
 * snaps it. Returns true while any tile is still part way, so the caller knows to keep redrawing.
 */
export function fogFade(vision: Uint8Array, width: number, height: number, dt: number, instant: boolean): boolean {
  const n = width * height;
  if (viewMaskFor !== n || viewMask.length < n) {
    viewMask = new Float32Array(n);
    viewMaskFor = n;
    instant = true;
  }
  const step = instant ? 1 : Math.min(1, Math.max(0, dt) / FOG_FADE_SECONDS);
  let active = false;
  for (let i = 0; i < n; i++) {
    const m = viewMask[i];
    if (vision[i] === 2) {
      if (m !== 1) viewMask[i] = 1;
    } else if (m > 0) {
      const next = m - step;
      viewMask[i] = next > 0.002 ? next : 0;
      if (next > 0.002) active = true;
    }
  }
  return active;
}

let fieldV = new Float32Array(0); // in view, blurred
let fieldK = new Float32Array(0); // seen at some time (in view included), blurred
let fieldD = new Float32Array(0); // darkness of never-seen ground (deepens with distance)
let tmpA = new Float32Array(0);
let tmpB = new Float32Array(0);
let axisCell = new Int32Array(0);
let axisFrac = new Float32Array(0);

/** Distance in tiles (a chamfer approximation) from each tile to the nearest tile that has been seen; 0 on seen tiles. */
function distanceFromKnown(vision: Uint8Array, width: number, height: number, dist: Float32Array): void {
  const far = width + height;
  const DIAG = Math.SQRT2;
  for (let i = 0, n = width * height; i < n; i++) dist[i] = vision[i] === 1 || vision[i] === 2 ? 0 : far;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + 1);
      if (y > 0) {
        d = Math.min(d, dist[i - width] + 1);
        if (x > 0) d = Math.min(d, dist[i - width - 1] + DIAG);
        if (x < width - 1) d = Math.min(d, dist[i - width + 1] + DIAG);
      }
      dist[i] = d;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      let d = dist[i];
      if (x < width - 1) d = Math.min(d, dist[i + 1] + 1);
      if (y < height - 1) {
        d = Math.min(d, dist[i + width] + 1);
        if (x < width - 1) d = Math.min(d, dist[i + width + 1] + DIAG);
        if (x > 0) d = Math.min(d, dist[i + width - 1] + DIAG);
      }
      dist[i] = d;
    }
  }
}

/** One 3x3 weighted blur (centre 4, sides 2, corners 1) of `src` into `dst`; tiles past the edge count as the nearest tile. */
function blur(src: Float32Array, dst: Float32Array, width: number, height: number): void {
  const at = (x: number, y: number): number => src[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      dst[y * width + x] =
        (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1) +
          2 * at(x - 1, y) + 4 * at(x, y) + 2 * at(x + 1, y) +
          at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) / 16;
    }
  }
}

function smooth(lo: number, hi: number, x: number): number {
  const t = x <= lo ? 0 : x >= hi ? 1 : (x - lo) / (hi - lo);
  return t * t * (3 - 2 * t);
}

/** For each output pixel along one axis: the tile cell whose centre is at or before it, and how far (0..1) it is towards the next centre. */
function fillAxis(tiles: number, scale: number): void {
  const n = tiles * scale;
  if (axisCell.length < n) {
    axisCell = new Int32Array(n);
    axisFrac = new Float32Array(n);
  }
  for (let p = 0; p < n; p++) {
    const u = (p + 0.5) / scale - 0.5;
    const c = Math.floor(u);
    axisCell[p] = c;
    axisFrac[p] = u - c;
  }
}

/** Fills the blurred "in view" and "seen" masks and the never-seen darkness (the module's three fields), blurring the masks `blurs` times. */
function buildFields(vision: Uint8Array, width: number, height: number, blurs: number): void {
  const n = width * height;
  if (fieldV.length < n) {
    fieldV = new Float32Array(n);
    fieldK = new Float32Array(n);
    fieldD = new Float32Array(n);
    tmpA = new Float32Array(n);
    tmpB = new Float32Array(n);
  }
  distanceFromKnown(vision, width, height, tmpA);
  const deepen = Math.max(0, FOG_DEEP_ALPHA - FOG_UNSEEN_ALPHA);
  const faded = viewMaskFor === n; // `fogFade` has been run for this map: use its smoothed level
  for (let i = 0; i < n; i++) {
    const level = vision[i];
    tmpB[i] = faded ? Math.max(viewMask[i], level === 2 ? 1 : 0) : level === 2 ? 1 : 0;
    fieldK[i] = level === 1 || level === 2 ? 1 : 0;
    let a = FOG_UNSEEN_ALPHA;
    if (deepen > 0) {
      const t = Math.min(1, Math.max(0, (tmpA[i] - FOG_DEEP_START) / Math.max(0.01, FOG_DEEP_FALLOFF)));
      a += deepen * (FOG_DEEP_CURVE === 1 ? t : Math.pow(t, FOG_DEEP_CURVE));
    }
    fieldD[i] = a;
  }
  // Blur the two masks so the contour between 0 and 1 is smooth rather than stair-stepped.
  blur(tmpB, fieldV, width, height);
  blur(fieldK, tmpA, width, height);
  for (let k = 1; k < blurs; k++) {
    blur(fieldV, tmpB, width, height);
    blur(tmpA, fieldK, width, height);
    fieldV.set(tmpB.subarray(0, n));
    tmpA.set(fieldK.subarray(0, n));
  }
  fieldK.set(tmpA.subarray(0, n));
}

/**
 * The three fields as a small picture for the fog shader (one pixel per tile, RGBA): red is how much of the tile is in
 * view, green how much has been seen, blue the darkness of never-seen ground, all 0..255. The shader stretches it with
 * linear filtering and cuts the edge at screen resolution, so the contour is as sharp at any zoom as the screen allows.
 */
export function fogFieldImage(vision: Uint8Array, width: number, height: number, out: Uint8ClampedArray): void {
  buildFields(vision, width, height, 5);
  for (let i = 0, n = width * height; i < n; i++) {
    out[i * 4] = Math.round(fieldV[i] * 255);
    out[i * 4 + 1] = Math.round(fieldK[i] * 255);
    out[i * 4 + 2] = Math.round(fieldD[i] * 255);
    out[i * 4 + 3] = 255;
  }
}

/**
 * Fills `out` (RGBA, `width * scale` x `height * scale` pixels) with the fog: the darkness in the alpha, the same colour
 * everywhere. Tiles past the map's edge count as their nearest tile, so the map's border does not fade. `mist` (0..1)
 * turns the fog from near black towards a pale grey-white and widens the edge into a soft haze.
 */
export function fogImage(vision: Uint8Array, width: number, height: number, out: Uint8ClampedArray, mist = 0, scale = 1): void {
  const n = width * height;
  const m = Math.min(1, Math.max(0, mist));
  buildFields(vision, width, height, m > 0.02 ? 2 : 1);
  const edge = FOG_EDGE + (FOG_EDGE_MIST - FOG_EDGE) * m;
  const lo = 0.5 - edge;
  const hi = 0.5 + edge;
  const rimLo = Math.max(0, lo - 0.35);
  const rim = FOG_RIM_ALPHA * (1 - m * 0.7);
  const r = Math.round(FOG_COLOUR[0] + (MIST_FOG_COLOUR[0] - FOG_COLOUR[0]) * m);
  const g = Math.round(FOG_COLOUR[1] + (MIST_FOG_COLOUR[1] - FOG_COLOUR[1]) * m);
  const b = Math.round(FOG_COLOUR[2] + (MIST_FOG_COLOUR[2] - FOG_COLOUR[2]) * m);

  const W = width * scale;
  const H = height * scale;
  fillAxis(width, scale);
  const cellX = axisCell.slice(0, W);
  const fracX = axisFrac.slice(0, W);
  fillAxis(height, scale);
  const cellY = axisCell;
  const fracY = axisFrac;
  const maxX = width - 1;
  const maxY = height - 1;
  for (let py = 0; py < H; py++) {
    const cy0 = cellY[py];
    const fy = fracY[py];
    const row0 = Math.min(maxY, Math.max(0, cy0)) * width;
    const row1 = Math.min(maxY, Math.max(0, cy0 + 1)) * width;
    for (let px = 0; px < W; px++) {
      const cx0 = cellX[px];
      const fx = fracX[px];
      const x0 = Math.min(maxX, Math.max(0, cx0));
      const x1 = Math.min(maxX, Math.max(0, cx0 + 1));
      const a00 = row0 + x0;
      const a10 = row0 + x1;
      const a01 = row1 + x0;
      const a11 = row1 + x1;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      const V = fieldV[a00] * w00 + fieldV[a10] * w10 + fieldV[a01] * w01 + fieldV[a11] * w11;
      const o = (py * W + px) * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      const inView = smooth(lo, hi, V);
      if (inView >= 1) {
        out[o + 3] = 0;
        continue;
      }
      const K = fieldK[a00] * w00 + fieldK[a10] * w10 + fieldK[a01] * w01 + fieldK[a11] * w11;
      const D = fieldD[a00] * w00 + fieldD[a10] * w10 + fieldD[a01] * w01 + fieldD[a11] * w11;
      const known = smooth(lo, hi, K);
      let dark = D + (FOG_SEEN_ALPHA - D) * known;
      // A thin dark rim hugging the outside of the lit area gives the edge something to read against.
      dark += rim * smooth(rimLo, lo, V) * (1 - inView) * (1 - dark);
      out[o + 3] = Math.round(dark * (1 - inView) * 255);
    }
  }
}
