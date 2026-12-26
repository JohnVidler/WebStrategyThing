import { describe, expect, it } from 'vitest';
import { POD_EXIT_HEIGHT, POD_HOVER_HEIGHT, POD_START_HEIGHT, podFlight, podLayout, type DropState } from '../src/dropPod';

const drop: DropState = { x: 10, y: 10, size: 3, startMs: 0, start: 0, land: 30, deploy: 42, unlock: 60 };
const tickMs = 100;

describe('cargo pod flight', () => {
  it('starts high, brakes to a hover over the site and holds while the HQ is set down', () => {
    expect(podFlight(drop, 0, tickMs).height).toBeCloseTo(POD_START_HEIGHT);
    const mid = podFlight(drop, 15 * tickMs, tickMs).height;
    expect(mid).toBeGreaterThan(POD_HOVER_HEIGHT);
    expect(mid).toBeLessThan(POD_START_HEIGHT);
    expect(podFlight(drop, 30 * tickMs, tickMs).height).toBeCloseTo(POD_HOVER_HEIGHT);
    expect(podFlight(drop, 34 * tickMs, tickMs).height).toBeCloseTo(POD_HOVER_HEIGHT);
  });

  it('then climbs away and is off the map by the time orders unlock', () => {
    const early = podFlight(drop, 45 * tickMs, tickMs);
    expect(early.height).toBeGreaterThan(POD_HOVER_HEIGHT);
    expect(early.leaving).toBeGreaterThan(0);
    expect(podFlight(drop, 60 * tickMs, tickMs).height).toBeCloseTo(POD_HOVER_HEIGHT + POD_EXIT_HEIGHT);
  });

  it('burns harder as it brakes and never goes past full power', () => {
    expect(podFlight(drop, 25 * tickMs, tickMs).throttle).toBeGreaterThan(podFlight(drop, 2 * tickMs, tickMs).throttle);
    for (let t = 0; t <= 70; t += 5) expect(podFlight(drop, t * tickMs, tickMs).throttle).toBeLessThanOrEqual(1);
  });

  it('covers the whole HQ site while it hangs there, so the HQ is not seen appearing', () => {
    const L = podLayout(drop, 31 * tickMs, tickMs, 0, 0, 20, false);
    const half = (drop.size * 20) / 2;
    expect(L.len / 2).toBeGreaterThan(half);
    expect(L.wid / 2).toBeGreaterThan(half);
    expect(Math.abs(L.py - L.cy)).toBeLessThan(half * 0.2);
  });

  it('scours the ground only when low', () => {
    expect(podLayout(drop, 2 * tickMs, tickMs, 0, 0, 20, false).heat).toBe(0);
    expect(podLayout(drop, 31 * tickMs, tickMs, 0, 0, 20, false).heat).toBeGreaterThan(0.5);
    expect(podLayout(drop, 58 * tickMs, tickMs, 0, 0, 20, false).heat).toBe(0);
  });

  it('leans back while it is high, comes nearly level over the site, and holds still under Reduce motion', () => {
    const high = podLayout(drop, tickMs, tickMs, 0, 0, 20, false).lean;
    const low = podLayout(drop, 31 * tickMs, tickMs, 0, 0, 20, false).lean;
    expect(high).toBeGreaterThan(0.4);
    expect(low).toBeLessThan(0.15);
    const still = [5, 31, 55].map((t) => podLayout(drop, t * tickMs, tickMs, 0, 0, 20, true)).map((L) => [L.lean, L.sway]);
    expect(podLayout(drop, 5 * tickMs, tickMs, 0, 0, 20, true).sway).toBe(0);
    expect(still[1]).toEqual(still[0]);
    expect(still[2]).toEqual(still[0]);
  });
});
