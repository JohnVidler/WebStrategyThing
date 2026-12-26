/**
 * Frame timing for the page, in the console as `graphics`: the frame rate, the time between frames
 * and its jitter (how much one frame time differs from the one before), measured from
 * `requestAnimationFrame`. Pure data fed by `frame(now)`, so it can be tested; `frameGraph.ts` feeds
 * it and draws it. Setting `graphics.graph = true` shows the graph panel.
 */

/** Frame gaps kept for the statistics: two seconds at 60 fps. */
const FRAME_SAMPLES = 120;
/** A gap longer than this is a pause or a stall, counted separately and left out of the statistics. */
const STALL_MS = 1000;
/** A frame that takes longer than this (below 30 fps) is counted as slow. */
const SLOW_MS = 1000 / 30;

export interface FrameTiming {
  /** The latest gap between frames (ms), and over the last 120 gaps: mean, standard deviation, shortest and longest. */
  readonly last: number;
  readonly mean: number;
  readonly stddev: number;
  readonly min: number;
  readonly max: number;
  readonly samples: number;
}

/** What happened since the last `take()`, for one point on each chart. */
export interface FrameInterval {
  frames: number;
  /** Frames per second, mean and longest frame time (ms), mean jitter (ms). */
  fps: number;
  mean: number;
  worst: number;
  jitter: number;
}

export class FrameStats {
  /** Frames measured, frames slower than 30 fps, and gaps over a second (a hidden tab is not counted). */
  frames = 0;
  slowFrames = 0;
  stalls = 0;

  private readonly gaps = new Float64Array(FRAME_SAMPLES);
  private count = 0;
  private head = 0;
  private lastAt = -1;
  private lastGap = -1;
  private sumGap = 0;
  private sumGaps = 0;
  private sumJitter = 0;
  private sumJitters = 0;
  private worst = 0;
  private graphOn = false;
  private readonly graphListeners = new Set<(on: boolean) => void>();

  // ---- recording (called by frameGraph.ts, once per animation frame: no allocations)

  frame(now: number): void {
    const prev = this.lastAt;
    this.lastAt = now;
    if (prev < 0) return;
    const gap = now - prev;
    if (gap > STALL_MS) {
      this.stalls++;
      this.lastGap = -1;
      return;
    }
    this.frames++;
    if (gap > SLOW_MS) this.slowFrames++;
    this.gaps[this.head] = gap;
    this.head = (this.head + 1) % FRAME_SAMPLES;
    if (this.count < FRAME_SAMPLES) this.count++;
    this.sumGap += gap;
    this.sumGaps++;
    if (gap > this.worst) this.worst = gap;
    if (this.lastGap >= 0) {
      this.sumJitter += Math.abs(gap - this.lastGap);
      this.sumJitters++;
    }
    this.lastGap = gap;
  }

  /** Forgets the last frame time, so a break in the frames (the tab was hidden) is not measured. */
  pause(): void {
    this.lastAt = this.lastGap = -1;
  }

  /** Fills `out` with the frames since the last call and starts the next interval. */
  take(out: FrameInterval): FrameInterval {
    out.frames = this.sumGaps;
    out.mean = this.sumGaps ? this.sumGap / this.sumGaps : 0;
    out.fps = out.mean > 0 ? 1000 / out.mean : 0;
    out.worst = this.worst;
    out.jitter = this.sumJitters ? this.sumJitter / this.sumJitters : 0;
    this.sumGap = this.sumGaps = this.sumJitter = this.sumJitters = this.worst = 0;
    return out;
  }

  // ---- reading

  get frameMs(): FrameTiming {
    const n = this.count;
    if (!n) return { last: 0, mean: 0, stddev: 0, min: 0, max: 0, samples: 0 };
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
    return { last: this.gaps[(this.head + FRAME_SAMPLES - 1) % FRAME_SAMPLES], mean, stddev: Math.sqrt(sq / n), min, max, samples: n };
  }

  /** Frames per second over the kept samples. */
  get fps(): number {
    const m = this.frameMs.mean;
    return m > 0 ? 1000 / m : 0;
  }

  /** Mean difference between one frame time and the next (ms), over the kept samples. */
  get jitter(): number {
    const n = this.count;
    if (n < 2) return 0;
    let sum = 0;
    const oldest = (this.head + FRAME_SAMPLES - n) % FRAME_SAMPLES;
    for (let i = 1; i < n; i++) sum += Math.abs(this.gaps[(oldest + i) % FRAME_SAMPLES] - this.gaps[(oldest + i - 1) % FRAME_SAMPLES]);
    return sum / (n - 1);
  }

  /** Shows (true) or hides (false) the graph panel. */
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

  /** One object of the main figures (what `graphics.summary()` prints in the console). */
  summary(): Record<string, number> {
    const t = this.frameMs;
    const tenth = (v: number): number => Math.round(v * 10) / 10;
    return {
      fps: tenth(this.fps),
      frameMeanMs: tenth(t.mean),
      frameMinMs: tenth(t.min),
      frameMaxMs: tenth(t.max),
      jitterMs: tenth(this.jitter),
      frames: this.frames,
      slowFrames: this.slowFrames,
      stalls: this.stalls,
    };
  }

  /** Zeroes the counters and timing (not the graph switch). */
  reset(): void {
    this.frames = this.slowFrames = this.stalls = 0;
    this.count = this.head = 0;
    this.sumGap = this.sumGaps = this.sumJitter = this.sumJitters = this.worst = 0;
    this.pause();
  }
}

/** The page's one set of figures (`graphics` in the console). */
export const graphics = new FrameStats();
