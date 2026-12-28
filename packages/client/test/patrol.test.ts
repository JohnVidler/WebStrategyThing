import { describe, expect, it } from 'vitest';
import { BASE_ZOOM, shipScale } from '../src/mothership/flight';
import { choosePatrol, leaderAt, partRound, placePatrol, rangeOf } from '../src/mothership/patrol';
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

  it('is drawn in a small square that takes in every fighter with its lamps and exhaust, on any screen', () => {
    for (const [w, h, density] of [[1920, 1080, 1], [1000, 900, 1.25], [2560, 1440, 1.5], [3840, 2160, 1.5]]) {
      const scale = shipScale(w, h) * BASE_ZOOM, still = { x: 0, y: 0 };
      for (let seed = 1; seed < 40; seed++) {
        const p = choosePatrol(dice(seed * 7919), w, h);
        let least = 0;
        for (let t = 0; t < p.lasts; t += 1.7) {
          const out: Craft[] = [];
          const seen = placePatrol(p, leaderAt(p, t), still, 0, scale, t, out);
          const part = partRound(seen, w, h, density, least);
          expect(part.size).toBeGreaterThanOrEqual(least); // it never shrinks
          least = part.size;
          expect(part.size).toBeLessThan((h * density) / 2);
          for (const one of out) {
            const { x, y, near } = seenAt(one, still, 0, scale);
            const glow = 82 * scale * near * density;
            const left = (w / 2 + x) * density - part.left, top = (h / 2 + y) * density - part.top;
            expect(Math.min(left, top)).toBeGreaterThanOrEqual(glow);
            expect(Math.max(left, top)).toBeLessThanOrEqual(part.size - glow);
          }
        }
      }
    }
  });

  it('is not the same wing twice running', () => {
    for (let seed = 1; seed < 80; seed++) expect(choosePatrol(dice(seed * 977), 1600, 900, 'SABRE').name).not.toBe('SABRE');
  });
});
