import { describe, expect, it } from 'vitest';
import {
  CORNERS,
  Interest,
  VisionGrid,
  viewersOf,
  encodeTick,
  visibleTo,
  TILE,
  TaskType,
  createMatch,
  defineClass,
  setUpPlayer,
  STARTER_CLASSES,
  type ClassTemplate,
  type Simulation,
} from '../src';

declare const performance: { now(): number };
declare const process: { env: Record<string, string | undefined>; stdout: { write(text: string): void } };

/*
 * Performance of a heated fight: two full bases (the starter base plus a ring of every kind of tower:
 * lasers, mortars, flak, point defence, rails, ions, smoke, shields, spotlights, radar) and big mixed
 * armies (guns, flames, lasers, rockets, artillery, mortars, flak, air, shields) that march on each
 * other's base. perf-scaling.test.ts covers plain scouts and tanks; this covers the weapons that
 * make a real fight expensive. Budgets are several times what a desktop needs (AGENTS.md: tick is 100 ms).
 * WST_PERF_REPORT=1 prints the table; WST_PERF_SLACK loosens the wall-clock budgets.
 */
const SLACK = Number(process.env.WST_PERF_SLACK ?? 1) || 1;
const REPORT = process.env.WST_PERF_REPORT === '1';
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const quantile = (xs: readonly number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * q))];

const named = (...names: string[]): ClassTemplate[] => names.map((n) => STARTER_CLASSES.find((c) => c.name === n)!);

const TOWERS = named('Laser Turret', 'Mortar Tower', 'Flak Turret', 'Point Defence Tower', 'Rail Tower', 'Ion Tower', 'Smoke Tower', 'Shield Tower', 'Spotlight Tower', 'Radar Tower');
const ARMY = named('Scout', 'Hawk', 'Tank', 'Flamer', 'Lancer', 'Stormer', 'Rocket Truck', 'Rocket Artillery', 'Mortar Truck', 'Howitzer', 'Dart', 'Flak Truck', 'Guardian', 'Longbow', 'Disruptor', 'Aegis', 'Hive', 'Walker');

function battle(perSide: number, towersPerSide: number): Simulation {
  const sim = createMatch(9, 'great-plains');
  const { width, height } = sim.config;
  const sides = [
    { owner: 1, corner: CORNERS[0], goal: { x: width - 30, y: height - 30 } },
    { owner: 2, corner: CORNERS[1], goal: { x: 30, y: 30 } },
  ];
  for (const s of sides) {
    setUpPlayer(sim, s.owner, s.corner, 2000);
    const towers = TOWERS.map((c) => defineClass(sim, s.owner, c));
    const army = ARMY.map((c) => defineClass(sim, s.owner, c));
    const cx = s.owner === 1 ? 24 : width - 24;
    const cy = s.owner === 1 ? 24 : height - 24;
    const dir = s.owner === 1 ? 1 : -1;
    // Towers in a block in front of the base, two tiles apart.
    for (let i = 0; i < towersPerSide; i++) {
      const bp = towers[i % towers.length];
      const x = width / 2 - dir * (14 + (i % 8) * 3);
      const y = height / 2 - 12 + Math.floor(i / 8) * 3 * dir;
      try {
        const t = sim.spawnStructure(bp, x, y);
        sim.energy.f.amount[t] = sim.stats(t).energyCapacity;
      } catch {
        /* a blocked tile just means one tower fewer */
      }
    }
    for (let i = 0; i < perSide; i++) {
      const x = width / 2 - dir * (4 + (i % 20) * 1.5);
      const y = height / 2 - 14 + Math.floor(i / 20) * 1.5;
      const e = sim.spawnUnit(army[i % army.length], x * TILE, y * TILE);
      try {
        sim.issueCommand(s.owner, e, TaskType.Attack, s.goal.x, s.goal.y, -1, false);
      } catch {
        sim.issueCommand(s.owner, e, TaskType.Move, s.goal.x, s.goal.y, -1, false); // shields and the like cannot attack
      }
    }
  }
  sim.commit();
  return sim;
}

interface Run {
  readonly step: number[];
  /** Fog filtering and encoding for both clients. */
  readonly net: number[];
  readonly bytes: number[];
  readonly events: number[];
}

/** Runs the way `Match.tick` does: step, build every client's packet, commit. */
function run(sim: Simulation, warm: number, ticks: number): Run {
  const r: Run = { step: [], net: [], bytes: [], events: [] };
  const owners = [1, 2];
  const interests = owners.map(() => new Interest());
  owners.forEach((o, i) => interests[i].reset(visibleTo(sim.world, o, (e) => sim.stats(e), sim.terrain)));
  for (let t = 0; t < warm + ticks; t++) {
    const t0 = performance.now();
    sim.step();
    const t1 = performance.now();
    let bytes = 0;
    owners.forEach((o, i) => {
      const view = interests[i].update(visibleTo(sim.world, o, (e) => sim.stats(e), sim.terrain), sim.world.despawned);
      bytes += encodeTick(sim.world, sim.tick, sim.events, false, view, sim.alerts).byteLength;
    });
    const t2 = performance.now();
    const events = sim.events.length;
    sim.commit();
    if (t >= warm) {
      r.step.push(t1 - t0);
      r.net.push(t2 - t1);
      r.bytes.push(bytes);
      r.events.push(events);
    }
  }
  return r;
}

describe('performance of a heated fight', () => {
  it('two fortified bases and 2 x 200 mixed units keep the tick well inside 100 ms', () => {
    const sim = battle(200, 40);
    const r = run(sim, 20, 400);
    const total = r.step.map((s, i) => s + r.net[i]);
    if (REPORT) {
      process.stdout.write(
        `combat 200v200+40 towers: step mean ${mean(r.step).toFixed(2)} p95 ${quantile(r.step, 0.95).toFixed(2)} max ${Math.max(...r.step).toFixed(1)} | ` +
          `net mean ${mean(r.net).toFixed(2)} p95 ${quantile(r.net, 0.95).toFixed(2)} max ${Math.max(...r.net).toFixed(1)} | ` +
          `${Math.round(mean(r.bytes))} B/tick (max ${Math.max(...r.bytes)}), ${mean(r.events).toFixed(0)} event words/tick | ${sim.unit.dense.length} alive\n`,
      );
    }
    // Today (2026-12-25, desktop): step ~4 ms + fog/encode for 2 clients ~5 ms. Budgets are about 3x that, so only a real regression fails.
    expect(mean(total)).toBeLessThan(30 * SLACK);
    expect(quantile(total, 0.95)).toBeLessThan(50 * SLACK);
  }, 120_000);
});

describe('fog of war for a big base at rest', () => {
  it('replays what stationary viewers saw, at a fraction of the cost of scanning them again', () => {
    const sim = battle(200, 40);
    sim.step();
    sim.commit();
    // Nothing is moving after this: the towers, and the armies parked by pausing the clock, see the same tiles every tick.
    const viewers = viewersOf(sim.world, 1, (e) => sim.stats(e));
    const fresh = new VisionGrid(sim.terrain.width, sim.terrain.height);
    fresh.setSmoke([0, 0, -1]); // a (harmless) smoke list switches the remembered-viewer table off, so every viewer is scanned
    const cached = new VisionGrid(sim.terrain.width, sim.terrain.height);
    const time = (g: VisionGrid) => {
      for (let i = 0; i < 5; i++) {
        g.begin();
        g.add(sim.terrain, viewers);
      }
      const t0 = performance.now();
      for (let i = 0; i < 40; i++) {
        g.begin();
        g.add(sim.terrain, viewers);
      }
      return (performance.now() - t0) / 40;
    };
    const scanning = time(fresh);
    const replaying = time(cached);
    if (REPORT) process.stdout.write(`fog, ${viewers.length} viewers at rest: scanned ${scanning.toFixed(2)} ms, replayed ${replaying.toFixed(2)} ms\n`);
    expect(cached.cacheReplays).toBeGreaterThan(viewers.length * 30); // nearly every viewer replayed in every later look
    expect(replaying).toBeLessThan(scanning * 0.5);
  });
});
