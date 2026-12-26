import { describe, expect, it } from 'vitest';
import { BLAST_EXTENT, GROUND_BLASTS, flashLevel, nextKind, planBlast } from '../src/surfaceBlasts';

const dice = (seed: number): (() => number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('explosions on the planet', () => {
  for (const kind of GROUND_BLASTS) {
    it(`${kind}: slow, inside its canvas, over by its end, and never flashing fast`, () => {
      for (let seed = 1; seed < 150; seed++) {
        const b = planBlast(kind, dice(seed * 7919));
        // An in-game blast is over in a second or two.
        expect(b.lasts).toBeGreaterThan(8);
        for (const p of b.puffs) {
          expect(p.at + p.lasts).toBeLessThanOrEqual(b.lasts + 1e-6);
          const drift = 0.045 * p.lasts;
          expect(Math.max(Math.abs(p.x + p.dx), Math.abs(p.y + p.dy)) + p.to * 1.08 + drift).toBeLessThanOrEqual(BLAST_EXTENT);
        }
        for (const w of b.waves) {
          expect(w.at + w.lasts).toBeLessThanOrEqual(b.lasts + 1e-6);
          expect(Math.max(Math.abs(w.x), Math.abs(w.y)) + w.reach + 0.15).toBeLessThanOrEqual(BLAST_EXTENT);
        }
        for (const r of b.rays) expect(r.at + r.lasts).toBeLessThanOrEqual(b.lasts + 1e-6);
        // At most three flashes start in any second, and none jumps to full brightness.
        for (const f of b.flashes) {
          expect(f.rise).toBeGreaterThanOrEqual(0.2);
          expect(b.flashes.filter((o) => o.at >= f.at && o.at < f.at + 1).length).toBeLessThanOrEqual(3);
          expect(flashLevel(f, f.at)).toBe(0);
          expect(flashLevel(f, f.at + f.rise)).toBeCloseTo(f.power, 6);
          expect(flashLevel(f, b.lasts)).toBeLessThan(0.02);
        }
      }
    });
  }

  it('are never the same twice: another kind each time, and each rolled afresh', () => {
    for (const kind of GROUND_BLASTS) {
      for (const r of [0, 0.3, 0.6, 0.99]) expect(nextKind(kind, () => r)).not.toBe(kind);
      expect(planBlast(kind, dice(5))).toEqual(planBlast(kind, dice(5)));
      expect(planBlast(kind, dice(5))).not.toEqual(planBlast(kind, dice(6)));
    }
  });
});
