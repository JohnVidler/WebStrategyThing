import { describe, expect, it } from 'vitest';
import { edgeSpot, type EdgeSpot } from '../src/edgeArrow';

describe('edge indicators', () => {
  const out: EdgeSpot = { x: 0, y: 0, angle: 0 };

  it('gives nothing for a target on screen', () => {
    expect(edgeSpot(400, 300, 800, 600, 20, out)).toBe(false);
    expect(edgeSpot(20, 580, 800, 600, 20, out)).toBe(false);
  });

  it('clamps an off-screen target to the edge along the line from the middle, pointing at it', () => {
    expect(edgeSpot(2000, 300, 800, 600, 20, out)).toBe(true);
    expect(out.x).toBeCloseTo(780);
    expect(out.y).toBeCloseTo(300);
    expect(out.angle).toBeCloseTo(0);
    expect(edgeSpot(400, -500, 800, 600, 20, out)).toBe(true);
    expect(out.x).toBeCloseTo(400);
    expect(out.y).toBeCloseTo(20);
    expect(out.angle).toBeCloseTo(-Math.PI / 2);
    // A diagonal target lands on the nearer edge, inside the inset rectangle.
    expect(edgeSpot(1600, 1200, 800, 600, 20, out)).toBe(true);
    expect(out.x).toBeLessThanOrEqual(780.001);
    expect(out.y).toBeLessThanOrEqual(580.001);
    expect(Math.max(out.x - 780, out.y - 580)).toBeCloseTo(0);
  });

  it('refuses a screen too small for the margin and a target that is not a number', () => {
    expect(edgeSpot(900, 0, 30, 30, 20, out)).toBe(false);
    expect(edgeSpot(NaN, 0, 800, 600, 20, out)).toBe(false);
  });
});
