import { describe, expect, it } from 'vitest';
import { CORNERS, createMatch, setUpAi } from '../src';

/**
 * Whole-match power health: two AIs play each other for 4500 ticks (7.5 minutes) and every 250 ticks each side's pads and
 * units are looked at. Measured before the 2026-12-25 power fixes on seeds 7, 11 and 23: 29 of 217 pad samples dry
 * (under 10% of the pad's store) and units 89 to 92% charged on average; after, 2 of 215 and 92 to 95%.
 */
describe('power in a whole match', () => {
  it('pads keep their charge and units stay charged while two AIs play', () => {
    let pads = 0;
    let dry = 0;
    let units = 0;
    let low = 0;
    let flat = 0;
    let pct = 0;
    for (const seed of [7, 11, 23]) {
      const sim = createMatch(seed, 'small-basin');
      sim.requirePlacementVision = true;
      const bots = [setUpAi(sim, 1, CORNERS[0]).bot, setUpAi(sim, 2, CORNERS[1]).bot];
      for (let t = 0; t < 4500; t++) {
        for (const b of bots) b.step();
        sim.step();
        sim.commit();
        if (t % 250 !== 249) continue;
        for (const e of sim.unit.dense) {
          if (sim.isSite(e) || !sim.energy.has(e)) continue;
          const s = sim.stats(e);
          const amount = sim.energy.f.amount[e];
          if (s.structure) {
            if (s.chargeRate <= 0) continue;
            pads++;
            if (amount < s.energyCapacity * 0.1) dry++;
          } else if (sim.motion.has(e) && s.energyCapacity > 0) {
            units++;
            pct += amount / s.energyCapacity;
            if (amount < 1) flat++;
            if (amount < s.energyCapacity * 0.25) low++;
          }
        }
      }
    }
    expect(pads).toBeGreaterThan(100);
    expect(units).toBeGreaterThan(300);
    expect(dry / pads).toBeLessThan(0.05);
    expect(flat).toBe(0);
    expect(low / units).toBeLessThan(0.02);
    expect(pct / units).toBeGreaterThan(0.88);
  }, 120_000);
});
