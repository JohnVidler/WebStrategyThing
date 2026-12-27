import { describe, expect, it, vi } from 'vitest';
import { BadNetwork, LINKS } from '../src/badNetwork';
import { BANDS, grade, NetStats } from '../src/netStats';

describe('network bands', () => {
  it('grades a figure against its band', () => {
    expect(grade(100, BANDS.gap)).toBe('good');
    expect(grade(200, BANDS.gap)).toBe('fair');
    expect(grade(400, BANDS.gap)).toBe('poor');
    expect(grade(7, BANDS.ticks)).toBe('poor');
  });

  it('keeps every ideal inside good, and good inside fair', () => {
    for (const b of Object.values(BANDS)) {
      expect(grade(b.ideal, b)).toBe('good');
      expect(b.fair[0]).toBeLessThanOrEqual(b.good[0]);
      expect(b.fair[1]).toBeGreaterThanOrEqual(b.good[1]);
    }
  });
});

describe('prediction figures', () => {
  it('gives the share of guessed frames and how far off they were, over the last ten seconds', () => {
    const s = new NetStats();
    for (let i = 0; i < 10; i++) s.frame(i < 2, 1000 + i);
    s.corrected(3, 0.6, 0.4, 1500);
    s.corrected(1, 0.2, 0.2, 2500);
    const p = s.predictionAt(3000);
    expect(p.guessed).toBe(20);
    expect(p.corrections).toBe(4);
    expect(p.mean).toBeCloseTo(0.2);
    expect(p.worst).toBe(0.4);
    expect(s.predictionAt(30_000)).toEqual({ guessed: 0, corrections: 0, mean: 0, worst: 0 });
  });

  it('gives the longest gap once', () => {
    const s = new NetStats();
    for (const t of [0, 100, 350, 400]) s.recvTick(10, t);
    expect(s.takeWorstGap()).toBe(250);
    expect(s.takeWorstGap()).toBe(0);
  });
});

describe('the simulated bad network', () => {
  it('delays messages but never reorders or loses them, also when it is switched off with some still held', () => {
    vi.useFakeTimers();
    try {
      const bad = new BadNetwork();
      bad.link = LINKS[4];
      const got: number[] = [];
      for (let i = 0; i < 50; i++) {
        bad.hold('in', () => got.push(i));
        vi.advanceTimersByTime(20);
      }
      expect(got.length).toBeLessThan(50);
      bad.link = LINKS[0];
      bad.hold('in', () => got.push(50));
      vi.advanceTimersByTime(5000);
      expect(got).toEqual(Array.from({ length: 51 }, (_, i) => i));
      bad.hold('in', () => got.push(51));
      expect(got).toHaveLength(52);
    } finally {
      vi.useRealTimers();
    }
  });
});
