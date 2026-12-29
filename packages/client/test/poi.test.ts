import { describe, expect, it } from 'vitest';
import { markerPing, PING_MS, POI_BOB_MS, POI_BOB_PX, POI_MAX, poiBob, readPois } from '../src/poi';

describe('points of interest (client logic)', () => {
  it('reads the list from missionState, dropping malformed entries and capping it', () => {
    expect(readPois(undefined)).toEqual([]);
    expect(readPois([{ id: 1, x: 2, y: 3 }, { id: 'a', x: 2, y: 3 }, null, { id: 2, x: NaN, y: 1 }])).toEqual([{ id: 1, x: 2, y: 3 }]);
    expect(readPois(Array.from({ length: 40 }, (_, i) => ({ id: i, x: 1, y: 1 }))).length).toBe(POI_MAX);
  });

  it('a seen spot vanishes because the next list no longer has it', () => {
    const before = readPois([{ id: 1, x: 5, y: 5 }, { id: 2, x: 9, y: 9 }]);
    const after = readPois([{ id: 2, x: 9, y: 9 }]);
    expect(before.length).toBe(2);
    expect(after.map((p) => p.id)).toEqual([2]);
  });

  it('bobs gently between 0 and the amplitude, once per period', () => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let t = 0; t < POI_BOB_MS; t += 25) {
      const v = poiBob(t, 1, false);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(hi).toBeLessThanOrEqual(POI_BOB_PX);
    expect(hi - lo).toBeGreaterThan(POI_BOB_PX * 0.9);
    expect(poiBob(100, 1, false)).toBeCloseTo(poiBob(100 + POI_BOB_MS, 1, false), 6);
    expect(poiBob(0, 1, false)).not.toBeCloseTo(poiBob(0, 2, false), 3);
  });

  it('pings outwards once per period, and is a still ring with Reduce motion', () => {
    for (let t = 0; t < PING_MS * 2; t += 90) {
      expect(markerPing(t, 3, false)).toBeGreaterThanOrEqual(0);
      expect(markerPing(t, 3, false)).toBeLessThan(1);
    }
    expect(markerPing(400, 0, false)).toBeCloseTo(0.25, 6);
    expect(markerPing(0, 1, true)).toBe(markerPing(999, 7, true));
  });

  it('holds still with Reduce motion', () => {
    expect(poiBob(0, 1, true)).toBe(poiBob(777, 3, true));
  });
});
