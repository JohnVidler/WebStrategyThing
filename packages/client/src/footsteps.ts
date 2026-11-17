/**
 * Looks only: what a walking mech leaves behind. Every foot that comes down presses a footprint into the ground
 * (faint and short-lived on dry ground, dark and lasting in the wet) and now and then lands hard enough to throw up
 * dust and send a ring out across the ground. Nothing here is a game rule. Prints and rings live in fixed rings of
 * slots (no allocation per step); a full ring reuses the oldest.
 */

/** Footprints kept, and how long one lasts on dry and on soaked ground (ms). */
export const PRINT_CAP = 600;
export const PRINT_DRY_MS = 6000;
export const PRINT_WET_MS = 30000;
/** Darkest alpha of a print on dry and on soaked ground, and its colour. */
export const PRINT_DRY_ALPHA = 0.16;
export const PRINT_WET_ALPHA = 0.45;
export const PRINT_COLOUR = 0x2e2418;
/** Impact rings kept, how long one takes to fade (ms), and its colour. */
export const RING_CAP = 48;
export const RING_MS = 450;
export const RING_COLOUR = 0xd8cdb8;
const LEVELS = 3;

/** The little of a Pixi Graphics that `draw` uses. */
export interface PrintPen {
  poly(points: number[]): unknown;
  fill(s: { color: number; alpha: number }): unknown;
  circle(x: number, y: number, r: number): unknown;
  stroke(s: { width: number; color: number; alpha: number }): unknown;
}

/** Chance (0..1) that a foot of a hull of this tier (0 micro .. 5 colossus) lands hard enough to throw up dust. */
export function impactChance(size: number): number {
  return 0.1 + 0.08 * Math.max(0, Math.min(5, size));
}

/** Darkness of a print (0..1 of PRINT_WET_ALPHA) at this wetness (0..100): faint when dry, full when soaked. */
export function printDarkness(wet: number): number {
  const w = Math.max(0, Math.min(100, wet)) / 100;
  return (PRINT_DRY_ALPHA + (PRINT_WET_ALPHA - PRINT_DRY_ALPHA) * w) / PRINT_WET_ALPHA;
}

export class Footsteps {
  private readonly x = new Float32Array(PRINT_CAP);
  private readonly y = new Float32Array(PRINT_CAP);
  /** Direction the foot points, and its half width and half length (tiles). */
  private readonly ang = new Float32Array(PRINT_CAP);
  private readonly hw = new Float32Array(PRINT_CAP);
  private readonly hl = new Float32Array(PRINT_CAP);
  private readonly dark = new Float32Array(PRINT_CAP);
  private readonly wet = new Float32Array(PRINT_CAP);
  private readonly born = new Float64Array(PRINT_CAP);
  private next = 0;

  private readonly rx = new Float32Array(RING_CAP);
  private readonly ry = new Float32Array(RING_CAP);
  private readonly rr = new Float32Array(RING_CAP);
  private readonly rborn = new Float64Array(RING_CAP);
  private rnext = 0;

  get prints(): number {
    let n = 0;
    for (let i = 0; i < PRINT_CAP; i++) if (this.born[i] > 0) n++;
    return n;
  }

  get rings(): number {
    let n = 0;
    for (let i = 0; i < RING_CAP; i++) if (this.rborn[i] > 0) n++;
    return n;
  }

  clear(): void {
    this.born.fill(0);
    this.rborn.fill(0);
    this.next = 0;
    this.rnext = 0;
  }

  /** A foot comes down at (x, y) tiles, pointing along `angle` (radians, the direction of the foot's length); `hw`/`hl` are its half width and length in tiles; `wet` is 0..100. */
  print(x: number, y: number, angle: number, hw: number, hl: number, wet: number, now: number): void {
    const i = this.next;
    this.next = (i + 1) % PRINT_CAP;
    this.x[i] = x;
    this.y[i] = y;
    this.ang[i] = angle;
    this.hw[i] = hw;
    this.hl[i] = hl;
    this.dark[i] = printDarkness(wet);
    this.wet[i] = wet;
    this.born[i] = now;
  }

  /** A hard landing: a ring of `radius` tiles spreads out from (x, y). */
  impact(x: number, y: number, radius: number, now: number): void {
    const i = this.rnext;
    this.rnext = (i + 1) % RING_CAP;
    this.rx[i] = x;
    this.ry[i] = y;
    this.rr[i] = radius;
    this.rborn[i] = now;
  }

  /** Draws every live print (in a few steps of alpha) and ring onto `g` (cleared by the caller); pieces off screen are skipped. Returns how many were drawn. */
  draw(g: PrintPen, now: number, offX: number, offY: number, scale: number, screenW: number, screenH: number): number {
    let drawn = 0;
    const pts = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let level = 1; level <= LEVELS; level++) {
      for (let i = 0; i < PRINT_CAP; i++) {
        if (this.born[i] <= 0) continue;
        const life = PRINT_DRY_MS + (PRINT_WET_MS - PRINT_DRY_MS) * Math.min(1, this.wet[i] / 80);
        const age = (now - this.born[i]) / life;
        if (age >= 1) {
          if (level === 1) this.born[i] = 0;
          continue;
        }
        const strength = (1 - age) * (1 - age) * this.dark[i];
        if (Math.max(1, Math.ceil(strength * LEVELS)) !== level) continue;
        const sx = offX + this.x[i] * scale, sy = offY + this.y[i] * scale;
        if (sx < -30 || sy < -30 || sx > screenW + 30 || sy > screenH + 30) continue;
        const dx = Math.cos(this.ang[i]), dy = Math.sin(this.ang[i]);
        const l = this.hl[i] * scale, w = this.hw[i] * scale;
        // A pad slightly narrower at the toe.
        pts[0] = sx + dx * l - dy * w * 0.8; pts[1] = sy + dy * l + dx * w * 0.8;
        pts[2] = sx + dx * l + dy * w * 0.8; pts[3] = sy + dy * l - dx * w * 0.8;
        pts[4] = sx - dx * l + dy * w; pts[5] = sy - dy * l - dx * w;
        pts[6] = sx - dx * l - dy * w; pts[7] = sy - dy * l + dx * w;
        g.poly(pts);
        drawn++;
        // One fill per print keeps the code simple; prints are few and flat.
        g.fill({ color: PRINT_COLOUR, alpha: (PRINT_WET_ALPHA * level) / LEVELS });
      }
    }
    for (let i = 0; i < RING_CAP; i++) {
      if (this.rborn[i] <= 0) continue;
      const age = (now - this.rborn[i]) / RING_MS;
      if (age >= 1) {
        this.rborn[i] = 0;
        continue;
      }
      g.circle(offX + this.rx[i] * scale, offY + this.ry[i] * scale, this.rr[i] * scale * (0.35 + 0.65 * age));
      g.stroke({ width: Math.max(1, 2.5 * (1 - age)), color: RING_COLOUR, alpha: 0.5 * (1 - age) });
      drawn++;
    }
    return drawn;
  }
}
