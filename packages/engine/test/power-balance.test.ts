import { describe, expect, it } from 'vitest';
import { Simulation, StorageMode, TILE } from '../src';
import { ANTENNA_THROUGHPUT_PER_TILE } from '../src/game/rules';

/** Full sun and wind so the supply is steady and known. */
function world(): Simulation {
  const sim = new Simulation({ width: 60, height: 60, seed: 3 });
  sim.devSun = 100;
  sim.devWind = 100;
  return sim;
}

interface Base {
  sim: Simulation;
  pad: number;
  units: number[];
  banks: number[];
}

/**
 * A row of `panels` solar buildings (8 panels each), one charging pad under them, `banks` empty battery banks in
 * rows below the pad, and ten units standing by the pad. Everything links (one tile gaps).
 */
function base(panels: number, banks: number, mode?: number): Base {
  const sim = world();
  const solar = sim.blueprints.define(1, 'Solar', ['frame.medium', ...Array(8).fill('solar.panel')]);
  const bank = sim.blueprints.define(1, 'Bank', ['frame.medium', 'battery.bank', 'battery.bank']);
  const pad = sim.blueprints.define(1, 'Pad', ['frame.small', 'charger.pad', 'battery.cell']);
  const bot = sim.blueprints.define(1, 'Bot', ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell']);
  for (let i = 0; i < panels; i++) sim.spawnStructure(solar, 2 + i * 3, 2);
  const p = sim.spawnStructure(pad, 2, 5, 0);
  const bs: number[] = [];
  for (let i = 0; i < banks; i++) {
    const b = sim.spawnStructure(bank, 2 + (i % 5) * 3, 7 + Math.floor(i / 5) * 3, 0);
    if (mode !== undefined) sim.storage.f.mode[b] = mode;
    bs.push(b);
  }
  const units: number[] = [];
  for (let i = 0; i < 10; i++) units.push(sim.spawnUnit(bot, (3 + (i % 3) + 0.5) * TILE, (5 + (i % 2) + 0.5) * TILE));
  return { sim, pad: p, units, banks: bs };
}

/** Runs `ticks`, emptying every unit before each tick (a permanent queue at the pad); returns the mean energy/tick the units received and the mean supply. */
function measure(b: Base, ticks: number): { received: number; supply: number } {
  let received = 0;
  let supply = 0;
  const amount = b.sim.energy.f.amount;
  for (let t = 0; t < ticks; t++) {
    for (const u of b.units) amount[u] = 0;
    b.sim.step();
    for (const u of b.units) received += amount[u];
    supply += b.sim.networkFor(b.pad)!.supply;
  }
  return { received: received / ticks, supply: supply / ticks };
}

describe('power balance', () => {
  it('a pad passes on nearly all the supply even beside many empty batteries', () => {
    for (const banks of [0, 1, 4, 10]) {
      const m = measure(base(4, banks), 100);
      expect(m.supply).toBeGreaterThan(50);
      expect(m.received, `${banks} banks`).toBeGreaterThan(m.supply * 0.8);
    }
  });

  it('empty batteries still fill from the surplus once the pad is satisfied', () => {
    const b = base(4, 4);
    for (let t = 0; t < 400; t++) b.sim.step(); // the units spawned full, so nobody draws
    const stored = b.banks.reduce((s, e) => s + b.sim.energy.f.amount[e], 0);
    expect(stored).toBeGreaterThan(400 * 50 * 0.8);
  });

  it('a bank left in discharge mode with no generation feeds the pad', () => {
    const b = base(0, 2, StorageMode.Discharge);
    for (const e of b.banks) b.sim.energy.f.amount[e] = 5000;
    const m = measure(b, 50);
    expect(m.received).toBeGreaterThan(20);
  });

  it('energy is conserved: stores never gain more than was generated, and little is wasted', () => {
    const b = base(4, 3);
    const total = (): number => {
      let s = 0;
      for (const e of b.sim.networkFor(b.pad)!.members) s += b.sim.energy.f.amount[e];
      return s;
    };
    b.sim.step(); // builds the networks
    let generated = b.sim.networkFor(b.pad)!.supply;
    const start = total() - generated * 0; // stores right after the first tick
    generated = 0;
    for (let t = 0; t < 200; t++) {
      b.sim.step();
      generated += b.sim.networkFor(b.pad)!.supply;
    }
    expect(total() - start).toBeLessThanOrEqual(generated);
    expect(total() - start).toBeGreaterThan(generated * 0.95);
  });

  it('transmission loss takes a share of the energy, not a whole unit from every generator each tick', () => {
    const run = (gap: number): number => {
      const sim = new Simulation({ width: 24, height: 24, seed: 5 });
      const turbine = sim.blueprints.define(1, 'Turbines', ['frame.small', 'wind.turbine', 'wind.turbine']);
      const sink = sim.blueprints.define(1, 'Sink', ['frame.small', 'battery.cell']);
      const a = sim.spawnStructure(turbine, 2, 2);
      sim.spawnStructure(sink, 3 + gap, 2, 0);
      let total = 0;
      for (let i = 0; i < 200; i++) {
        sim.step();
        total += sim.networkFor(a)!.supply;
      }
      return total;
    };
    const touching = run(0);
    expect(touching).toBeGreaterThan(100);
    expect(run(1) / touching).toBeGreaterThan(0.95);
  });
});

describe('power balance: long links', () => {
  /** Ten solar buildings feed a pad (with an antenna) `gapTiles` tiles away, with ten units queued at it. */
  function remotePad(gapTiles: number): { received: number; supply: number; clusters: number } {
    const sim = world();
    const solar = sim.blueprints.define(1, 'Solar', ['frame.medium', ...Array(8).fill('solar.panel')]);
    const pad = sim.blueprints.define(1, 'Pad', ['frame.small', 'charger.pad', 'battery.cell', 'antenna.large']);
    const bot = sim.blueprints.define(1, 'Bot', ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell']);
    let x = 2;
    for (let i = 0; i < 10; i++) {
      sim.spawnStructure(solar, x, 2);
      x += 3;
    }
    const padX = x + gapTiles;
    const p = sim.spawnStructure(pad, padX, 2, 0);
    const units: number[] = [];
    for (let i = 0; i < 10; i++) units.push(sim.spawnUnit(bot, (padX + 1 + (i % 3) + 0.5) * TILE, (3 + (i % 2) + 0.5) * TILE));
    const m = measure({ sim, pad: p, units, banks: [] }, 100);
    return { ...m, clusters: sim.networkFor(p)!.clusters };
  }

  it('a pad on the far end of a long antenna link still charges a queue of units', () => {
    for (const gap of [2, 5, 8]) {
      const r = remotePad(gap);
      expect(r.clusters, `gap ${gap}`).toBe(2); // really behind a capped bridge
      expect(r.supply).toBeGreaterThan(150);
      // Ten units can take up to 200 a tick; the one antenna on a 1x1 pad carries ANTENNA_THROUGHPUT_PER_TILE, and the
      // link should be used right up to that, not left idle (it used to carry 20, one unit's worth).
      expect(r.received, `gap ${gap}`).toBeGreaterThan(ANTENNA_THROUGHPUT_PER_TILE * 0.9);
    }
  });
});
