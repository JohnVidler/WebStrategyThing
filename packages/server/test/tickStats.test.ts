import { describe, expect, it } from 'vitest';
import { addReport, describeTicks, emptyReport, LATE_MS, TickStats } from '../src/tickStats';

describe('tick timing', () => {
  it('counts ticks, late ones and dropped ones, and starts again after a report', () => {
    const stats = new TickStats();
    for (let i = 0; i < 19; i++) stats.record(2.5, 1);
    stats.record(40.5, LATE_MS + 5);
    stats.drop(3);
    const first = stats.take();
    expect(describeTicks(first)).toBe('20 ticks, mean 4.4 ms, p95 3 ms, max 40.5 ms, 5.0% late (worst 30 ms), 3 dropped');
    expect(describeTicks(stats.take())).toBe('no ticks');
  });

  it('adds up reports from several matches, which can be copied between threads', () => {
    const a = new TickStats();
    const b = new TickStats();
    a.record(1, 0);
    b.record(9000, 200); // longer than the last bucket
    const total = emptyReport();
    addReport(total, structuredClone(a.take()));
    addReport(total, structuredClone(b.take()));
    expect([total.ticks, total.longest, total.late, total.latest]).toEqual([2, 9000, 1, 200]);
  });
});
