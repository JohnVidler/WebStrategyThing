import { describe, expect, it } from 'vitest';
import { FOOTFALL_AT, gaitLength, legCount, legFeet } from '../src/art';
import { Footsteps, PRINT_CAP, PRINT_DRY_MS, RING_CAP, RING_MS, impactChance, printDarkness } from '../src/footsteps';

const pen = () => {
  const c = { polys: 0, rings: 0 };
  return { c, g: { poly: () => void c.polys++, fill: () => 0, circle: () => void c.rings++, stroke: () => 0 } };
};

describe('mech legs', () => {
  it('have 2 to 6 legs, more on bigger hulls, always in left/right pairs', () => {
    for (let size = 0; size <= 5; size++) {
      const n = legCount({ size });
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(6);
      expect(n % 2).toBe(0);
      expect(legCount({ size: size + 1 })).toBeGreaterThanOrEqual(n);
    }
  });

  it('step in two halves, one foot of each pair in each', () => {
    const feet = legFeet({ size: 4, long: false, radius: 0.5 }, 64);
    expect(feet.length).toBe(6);
    expect(feet.filter((f) => f.group === 0).length).toBe(3);
    expect(FOOTFALL_AT.length).toBe(2);
    expect(gaitLength({ radius: 0.5 })).toBeGreaterThan(gaitLength({ radius: 0.2 }));
  });
});

describe('footsteps', () => {
  it('leave prints that fade away, faint when dry and dark when wet', () => {
    expect(printDarkness(100)).toBeGreaterThan(printDarkness(0));
    const f = new Footsteps();
    f.print(5, 5, 0, 0.1, 0.15, 0, 1000);
    const { g, c } = pen();
    expect(f.draw(g, 1500, 0, 0, 20, 800, 600)).toBe(1);
    expect(c.polys).toBe(1);
    expect(f.draw(g, 1000 + PRINT_DRY_MS + 10, 0, 0, 20, 800, 600)).toBe(0);
    expect(f.prints).toBe(0);
  });

  it('reuses the oldest slots when full, and rings fade within their time', () => {
    const f = new Footsteps();
    for (let i = 0; i < PRINT_CAP + 10; i++) f.print(i, 0, 0, 0.1, 0.1, 50, 1000);
    expect(f.prints).toBe(PRINT_CAP);
    for (let i = 0; i < RING_CAP + 5; i++) f.impact(1, 1, 0.5, 1000);
    expect(f.rings).toBe(RING_CAP);
    const { g } = pen();
    f.draw(g, 1000 + RING_MS + 1, 0, 0, 20, 800, 600);
    expect(f.rings).toBe(0);
  });

  it('bigger hulls land hard more often', () => {
    expect(impactChance(5)).toBeGreaterThan(impactChance(0));
    expect(impactChance(5)).toBeLessThan(1);
  });
});
