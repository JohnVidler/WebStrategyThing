/**
 * Main-menu backdrop: a fake map painted in the game's own style (ground, grid and contour lines, water, lava
 * and tiered rock with outlined edges), drifting slowly, with the edges darkened. At rare random moments it
 * glitches and cuts to a new camera position and heading. It stands for a planet seen from orbit, under drifting cloud,
 * with the mothership (`mothership/`) sliding across in front of it now and then.
 *
 * It is deliberately cheap: one seamless texture is painted once, then the browser's compositor
 * scrolls it (a transform animation). The ground needs no per-frame JavaScript or canvas drawing (the ship does, while it
 * is in view), and
 * `display: none` (the game has taken over) stops the animation. Occasional sparks run along the grid
 * lines: a timer launches one every fraction of a second while the menu is showing (compositor-
 * animated elements, no per-frame work), and the timer is stopped whenever the backdrop is hidden.
 * The same texture also carries structures and crystal fields drawn with the game's art (still pictures:
 * no match, no sound), placed on clear ground as in the game. A CRT overlay of scanlines, strongest at the
 * edges, sits on top (one still picture: `menuOverlay.ts`). Now and then something enormous blows up down there (`surfaceBlasts.ts`).
 * Layout lives in style.css under `#menu-bg`.
 */
import { HQ_CLASS, LASER_TURRET_CLASS, RADAR_TOWER_CLASS, SOLAR_CLASS, VEHICLE_FACTORY_CLASS, WIND_CLASS } from '@wst/engine';
import { reduceMotion } from './settings';
import { layGround } from './groundPaint';
import { glitch as glitchLayer, glitchBands } from './glitch';
import { applyMenuDetail, menuStill, onMenuDetailChange, watchMenuSpeed } from './menuDetail';
import { startMenuOverlay } from './menuOverlay';
import { startSurfaceBlasts, type SurfaceBlasts } from './surfaceBlasts';
import { startMenuShip, type MenuShip } from './mothership/menuShip';

/**
 * Cell edge length in texture pixels, and cells per texture side (the texture repeats seamlessly). Cells are a quarter
 * of the size they are in a match: the planet is far below the mothership.
 */
const CELL = 8;
const CELLS = 256;
const SIZE = CELL * CELLS;
/** The game's art is drawn at this many pixels per cell and scaled down to CELL, so its fine lines stay fine. */
const ART_CELL = 32;
/** Noise lattice periods in cells: the terrain blobs repeat every CELLS, so these must divide it. */
const NOISE_CELLS = 16;
const DETAIL_CELLS = 64;
const FILL_THRESHOLD = 0.6;
/** Water and lava fields (on open ground): where each noise passes these, there is liquid; the deeper thresholds give deeper tiers. */
const WATER_THRESHOLD = 0.68;
const DEEP_THRESHOLD = 0.76;
const LAVA_THRESHOLD = 0.78;
const LAVA_CORE_THRESHOLD = 0.86;
/** The game's own palette (renderer.ts), so the backdrop matches what a map looks like. */
const GROUND = '#161c24';
const GRID_LINE = 'rgba(34, 42, 53, 0.6)';
const CONTOUR = 'rgba(52, 66, 90, 0.45)';
const ROCK_TIERS = ['#343b47', '#414a58', '#4d5767', '#596476'];
const ROCK_EDGE = 'rgba(138, 155, 181, 0.9)';
const CLIFF_EDGE = 'rgba(200, 180, 140, 0.85)';
const CLIFF_HEIGHT = 3;

const hash = (x: number, y: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Smooth value noise in 0..1 that wraps every `period` lattice steps, so the texture tiles. */
const noise = (x: number, y: number, period: number): number => {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const at = (ix: number, iy: number): number => hash(((ix % period) + period) % period, ((iy % period) + period) % period);
  const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
  const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return top * (1 - fy) + bottom * fy;
};

/** A picture of a game class: `w` x `h` CSS pixels, its footprint `size` cells square with its middle `dx`, `dy` px into the picture. */
interface Picture {
  readonly url: string;
  readonly w: number;
  readonly h: number;
  readonly dx: number;
  readonly dy: number;
  readonly size: number;
}

/** Structures standing on the tile; each is put on the first clear ground found from its own starting point. */
const PROPS: readonly { parts: readonly string[] }[] = [
  { parts: HQ_CLASS.parts },
  { parts: SOLAR_CLASS.parts },
  { parts: WIND_CLASS.parts },
  { parts: LASER_TURRET_CLASS.parts },
  { parts: VEHICLE_FACTORY_CLASS.parts },
  { parts: RADAR_TOWER_CLASS.parts },
];
/** How many crystal clusters lie on the tile, and how many times each structure is placed (the tile is big: few repeats). */
const CRYSTAL_FIELDS = 70;
const PROP_COPIES = 18;

const wrap = (n: number): number => ((n % CELLS) + CELLS) % CELLS;
/** A tiling noise field sampled at a cell: `period` lattice steps per tile, shifted by `shift` lattice steps so each field differs. */
const field = (ix: number, iy: number, period: number, shift: number): number =>
  noise((ix + 0.5) * (period / CELLS) + shift, (iy + 0.5) * (period / CELLS) + shift * 0.7, period);

/** Rock: the filled cells (two octaves, so the edges are ragged). As in the game, nothing is built on it and nothing drives over it. */
const rock = new Uint8Array(CELLS * CELLS);
/** Liquid per cell, as the game's depth bands: 0 dry, 1 shallow water, 2 deep water, 3 lava, 4 white-hot lava. */
const liquid = new Uint8Array(CELLS * CELLS);
for (let iy = 0; iy < CELLS; iy++) {
  for (let ix = 0; ix < CELLS; ix++) {
    const i = iy * CELLS + ix;
    if (field(ix, iy, NOISE_CELLS, 0) * 0.7 + field(ix, iy, DETAIL_CELLS, 5) * 0.3 > FILL_THRESHOLD) {
      rock[i] = 1;
      continue;
    }
    const w = field(ix, iy, NOISE_CELLS, 11);
    const l = field(ix, iy, NOISE_CELLS, 23);
    if (l > LAVA_THRESHOLD) liquid[i] = l > LAVA_CORE_THRESHOLD ? 4 : 3;
    else if (w > WATER_THRESHOLD) liquid[i] = w > DEEP_THRESHOLD ? 2 : 1;
  }
}
/** Rock height as in the game: 1 on the rim of an outcrop, rising by one per cell inwards (steps over the tile edge wrap round). */
const height = new Uint8Array(CELLS * CELLS);
{
  const queue: number[] = [];
  for (let i = 0; i < rock.length; i++) if (!rock[i]) queue.push(i);
  const dist = new Uint8Array(CELLS * CELLS);
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const x = i % CELLS;
    const y = Math.floor(i / CELLS);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const j = wrap(y + dy) * CELLS + wrap(x + dx);
      if (rock[j] && !dist[j]) {
        dist[j] = Math.min(255, (rock[i] ? dist[i] : 0) + 1);
        queue.push(j);
      }
    }
  }
  height.set(dist);
}
/** Some outcrops are cliffs: a warm rim where deep rock meets open ground. */
const cliffy = (x: number, y: number): boolean => field(x, y, NOISE_CELLS / 2, 31) > 0.62;
/**
 * Finds a `size` x `size` block of cells, with a free cell all round it, that is clear of rock and of what
 * is already `taken`, scanning from a hashed starting point (so the layout is the same every time).
 * Returns its top-left cell and marks it taken, or undefined if there is no room.
 */
function findSpot(size: number, seed: number, taken: Uint8Array): [number, number] | undefined {
  const first = Math.floor(hash(seed, 91) * CELLS * CELLS);
  for (let n = 0; n < CELLS * CELLS; n++) {
    const at = (first + n) % (CELLS * CELLS);
    const cx = at % CELLS;
    const cy = Math.floor(at / CELLS);
    if (cx < 1 || cy < 1 || cx + size > CELLS - 1 || cy + size > CELLS - 1) continue; // keep off the tile edge
    let clear = true;
    for (let y = cy - 1; clear && y <= cy + size; y++) for (let x = cx - 1; x <= cx + size; x++) if (taken[y * CELLS + x]) { clear = false; break; }
    if (!clear) continue;
    for (let y = cy; y < cy + size; y++) for (let x = cx; x < cx + size; x++) taken[y * CELLS + x] = 1;
    return [cx, cy];
  }
  return undefined;
}

interface Art {
  readonly props: readonly Picture[];
}

/**
 * Draws the menu's structures with the game's own models (`gfx/picture.ts`, so they look like the ones in a match), or
 * without WebGL2 with the flat art on a throwaway offscreen renderer that is destroyed again once the pictures exist. These
 * are only pictures: no match, no audio, nothing that makes a sound. Returns undefined if drawing is not possible (the
 * backdrop is then just the grid).
 */
async function renderArt(): Promise<Art | undefined> {
  let renderer: import('pixi.js').Renderer | undefined;
  try {
    const [pixi, art, game, picture] = await Promise.all([import('pixi.js'), import('./art'), import('./renderer'), import('./gfx/picture')]);
    const draw = async (parts: readonly string[], colour: number): Promise<Picture> => {
      const size = Math.max(1, art.lookOf(parts).size);
      // Drawn finer than the cell it lands in, as the flat art is. Always the model: at this height an icon would be a sign on the ground.
      const made = picture.drawPicture(parts, colour, () => ART_CELL);
      if (made) {
        const k = CELL / ART_CELL / made.density;
        return { url: made.canvas.toDataURL('image/png'), w: made.width * k, h: made.height * k, dx: made.anchorX * k, dy: made.anchorY * k, size };
      }
      renderer ??= await pixi.autoDetectRenderer({ width: 8, height: 8, backgroundAlpha: 0, preference: 'webgl' });
      const g = new pixi.Graphics();
      art.drawLook(g, art.lookOf(parts), colour, ART_CELL, true);
      const tex = renderer!.generateTexture({ target: g, resolution: 2 });
      g.destroy();
      const sprite = new pixi.Sprite(tex);
      try {
        const w = (sprite.width * CELL) / ART_CELL, h = (sprite.height * CELL) / ART_CELL;
        return { url: await renderer!.extract.base64({ target: sprite, resolution: 2 }), w, h, dx: w / 2, dy: h / 2, size };
      } finally {
        sprite.destroy();
        tex.destroy(true);
      }
    };
    const props: Picture[] = [];
    for (const p of PROPS) props.push(await draw(p.parts, game.ownerColour(1)));
    return { props };
  } catch {
    return undefined;
  } finally {
    renderer?.destroy();
  }
}

const loadImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });

/** A cluster of faceted crystal shards on a soft glow, in the colours of the in-game resource fields. */
function paintCrystals(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, CELL * 1.6);
  glow.addColorStop(0, 'rgba(120, 235, 190, 0.22)');
  glow.addColorStop(1, 'rgba(120, 235, 190, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - CELL * 1.6, cy - CELL * 1.6, CELL * 3.2, CELL * 3.2);
  for (let i = 0; i < 6; i++) {
    const a = i * 2.399963 + 0.6;
    const d = i === 0 ? 0 : CELL * (0.3 + 0.12 * i);
    const x = cx + Math.cos(a) * d;
    const y = cy + Math.sin(a) * d * 0.8;
    const len = CELL * (i === 0 ? 0.62 : 0.38 + 0.04 * (i % 3));
    const half = len * 0.2;
    const lean = 0.35 * Math.sin(a * 2);
    ctx.beginPath();
    ctx.moveTo(x - half, y);
    ctx.lineTo(x + lean * len, y - len);
    ctx.lineTo(x + half, y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(110, 225, 180, 0.55)';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + lean * len, y - len);
    ctx.lineTo(x + half, y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(196, 245, 222, 0.6)';
    ctx.fill();
  }
}

/** Grid lines are drawn (and sparks run) every this many cells. */
const GRID_EVERY = 16;
/** Contour sampling step in px and the levels drawn: faint height lines on open ground, as in the game. */
const CONTOUR_STEP = 8;
const CONTOUR_LEVELS = [0.4, 0.5, 0.6];
const CORNER = CELL * 0.23;

/** Wrapped cell lookup, so shapes and outlines continue across the tile edge. */
const at = (grid: Uint8Array, x: number, y: number): number => grid[wrap(y) * CELLS + wrap(x)];

/** Fills every cell for which `inShape` holds, rounding the outer corners as the game does. */
function fillShape(ctx: CanvasRenderingContext2D, inShape: (x: number, y: number) => boolean, colour: string, alpha = 1): void {
  const path = new Path2D();
  const PI = Math.PI;
  for (let y = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) {
      if (!inShape(x, y)) continue;
      const up = !inShape(x, y - 1);
      const down = !inShape(x, y + 1);
      const lf = !inShape(x - 1, y);
      const rt = !inShape(x + 1, y);
      const l = x * CELL;
      const t = y * CELL;
      const r = l + CELL + 0.5;
      const b = t + CELL + 0.5;
      const tl = up && lf ? CORNER : 0;
      const tr = up && rt ? CORNER : 0;
      const br = down && rt ? CORNER : 0;
      const bl = down && lf ? CORNER : 0;
      if (!(tl || tr || br || bl)) {
        path.rect(l, t, CELL + 0.5, CELL + 0.5);
        continue;
      }
      path.moveTo(l + tl, t);
      path.lineTo(r - tr, t);
      if (tr) path.arc(r - tr, t + tr, tr, -PI / 2, 0);
      path.lineTo(r, b - br);
      if (br) path.arc(r - br, b - br, br, 0, PI / 2);
      path.lineTo(l + bl, b);
      if (bl) path.arc(l + bl, b - bl, bl, PI / 2, PI);
      path.lineTo(l, t + tl);
      if (tl) path.arc(l + tl, t + tl, tl, PI, PI * 1.5);
      path.closePath();
    }
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colour;
  ctx.fill(path);
  ctx.globalAlpha = 1;
}

/** Faint contour lines (marching squares over a tiling noise field), so open ground is not flat. */
function contourPath(): Path2D {
  const path = new Path2D();
  const n = SIZE / CONTOUR_STEP;
  const period = 64;
  const sample = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) sample[j * n + i] = noise((i / n) * period + 2.3, (j / n) * period + 7.1, period);
  const s = (i: number, j: number): number => sample[(j % n) * n + (i % n)];
  for (const level of CONTOUR_LEVELS) {
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const tl = s(i, j);
        const tr = s(i + 1, j);
        const bl = s(i, j + 1);
        const br = s(i + 1, j + 1);
        const code = (tl > level ? 8 : 0) | (tr > level ? 4 : 0) | (br > level ? 2 : 0) | (bl > level ? 1 : 0);
        if (code === 0 || code === 15) continue;
        const x0 = i * CONTOUR_STEP;
        const y0 = j * CONTOUR_STEP;
        const lerp = (p: number, q: number): number => (level - p) / (q - p);
        const top: [number, number] = [x0 + lerp(tl, tr) * CONTOUR_STEP, y0];
        const right: [number, number] = [x0 + CONTOUR_STEP, y0 + lerp(tr, br) * CONTOUR_STEP];
        const bottom: [number, number] = [x0 + lerp(bl, br) * CONTOUR_STEP, y0 + CONTOUR_STEP];
        const left: [number, number] = [x0, y0 + lerp(tl, bl) * CONTOUR_STEP];
        const pairs: [[number, number], [number, number]][] = [];
        switch (code) {
          case 1: case 14: pairs.push([left, bottom]); break;
          case 2: case 13: pairs.push([bottom, right]); break;
          case 3: case 12: pairs.push([left, right]); break;
          case 4: case 11: pairs.push([top, right]); break;
          case 6: case 9: pairs.push([top, bottom]); break;
          case 7: case 8: pairs.push([left, top]); break;
          case 5: pairs.push([left, top], [bottom, right]); break;
          default: pairs.push([top, right], [left, bottom]); break;
        }
        for (const [a, b] of pairs) {
          path.moveTo(a[0], a[1]);
          path.lineTo(b[0], b[1]);
        }
      }
    }
  }
  return path;
}

/**
 * Paints the seamless map texture (ground, grid, contours, water, lava and rock in the game's own style) and returns it as a
 * data URL; `art` adds structures and crystals on clear ground.
 */
async function paintTexture(art?: Art): Promise<string | undefined> {
  const cv = document.createElement('canvas');
  cv.width = SIZE;
  cv.height = SIZE;
  const ctx = cv.getContext('2d');
  if (!ctx) return undefined;
  ctx.fillStyle = GROUND;
  ctx.fillRect(0, 0, SIZE, SIZE);
  // Grid lines sit on the texture edge, so each is split between opposite sides and rejoins when tiled.
  const lines = new Path2D();
  for (let i = 0; i <= CELLS; i += GRID_EVERY) {
    lines.moveTo(i * CELL, 0);
    lines.lineTo(i * CELL, SIZE);
    lines.moveTo(0, i * CELL);
    lines.lineTo(SIZE, i * CELL);
  }
  ctx.strokeStyle = GRID_LINE;
  ctx.lineWidth = 1.5;
  ctx.stroke(lines);
  ctx.strokeStyle = CONTOUR;
  ctx.lineWidth = 1.5;
  ctx.stroke(contourPath());
  // Liquids, under the rock: water in two tiers, then lava with a glowing interior and a white-hot core.
  const wet = (x: number, y: number): boolean => at(liquid, x, y) === 1 || at(liquid, x, y) === 2;
  fillShape(ctx, wet, '#2f8a9b', 0.92);
  fillShape(ctx, (x, y) => at(liquid, x, y) === 2, '#123c66', 0.6);
  const lava = (x: number, y: number): boolean => at(liquid, x, y) >= 3;
  fillShape(ctx, lava, '#4c1707');
  fillShape(ctx, (x, y) => lava(x, y) && lava(x - 1, y) && lava(x + 1, y) && lava(x, y - 1) && lava(x, y + 1), '#b8360f', 0.9);
  fillShape(ctx, (x, y) => at(liquid, x, y) === 4, '#f47a1e', 0.9);
  // Rock, lighter in tiers the higher it stands, as in a match.
  const solid = (x: number, y: number): boolean => at(rock, x, y) === 1;
  fillShape(ctx, solid, ROCK_TIERS[0]);
  fillShape(ctx, (x, y) => at(height, x, y) >= 2, ROCK_TIERS[1]);
  fillShape(ctx, (x, y) => at(height, x, y) >= 3, ROCK_TIERS[2]);
  fillShape(ctx, (x, y) => at(height, x, y) >= 5, ROCK_TIERS[3]);
  // Only the sides of rock that face open ground are outlined; cliffs get a heavier, warmer rim.
  const rim = new Path2D();
  const cliff = new Path2D();
  for (let y = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) {
      if (!solid(x, y)) continue;
      const l = x * CELL;
      const t = y * CELL;
      const target = cliffy(x, y) ? cliff : rim;
      if (!solid(x, y - 1)) { target.moveTo(l, t); target.lineTo(l + CELL, t); }
      if (!solid(x, y + 1)) { target.moveTo(l, t + CELL); target.lineTo(l + CELL, t + CELL); }
      if (!solid(x - 1, y)) { target.moveTo(l, t); target.lineTo(l, t + CELL); }
      if (!solid(x + 1, y)) { target.moveTo(l + CELL, t); target.lineTo(l + CELL, t + CELL); }
    }
  }
  ctx.lineCap = 'square';
  ctx.strokeStyle = ROCK_EDGE;
  ctx.lineWidth = Math.max(1.5, CELL * 0.12);
  ctx.stroke(rim);
  ctx.strokeStyle = CLIFF_EDGE;
  ctx.lineWidth = Math.max(2, CELL * 0.2);
  ctx.stroke(cliff);
  ctx.lineCap = 'butt';
  if (art) {
    // Structures and crystals stand on clear ground only: not on rock, nor in liquid.
    const taken = new Uint8Array(CELLS * CELLS);
    for (let i = 0; i < taken.length; i++) taken[i] = rock[i] || liquid[i] ? 1 : 0;
    for (let i = 0; i < CRYSTAL_FIELDS; i++) {
      const spot = findSpot(1, 1000 + i, taken);
      if (spot) paintCrystals(ctx, (spot[0] + 0.5) * CELL, (spot[1] + 0.6) * CELL);
    }
    ctx.globalAlpha = 0.8;
    for (let copy = 0; copy < PROP_COPIES; copy++) {
      for (let i = 0; i < PROPS.length; i++) {
        const pic = art.props[i];
        if (!pic) continue;
        const { size } = pic;
        const spot = findSpot(size, i + copy * PROPS.length, taken);
        if (!spot) continue;
        const img = await loadImage(pic.url);
        // Placed by the middle of the building's tiles.
        ctx.drawImage(img, (spot[0] + size / 2) * CELL - pic.dx, (spot[1] + size / 2) * CELL - pic.dy, pic.w, pic.h);
      }
    }
    ctx.globalAlpha = 1;
  }
  // Dimmed, so the menu stays the subject.
  ctx.fillStyle = 'rgba(4, 6, 10, 0.38)';
  ctx.fillRect(0, 0, SIZE, SIZE);
  return cv.toDataURL('image/png');
}

/** Sparks: bright points that occasionally run along grid lines (at most MAX_SPARKS at once). */
const MAX_SPARKS = 30;
const SPARK_GAP_MS: [number, number] = [80, 220];
/** Travel speed in px/s and run length in cells. */
const SPARK_SPEED = 90;
const SPARK_CELLS: [number, number] = [20, 50];
/** Length of a spark's fading tail in px (its whole visible length; the bright end is the head). */
const SPARK_TAIL = 74;

const between = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

/**
 * Camera cuts: we look down from one of the escorts flying with the mothership, and at random intervals the picture glitches
 * and swaps to another escort's: a new place over the planet and a new heading. A cut never shows the ship: after some of
 * them it slides in by itself, and the cuts wait until it has passed (`mothership/menuShip.ts`).
 * Every layer is one compositor-animated straight slide at a time; a cut replaces it. A layer's picture tiles, so any offset
 * looks like a new place, and a slide that ends before the next cut carries on from the same spot, whole tiles back.
 * Layers extend PAD past the screen on every side: a slide starts within half a tile and covers at most speed x SEGMENT_S.
 */
const SEGMENT_S = 32;
const SPEED: [number, number] = [11, 19];
/** Cuts are rare: a glitch repaints most of the screen at once, so never closer than 10 s, often much longer. */
const JUMP_GAP_S: [number, number] = [12, 30];
/** The first cut after the ship has gone comes sooner. */
const CLEAR_GAP_S: [number, number] = [5, 10];
/** How far the scrolling layers reach past the screen on every side, in px. */
const PAD = SIZE * 2;
/** The cut happens this far into the glitch, while the picture is scrambled. */
const CUT_AT_MS = 150;
const GLITCH_BARS = 6;
/**
 * The cloud decks between the planet and the ship, lowest first: tile size in px, speed as a multiple of the ground's (nearer
 * things pass faster) and how far their course is turned from the ground's (radians: they have a wind of their own).
 */
const CLOUD_DECKS: readonly { tile: number; speed: number; turn: number }[] = [
  { tile: 1300, speed: 1.7, turn: 0.75 },
  { tile: 2100, speed: 2.6, turn: -0.6 },
];

interface Layer {
  /** Current offset in px (it follows the running slide). */
  offset(): { x: number; y: number };
  /** Starts a new slide at `vx`, `vy` px per second, from a random place when `jump` is set, else from where it is. */
  go(vx: number, vy: number, jump: boolean): void;
  /** Starts the next slide if the last one ran out with nothing to follow it. */
  carryOn(): void;
  stop(): void;
}

export function makeLayer(el: HTMLElement, tile: number, running: () => boolean): Layer {
  let seg = { x: 0, y: 0, vx: 0, vy: 0, anim: undefined as Animation | undefined };
  const offset = (): { x: number; y: number } => {
    const t = seg.anim ? Math.min(SEGMENT_S, Number(seg.anim.currentTime ?? 0) / 1000) : 0;
    return { x: seg.x + seg.vx * t, y: seg.y + seg.vy * t };
  };
  const go = (vx: number, vy: number, jump: boolean): void => {
    let { x, y } = jump ? { x: between(-tile / 2, tile / 2), y: between(-tile / 2, tile / 2) } : offset();
    const dx = Math.round(x / tile) * tile;
    const dy = Math.round(y / tile) * tile;
    x -= dx;
    y -= dy;
    if (dx || dy) {
      for (const spark of el.querySelectorAll<HTMLElement>('.menu-bg-spark, .menu-bg-blast')) {
        spark.style.left = `${parseFloat(spark.style.left) + dx}px`;
        spark.style.top = `${parseFloat(spark.style.top) + dy}px`;
      }
    }
    seg.anim?.cancel();
    const anim = el.animate(
      [{ transform: `translate(${x}px, ${y}px)` }, { transform: `translate(${x + vx * SEGMENT_S}px, ${y + vy * SEGMENT_S}px)` }],
      { duration: SEGMENT_S * 1000, easing: 'linear', fill: 'forwards' },
    );
    anim.onfinish = () => {
      if (seg.anim === anim && running()) go(vx, vy, false);
    };
    seg = { x, y, vx, vy, anim };
  };
  // A slide that ends while the menu or the tab is hidden starts no other.
  const carryOn = (): void => {
    if (seg.anim?.playState === 'finished') go(seg.vx, seg.vy, false);
  };
  const stop = (): void => {
    seg.anim?.cancel();
    seg.anim = undefined;
  };
  return { offset, go, carryOn, stop };
}

interface Drift {
  /** Current scroll offset of the lower cloud deck in px. */
  cloudOffset(): { x: number; y: number };
  /** Current scroll offset of the ground in px. */
  offset(): { x: number; y: number };
  wake(): void;
  /** Glitches and cuts right now (used by the dev button). */
  cut(): void;
  /** The ship has passed: cuts go on. */
  resume(): void;
}

/** What the drift asks of the ship. `nextView` picks what the next view shows and returns the ship's heading if it will come by. */
type Visitor = Pick<MenuShip, 'nextView' | 'crossing'>;

function startDrift(host: HTMLElement, view: HTMLElement, scroll: HTMLElement, clouds: readonly HTMLElement[], visitor: Visitor | undefined, onCut: () => void): Drift {
  const running = (): boolean => !host.hidden && !document.hidden && !menuStill();
  const ground = makeLayer(scroll, SIZE, running);
  const decks = clouds.map((el, i) => makeLayer(el, CLOUD_DECKS[i].tile, running));
  let angle = Math.PI / 4;
  let timer: number | undefined;
  let started = false;
  const change = (): void => {
    onCut();
    const heading = visitor?.nextView();
    // The planet slides back the way the ship is heading; with no ship, at least 60 degrees round from before.
    angle = heading === undefined ? angle + between(1.05, 5.2) : heading + Math.PI;
    const speed = between(...SPEED);
    ground.go(Math.cos(angle) * speed, Math.sin(angle) * speed, true);
    decks.forEach((deck, i) => {
      const { speed: faster, turn } = CLOUD_DECKS[i];
      deck.go(Math.cos(angle + turn) * speed * faster, Math.sin(angle + turn) * speed * faster, true);
    });
  };
  /** The glitch: the whole view stutters and shifts colour, and a few bright bars flicker across the screen. */
  const cut = (): void => {
    if (!running()) return;
    glitchLayer(view);
    glitchBands(host, GLITCH_BARS);
    window.setTimeout(() => {
      if (running()) change();
    }, CUT_AT_MS);
  };
  const schedule = (gap: [number, number]): void => {
    timer = window.setTimeout(() => {
      timer = undefined;
      if (!running() || visitor?.crossing()) return; // wake() or resume() restarts it
      cut();
      schedule(JUMP_GAP_S);
    }, between(...gap) * 1000);
  };
  const wake = (): void => {
    if (menuStill()) {
      ground.stop(); // static backdrop
      for (const deck of decks) deck.stop();
      window.clearTimeout(timer);
      timer = undefined;
      started = false;
    }
    if (!running()) return;
    ground.carryOn();
    for (const deck of decks) deck.carryOn();
    if (timer !== undefined) return;
    if (started && visitor?.crossing()) return; // the ship carries on where it was
    change(); // coming back from hidden is a quiet cut
    schedule(JUMP_GAP_S);
    started = true;
  };
  document.addEventListener('visibilitychange', wake);
  onMenuDetailChange(wake);
  wake();
  const resume = (): void => {
    window.clearTimeout(timer);
    schedule(CLEAR_GAP_S);
  };
  return { offset: ground.offset, cloudOffset: decks[0].offset, wake, cut, resume };
}

/** Side of the cloud picture in px; it is soft, so it is painted small and shown larger. */
const CLOUD_PX = 512;

/** Paints a tiling field of broken cloud, lit from the upper left like the ship, and the shadow it throws. */
function paintClouds(): { cloud: string; shadow: string } | undefined {
  const n = CLOUD_PX;
  const thick = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let v = 0;
      for (let period = 6, amp = 0.5; period <= 96; period *= 2, amp /= 2) v += amp * noise((x / n) * period + period * 0.37, (y / n) * period, period);
      thick[y * n + x] = smooth(Math.max(0, Math.min(1, (v - 0.5) / 0.15)));
    }
  }
  const paint = (pixel: (i: number, x: number, y: number, out: Uint8ClampedArray) => void): string | undefined => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const ctx = cv.getContext('2d');
    if (!ctx) return undefined;
    const img = ctx.createImageData(n, n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) pixel(y * n + x, x, y, img.data);
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL('image/png');
  };
  const cloud = paint((i, x, y, out) => {
    // Thinner towards the sun means a lit slope; thicker means the far side.
    const sunward = thick[((y + n - 7) % n) * n + ((x + n - 5) % n)];
    const lit = Math.max(0, Math.min(1, 0.55 + (thick[i] - sunward) * 0.9));
    out[i * 4] = 92 + 104 * lit;
    out[i * 4 + 1] = 108 + 100 * lit;
    out[i * 4 + 2] = 128 + 92 * lit;
    out[i * 4 + 3] = thick[i] * 185;
  });
  const shadow = paint((i, _x, _y, out) => {
    out[i * 4 + 3] = thick[i] * 150;
  });
  return cloud && shadow ? { cloud, shadow } : undefined;
}

/**
 * Starts the spark spawner and returns `wake`, which restarts it after the backdrop was hidden.
 * Sparks live inside the scrolling layer, so they stay on their grid line as the grid drifts; each is
 * one element animated by the compositor and removed when it finishes. While the backdrop (or the
 * tab) is hidden the timer stops altogether instead of ticking for nothing.
 */
function startSparks(host: HTMLElement, scroll: HTMLElement, offset: () => { x: number; y: number }): () => void {
  let live = 0;
  let timer: number | undefined;
  const wake = (): void => {
    if (timer === undefined && !host.hidden && !document.hidden && !menuStill()) timer = window.setTimeout(spawn, between(...SPARK_GAP_MS));
  };
  const spawn = (): void => {
    timer = undefined;
    if (host.hidden || document.hidden || menuStill()) return; // wake() restarts it when the menu shows again
    if (live < MAX_SPARKS) launch();
    wake();
  };
  document.addEventListener('visibilitychange', wake);
  onMenuDetailChange(wake);
  const launch = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // The layer starts PAD up-left of the screen, shifted by the current drift offset.
    const drift = offset();
    const left = PAD - drift.x;
    const top = PAD - drift.y;
    const horizontal = Math.random() < 0.5;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const run = Math.round(between(...SPARK_CELLS)) * CELL;
    const spark = document.createElement('div');
    spark.className = `menu-bg-spark ${horizontal ? 'h' : 'v'} ${dir > 0 ? 'fwd' : 'back'}`;
    // Pick a grid line crossing the screen and a start point on it.
    const along = horizontal ? w : h;
    const across = horizontal ? h : w;
    const lineAt = Math.round(((horizontal ? top : left) + Math.random() * across) / (CELL * GRID_EVERY)) * CELL * GRID_EVERY;
    const start = (horizontal ? left : top) + Math.random() * along;
    const x = horizontal ? start : lineAt;
    const y = horizontal ? lineAt : start;
    spark.style.setProperty('--spark-tail', `${SPARK_TAIL}px`);
    spark.style.left = `${x}px`;
    spark.style.top = `${y}px`;
    scroll.appendChild(spark);
    live++;
    const to = dir * run;
    const move = horizontal ? (d: number) => `translate(${d}px, 0)` : (d: number) => `translate(0, ${d}px)`;
    const anim = spark.animate(
      [
        { transform: move(0), opacity: 0 },
        { transform: move(to * 0.15), opacity: 1, offset: 0.15 },
        { transform: move(to * 0.8), opacity: 1, offset: 0.8 },
        { transform: move(to), opacity: 0 },
      ],
      { duration: (run / SPARK_SPEED) * 1000, easing: 'linear' },
    );
    anim.onfinish = () => {
      spark.remove();
      live--;
    };
  };
  wake();
  return wake;
}

let backdrop: HTMLElement | undefined;
let wakeSparks: () => void = () => undefined;
let wakeWatch: () => void = () => undefined;
let drift: Drift | undefined;
let ship: MenuShip | undefined;
let blasts: SurfaceBlasts | undefined;

/** Dev only: glitch and cut to a new camera position now, without waiting for the random timer. */
export function glitchMenuBackground(): void {
  drift?.cut();
}

/** Dev only: set off the next kind of explosion on the planet. */
export function blastPlanet(): void {
  blasts?.next();
}

/** Dev only: look at the next part of the mothership (fore section, pods, drive section). */
export function stepMothership(): void {
  ship?.step();
}

/** Dev only: send a group of fighters past the mothership now. */
export function sendFighters(): void {
  ship?.fighters();
}

/** Dev only: a patrol passes far below, and the camera picks it out. */
export function sendPatrol(): void {
  ship?.patrol();
}

/** Dev only: launch a pod from the mothership, or bring one back. */
export function sendPod(): void {
  ship?.pod();
}

/** Dev only: a damaged pod comes back to the mothership. */
export function sendWreck(): void {
  ship?.wreck();
}

/** Dev only: search the mothership, then zoom in on what was found (straight ahead if nothing worth it is in view). */
export function searchMothership(): void {
  ship?.search();
}

/** Dev only: zoom the camera now, if the mothership is there. */
export function zoomMothership(): void {
  ship?.zoom();
}

/**
 * The black veil over the backdrop: the menu starts black and fades up to the moving picture, and the credits take the
 * picture away again. `level` is the veil's opacity (1 = black); a fade is skipped with Reduce motion.
 */
const VEIL_IN_MS = 4000;
const STILL_FADE_MS = 1200;
let veil: HTMLElement | undefined;
let veilLevel = 1;
let veilTouched = false;
let veilAnim: Animation | undefined;

function applyVeil(level: number, ms: number): void {
  veilLevel = level;
  if (!veil) return;
  const from = getComputedStyle(veil).opacity;
  veilAnim?.cancel();
  veil.style.opacity = String(level);
  veilAnim = ms > 0 && !reduceMotion() ? veil.animate([{ opacity: from }, { opacity: level }], { duration: ms, easing: 'ease-in-out' }) : undefined;
}

export function setMenuVeil(level: number, ms: number): void {
  veilTouched = true;
  applyVeil(level, ms);
}

/**
 * The credits' black centre column: black across the middle of the screen with the sides left clear, so the backdrop
 * shows down each edge while the credits roll. It has its own level, faded like the veil.
 */
let centre: HTMLElement | undefined;
let centreLevel = 0;
let centreAnim: Animation | undefined;

export function setMenuCentre(level: number, ms: number): void {
  centreLevel = level;
  if (!centre) return;
  const from = getComputedStyle(centre).opacity;
  centreAnim?.cancel();
  centre.style.opacity = String(level);
  centreAnim = ms > 0 && !reduceMotion() ? centre.animate([{ opacity: from }, { opacity: level }], { duration: ms, easing: 'ease-in-out' }) : undefined;
}

/** Starts (or keeps running) the backdrop behind `root`; it is hidden whenever `root` is hidden. */
export function startMenuBackground(root: HTMLElement): void {
  if (backdrop) {
    backdrop.hidden = root.hidden;
    wakeSparks();
    drift?.wake();
    ship?.wake();
    blasts?.wake();
    wakeWatch();
    return;
  }
  if (starting) return;
  starting = true;
  void begin(root);
}

let starting = false;

async function begin(root: HTMLElement): Promise<void> {
  applyMenuDetail();
  const el = document.createElement('div');
  el.id = 'menu-bg';
  el.setAttribute('aria-hidden', 'true');
  el.style.setProperty('--menu-bg-tile', `${SIZE}px`);
  el.style.setProperty('--menu-bg-pad', `${PAD}px`);
  el.innerHTML = '<div class="menu-bg-view"><div class="menu-bg-planet"><div class="menu-bg-scroll menu-bg-ground"></div><div class="menu-bg-haze"></div><div class="menu-bg-scroll menu-bg-cloud low"></div><div class="menu-bg-scroll menu-bg-cloud high"></div></div></div><div class="menu-bg-crt"></div><div class="menu-bg-centre"></div><div class="menu-bg-veil"></div>';
  const scroll = el.querySelector<HTMLElement>('.menu-bg-ground')!;
  el.hidden = root.hidden;
  document.body.prepend(el);
  backdrop = el;
  startMenuOverlay(el.querySelector<HTMLElement>('.menu-bg-crt')!);
  veil = el.querySelector<HTMLElement>('.menu-bg-veil')!;
  veil.style.opacity = String(veilLevel);
  centre = el.querySelector<HTMLElement>('.menu-bg-centre')!;
  centre.style.opacity = String(centreLevel);
  const view = el.querySelector<HTMLElement>('.menu-bg-view')!;
  const clouds = [...el.querySelectorAll<HTMLElement>('.menu-bg-cloud')];
  const sky = paintClouds();
  clouds.forEach((deck, i) => {
    deck.style.backgroundSize = `${CLOUD_DECKS[i].tile}px ${CLOUD_DECKS[i].tile}px`;
    // Only the lower deck is near enough to the ground to shade it.
    if (sky) deck.style.backgroundImage = i === 0 ? `url(${sky.cloud}), url(${sky.shadow})` : `url(${sky.cloud})`;
  });
  ship = startMenuShip({ host: el, view, planet: el.querySelector<HTMLElement>('.menu-bg-planet')!, onClear: () => drift?.resume() });
  drift = startDrift(el, view, scroll, clouds, ship, () => blasts?.clear());
  blasts = startSurfaceBlasts({ host: el, ground: scroll, clouds: clouds[0], cloudUrl: sky?.cloud, cloudTile: CLOUD_DECKS[0].tile, pad: PAD, groundOffset: drift.offset, cloudOffset: drift.cloudOffset });
  wakeSparks = startSparks(el, scroll, drift.offset);
  // The game takes over by hiding the lobby; follow that without polling.
  new MutationObserver(() => {
    el.hidden = root.hidden;
    wakeSparks();
    drift?.wake();
    ship?.wake();
    blasts?.wake();
    wakeWatch();
  }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  // The still picture is another view, so going to or from it is a short fade, not a jump.
  let still = menuStill();
  onMenuDetailChange(() => {
    if (menuStill() === still) return;
    still = !still;
    if (veilLevel > 0) return; // black anyway
    applyVeil(1, 0);
    applyVeil(0, STILL_FADE_MS);
  });
  wakeWatch = watchMenuSpeed(el);
  // Everything is black until the ground is there, structures and all.
  await layGround(renderArt(), paintTexture, (url) => (scroll.style.backgroundImage = `url(${url})`));
  // Fade up, unless the credits got there first.
  if (!veilTouched) applyVeil(0, VEIL_IN_MS);
}
