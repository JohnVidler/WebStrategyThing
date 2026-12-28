import { describe, expect, it } from 'vitest';
import { scanRows } from '../src/menuOverlay';

describe('the scanlines of the menu backdrop', () => {
  it('are one row in three at a pixel ratio of 1, and two in six at 2', () => {
    expect(scanRows(9, 1)).toEqual([[0, 1], [3, 1], [6, 1]]);
    expect(scanRows(12, 2)).toEqual([[0, 2], [6, 2]]);
  });

  it('cover a third of the picture without drifting at any pixel ratio', () => {
    for (const ratio of [1, 1.1, 1.25, 1.5, 1.75, 2, 2.625, 3]) {
      const rows = Math.ceil(1080 * ratio);
      const runs = scanRows(rows, ratio);
      expect([360, 361]).toContain(runs.length); // a part row at the bottom may start one more
      expect(runs.reduce((sum, [, n]) => sum + n, 0) / rows).toBeCloseTo(1 / 3, 1);
      runs.forEach(([y], i) => expect(Math.abs(y / ratio - i * 3)).toBeLessThanOrEqual(1 / ratio));
    }
  });
});
