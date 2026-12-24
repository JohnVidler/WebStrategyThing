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
    return {
      bytesIn: this.bytesIn,
      bytesOut: this.bytesOut,
      rateIn: Math.round(this.rateIn),
      rateOut: Math.round(this.rateOut),
      ticksIn: this.ticksIn,
      tickMeanMs: Math.round(t.mean * 10) / 10,
      tickVariance: Math.round(t.variance * 10) / 10,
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
    this.gapCount = this.gapHead = 0;
    this.lastTickAt = this.lastTickNumber = -1;
  }
}

/** The page's one set of figures (`net` in the console). */
export const net = new NetStats();
