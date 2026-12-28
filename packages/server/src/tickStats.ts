import { monitorEventLoopDelay } from 'node:perf_hooks';

/*
 * How long each match's ticks take and how late they start, for the server's stats line. A report is plain data, so a
 * match running in a worker thread can post it to the thread that prints it.
 */

/** A tick that starts more than this after it was due counts as late (the step is 100 ms). */
export const LATE_MS = 25;
/** One bucket per millisecond; the last holds everything longer. */
const BUCKETS = 501;

export interface TickReport {
  ticks: number;
  /** Time spent in the ticks, ms, and in the longest one. */
  busy: number;
  longest: number;
  /** Ticks by duration, in 1 ms buckets. */
  durations: Uint32Array;
  /** Ticks that started more than `LATE_MS` after they were due, and the worst delay, ms. */
  late: number;
  latest: number;
  /** Ticks given up because the match had fallen too far behind to catch up. */
  dropped: number;
}

export const emptyReport = (): TickReport => ({ ticks: 0, busy: 0, longest: 0, durations: new Uint32Array(BUCKETS), late: 0, latest: 0, dropped: 0 });

export function addReport(into: TickReport, from: TickReport): void {
  into.ticks += from.ticks;
  into.busy += from.busy;
  into.longest = Math.max(into.longest, from.longest);
  for (let i = 0; i < BUCKETS; i++) into.durations[i] += from.durations[i];
  into.late += from.late;
  into.latest = Math.max(into.latest, from.latest);
  into.dropped += from.dropped;
}

/** The duration (ms, to the bucket above) that `q` of the ticks came in under. */
function quantile(r: TickReport, q: number): number {
  let left = Math.ceil(r.ticks * q);
  for (let i = 0; i < BUCKETS; i++) if ((left -= r.durations[i]) <= 0) return Math.min(i + 1, Math.ceil(r.longest));
  return Math.ceil(r.longest);
}

export function describeTicks(r: TickReport): string {
  if (r.ticks === 0) return 'no ticks';
  return `${r.ticks} ticks, mean ${(r.busy / r.ticks).toFixed(1)} ms, p95 ${quantile(r, 0.95)} ms, max ${r.longest.toFixed(1)} ms, ${((r.late * 100) / r.ticks).toFixed(1)}% late (worst ${Math.round(r.latest)} ms), ${r.dropped} dropped`;
}

/** One match's ticks since the last report. Recording allocates nothing. */
export class TickStats {
  private current = emptyReport();

  record(duration: number, lateness: number): void {
    const r = this.current;
    r.ticks++;
    r.busy += duration;
    if (duration > r.longest) r.longest = duration;
    r.durations[Math.min(BUCKETS - 1, Math.floor(duration))]++;
    if (lateness > LATE_MS) r.late++;
    if (lateness > r.latest) r.latest = lateness;
  }

  drop(ticks: number): void {
    this.current.dropped += ticks;
  }

  /** What was recorded since the last call. */
  take(): TickReport {
    const out = this.current;
    this.current = emptyReport();
    return out;
  }
}

const RESOLUTION_MS = 10;

/** How far this thread's event loop runs behind, since the last call. */
export function loopDelayMonitor(): () => string {
  const histogram = monitorEventLoopDelay({ resolution: RESOLUTION_MS });
  histogram.enable();
  // The histogram holds the interval between its own timer's firings: what is over the resolution is the delay.
  const ms = (ns: number) => Math.max(0, ns / 1e6 - RESOLUTION_MS).toFixed(1);
  return () => {
    const text = histogram.count === 0 ? 'none' : `mean ${ms(histogram.mean)} ms, p99 ${ms(histogram.percentile(99))} ms, max ${ms(histogram.max)} ms`;
    histogram.reset();
    return text;
  };
}
