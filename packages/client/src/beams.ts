import type { Graphics } from 'pixi.js';
import { drawIonBolt, ION_BOLT_MS } from './weaponFx';

/**
 * What the instant (hit-scan) weapons look like. The engine resolves these shots at once, so the effect is purely visual:
 * lasers are glowing beams with a bloom at the muzzle and a hot spot where they land, guns fire bright tracers that
 * cross the gap, flak is a string of dim puffs that ends in an air-burst (the burst itself is a `flak` blast).
 * Positions are screen pixels; `age` runs 0..1 over the shot's life.
 */
export type ShotKind = 'gun' | 'laser' | 'flak' | 'ion' | 'pd';

/** How long (ms) each kind of shot lasts on screen. */
export const SHOT_LIFE_MS: Record<ShotKind, number> = { gun: 160, laser: 260, flak: 220, ion: ION_BOLT_MS, pd: 540 };

/** The weapon kinds that are drawn as shots; anything else has its own effect (shells, missiles, tesla). */
export function shotKindOf(weapon: string | undefined): ShotKind {
  return weapon === 'laser' ? 'laser' : weapon === 'flak' ? 'flak' : weapon === 'ion' ? 'ion' : 'gun';
}

/** 0..1 strength of a shot from its damage: a light gun (5) is slight, a rotary gun (20) full. */
export const shotPower = (damage: number): number => Math.max(0.2, Math.min(1, damage / 20));

const WHITE = 0xffffff;
const TRACER = 0xfff2c0;
const FLAK_PUFF = 0xd8dde6;

/** Mixes a colour towards white by `k` (0..1), so a beam's inner glow is a paler shade of its owner's colour. */
export function paler(colour: number, k: number): number {
  const r = (colour >> 16) & 255, g = (colour >> 8) & 255, b = colour & 255;
  const m = (c: number) => Math.round(c + (255 - c) * k);
  return (m(r) << 16) | (m(g) << 8) | m(b);
}

/**
 * Draws one shot from (ax, ay) to (bx, by). `unit` is pixels per tile (sizes follow the zoom), `seed` varies the flicker
 * from shot to shot, `still` turns the flicker off (Reduce motion).
 */
export function drawShot(g: Graphics, kind: ShotKind, ax: number, ay: number, bx: number, by: number, age: number, colour: number, power: number, unit: number, seed: number, still: boolean): void {
  if (age < 0 || age >= 1) return;
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const nx = dx / len, ny = dy / len;
  const fade = 1 - age;
  if (kind === 'laser') drawLaser(g, ax, ay, bx, by, nx, ny, age, fade, colour, power, unit, seed, still);
  else if (kind === 'flak') drawFlakTrail(g, ax, ay, bx, by, len, nx, ny, age, fade, unit);
  else if (kind === 'ion') drawIonBolt(g, ax, ay, bx, by, age, seed, unit, still);
  else if (kind === 'pd') drawPointDefenceShot(g, ax, ay, len, nx, ny, age, unit, seed, still);
  else drawTracer(g, ax, ay, bx, by, len, nx, ny, age, fade, colour, power, unit, seed);
}

/** A beam: a wide soft halo, a coloured body, a pale inner glow and a white core, all thinning as it fades; bloom at both ends. */
function drawLaser(g: Graphics, ax: number, ay: number, bx: number, by: number, nx: number, ny: number, age: number, fade: number, colour: number, power: number, unit: number, seed: number, still: boolean): void {
  const flicker = still ? 1 : 0.88 + 0.12 * Math.sin(age * 70 + seed * 1.7);
  const w = Math.max(2, unit * 0.05) * (0.7 + 0.9 * power) * (1 - 0.5 * age) * flicker;
  const a = fade ** 1.4 * flicker;
  g.moveTo(ax, ay).lineTo(bx, by).stroke({ width: w * 6, color: colour, alpha: 0.1 * a, cap: 'round' });
  g.moveTo(ax, ay).lineTo(bx, by).stroke({ width: w * 3.2, color: colour, alpha: 0.24 * a, cap: 'round' });
  g.moveTo(ax, ay).lineTo(bx, by).stroke({ width: w * 1.7, color: paler(colour, 0.55), alpha: 0.7 * a, cap: 'round' });
  g.moveTo(ax, ay).lineTo(bx, by).stroke({ width: w * 0.7, color: WHITE, alpha: 0.95 * a, cap: 'round' });
  // Muzzle bloom, and a hot spot at the target with a ring that spreads from it.
  g.circle(ax, ay, w * 3).fill({ color: colour, alpha: 0.35 * a });
  g.circle(ax, ay, w * 1.4).fill({ color: WHITE, alpha: 0.9 * a });
  g.circle(bx, by, w * (3.5 + 2 * age)).fill({ color: colour, alpha: 0.3 * a });
  g.circle(bx, by, w * 1.7).fill({ color: WHITE, alpha: 0.9 * a });
  g.circle(bx, by, w * (2 + 7 * age)).stroke({ width: 1.2, color: paler(colour, 0.5), alpha: 0.7 * fade ** 2 });
  // Beads of light run down the beam, a little ahead of the fade.
  if (!still) {
    for (let i = 0; i < 3; i++) {
      const u = (age * 2.4 + i / 3 + (seed % 7) / 7) % 1;
      g.circle(ax + (bx - ax) * u, ay + (by - ay) * u, w * 0.9).fill({ color: WHITE, alpha: 0.7 * a });
    }
  }
}

/** How long (ms) the glance off a shield shows: it outlasts a quick tracer, so that it can be seen. */
export const DEFLECT_MS = 300;
/** The least angle (radians) between a glance and the way straight back out from the shield, so it never lies over the shot itself. */
const DEFLECT_SPLAY = 0.6;

/**
 * The heading (radians, screen) a shot travelling along (dx, dy) glances off in, from a shield whose outward normal there
 * is `normal`: mirrored in the arc, but never within `DEFLECT_SPLAY` of the normal (a square hit would go back up the beam).
 */
export function deflectHeading(dx: number, dy: number, normal: number, seed: number): number {
  const nx = Math.cos(normal), ny = Math.sin(normal);
  const dot = dx * nx + dy * ny;
  const rx = dx - 2 * dot * nx, ry = dy - 2 * dot * ny;
  const off = Math.atan2(nx * ry - ny * rx, nx * rx + ny * ry); // the reflection's angle from the normal
  const side = off > 0.05 ? 1 : off < -0.05 ? -1 : seed % 2 === 0 ? 1 : -1;
  return normal + side * Math.max(DEFLECT_SPLAY, Math.min(1.35, Math.abs(off)));
}

/** A stopped shot glancing off a shield at (x, y): short splinters of it fly out along `heading` and fade. `age` runs 0..1. */
export function drawDeflection(g: Graphics, x: number, y: number, heading: number, age: number, colour: number, power: number, unit: number): void {
  if (age < 0 || age >= 1) return;
  const fade = 1 - age;
  const w = Math.max(1.5, unit * 0.045) * (0.8 + 0.6 * power);
  const reach = unit * (1 + 0.9 * power);
  const run = 1 - fade * fade;
  for (let i = -1; i <= 1; i++) {
    const a = heading + i * 0.24;
    const len = reach * (i === 0 ? 1 : 0.6);
    const head = len * (0.25 + 0.75 * run), tail = len * run * 0.7;
    const c = Math.cos(a), s = Math.sin(a);
    g.moveTo(x + c * tail, y + s * tail).lineTo(x + c * head, y + s * head).stroke({ width: w * 2.6, color: colour, alpha: 0.3 * fade, cap: 'round' });
    g.moveTo(x + c * tail, y + s * tail).lineTo(x + c * head, y + s * head).stroke({ width: w * (i === 0 ? 1 : 0.7), color: paler(colour, 0.7), alpha: 0.95 * fade, cap: 'round' });
  }
  g.circle(x, y, w * 2.4 * fade).fill({ color: WHITE, alpha: 0.85 * fade });
}

/** Tracers: a bright streak with a hot head crosses the gap in the first half of the shot; a heavy gun sends two. */
function drawTracer(g: Graphics, ax: number, ay: number, bx: number, by: number, len: number, nx: number, ny: number, age: number, fade: number, colour: number, power: number, unit: number, seed: number): void {
  const w = Math.max(1.5, unit * 0.04) * (0.8 + 0.6 * power);
  const streak = Math.min(len, unit * (0.5 + 0.9 * power));
  const count = power > 0.7 ? 2 : 1;
  // A faint trail in the owner's colour along the whole line, so the direction of fire reads.
  g.moveTo(ax, ay).lineTo(bx, by).stroke({ width: Math.max(1, w * 0.6), color: colour, alpha: 0.18 * fade });
  for (let k = 0; k < count; k++) {
    const u = Math.min(1, Math.max(0, (age - k * 0.1) / 0.55));
    if (u <= 0 || (u >= 1 && age > 0.75)) continue;
    const head = u * len;
    const tail = Math.max(0, head - streak);
    // The second tracer of a rotary gun runs a hair to one side.
    const off = k === 0 ? 0 : (seed % 2 === 0 ? 1 : -1) * w * 1.6;
    const ox = -ny * off, oy = nx * off;
    const hx = ax + nx * head + ox, hy = ay + ny * head + oy;
    const tx = ax + nx * tail + ox, ty = ay + ny * tail + oy;
    const a = u >= 1 ? fade * 2 : 1;
    g.moveTo(tx, ty).lineTo(hx, hy).stroke({ width: w * 3, color: colour, alpha: 0.28 * a, cap: 'round' });
    g.moveTo(tx, ty).lineTo(hx, hy).stroke({ width: w, color: TRACER, alpha: 0.95 * a, cap: 'round' });
    g.circle(hx, hy, w * 1.1).fill({ color: WHITE, alpha: 0.9 * a });
  }
  // Muzzle flash: a short hot puff and three spikes along the barrel in the first third of the shot.
  const flash = Math.max(0, 1 - age / 0.33);
  if (flash > 0) {
    const r = Math.max(3, unit * 0.14) * (0.8 + 0.5 * power);
    g.circle(ax, ay, r * flash).fill({ color: TRACER, alpha: 0.7 * flash });
    for (const s of [-0.35, 0, 0.35]) {
      const c = Math.cos(s), sn = Math.sin(s);
      g.moveTo(ax, ay).lineTo(ax + (nx * c - ny * sn) * r * 2.4 * flash, ay + (nx * sn + ny * c) * r * 2.4 * flash).stroke({ width: Math.max(1.2, w * 0.8), color: WHITE, alpha: 0.8 * flash, cap: 'round' });
    }
  }
  // Impact flash where the first tracer lands.
  const hit = Math.max(0, 1 - Math.abs(age - 0.55) / 0.2);
  if (hit > 0) g.circle(bx, by, Math.max(2.5, unit * 0.1) * (0.8 + 0.5 * power) * (0.6 + 0.6 * hit)).fill({ color: TRACER, alpha: 0.65 * hit });
}

/**
 * Point defence, as a rotary anti-missile gun (C-RAM): a hose of orange tracers. A burst outlasts the gun's cooldown, so a
 * gun that keeps engaging shows one unbroken stream, and because both ends are read again each frame it sweeps as the
 * target moves. Some rounds go past and burst in the air. All the rounds share two strokes, to stay cheap.
 */
export const PD_ROUNDS = 10;
const PD_TRACER = 0xff8a2a;
const PD_CORE = 0xffe9a8;
/** Shares of the burst's life: the gun fires for this long, and a round takes this long to reach the target. */
const PD_FIRING = 0.65;
const PD_FLIGHT = 0.24;
/** A steady pseudo-random 0..1 for round `i` of a burst, so that nothing jumps between frames. */
const jitter = (seed: number, i: number): number => (((seed + 1) * 7919 + i * 104729) % 997) / 997;

function drawPointDefenceShot(g: Graphics, ax: number, ay: number, len: number, nx: number, ny: number, age: number, unit: number, seed: number, still: boolean): void {
  const w = Math.max(1.3, unit * 0.026);
  const streak = Math.min(len * 0.5, unit * 0.36);
  const bursts: number[] = []; // x, y, radius of the rounds that went past and burst
  // Two passes over the same rounds: the wide glow, then the hot core.
  for (let pass = 0; pass < 2; pass++) {
    let any = false;
    for (let i = 0; i < PD_ROUNDS; i++) {
      const u = (age - (i / PD_ROUNDS) * PD_FIRING) / PD_FLIGHT; // 0 at the muzzle, 1 at the target
      if (u <= 0) continue;
      const past = i % 3 === 0; // this one misses and flies on
      const reach = past ? 1.35 : 1;
      const spread = (jitter(seed, i) - 0.5) * 0.11;
      const dx = nx - ny * spread, dy = ny + nx * spread;
      if (u >= reach) {
        const since = (u - reach) / 0.7;
        if (pass === 0 && past && since < 1) bursts.push(ax + dx * len * reach, ay + dy * len * reach, since);
        continue;
      }
      const head = u * len, tail = Math.max(0, head - streak);
      // The rounds arc a little: up off the straight line in mid flight.
      const lift = (d: number) => Math.sin(Math.PI * Math.min(1, d / len)) * unit * 0.12;
      g.moveTo(ax + dx * tail, ay + dy * tail - lift(tail)).lineTo(ax + dx * head, ay + dy * head - lift(head));
      any = true;
    }
    if (any) g.stroke(pass === 0 ? { width: w * 2.8, color: PD_TRACER, alpha: 0.3, cap: 'round' } : { width: w, color: PD_CORE, alpha: 0.95, cap: 'round' });
  }
  for (let i = 0; i < bursts.length; i += 3) {
    const since = bursts[i + 2];
    g.circle(bursts[i], bursts[i + 1], w * (1 + 2.5 * since)).fill({ color: PD_TRACER, alpha: 0.6 * (1 - since) });
    g.circle(bursts[i], bursts[i + 1], w * 0.8).fill({ color: WHITE, alpha: 0.9 * (1 - since) });
  }
  // The muzzle flash of a gun that fires too fast to see each round: a flickering tongue while it shoots.
  if (age < PD_FIRING) {
    const flicker = still ? 1 : 0.7 + 0.6 * jitter(seed, Math.floor(age * 24));
    const r = Math.max(3, unit * 0.12) * flicker;
    g.circle(ax, ay, r).fill({ color: PD_TRACER, alpha: 0.65 });
    g.moveTo(ax, ay).lineTo(ax + nx * r * 2.6, ay + ny * r * 2.6).stroke({ width: r * 0.8, color: PD_CORE, alpha: 0.9, cap: 'round' });
  }
}

/** Flak: dim puffs strung along the line (the shell is hard to see), thinning as they go; the air-burst is a separate blast. */
function drawFlakTrail(g: Graphics, ax: number, ay: number, bx: number, by: number, len: number, nx: number, ny: number, age: number, fade: number, unit: number): void {
  const head = Math.min(1, age / 0.6) * len;
  const puffs = Math.max(3, Math.min(12, Math.round(len / (unit * 0.6))));
  for (let i = 0; i < puffs; i++) {
    const d = (i / puffs) * head;
    const life = Math.max(0, 1 - (age - (d / len) * 0.6) / 0.4);
    if (life <= 0) continue;
    g.circle(ax + nx * d, ay + ny * d, Math.max(1.5, unit * 0.06) * (0.6 + 0.8 * (1 - life))).fill({ color: FLAK_PUFF, alpha: 0.4 * life * fade });
  }
  g.circle(ax + nx * head, ay + ny * head, Math.max(1.5, unit * 0.05)).fill({ color: WHITE, alpha: 0.9 * fade });
}
