/**
 * Where moving things are drawn between server ticks. The server sends ten positions a second and they arrive unevenly, so
 * things are drawn against a steady estimate of the server's clock (`TickClock`) rather than from when each tick happened to
 * arrive. When a tick is late, units go on along a guess (`MotionPlan`) for a short while; when the real position differs, the
 * difference fades out over a moment instead of showing as a jump. Drawing only: nothing here is sent to the server.
 */
import { PREDICT_TICKS, predictRoute, predictStraight, straying, TILE, type Mover, type Terrain } from '@wst/engine';

/** How long (ms) it takes a correction to shrink to about a third. */
const FADE_MS = 80;
/** A correction longer than this (tiles) is not eased: the thing was moved, or the picture is far behind. */
const SNAP_TILES = 3;
/** Ticks the clock looks back over for the quickest arrival. */
const WINDOW = 20;
/** This many ticks in a row, each later than the clock by LATE_TICKS, mean the server itself fell behind: the clock is set again from them. */
const LATE_RUN = 4;
const LATE_TICKS = 0.75;
/** Ticks needed before a slow server is told from a late tick, and the slowdown (share of a tick) that counts as one. */
const MIN_FIT = 8;
const MIN_DRIFT = 0.03;

/** Estimates when each tick was due from the quickest recent arrival, so one late tick does not move the clock. */
export class TickClock {
  private readonly lateness = new Float64Array(WINDOW);
  private count = 0;
  private lateRun = 0;
  private offset = 0;
  /** How much longer than `tickMs` (ms) the server is taking over each tick, when it cannot keep up. */
  private drift = 0;
  private tick = -1;
  /** Time stands still (the server repeats a tick number while the match is paused). */
  held = false;

  constructor(public tickMs = 100) {}

  reset(): void {
    this.count = 0;
    this.lateRun = 0;
    this.drift = 0;
    this.tick = -1;
    this.held = false;
  }

  arrive(tick: number, now: number): void {
    if (tick === this.tick) {
      // Paused: the time that passes says nothing about the link, so start again when the ticks do.
      this.held = true;
      this.count = 0;
      this.lateRun = 0;
      return;
    }
    if (tick < this.tick) this.reset();
    this.held = false;
    this.tick = tick;
    const late = now - tick * this.tickMs;
    this.lateRun = this.count > 0 && late - this.offset - this.drift > LATE_TICKS * this.tickMs ? this.lateRun + 1 : 0;
    this.lateness[this.count++ % WINDOW] = late;
    // Late by about the same each time: the server lost time once. Later each time: it is slow, which `fit` measures.
    if (this.lateRun >= LATE_RUN && this.ago(0) - this.ago(LATE_RUN - 1) < 0.4 * this.tickMs) {
      let least = Infinity;
      for (let i = 0; i < LATE_RUN; i++) least = Math.min(least, this.ago(i));
      this.lateness[0] = least;
      this.count = 1;
      this.lateRun = 0;
    }
    this.fit();
  }

  /** Sets `drift` and `offset` from the ticks in the window. */
  private fit(): void {
    const n = Math.min(this.count, WINDOW);
    const half = n >> 1;
    this.drift = 0;
    if (n >= MIN_FIT) {
      // The quickest arrival of the older half against that of the newer: jitter cancels out, a slow server does not.
      let older = Infinity, newer = Infinity;
      for (let i = 0; i < half; i++) newer = Math.min(newer, this.ago(i));
      for (let i = half; i < half * 2; i++) older = Math.min(older, this.ago(i));
      const d = (newer - older) / half;
      if (d > MIN_DRIFT * this.tickMs) this.drift = Math.min(d, this.tickMs);
    }
    let least = Infinity;
    for (let i = 0; i < n; i++) least = Math.min(least, this.ago(i) + i * this.drift);
    this.offset = least;
  }

  /** How late the tick `i` before the latest was. */
  private ago(i: number): number {
    return this.lateness[(this.count - 1 - i) % WINDOW];
  }

  /** Ticks since the latest tick was due: 0 to 1 while things move to its positions, above 1 when the next one is late. */
  phase(now: number): number {
    if (this.tick < 0) return 1;
    const p = Math.max(0, (now - this.offset - this.tick * this.tickMs) / (this.tickMs + this.drift));
    return this.held ? Math.min(1, p) : p;
  }
}

/** Guesses the next positions of `e` in tiles into `out` ([x1, y1, x2, y2]) and returns how many ticks ahead they may be used (0: do not guess). */
export type MotionPlan = (e: number, motion: Motion, out: Float64Array) => number;

/** Told how far off the guesses on screen were, when the tick they stood in for arrives: how many things, the sum and the largest (tiles). */
export type MissReport = (count: number, sum: number, worst: number) => void;

const grow = (a: Float32Array, n: number): Float32Array<ArrayBuffer> => {
  const b = new Float32Array(n);
  b.set(a);
  return b;
};

export class Motion {
  readonly clock = new TickClock();
  /** Tile positions at the latest tick, and at the one before. */
  curX = new Float32Array(1024);
  curY = new Float32Array(1024);
  prevX = new Float32Array(1024);
  prevY = new Float32Array(1024);
  /** The move made in the tick before the latest (tiles): with the latest move it gives the turn. */
  wasX = new Float32Array(1024);
  wasY = new Float32Array(1024);
  /** Where things were drawn when the latest tick arrived (used only while it is taken in). */
  private drawnX = new Float32Array(1024);
  private drawnY = new Float32Array(1024);
  /** The correction made at the latest tick, which fades out. */
  private errX = new Float32Array(1024);
  private errY = new Float32Array(1024);
  /** Guessed positions (PREDICT_TICKS pairs each), how far they may be used, and the tick they were made for. */
  private ahead = new Float32Array(1024 * PREDICT_TICKS * 2);
  private reach = new Float32Array(1024);
  private madeFor = new Float64Array(1024).fill(-1);
  private serial = 0;
  private readonly out = new Float64Array(PREDICT_TICKS * 2);
  private syncedAt = 0;
  private fade = 0;
  /** `clock.phase` at the last `frame` or tick. */
  phase = 1;

  constructor(
    private readonly plan: MotionPlan,
    private readonly report?: MissReport,
  ) {}

  /** How far things are between the last two ticks, 0 to 1: for what is only eased and never guessed. */
  get alpha(): number {
    return this.phase < 1 ? this.phase : 1;
  }

  ensure(n: number): void {
    if (this.curX.length >= n) return;
    this.curX = grow(this.curX, n);
    this.curY = grow(this.curY, n);
    this.prevX = grow(this.prevX, n);
    this.prevY = grow(this.prevY, n);
    this.wasX = grow(this.wasX, n);
    this.wasY = grow(this.wasY, n);
    this.drawnX = grow(this.drawnX, n);
    this.drawnY = grow(this.drawnY, n);
    this.errX = grow(this.errX, n);
    this.errY = grow(this.errY, n);
    this.ahead = grow(this.ahead, n * PREDICT_TICKS * 2);
    this.reach = grow(this.reach, n);
    const made = new Float64Array(n).fill(-1);
    made.set(this.madeFor);
    this.madeFor = made;
  }

  /** Start of a drawn frame. */
  frame(now: number): void {
    this.phase = this.clock.phase(now);
    this.fade = Math.exp(-(now - this.syncedAt) / FADE_MS);
  }

  /** A tick arrived: call `leave` for everything followed, then `place` for what moved, then `settle` with the tick and `join` for everything followed. */
  begin(now: number): void {
    this.frame(now);
    this.missed = 0;
    this.missSum = 0;
    this.missWorst = 0;
  }

  private missed = 0;
  private missSum = 0;
  private missWorst = 0;
  private latePhase = false;

  /** Notes where `e` is drawn now, and makes its latest position the one it comes from. */
  leave(e: number): void {
    this.drawnX[e] = this.x(e);
    this.drawnY[e] = this.y(e);
    this.wasX[e] = this.curX[e] - this.prevX[e];
    this.wasY[e] = this.curY[e] - this.prevY[e];
    this.prevX[e] = this.curX[e];
    this.prevY[e] = this.curY[e];
  }

  /** Something new (or not followed before) stands here. */
  start(e: number, x: number, y: number): void {
    this.curX[e] = this.prevX[e] = this.drawnX[e] = x;
    this.curY[e] = this.prevY[e] = this.drawnY[e] = y;
    this.wasX[e] = this.wasY[e] = this.errX[e] = this.errY[e] = 0;
    this.madeFor[e] = -1;
  }

  /** All of this tick's positions are placed: moves the clock on. */
  settle(tick: number, now: number): void {
    this.latePhase = this.phase > 1;
    this.clock.arrive(tick, now);
    this.serial++;
    this.phase = this.clock.phase(now);
  }

  /** Works out how far the drawn position is from where the new tick puts `e`: that is what fades. */
  join(e: number): void {
    const drawnX = this.drawnX[e], drawnY = this.drawnY[e];
    if (this.curX[e] === this.prevX[e] && this.curY[e] === this.prevY[e] && drawnX === this.curX[e] && drawnY === this.curY[e]) {
      this.errX[e] = this.errY[e] = 0;
      return;
    }
    this.fade = 0;
    let dx = drawnX - this.x(e), dy = drawnY - this.y(e);
    const off = Math.sqrt(dx * dx + dy * dy);
    if (this.latePhase && this.reach[e] > 0 && this.madeFor[e] === this.serial - 1 && off <= SNAP_TILES) {
      this.missed++;
      this.missSum += off;
      if (off > this.missWorst) this.missWorst = off;
    }
    if (off > SNAP_TILES) dx = dy = 0;
    this.errX[e] = dx;
    this.errY[e] = dy;
  }

  /** Every followed thing has been joined. */
  end(now: number): void {
    this.syncedAt = now;
    this.fade = 1;
    if (this.missed > 0) this.report?.(this.missed, this.missSum, this.missWorst);
  }

  /** Where `e` is drawn, in tiles. */
  x(e: number): number {
    return this.at(e, this.prevX[e], this.curX[e], 0) + this.errX[e] * this.fade;
  }

  y(e: number): number {
    return this.at(e, this.prevY[e], this.curY[e], 1) + this.errY[e] * this.fade;
  }

  /** The way `e` is guessed to be going while a tick is late, or undefined when it is not being guessed. Radians, along +x at 0. */
  heading(e: number): number | undefined {
    if (this.phase <= 1 || this.still(e) || this.planned(e) <= 0) return undefined;
    const o = e * PREDICT_TICKS * 2;
    const late = Math.min(this.phase - 1, this.reach[e]) > 1;
    const dx = late ? this.ahead[o + 2] - this.ahead[o] : this.ahead[o] - this.curX[e];
    const dy = late ? this.ahead[o + 3] - this.ahead[o + 1] : this.ahead[o + 1] - this.curY[e];
    return dx * dx + dy * dy > 1e-6 ? Math.atan2(dy, dx) : undefined;
  }

  private still(e: number): boolean {
    return this.curX[e] === this.prevX[e] && this.curY[e] === this.prevY[e];
  }

  private at(e: number, prev: number, cur: number, axis: 0 | 1): number {
    if (this.phase <= 1) return prev + (cur - prev) * this.phase;
    // What did not move in the last tick is not guessed to start.
    if (this.still(e)) return cur;
    const q = Math.min(this.phase - 1, this.planned(e));
    if (q <= 0) return cur;
    const o = e * PREDICT_TICKS * 2 + axis;
    const one = this.ahead[o];
    return q <= 1 ? cur + (one - cur) * q : one + (this.ahead[o + 2] - one) * (Math.min(q, PREDICT_TICKS) - 1);
  }

  /** Makes the guess for `e` the first time this tick needs it; returns how far it may be used. */
  private planned(e: number): number {
    if (this.madeFor[e] !== this.serial) {
      this.madeFor[e] = this.serial;
      this.reach[e] = this.plan(e, this, this.out);
      if (this.reach[e] > 0) this.ahead.set(this.out, e * PREDICT_TICKS * 2);
    }
    return this.reach[e];
  }
}

/** The next waypoints of an own unit in sub-tile units [x, y, ...]; `more`: the route goes on past them. */
export interface UnitRoute {
  readonly points: readonly number[];
  readonly more: boolean;
}

/** What the guesses read of the match. */
export interface PlanSource {
  terrain(): Terrain;
  stats(e: number): (Mover & { readonly flying: boolean; readonly structure: boolean }) | undefined;
  /** An own unit's route, or null when it is not going anywhere; undefined for units whose routes are not known (everyone else's). */
  route(e: number): UnitRoute | null | undefined;
}

/**
 * The guess for every kind of unit: own ground units along their route, others straight on over ground they can enter, flyers
 * straight on. Things that are not units are never guessed. (Measured and left out: carrying on a flyer's curve, no better than
 * straight; guessing less far for others' units, which only froze them more.)
 */
export function unitPlan(source: PlanSource): MotionPlan {
  return (e, m, out) => {
    const s = source.stats(e);
    if (!s || s.structure) return 0;
    const x = m.curX[e] * TILE, y = m.curY[e] * TILE;
    const dx = x - m.prevX[e] * TILE, dy = y - m.prevY[e] * TILE;
    const route = s.flying ? undefined : source.route(e);
    if (route === null) return 0; // it is where it was going
    if (s.flying) {
      for (let i = 0; i < PREDICT_TICKS; i++) {
        out[i * 2] = x + dx * (i + 1);
        out[i * 2 + 1] = y + dy * (i + 1);
      }
    } else if (route && !straying(x, y, m.wasX[e] * TILE, m.wasY[e] * TILE, dx, dy, route.points)) predictRoute(source.terrain(), s, x, y, dx, dy, route.points, route.more, out);
    else predictStraight(source.terrain(), s, x, y, dx, dy, out);
    for (let i = 0; i < out.length; i++) out[i] /= TILE;
    return PREDICT_TICKS;
  };
}
