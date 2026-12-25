import { describe, expect, it } from 'vitest';
import { CHARGING_PAD_CLASS, STORAGE_CLASS, SOLAR_CLASS, TANK_CLASS, WIND_CLASS, Simulation, TILE, type ClassTemplate } from '../src';

function define(sim: Simulation, c: ClassTemplate) {
  const bp = sim.blueprints.define(1, c.name, [...c.parts]);
  if (c.program) sim.setProgram(bp.id, c.program);
  return bp;
}

/** A human-sized base: `solar` solar arrays, `wind` turbines, `stores` energy storages, `pads` pads, and `tanks` tanks sent back and forth. */
function stress(solar: number, wind: number, stores: number, pads: number, tanks: number, ticks: number, storeFill = 0.5) {
  const sim = new Simulation({ width: 120, height: 120, seed: 5 });
  const S = define(sim, SOLAR_CLASS), W = define(sim, WIND_CLASS), E = define(sim, STORAGE_CLASS), P = define(sim, CHARGING_PAD_CLASS), T = define(sim, TANK_CLASS);
  let y = 4;
  for (let i = 0; i < solar; i++) sim.spawnStructure(S, 4 + (i % 10) * 3, y + Math.floor(i / 10) * 3, 0.5);
  y += Math.ceil(solar / 10) * 3;
  for (let i = 0; i < wind; i++) sim.spawnStructure(W, 4 + (i % 15) * 2, y + Math.floor(i / 15) * 2, 0.5);
  y += Math.ceil(wind / 15) * 2;
  for (let i = 0; i < stores; i++) sim.spawnStructure(E, 4 + i * 3, y, storeFill);
  if (stores > 0) y += 3;
  const padRow = y;
  for (let i = 0; i < pads; i++) sim.spawnStructure(P, 4 + i * 2, y, 0);
  const units: number[] = [];
  for (let i = 0; i < tanks; i++) units.push(sim.spawnUnit(T, (6 + (i % 10) * 1.2) * TILE, (padRow + 3 + Math.floor(i / 10) * 1.2) * TILE));
  sim.step();
  const nets = new Set<unknown>(); for (const e of sim.unit.dense) { const n = sim.networkFor(e); if (n) nets.add(n); }
  let flat = 0, low = 0, n = 0, pct = 0, padDry = 0, padN = 0;
  for (let t = 0; t < ticks; t++) {
    if (t % 400 === 0) for (let i = 0; i < units.length; i++) if (sim.world.isAlive(units[i]) && sim.tasks[units[i]]) sim.issueOrder(1, units[i], 8 + ((i * 7 + t / 400 * 13) % 40), padRow + 3 + ((i * 11 + t / 400 * 5) % 35), -1, false);
    sim.step(); sim.commit();
    if (t % 50 === 49) {
      for (const e of sim.unit.dense) {
        if (sim.isSite(e) || !sim.energy.has(e)) continue;
        const s = sim.stats(e); const a = sim.energy.f.amount[e];
        if (s.structure) { if (s.chargeRate > 0) { padN++; if (a < s.energyCapacity * 0.1) padDry++; } }
        else if (sim.motion.has(e)) { n++; pct += a / s.energyCapacity; if (a < 1) flat++; if (a < s.energyCapacity * 0.25) low++; }
      }
    }
  }
  return { networks: nets.size, flat, low, n, meanPct: +(pct / n).toFixed(3), padDry, padN };
}

/**
 * Measured 2026-12-25 (3600 ticks = three day/night cycles, tanks sent about 35 tiles round the base every 40 s and
 * recharging at pads when under 25%): units sit about 58% charged on average, 1 to 2% of samples flat, with 4 pads and
 * 30 solar, 20 wind and 3 to 5 storages; with fewer pads or none of storage a little worse (see the cases).
 */
describe('power under a human-sized load', () => {
  it('a big base with plenty of generation keeps its units charged (empty new storages included)', () => {
    for (const [name, args] of [['insane', [30, 20, 3, 4, 60]], ['empty stores', [30, 20, 5, 4, 60, 0]], ['medium', [10, 6, 2, 3, 40]]] as const) {
      const [a, b, c, d, e, f] = args as unknown as number[];
      const r = stress(a, b, c, d, e, 3600, f ?? 0.5);
      expect(r.networks, name).toBe(1); // everything linked
      expect(r.flat / r.n, `${name} flat`).toBeLessThan(0.03);
      expect(r.low / r.n, `${name} low`).toBeLessThan(0.08);
      expect(r.meanPct, `${name} mean charge`).toBeGreaterThan(0.5);
      expect(r.padDry / r.padN, `${name} dry pads`).toBeLessThan(0.02);
    }
  }, 120_000);
});
