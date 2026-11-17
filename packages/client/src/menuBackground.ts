/**
 * Main-menu backdrop: a flat grid with some cells filled in like map terrain, drifting slowly
 * diagonally, with the edges darkened.
 *
 * It is deliberately cheap: one seamless texture is painted once, then the browser's compositor
 * scrolls it (a CSS transform animation). There is no per-frame JavaScript or canvas drawing, and
 * `display: none` (the game has taken over) stops the animation. Occasional sparks run along the grid
 * lines: a timer launches one every fraction of a second while the menu is showing (compositor-
 * animated elements, no per-frame work), and the timer is stopped whenever the backdrop is hidden.
 * The same texture also carries structures and crystal fields drawn with the game's art (still pictures:
 * no match, no sound), placed on clear ground as in the game. A CRT overlay of scanlines, strongest at the
 * edges, sits on top.
 * Layout lives in style.css under `#menu-bg`.
 */
import { HQ_CLASS, LASER_TURRET_CLASS, RADAR_TOWER_CLASS, SOLAR_CLASS, VEHICLE_FACTORY_CLASS, WIND_CLASS } from '@wst/engine';
import { onReduceMotionChange, reduceMotion } from './settings';

/** Cell edge length in texture pixels, and cells per texture side (the texture repeats seamlessly). */
const CELL = 48;
const CELLS = 24;
const SIZE = CELL * CELLS;
/** Noise lattice period in cells: the terrain blobs repeat every CELLS, so this must divide it. */
const NOISE_CELLS = 6;
const FILL_THRESHOLD = 0.56;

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

/** A picture of a game class, drawn by the game's own art code: `w` x `h` CSS pixels. */
interface Picture {
  readonly url: string;
  readonly w: number;
  readonly h: number;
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
/** How many crystal clusters lie on the tile. */
const CRYSTAL_FIELDS = 3;

/** Rock: the filled cells. As in the game, nothing is built on it and nothing drives over it. */
const rock = new Uint8Array(CELLS * CELLS);
for (let iy = 0; iy < CELLS; iy++) {
  for (let ix = 0; ix < CELLS; ix++) {
    if (noise(ix * (NOISE_CELLS / CELLS) + 0.5, iy * (NOISE_CELLS / CELLS) + 0.5, NOISE_CELLS) > FILL_THRESHOLD) rock[iy * CELLS + ix] = 1;
  }
}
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
 * Draws the menu's structures with the game's own art code (so they look like the ones in a match)
 * on a throwaway offscreen renderer that is destroyed again once the pictures exist. These are only
 * pictures: no match, no audio, nothing that makes a sound. Returns undefined if drawing is not possible
 * (the backdrop is then just the grid).
 */
async function renderArt(): Promise<Art | undefined> {
  let renderer: import('pixi.js').Renderer | undefined;
  try {
    const [pixi, art, game] = await Promise.all([import('pixi.js'), import('./art'), import('./renderer')]);
    renderer = await pixi.autoDetectRenderer({ width: 8, height: 8, backgroundAlpha: 0, preference: 'webgl' });
    const draw = async (parts: readonly string[], colour: number): Promise<Picture> => {
      const g = new pixi.Graphics();
      art.drawLook(g, art.lookOf(parts), colour, CELL, true);
      const tex = renderer!.generateTexture({ target: g, resolution: 2 });
      g.destroy();
      const sprite = new pixi.Sprite(tex);
      try {
        return { url: await renderer!.extract.base64({ target: sprite, resolution: 2 }), w: sprite.width, h: sprite.height };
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

/** Paints the seamless grid-and-terrain texture and returns it as a data URL; `art` adds structures and crystals. */
async function paintTexture(art?: Art): Promise<string | undefined> {
  const cv = document.createElement('canvas');
  cv.width = SIZE;
  cv.height = SIZE;
  const ctx = cv.getContext('2d');
  if (!ctx) return undefined;
  ctx.fillStyle = 'rgba(78, 161, 255, 0.16)';
  for (let i = 0; i < rock.length; i++) if (rock[i]) ctx.fillRect((i % CELLS) * CELL, Math.floor(i / CELLS) * CELL, CELL, CELL);
  if (art) {
    const taken = Uint8Array.from(rock);
    for (let i = 0; i < CRYSTAL_FIELDS; i++) {
      const spot = findSpot(1, 100 + i, taken);
      if (spot) paintCrystals(ctx, (spot[0] + 0.5) * CELL, (spot[1] + 0.6) * CELL);
    }
    ctx.globalAlpha = 0.6; // dimmed, so the menu stays the subject
    for (let i = 0; i < PROPS.length; i++) {
      const pic = art.props[i];
      if (!pic) continue;
      const size = Math.max(1, Math.round(pic.w / CELL));
      const spot = findSpot(size, i, taken);
      if (!spot) continue;
      const img = await loadImage(pic.url);
      // The art is centred on the middle of the building's tiles.
      ctx.drawImage(img, (spot[0] + size / 2) * CELL - pic.w / 2, (spot[1] + size / 2) * CELL - pic.h / 2, pic.w, pic.h);
    }
    ctx.globalAlpha = 1;
  }
  // Grid lines sit on the texture edge, so each is split between opposite sides and rejoins when tiled.
  const lines = new Path2D();
  for (let i = 0; i <= CELLS; i++) {
    lines.moveTo(i * CELL, 0);
    lines.lineTo(i * CELL, SIZE);
    lines.moveTo(0, i * CELL);
    lines.lineTo(SIZE, i * CELL);
  }
  ctx.strokeStyle = 'rgba(78, 161, 255, 0.09)';
  ctx.lineWidth = 8;
  ctx.stroke(lines);
  ctx.strokeStyle = 'rgba(150, 200, 255, 0.3)';
  ctx.lineWidth = 2;
  ctx.stroke(lines);
  return cv.toDataURL('image/png');
}

/** Sparks: bright points that occasionally run along grid lines (at most MAX_SPARKS at once). */
const MAX_SPARKS = 30;
const SPARK_GAP_MS: [number, number] = [80, 220];
/** Travel speed in px/s and run length in cells. */
const SPARK_SPEED = 180;
const SPARK_CELLS: [number, number] = [10, 25];
/** Length of a spark's fading tail in px (its whole visible length; the bright end is the head). */
const SPARK_TAIL = 148;

const between = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

/**
 * Starts the spark spawner and returns `wake`, which restarts it after the backdrop was hidden.
 * Sparks live inside the scrolling layer, so they stay on their grid line as the grid drifts; each is
 * one element animated by the compositor and removed when it finishes. While the backdrop (or the
 * tab) is hidden the timer stops altogether instead of ticking for nothing.
 */
function startSparks(host: HTMLElement, scroll: HTMLElement): () => void {
  let live = 0;
  let timer: number | undefined;
  const wake = (): void => {
    if (timer === undefined && !host.hidden && !document.hidden && !reduceMotion()) timer = window.setTimeout(spawn, between(...SPARK_GAP_MS));
  };
  const spawn = (): void => {
    timer = undefined;
    if (host.hidden || document.hidden || reduceMotion()) return; // wake() restarts it when the menu shows again
    if (live < MAX_SPARKS) launch();
    wake();
  };
  document.addEventListener('visibilitychange', wake);
  onReduceMotionChange(wake);
  const launch = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // The layer starts one tile up-left of the screen and slides by up to one tile over its loop.
    const loop = scroll.getAnimations()[0];
    const period = Number(loop?.effect?.getTiming().duration ?? 0);
    const drift = loop && period > 0 ? ((Number(loop.currentTime ?? 0) % period) / period) * SIZE : 0;
    const left = SIZE - drift;
    const top = SIZE - drift;
    const horizontal = Math.random() < 0.5;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const run = Math.round(between(...SPARK_CELLS)) * CELL;
    const spark = document.createElement('div');
    spark.className = `menu-bg-spark ${horizontal ? 'h' : 'v'} ${dir > 0 ? 'fwd' : 'back'}`;
    // Pick a grid line crossing the screen and a start point on it.
    const along = horizontal ? w : h;
    const across = horizontal ? h : w;
    const lineAt = Math.round(((horizontal ? top : left) + Math.random() * across) / CELL) * CELL;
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

/** Starts (or keeps running) the backdrop behind `root`; it is hidden whenever `root` is hidden. */
export function startMenuBackground(root: HTMLElement): void {
  if (backdrop) {
    backdrop.hidden = root.hidden;
    wakeSparks();
    return;
  }
  if (starting) return;
  starting = true;
  void begin(root);
}

let starting = false;

async function begin(root: HTMLElement): Promise<void> {
  const url = await paintTexture();
  if (!url) return;
  const el = document.createElement('div');
  el.id = 'menu-bg';
  el.setAttribute('aria-hidden', 'true');
  el.style.setProperty('--menu-bg-tile', `${SIZE}px`);
  el.innerHTML = '<div class="menu-bg-scroll"></div><div class="menu-bg-crt"></div>';
  const scroll = el.querySelector<HTMLElement>('.menu-bg-scroll')!;
  scroll.style.backgroundImage = `url(${url})`;
  el.hidden = root.hidden;
  document.body.prepend(el);
  backdrop = el;
  wakeSparks = startSparks(el, scroll);
  // The game takes over by hiding the lobby; follow that without polling.
  new MutationObserver(() => {
    el.hidden = root.hidden;
    wakeSparks();
  }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  // Structures and crystals arrive once their pictures are drawn; the grid shows meanwhile.
  const art = await renderArt();
  if (!art) return;
  const withArt = await paintTexture(art);
  if (withArt) scroll.style.backgroundImage = `url(${withArt})`;
}
