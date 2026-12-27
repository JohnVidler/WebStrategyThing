/**
 * Network statistics for the page's server link, in the console as `net`: bytes and messages each way
 * with their current rates, tick arrival timing (mean and variance of the gap between tick frames),
 * and the faults seen (drops, refusals, errors, sends lost while closed, ticks the server numbered
 * but never delivered). Pure data with an injectable clock, so it can be tested; `connection.ts`
 * feeds it and `netGraph.ts` draws it. Setting `net.graph = true` shows the graph panel.
 */

/** Rates are measured over this window (ms), in buckets of BUCKET_MS. */
const WINDOW_MS = 1000;
const BUCKET_MS = 100;
const BUCKETS = WINDOW_MS / BUCKET_MS;
/** Tick gaps kept for the timing statistics. */
const TICK_SAMPLES = 100;
/** A gap longer than this is a pause or a stall, counted separately and left out of the timing statistics. */
const STALL_MS = 1000;
/** The prediction figures cover this long (ms), in PREDICTION_SLOTS parts. */
const PREDICTION_MS = 10_000;
const PREDICTION_SLOTS = 10;

/** Bytes and messages over the last second, from a ring of buckets: O(1) to record, O(10) to read. */
class Rate {
  private readonly bytes = new Float64Array(BUCKETS);
  private readonly count = new Float64Array(BUCKETS);
  private readonly stamp = new Float64Array(BUCKETS).fill(-1);

  add(n: number, now: number): void {
    const slot = Math.floor(now / BUCKET_MS);
    const i = slot % BUCKETS;
    if (this.stamp[i] !== slot) {
      this.stamp[i] = slot;
      this.bytes[i] = 0;
      this.count[i] = 0;
    }
    this.bytes[i] += n;
    this.count[i]++;
  }

  /** Per second, over the buckets still inside the window. */
  read(now: number): { bytes: number; messages: number } {
    const slot = Math.floor(now / BUCKET_MS);
    let b = 0;
    let c = 0;
    for (let i = 0; i < BUCKETS; i++) {
      if (slot - this.stamp[i] < BUCKETS && this.stamp[i] <= slot) {
        b += this.bytes[i];
        c += this.count[i];
      }
    }
    return { bytes: b, messages: c };
  }

  clear(): void {
    this.stamp.fill(-1);
  }
}

/** How well something is doing, best first. */
export type Grade = 'good' | 'fair' | 'poor';

/** A measure's bands: `good` and `fair` are [least, most]; anything outside `fair` is poor. `ideal` is what a perfect link gives. */
export interface Band {
  readonly ideal: number;
  readonly good: readonly [number, number];
  readonly fair: readonly [number, number];
}

/*
 * What to expect of a link to a server that sends TICK_RATE (10) ticks a second. The fair limits are where the drawing stops
 * hiding it: units are guessed for PREDICT_TICKS (2) ticks past the one they are moving to, so a gap of 300 ms starts to freeze them.
 * The data rate's are from a 200 a side battle: 3.3 kB a tick on average, 5.6 at most.
 */
export const BANDS = {
  /** A gap between two ticks (ms). */
  gap: { ideal: 100, good: [60, 140], fair: [0, 300] },
  /** Standard deviation of the gaps (ms). */
  jitter: { ideal: 0, good: [0, 15], fair: [0, 40] },
  /** Ticks arriving a second. */
  ticks: { ideal: 10, good: [9.5, 10.5], fair: [8, 12] },
  /** Data in (bytes a second): only a high rate says anything. */
  rateIn: { ideal: 0, good: [0, 40 * 1024], fair: [0, 80 * 1024] },
  /** How far units on screen were from where the late tick put them (tiles, mean). */
  miss: { ideal: 0, good: [0, 0.05], fair: [0, 0.25] },
  /** Share of frames drawn on a guess (percent): ordinary Wi-Fi is near 17, with nothing to see. */
  guessed: { ideal: 0, good: [0, 20], fair: [0, 50] },
} satisfies Record<string, Band>;

export function grade(v: number, band: Band): Grade {
  if (v >= band.good[0] && v <= band.good[1]) return 'good';
  return v >= band.fair[0] && v <= band.fair[1] ? 'fair' : 'poor';
}

/** How the guesses made while ticks were late turned out, over the last PREDICTION_MS or so. */
export interface PredictionStats {
  /** Percent of frames drawn while a tick was late. */
  readonly guessed: number;
  /** Units corrected, and how far off they were drawn (tiles): on average and at worst. */
  readonly corrections: number;
  readonly mean: number;
  readonly worst: number;
}

export interface TickTiming {
  /** The latest gap between tick frames (ms), and over the last 100 gaps: mean, variance (ms squared), standard deviation, shortest and longest. */
  readonly last: number;
  readonly mean: number;
  readonly variance: number;
  readonly stddev: number;
  readonly min: number;
  readonly max: number;
  readonly samples: number;
}

export class NetStats {
  bytesIn = 0;
  bytesOut = 0;
  /** Text (JSON) messages received and sent. */
  messagesIn = 0;
  messagesOut = 0;
  /** Tick frames received (binary) and their bytes (also counted in `bytesIn`). */
  ticksIn = 0;
  tickBytesIn = 0;
  /** Times the link was lost and is being retried; refusals (match full, no such room); socket errors. */
  drops = 0;
  refused = 0;
  errors = 0;
  /** Times the link came back after a drop. */
  reconnects = 0;
  /** Messages the page tried to send while the link was not open (they are lost). */
  droppedSends = 0;
  /** Ticks the server numbered that never arrived (a gap in tick numbers), and gaps over a second between tick frames. */
  missedTicks = 0;
  stalls = 0;
  /** `performance.now()` when the link last opened, or -1. */
  connectedAt = -1;

  private readonly inRate = new Rate();
  private readonly outRate = new Rate();
  private readonly gaps = new Float64Array(TICK_SAMPLES);
  private gapCount = 0;
  private gapHead = 0;
  /** The longest gap since `takeWorstGap`. */
  private worstGap = 0;
  /** Prediction figures by slot of time: the slot, frames, frames on a guess, units corrected, sum and largest of the corrections. */
  private readonly guess = Array.from({ length: PREDICTION_SLOTS }, () => ({ slot: -1, frames: 0, late: 0, count: 0, sum: 0, worst: 0 }));
  private lastTickAt = -1;
  private lastTickNumber = -1;
  private everOpened = false;
  private graphOn = false;
  private readonly graphListeners = new Set<(on: boolean) => void>();

  // ---- recording (called by connection.ts and main.ts)

  /** A text message arrived (`bytes` is its length). */
  recvText(bytes: number, now = performance.now()): void {
    this.bytesIn += bytes;
    this.messagesIn++;
    this.inRate.add(bytes, now);
  }

  /** A tick frame arrived. */
  recvTick(bytes: number, now = performance.now()): void {
    this.bytesIn += bytes;
    this.tickBytesIn += bytes;
    this.ticksIn++;
    this.inRate.add(bytes, now);
    if (this.lastTickAt >= 0) {
      const gap = now - this.lastTickAt;
      if (gap > this.worstGap) this.worstGap = gap;
      if (gap > STALL_MS) this.stalls++;
      else {
        this.gaps[this.gapHead] = gap;
        this.gapHead = (this.gapHead + 1) % TICK_SAMPLES;
        if (this.gapCount < TICK_SAMPLES) this.gapCount++;
      }
    }
    this.lastTickAt = now;
  }

  /** The tick number a frame carried: a jump of more than one counts the ones in between as missed. */
  tickNumber(n: number): void {
    if (this.lastTickNumber >= 0 && n > this.lastTickNumber + 1) this.missedTicks += n - this.lastTickNumber - 1;
    this.lastTickNumber = n;
  }

  /** A frame was drawn; `late`: its units stood where they were guessed to be, a tick being overdue. */
  frame(late: boolean, now = performance.now()): void {
    const g = this.guessSlot(now);
    g.frames++;
    if (late) g.late++;
  }

  /** A late tick arrived: `count` units had been guessed, and were `sum` tiles off in all and `worst` at most. */
  corrected(count: number, sum: number, worst: number, now = performance.now()): void {
    const g = this.guessSlot(now);
    g.count += count;
    g.sum += sum;
    if (worst > g.worst) g.worst = worst;
  }

  private guessSlot(now: number): (typeof this.guess)[number] {
    const slot = Math.floor(now / (PREDICTION_MS / PREDICTION_SLOTS));
    const g = this.guess[slot % PREDICTION_SLOTS];
    if (g.slot !== slot) {
      g.slot = slot;
      g.frames = g.late = g.count = g.sum = g.worst = 0;
    }
    return g;
  }

  /** A message was sent. */
  sent(bytes: number, now = performance.now()): void {
    this.bytesOut += bytes;
    this.messagesOut++;
    this.outRate.add(bytes, now);
  }

  sendDropped(): void {
    this.droppedSends++;
  }

  opened(now = performance.now()): void {
    if (this.everOpened) this.reconnects++;
    this.everOpened = true;
    this.connectedAt = now;
    // The gap across a reconnect is not a tick gap, and the server restarts the numbering from a snapshot.
    this.lastTickAt = -1;
    this.lastTickNumber = -1;
  }

  closed(retrying: boolean): void {
    if (retrying) this.drops++;
    else this.refused++;
    this.connectedAt = -1;
  }

  failed(): void {
    this.errors++;
  }

  // ---- reading

  /** Bytes per second over the last second. */
  get rateIn(): number {
    return this.inRate.read(performance.now()).bytes;
  }

  get rateOut(): number {
    return this.outRate.read(performance.now()).bytes;
  }

  /** Messages per second over the last second (tick frames count). */
  get messageRateIn(): number {
    return this.inRate.read(performance.now()).messages;
  }

  get messageRateOut(): number {
    return this.outRate.read(performance.now()).messages;
  }

  /** Timing of the gaps between tick frames: the server sends 10 a second, so the mean should sit near 100 ms and the variance near 0. */
  get tickMs(): TickTiming {
    const n = this.gapCount;
    if (!n) return { last: 0, mean: 0, variance: 0, stddev: 0, min: 0, max: 0, samples: 0 };
    let sum = 0;
    let min = Infinity;
    let max = 0;
    for (let i = 0; i < n; i++) {
      const g = this.gaps[i];
      sum += g;
      if (g < min) min = g;
      if (g > max) max = g;
    }
    const mean = sum / n;
    let sq = 0;
    for (let i = 0; i < n; i++) sq += (this.gaps[i] - mean) ** 2;
    const variance = sq / n;
    return { last: this.gaps[(this.gapHead + TICK_SAMPLES - 1) % TICK_SAMPLES], mean, variance, stddev: Math.sqrt(variance), min, max, samples: n };
  }

  /** Standard deviation of the tick gaps (ms). */
  get jitter(): number {
    return this.tickMs.stddev;
  }

  /** The longest gap between ticks since this was last asked (0 when none ended). For the graph. */
  takeWorstGap(): number {
    const w = this.worstGap;
    this.worstGap = 0;
    return w;
  }

  /** How the guesses for late ticks are doing, over the last ten seconds. */
  get prediction(): PredictionStats {
    return this.predictionAt(performance.now());
  }

  predictionAt(now: number): PredictionStats {
    const slot = Math.floor(now / (PREDICTION_MS / PREDICTION_SLOTS));
    let frames = 0, late = 0, count = 0, sum = 0, worst = 0;
    for (const g of this.guess) {
      if (g.slot < 0 || slot - g.slot >= PREDICTION_SLOTS) continue;
      frames += g.frames;
      late += g.late;
      count += g.count;
      sum += g.sum;
      worst = Math.max(worst, g.worst);
    }
    return { guessed: frames ? (100 * late) / frames : 0, corrections: count, mean: count ? sum / count : 0, worst };
  }

  /** Ticks per second as actually received (from the mean gap). */
  get ticksPerSecond(): number {
    const m = this.tickMs.mean;
    return m > 0 ? 1000 / m : 0;
  }

  /** Seconds since the link last opened, or 0 when it is not open. */
  get uptime(): number {
    return this.connectedAt < 0 ? 0 : (performance.now() - this.connectedAt) / 1000;
  }

  /** Shows (true) or hides (false) the graph panel under the players panel. */
  get graph(): boolean {
    return this.graphOn;
  }

  set graph(on: boolean) {
    on = !!on;
    if (on === this.graphOn) return;
    this.graphOn = on;
    for (const fn of this.graphListeners) fn(on);
  }

  /** For the panel: called when `graph` changes. Returns the unsubscribe function. */
  onGraph(fn: (on: boolean) => void): () => void {
    this.graphListeners.add(fn);
    return () => this.graphListeners.delete(fn);
  }

  /** One object of the main figures (what `net.summary()` prints in the console). */
  summary(): Record<string, number> {
    const t = this.tickMs;
    const p = this.prediction;
    return {
      bytesIn: this.bytesIn,
      bytesOut: this.bytesOut,
      rateIn: Math.round(this.rateIn),
      rateOut: Math.round(this.rateOut),
      ticksIn: this.ticksIn,
      tickMeanMs: Math.round(t.mean * 10) / 10,
      tickVariance: Math.round(t.variance * 10) / 10,
      jitterMs: Math.round(t.stddev * 10) / 10,
      guessedPercent: Math.round(p.guessed * 10) / 10,
      missMeanTiles: Math.round(p.mean * 1000) / 1000,
      missWorstTiles: Math.round(p.worst * 100) / 100,
      drops: this.drops,
      reconnects: this.reconnects,
      refused: this.refused,
      errors: this.errors,
      droppedSends: this.droppedSends,
      missedTicks: this.missedTicks,
      stalls: this.stalls,
    };
  }

  /** Zeroes the counters and timing (not the link state or the graph switch). */
  reset(): void {
    this.bytesIn = this.bytesOut = this.messagesIn = this.messagesOut = this.ticksIn = this.tickBytesIn = 0;
    this.drops = this.refused = this.errors = this.reconnects = this.droppedSends = this.missedTicks = this.stalls = 0;
    this.inRate.clear();
    this.outRate.clear();
    this.gapCount = this.gapHead = this.worstGap = 0;
    for (const g of this.guess) g.slot = -1;
    this.lastTickAt = this.lastTickNumber = -1;
  }
}

/** The page's one set of figures (`net` in the console). */
export const net = new NetStats();
