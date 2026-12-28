/**
 * Explosions on the planet behind the main menu, seen from orbit. To show from up here they are kilometres across, so they
 * are slow: a flash that lights the clouds from below, a shockwave crawling out over the ground, a fireball that boils up,
 * goes dark and hangs there as smoke. Each kind is only a different plan of the same parts (`planBlast`), rolled afresh
 * every time. The fire is drawn on a small canvas inside the drifting ground, the light on another inside the lower clouds.
 */
import { makeGlowTexture } from './lights';
import { menuStill, onMenuDetailChange } from './menuDetail';
import { flickerAllowed } from './settings';

export const GROUND_BLASTS = ['fireball', 'chain', 'strike', 'plasma', 'inferno'] as const;
export type GroundBlastKind = (typeof GROUND_BLASTS)[number];

/** Places and sizes are in blast radii from the middle, times in seconds. */
interface Flash {
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly power: number;
  /** Seconds to its brightest, and then to fade away. */
  readonly rise: number;
  readonly fall: number;
}
interface Wave {
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly reach: number;
  readonly lasts: number;
  readonly power: number;
}
/** A billow of fire that cools to smoke. */
interface Puff {
  readonly at: number;
  readonly x: number;
  readonly y: number;
  /** How far it is thrown, and its size at first and at last. */
  readonly dx: number;
  readonly dy: number;
  readonly from: number;
  readonly to: number;
  /** Seconds it burns, and seconds until its smoke has gone. */
  readonly burns: number;
  readonly lasts: number;
  readonly look: number;
  readonly turn: number;
}
/** Something thrown out along the ground: ejecta, or a crawling arc if `jagged`. */
interface Ray {
  readonly at: number;
  readonly angle: number;
  readonly reach: number;
  readonly width: number;
  readonly lasts: number;
  readonly jagged: boolean;
}
export interface GroundBlast {
  readonly kind: GroundBlastKind;
  /** Size on the ground, px. */
  readonly radius: number;
  readonly lasts: number;
  /** White-hot, burning, embers, smoke. */
  readonly colours: readonly [number, number, number, number];
  /** Which way the smoke drifts, radii per second. */
  readonly wind: readonly [number, number];
  readonly flashes: readonly Flash[];
  readonly waves: readonly Wave[];
  readonly puffs: readonly Puff[];
  readonly rays: readonly Ray[];
}

/** The furthest from its middle that any part of a blast may reach, radii: half its canvas. */
export const BLAST_EXTENT = 3.6;
/** How far its light reaches on the clouds, radii. */
const LIGHT_EXTENT = 4.5;
const RADIUS_PX: readonly [number, number] = [62, 118];
/** Seconds between blasts, and before the first; seldom two at once, never three. */
const GAP_S: readonly [number, number] = [6, 18];
const FIRST_S: readonly [number, number] = [4, 9];
const MOST = 2;
/** The picture is redrawn this often, ms: nothing in it is quick. */
const FRAME_MS = 32;

const FIRES: readonly GroundBlast['colours'][] = [
  [0xfff6d8, 0xffa63c, 0xc8401a, 0x6e6660],
  [0xffffff, 0xffc868, 0xd8641e, 0x7d766c],
  [0xffe9b0, 0xff7a2a, 0x9c2616, 0x575254],
];
const PLASMA: GroundBlast['colours'] = [0xffffff, 0x86d4ff, 0x3a62d8, 0x5a6684];

/** Rolls a blast. `random` gives numbers in 0..1. */
export function planBlast(kind: GroundBlastKind, random: () => number): GroundBlast {
  const between = (lo: number, hi: number): number => lo + random() * (hi - lo);
  const many = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: Math.round(n) }, (_, i) => make(i));
  const breeze = random() * Math.PI * 2;
  const wind = [Math.cos(breeze) * 0.045, Math.sin(breeze) * 0.045] as const;
  const colours = kind === 'plasma' ? PLASMA : FIRES[Math.floor(random() * FIRES.length)];
  /** A clump of billows thrown out from (x, y). */
  const burst = (n: number, at: number, x: number, y: number, size: number, burns: number, lasts: number): Puff[] =>
    many(n, (i) => {
      const a = (i / n) * Math.PI * 2 + between(-0.4, 0.4), d = size * Math.sqrt(random()) * 0.75;
      const last = size * between(0.6, 0.95);
      return { at: at + between(0, burns * 0.12), x, y, dx: Math.cos(a) * d, dy: Math.sin(a) * d, from: last * 0.3, to: last, burns: burns * between(0.7, 1.25), lasts: lasts * between(0.75, 1), look: Math.floor(random() * 3), turn: between(-0.05, 0.05) + random() * 6 };
    });
  const flash = (at: number, x: number, y: number, size: number, power: number, rise: number, fall: number): Flash => ({ at, x, y, size, power, rise, fall });
  const wave = (at: number, x: number, y: number, reach: number, lasts: number, power: number): Wave => ({ at, x, y, reach, lasts, power });
  const done = (radius: number, lasts: number, parts: Pick<GroundBlast, 'flashes' | 'waves' | 'puffs' | 'rays'>): GroundBlast => ({ kind, radius, lasts, colours, wind, ...parts });
  const big = between(...RADIUS_PX);

  switch (kind) {
    // One vast detonation: a flash, two waves, and a ball of fire that turns itself inside out into a smoke cap.
    case 'fireball':
      return done(big, 18, {
        flashes: [flash(0, 0, 0, 1.5, 1, 0.3, 2.6), flash(0.7, 0, 0, 0.9, 0.55, 1.2, 6)],
        waves: [wave(0.35, 0, 0, 3.3, 7, 1), wave(1.5, 0, 0, 2.1, 6, 0.45)],
        puffs: [...burst(15, 0.25, 0, 0, 1, 6, 16), ...burst(7, 1.4, 0, 0, 0.55, 7.5, 15)],
        rays: [],
      });
    // A depot or a city block going up piece by piece along a line.
    case 'chain': {
      const course = random() * Math.PI * 2, n = Math.round(between(5, 8));
      let at = 0;
      const spots = many(n, (i) => {
        const along = (i / (n - 1) - 0.5) * 2.7;
        const spot = { at, x: Math.cos(course) * along + between(-0.3, 0.3), y: Math.sin(course) * along + between(-0.3, 0.3), size: between(0.34, 0.62) };
        at += between(0.55, 1.35);
        return spot;
      });
      return done(big, at + 10, {
        flashes: spots.map((s) => flash(s.at, s.x, s.y, s.size * 1.5, 0.45 + s.size * 0.5, 0.25, 2)),
        waves: spots.map((s) => wave(s.at + 0.2, s.x, s.y, s.size * 2.6, 3.6, 0.6)),
        puffs: spots.flatMap((s) => burst(6, s.at + 0.1, s.x, s.y, s.size, 3.6, 10)),
        rays: [],
      });
    }
    // Something dropped from orbit: a hard flash, ejecta thrown in rays, a wide low dust ring and a glowing hole.
    case 'strike':
      return done(big * 0.85, 15, {
        flashes: [flash(0, 0, 0, 1.2, 1, 0.22, 1.5), flash(0.3, 0, 0, 0.42, 0.7, 0.8, 12)],
        waves: [wave(0.2, 0, 0, 3.4, 4.6, 0.9), wave(0.5, 0, 0, 1.5, 8, 0.5)],
        puffs: many(16, (i) => {
          const a = (i / 16) * Math.PI * 2 + between(-0.15, 0.15), d = between(1, 1.35);
          return { at: 0.4 + random() * 0.4, x: Math.cos(a) * 0.15, y: Math.sin(a) * 0.15, dx: Math.cos(a) * d, dy: Math.sin(a) * d, from: 0.12, to: between(0.55, 0.85), burns: between(1.4, 2.6), lasts: between(10, 14), look: i % 3, turn: random() * 6 };
        }),
        rays: many(between(11, 17), () => ({ at: 0.2 + random() * 0.3, angle: random() * Math.PI * 2, reach: between(1.2, 2.9), width: between(0.03, 0.075), lasts: between(3, 6), jagged: false })),
      });
    // A reactor letting go: everything drawn in, then a cold blue bubble with arcs crawling over the ground.
    case 'plasma':
      return done(big, 13, {
        flashes: [flash(0, 0, 0, 0.5, 0.5, 1.5, 0.5), flash(1.5, 0, 0, 1.7, 1, 0.3, 3), flash(2.4, 0, 0, 0.8, 0.5, 1, 7)],
        waves: [wave(1.6, 0, 0, 2.6, 6, 1), wave(2.3, 0, 0, 3.4, 7, 0.55), wave(3.2, 0, 0, 1.6, 6, 0.5)],
        puffs: burst(11, 1.6, 0, 0, 0.8, 5, 10.5),
        rays: many(between(8, 12), (i) => ({ at: 1.7 + i * 0.32, angle: random() * Math.PI * 2, reach: between(1.1, 2.4), width: 0.03, lasts: between(1.6, 2.8), jagged: true })),
      });
    // Not one blast but a fire that took hold: it swells, breathes and trails a long plume downwind.
    case 'inferno':
      return done(big * 0.9, 25, {
        flashes: [flash(0, 0, 0, 1, 0.6, 0.9, 3), ...many(5, (i) => flash(3 + i * 2.7 + random(), between(-0.5, 0.5), between(-0.5, 0.5), between(0.6, 0.9), between(0.3, 0.5), 1.1, 3.2))],
        waves: [wave(0.6, 0, 0, 2.2, 6, 0.5)],
        puffs: many(26, (i) => {
          const d = between(0.5, 1.4), a = breeze + between(-0.35, 0.35), size = between(0.6, 0.95);
          return { at: i * 0.5, x: between(-0.32, 0.32), y: between(-0.32, 0.32), dx: Math.cos(a) * d, dy: Math.sin(a) * d, from: size * 0.45, to: size, burns: between(3, 5), lasts: between(9, 11.5), look: i % 3, turn: random() * 6 };
        }),
        rays: [],
      });
  }
}

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (v: number): number => clamp(v) ** 2 * (3 - 2 * clamp(v));
/** Fast at first, ever slower: how a blast spreads. */
const spread = (p: number): number => clamp(p) ** 0.42;

/** How bright a flash is `t` seconds into the blast, 0 to its power. */
export function flashLevel({ at, rise, fall, power }: Flash, t: number): number {
  const age = t - at;
  if (age <= 0 || age >= rise + fall) return 0;
  return power * (age < rise ? smooth(age / rise) : (1 - (age - rise) / fall) ** 2.2);
}

/** A different kind from the last one. */
export function nextKind(last: GroundBlastKind | undefined, random: () => number): GroundBlastKind {
  const others = GROUND_BLASTS.filter((k) => k !== last);
  return others[Math.floor(random() * others.length)];
}

const css = (c: number, alpha: number): string => `rgba(${c >> 16}, ${(c >> 8) & 255}, ${c & 255}, ${alpha})`;

/** Soft pictures in each colour, made when first asked for: the game's round glow, and three billows lit from the upper left. */
const pictures = new Map<string, HTMLCanvasElement>();
let white: HTMLCanvasElement | undefined;
function glow(colour: number): HTMLCanvasElement {
  const key = `glow ${colour}`;
  let cv = pictures.get(key);
  if (!cv) {
    white ??= makeGlowTexture();
    cv = document.createElement('canvas');
    cv.width = white.width;
    cv.height = white.height;
    const ctx = cv.getContext('2d')!;
    ctx.drawImage(white, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = css(colour, 1);
    ctx.fillRect(0, 0, cv.width, cv.height);
    pictures.set(key, cv);
  }
  return cv;
}
const BILLOW_PX = 96;
function billow(colour: number, look: number): HTMLCanvasElement {
  const key = `billow ${colour} ${look}`;
  let cv = pictures.get(key);
  if (!cv) {
    const n = BILLOW_PX;
    // Round lumps heaped on each other; the seed only depends on the look, so every colour of it has the same shape.
    let seed = look * 977 + 13;
    const roll = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const lumps = Array.from({ length: 26 }, () => {
      const a = roll() * Math.PI * 2, d = Math.sqrt(roll()) * 0.62;
      return [Math.cos(a) * d, Math.sin(a) * d, 0.16 + roll() * 0.2, roll() * 0.3];
    });
    const high = new Float32Array(n * n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const u = ((x + 0.5) / n) * 2 - 1, v = ((y + 0.5) / n) * 2 - 1;
        let h = 0;
        for (const [lx, ly, r, up] of lumps) {
          const d = ((u - lx) ** 2 + (v - ly) ** 2) / (r * r);
          if (d < 1) h = Math.max(h, up + Math.sqrt(1 - d) * r * 2.4);
        }
        high[y * n + x] = h;
      }
    }
    cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(n, n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = y * n + x;
        const towards = high[Math.max(0, y - 3) * n + Math.max(0, x - 3)];
        const lit = 0.78 + Math.max(-0.4, Math.min(0.75, (high[i] - towards) * 2.2));
        for (let k = 0; k < 3; k++) img.data[i * 4 + k] = ((colour >> (16 - k * 8)) & 255) * lit;
        img.data[i * 4 + 3] = 255 * smooth(high[i] / 0.34) * smooth((1 - Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2) / 0.3);
      }
    }
    ctx.putImageData(img, 0, 0);
    pictures.set(key, cv);
  }
  return cv;
}

/** Draws the blast on the ground, `t` seconds in, round (0, 0). */
function drawGround(ctx: CanvasRenderingContext2D, b: GroundBlast, t: number, steady: boolean): void {
  const R = b.radius;
  const [hot, warm, ember, smoke] = b.colours;
  const put = (cv: HTMLCanvasElement, x: number, y: number, r: number, alpha: number, turn = 0): void => {
    if (alpha <= 0.004 || r <= 0) return;
    ctx.globalAlpha = Math.min(1, alpha);
    if (turn) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(turn);
      ctx.drawImage(cv, -r, -r, r * 2, r * 2);
      ctx.restore();
    } else ctx.drawImage(cv, x - r, y - r, r * 2, r * 2);
  };
  // The light it throws on the ground round it.
  ctx.globalCompositeOperation = 'lighter';
  for (const f of b.flashes) put(glow(warm), f.x * R, f.y * R, BLAST_EXTENT * R * Math.min(1, 0.45 + f.size * 0.4) * 0.8, flashLevel(f, t) * 0.6);
  // Shockwaves: a bright lip with a thin haze of dust behind it.
  ctx.globalCompositeOperation = 'source-over';
  for (const w of b.waves) {
    const p = (t - w.at) / w.lasts;
    if (p <= 0 || p >= 1) continue;
    const r = w.reach * R * spread(p), fade = w.power * (1 - p) ** 1.3 * smooth(p / 0.06);
    const thick = Math.max(3, R * (0.05 + 0.1 * p));
    const x = w.x * R, y = w.y * R;
    const lip = ctx.createRadialGradient(x, y, Math.max(0, r - thick * 5), x, y, r + thick);
    lip.addColorStop(0, css(0xcdd9e6, 0));
    lip.addColorStop(0.6, css(0xcdd9e6, 0.12));
    lip.addColorStop(0.8, css(0xe6eef6, 0.62));
    lip.addColorStop(0.86, css(0xffffff, 0.8));
    lip.addColorStop(1, css(0xffffff, 0));
    ctx.globalAlpha = fade;
    ctx.fillStyle = lip;
    ctx.beginPath();
    ctx.arc(x, y, r + thick, 0, Math.PI * 2);
    ctx.fill();
  }
  // Smoke first, then the fire that is still showing through it.
  const place = (p: Puff): { x: number; y: number; r: number; age: number } => {
    const age = t - p.at, go = spread(age / p.lasts), blow = Math.max(0, age - p.burns * 0.4);
    return { x: (p.x + p.dx * go + b.wind[0] * blow) * R, y: (p.y + p.dy * go + b.wind[1] * blow) * R, r: (p.from + (p.to - p.from) * go) * R, age };
  };
  for (const p of b.puffs) {
    const { x, y, r, age } = place(p);
    if (age <= 0 || age >= p.lasts) continue;
    put(billow(smoke, p.look), x, y, r * 1.08, 0.85 * smooth(age / (p.burns * 0.6)) * smooth((1 - age / p.lasts) * 1.7), p.turn + age * 0.03);
  }
  for (const p of b.puffs) {
    const { x, y, r, age } = place(p);
    const heat = 1 - age / p.burns;
    if (age <= 0 || heat <= 0) continue;
    const turn = p.turn + age * 0.03, on = smooth(age / 0.35);
    put(billow(ember, p.look), x, y, r, on * smooth(heat * 2.2) * 0.95, turn);
    put(billow(warm, p.look), x, y, r * (0.55 + 0.4 * heat), on * smooth((heat - 0.25) * 1.9), turn);
    put(glow(hot), x, y, r * 0.95, on * smooth((heat - 0.5) * 2) * 0.8);
  }
  ctx.globalCompositeOperation = 'lighter';
  for (const ray of b.rays) {
    const p = (t - ray.at) / ray.lasts;
    if (p <= 0 || p >= 1) continue;
    const c = Math.cos(ray.angle), s = Math.sin(ray.angle);
    const head = ray.reach * R * spread(p), tail = ray.jagged ? R * 0.1 : head * (0.25 + 0.6 * p);
    ctx.lineCap = 'round';
    if (ray.jagged) {
      // An arc feels its way out, shifting slowly sideways; without flicker it keeps its shape.
      ctx.beginPath();
      ctx.moveTo(c * tail, s * tail);
      for (let i = 1; i <= 7; i++) {
        const d = tail + ((head - tail) * i) / 7;
        const off = Math.sin(i * 2.3 + ray.angle * 7 + (steady ? 0 : t * 1.7)) * R * 0.13 * (i / 7);
        ctx.lineTo(c * d - s * off, s * d + c * off);
      }
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.3;
      ctx.strokeStyle = css(warm, 1);
      ctx.lineWidth = ray.width * R * 3.4;
      ctx.stroke();
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.9;
      ctx.strokeStyle = css(hot, 1);
      ctx.lineWidth = Math.max(1, ray.width * R * 0.7);
      ctx.stroke();
    } else {
      const streak = ctx.createLinearGradient(c * tail, s * tail, c * head, s * head);
      streak.addColorStop(0, css(ember, 0));
      streak.addColorStop(1, css(p < 0.3 ? hot : warm, 1));
      ctx.globalAlpha = (1 - p) ** 1.4 * 0.85;
      ctx.strokeStyle = streak;
      ctx.lineWidth = Math.max(1, ray.width * R * (1 - 0.5 * p));
      ctx.beginPath();
      ctx.moveTo(c * tail, s * tail);
      ctx.lineTo(c * head, s * head);
      ctx.stroke();
    }
  }
  for (const f of b.flashes) {
    const level = flashLevel(f, t);
    put(glow(warm), f.x * R, f.y * R, f.size * R * 1.9, level * 0.7);
    put(glow(hot), f.x * R, f.y * R, f.size * R * (0.8 + 0.4 * level), level * 1.1);
  }
  ctx.globalAlpha = 1;
}

export interface BlastSky {
  /** `#menu-bg`: nothing runs while it is hidden. */
  readonly host: HTMLElement;
  readonly ground: HTMLElement;
  /** The lower cloud deck, its picture and the size it is tiled at; without it the light stays on the ground. */
  readonly clouds: HTMLElement;
  readonly cloudUrl: string | undefined;
  readonly cloudTile: number;
  /** How far the two layers reach past the screen, and how far they have drifted, px. */
  readonly pad: number;
  readonly groundOffset: () => { x: number; y: number };
  readonly cloudOffset: () => { x: number; y: number };
}
export interface SurfaceBlasts {
  /** Call after the backdrop was hidden or shown. */
  wake(): void;
  /** The view has cut to somewhere else: what was burning is not there. */
  clear(): void;
  /** Dev only: set off the next kind now, in view. */
  next(): void;
}

interface Live {
  readonly plan: GroundBlast;
  t: number;
  readonly fire: HTMLCanvasElement;
  readonly light: HTMLCanvasElement;
}

export function startSurfaceBlasts({ host, ground, clouds, cloudUrl, cloudTile, pad, groundOffset, cloudOffset }: BlastSky): SurfaceBlasts {
  const live: Live[] = [];
  let timer: number | undefined;
  let frame: number | undefined;
  let last = 0;
  let before: GroundBlastKind | undefined;
  let turn = 0;
  let started = false;
  let cloud: HTMLImageElement | undefined;
  if (cloudUrl) {
    const img = new Image();
    img.onload = () => (cloud = img);
    img.src = cloudUrl;
  }
  const running = (): boolean => !host.hidden && !document.hidden && !menuStill();
  const between = ([lo, hi]: readonly [number, number]): number => lo + Math.random() * (hi - lo);

  const canvasOf = (parent: HTMLElement, size: number, density: number): HTMLCanvasElement => {
    const cv = document.createElement('canvas');
    cv.className = 'menu-bg-blast';
    cv.width = cv.height = Math.ceil(size * density);
    cv.style.width = cv.style.height = `${size}px`;
    parent.append(cv);
    return cv;
  };
  const remove = (one: Live): void => {
    one.fire.remove();
    one.light.remove();
    live.splice(live.indexOf(one), 1);
  };
  const clear = (): void => {
    for (const one of [...live]) remove(one);
  };
  /** The clouds over it, lit from below: its light, cut out to the shape of the cloud, with a little bloom in the open air. */
  const drawLight = ({ plan, t, fire, light }: Live): void => {
    const level = plan.flashes.reduce((sum, f) => sum + flashLevel(f, t), 0);
    light.hidden = level < 0.01;
    if (light.hidden) return;
    const size = light.width, half = size / 2, R = plan.radius / 2; // drawn at half size: it is all soft
    const at = groundOffset(), over = cloudOffset();
    const middle = parseFloat(fire.style.width) / 2;
    const left = Math.round(parseFloat(fire.style.left) + middle + at.x - over.x - size);
    const top = Math.round(parseFloat(fire.style.top) + middle + at.y - over.y - size);
    light.style.left = `${left}px`;
    light.style.top = `${top}px`;
    const ctx = light.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, size, size);
    const shine = (reach: number, strength: number): void => {
      for (const f of plan.flashes) {
        const a = flashLevel(f, t) * strength;
        if (a <= 0.004) continue;
        const r = Math.min(half, reach * R * (0.5 + 0.5 * f.size)), x = half + f.x * R, y = half + f.y * R;
        ctx.globalAlpha = Math.min(1, a);
        ctx.drawImage(glow(plan.colours[1]), x - r, y - r, r * 2, r * 2);
        ctx.globalAlpha = Math.min(1, a * 0.8);
        ctx.drawImage(glow(plan.colours[0]), x - r * 0.6, y - r * 0.6, r * 1.2, r * 1.2);
      }
    };
    shine(LIGHT_EXTENT, 1.5);
    if (cloud) {
      const pattern = ctx.createPattern(cloud, 'repeat')!;
      const k = cloudTile / cloud.width / 2;
      const wrap = (v: number): number => -(((v % cloudTile) + cloudTile) % cloudTile) / 2;
      pattern.setTransform(new DOMMatrix([k, 0, 0, k, wrap(left), wrap(top)]));
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, size, size);
      ctx.globalCompositeOperation = 'source-over';
    }
    shine(2.4, 0.4);
  };
  const tick = (now: number): void => {
    frame = undefined;
    if (!running()) return clear();
    if (now - last >= FRAME_MS - 4) {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      for (const one of [...live]) {
        one.t += dt;
        if (one.t >= one.plan.lasts) {
          remove(one);
          continue;
        }
        const ctx = one.fire.getContext('2d')!;
        const half = one.fire.width / 2;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, one.fire.width, one.fire.height);
        ctx.setTransform(1, 0, 0, 1, half, half);
        drawGround(ctx, one.plan, one.t, !flickerAllowed());
        drawLight(one);
      }
    }
    if (live.length) frame = requestAnimationFrame(tick);
  };
  const setOff = (kind: GroundBlastKind): void => {
    before = kind;
    const plan = planBlast(kind, Math.random);
    const w = window.innerWidth, h = window.innerHeight;
    // To one side or the other: the menu covers the middle.
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = w / 2 + side * w * (0.18 + Math.random() * 0.26), y = h * (0.12 + Math.random() * 0.76);
    const size = Math.ceil(plan.radius * BLAST_EXTENT) * 2;
    const fire = canvasOf(ground, size, 1);
    const at = groundOffset();
    fire.style.left = `${Math.round(pad - at.x + x - size / 2)}px`;
    fire.style.top = `${Math.round(pad - at.y + y - size / 2)}px`;
    live.push({ plan, t: 0, fire, light: canvasOf(clouds, Math.ceil(plan.radius * LIGHT_EXTENT) * 2, 0.5) });
    if (frame === undefined) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
  const schedule = (gap: readonly [number, number]): void => {
    timer = window.setTimeout(() => {
      timer = undefined;
      if (!running()) return; // wake() starts it again
      if (live.length < MOST) setOff(nextKind(before, Math.random));
      schedule(GAP_S);
    }, between(gap) * 1000);
  };
  const wake = (): void => {
    if (!running()) {
      window.clearTimeout(timer);
      timer = undefined;
      clear();
    } else if (timer === undefined) {
      schedule(started ? GAP_S : FIRST_S);
      started = true;
    }
  };
  document.addEventListener('visibilitychange', wake);
  onMenuDetailChange(wake);
  wake();
  return {
    wake,
    clear,
    next() {
      if (!running()) return;
      if (live.length > MOST) remove(live[0]);
      setOff(GROUND_BLASTS[turn++ % GROUND_BLASTS.length]);
    },
  };
}
