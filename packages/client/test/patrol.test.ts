import { describe, expect, it } from 'vitest';
import { BASE_ZOOM, shipScale } from '../src/mothership/flight';
import { choosePatrol, leaderAt, placePatrol, rangeOf } from '../src/mothership/patrol';
import { seenAt } from '../src/mothership/podFlight';
import type { Craft } from '../src/mothership/ship';

const dice = (seed: number): (() => number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('a patrol far below', () => {
  it('comes in from off the screen, crosses it clear of the middle and leaves it, on any window', () => {
    for (const [w, h] of [[1920, 1080], [1000, 900], [3440, 1440]]) {
      for (let seed = 1; seed < 60; seed++) {
        const p = choosePatrol(dice(seed * 7919), w, h);
        expect(Math.abs(leaderAt(p, 0)[0])).toBeGreaterThan(w / 2 + 100);
        expect(Math.abs(leaderAt(p, p.lasts)[0])).toBeGreaterThan(w / 2 + 100);
        const [x, y] = leaderAt(p, p.lasts / 2);
        expect(Math.abs(x)).toBeLessThan(1);
        expect(Math.abs(y)).toBeGreaterThan(h * 0.19);
        expect(Math.abs(y)).toBeLessThan(h * 0.37);
        expect(rangeOf(p, [x, y])).toBeGreaterThan(8);
      }
    }
  });

  it('is seen in the same place however the ship lies, or without one, and is small', () => {
    const p = choosePatrol(dice(42), 1920, 1080);
    const scale = shipScale(1920, 1080) * BASE_ZOOM;
    const lead = [310, -250] as const;
    for (const [at, heading] of [[{ x: 0, y: 0 }, 0], [{ x: -900, y: 340 }, 2.8], [{ x: 1500, y: 20 }, -0.4]] as const) {
      const out: Craft[] = [];
      const seen = placePatrol(p, lead, at, heading, scale, 0, out);
      expect(out).toHaveLength(p.slots.length);
      const first = seenAt(out[0], at, heading, scale);
      expect(Math.hypot(first.x - lead[0], first.y - lead[1])).toBeLessThan(4);
      expect(out[0].heading + heading).toBeCloseTo(p.course, 9);
      expect(seen.half).toBeLessThan(80);
      for (const one of out) {
        const { x, y } = seenAt(one, at, heading, scale);
        expect(Math.abs(x - seen.x)).toBeLessThan(seen.half);
        expect(Math.abs(y - seen.y)).toBeLessThan(seen.half);
      }
    }
  });

  it('is not the same wing twice running', () => {
    for (let seed = 1; seed < 80; seed++) expect(choosePatrol(dice(seed * 977), 1600, 900, 'SABRE').name).not.toBe('SABRE');
  });
});
