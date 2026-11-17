/**
 * Looks only: while it rains, ground vehicles leave muddy tyre and tank tracks that stay while the ground is wet and
 * dry out after it stops, and throw up small puffs of mud (the crystal dust pool, `CrystalDust`, in a muddy colour).
 * Nothing here is a game rule. Tracks are world positions in tiles, kept in a fixed ring; a full ring reuses the oldest.
 */

/** Track pieces kept, and the longest one lasts this long (ms) when the ground stays soaked. */
export const TRACK_CAP = 900;
export const TRACK_MS = 30000;
/** Dry ground lets a track last only this share of that. */
export const TRACK_DRY_SHARE = 0.2;
/** Wetness (0..100) below which no new tracks are laid, and the wetness that lays the darkest ones. */
export const TRACK_MIN_WET = 20;
export const TRACK_FULL_WET = 80;
/** A piece is laid after a vehicle has moved this far (tiles) from the last one; a jump longer than TRACK_JUMP starts a new trail instead. */
export const TRACK_STEP = 0.3;
export const TRACK_JUMP = 2.5;
/** Darkest alpha, the colour of the tracks, and of the mud they throw up. */
export const TRACK_ALPHA = 0.4;
export const TRACK_COLOUR = 0x2e2418;
export const MUD_COLOUR = 0x6b5842;
/** Mud puffs per tile driven, at full wetness (scaled by size). */
export const MUD_PER_TILE = 2.5;
const LEVELS = 4;

/** The little of a Pixi Graphics that `draw` uses. */
export interface TrackPen {
  moveTo(x: number, y: number): unknown;
  lineTo(x: number, y: number): unknown;
  stroke(s: { width: number; color: number; alpha: number; cap?: 'round' }): unknown;
}

export class MudTracks {
  private readonly x0 = new Float32Array(TRACK_CAP);
  private readonly y0 = new Float32Array(TRACK_CAP);
  private readonly x1 = new Float32Array(TRACK_CAP);
  private readonly y1 = new Float32Array(TRACK_CAP);
  /** Half the gap between the two tracks, and the width of one (tiles). */
  private readonly gauge = new Float32Array(TRACK_CAP);
  private readonly width = new Float32Array(TRACK_CAP);
  /** How dark it was laid, 0..1. */
  private readonly dark = new Float32Array(TRACK_CAP);
  private readonly born = new Float64Array(TRACK_CAP);
  private next = 0;
  /** Where each entity last left a piece (NaN: none). Grown on demand. */
  private lastX = new Float32Array(256).fill(NaN);
  private lastY = new Float32Array(256).fill(NaN);

  get alive(): number {
    let n = 0;
    for (let i = 0; i < TRACK_CAP; i++) if (this.born[i] > 0) n++;
    return n;
  }

  /** Forgets every track (a new match). */
  clear(): void {
    this.born.fill(0);
    this.lastX.fill(NaN);
    this.next = 0;
  }

  /** Forgets where an entity last left a track, so a reused id does not start a long streak. */
  forget(e: number): void {
    if (e < this.lastX.length) this.lastX[e] = NaN;
  }

  /** Darkness (0..1) of a new track at this wetness (0..100); 0 when too dry to lay any. */
  static darkness(wet: number): number {
    if (wet < TRACK_MIN_WET) return 0;
    return Math.min(1, 0.4 + (0.6 * (wet - TRACK_MIN_WET)) / (TRACK_FULL_WET - TRACK_MIN_WET));
  }

  /** `size`: the vehicle's width in tiles. Call each frame for a moving ground vehicle at (x, y) tiles; lays a piece once it has moved TRACK_STEP. */
  lay(e: number, x: number, y: number, size: number, wet: number, now: number): void {
    if (e >= this.lastX.length) {
      const n = Math.max(e + 1, this.lastX.length * 2);
      const grow = (a: Float32Array) => {
        const b = new Float32Array(n).fill(NaN);
        b.set(a);
        return b;
      };
      this.lastX = grow(this.lastX);
      this.lastY = grow(this.lastY);
    }
    const lx = this.lastX[e], ly = this.lastY[e];
    const d = Number.isNaN(lx) ? Infinity : Math.hypot(x - lx, y - ly);
    if (d < TRACK_STEP) return;
    this.lastX[e] = x;
    this.lastY[e] = y;
    const dark = MudTracks.darkness(wet);
    if (d > TRACK_JUMP || dark === 0) return;
    const i = this.next;
    this.next = (i + 1) % TRACK_CAP;
    this.x0[i] = lx;
    this.y0[i] = ly;
    this.x1[i] = x;
    this.y1[i] = y;
    this.gauge[i] = 0.3 * size;
    this.width[i] = 0.1 + 0.05 * size;
    this.dark[i] = dark;
    this.born[i] = now;
  }

  /**
   * Strokes every live piece onto `g` (cleared by the caller) in a few steps of alpha, so it is a handful of draws
   * however many there are. Pieces off the screen are skipped. `wet` (0..100) sets how long they last: they dry out
   * and fade within seconds once the rain stops. Returns how many were drawn.
   */
  draw(g: TrackPen, now: number, wet: number, offX: number, offY: number, scale: number, screenW: number, screenH: number): number {
    const life = TRACK_MS * (TRACK_DRY_SHARE + (1 - TRACK_DRY_SHARE) * Math.min(1, wet / TRACK_FULL_WET));
    let drawn = 0;
    for (let level = 1; level <= LEVELS; level++) {
      let any = false;
      let widest = 0;
      for (let i = 0; i < TRACK_CAP; i++) {
        if (this.born[i] <= 0) continue;
        const age = (now - this.born[i]) / life;
        if (age >= 1) {
          if (level === 1) this.born[i] = 0;
          continue;
        }
        const strength = (1 - age) * (1 - age) * this.dark[i]; // 0..1
        if (Math.max(1, Math.ceil(strength * LEVELS)) !== level) continue;
        const sx0 = offX + this.x0[i] * scale, sy0 = offY + this.y0[i] * scale, sx1 = offX + this.x1[i] * scale, sy1 = offY + this.y1[i] * scale;
        if ((sx0 < -20 && sx1 < -20) || (sy0 < -20 && sy1 < -20) || (sx0 > screenW + 20 && sx1 > screenW + 20) || (sy0 > screenH + 20 && sy1 > screenH + 20)) continue;
        const dx = sx1 - sx0, dy = sy1 - sy0;
        const len = Math.hypot(dx, dy) || 1;
        const px = (-dy / len) * this.gauge[i] * scale, py = (dx / len) * this.gauge[i] * scale;
        g.moveTo(sx0 + px, sy0 + py);
        g.lineTo(sx1 + px, sy1 + py);
        g.moveTo(sx0 - px, sy0 - py);
        g.lineTo(sx1 - px, sy1 - py);
        widest = Math.max(widest, this.width[i]);
        any = true;
        drawn++;
      }
      if (any) g.stroke({ width: Math.max(1.5, widest * scale), color: TRACK_COLOUR, alpha: (TRACK_ALPHA * level) / LEVELS, cap: 'round' });
    }
    return drawn;
  }
}
