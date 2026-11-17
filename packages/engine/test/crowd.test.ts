import { describe, expect, it } from 'vitest';
import { CORNERS, createMatch, setUpPlayer, TILE, type Simulation } from '../src';

/**
 * Crowds on open ground must make progress: units that meet (head on, or across each other's diagonal) must pass, not
 * push each other about. The measure is how far a unit walks against how far it had to, and how long a group takes.
 */

function setup() {
  const sim = createMatch(42);
  setUpPlayer(sim, 1, CORNERS[0], 500);
  setUpPlayer(sim, 2, CORNERS[1], 500);
  for (const e of [...sim.unit.dense]) if (sim.unit.f.owner[e] === 1 && sim.motion.has(e)) sim.destroyEntity(e);
  return sim;
}

/** The top-left tile of an open square of 16 x 16 tiles found on the map itself. */
function openSquare(sim: Simulation) {
  const n = 16;
  for (let y0 = 3; y0 < sim.terrain.height - n; y0++)
    for (let x0 = 3; x0 < sim.terrain.width - n; x0++) {
      let ok = true;
      for (let y = y0; y < y0 + n && ok; y++) for (let x = x0; x < x0 + n && ok; x++) if (!sim.terrain.walkable(x, y)) ok = false;
      if (ok) return { x0, y0 };
    }
  throw new Error('no open square on the test map');
}

const mean = (v: number[]) => v.reduce((p, q) => p + q, 0) / v.length;

/** Steps until every unit is within 2.6 tiles of its goal (or `ticks` pass). Returns that tick (-1 if never) and each unit's path length over the direct distance. */
function walk(sim: Simulation, units: number[], goals: [number, number][], ticks: number) {
  const last = units.map((u) => [sim.pos.f.x[u], sim.pos.f.y[u]]);
  const direct = units.map((u, i) => Math.hypot(goals[i][0] - last[i][0], goals[i][1] - last[i][1]));
  const walked = units.map(() => 0);
  let arrivedAt = -1;
  for (let t = 0; t < ticks && arrivedAt < 0; t++) {
    sim.step();
    let all = true;
    units.forEach((u, i) => {
      walked[i] += Math.hypot(sim.pos.f.x[u] - last[i][0], sim.pos.f.y[u] - last[i][1]);
      last[i] = [sim.pos.f.x[u], sim.pos.f.y[u]];
      if (Math.hypot(last[i][0] - goals[i][0], last[i][1] - goals[i][1]) > 2.6 * TILE) all = false;
    });
    if (all) arrivedAt = t;
  }
  return { arrivedAt, detour: walked.map((w, i) => w / Math.max(direct[i], 1)) };
}

describe('two units meeting', () => {
  for (const cls of ['Scout', 'Tank', 'Juggernaut']) {
    for (const [label, from, to] of [
      ['head on along a row', [3, 8], [13, 8]],
      ['across a diagonal', [3, 3], [13, 13]],
      ['across a diagonal, one a little off line', [3, 3], [13, 9]],
    ] as const) {
      it(`${cls} ${label} pass without wandering`, () => {
        const sim = setup();
        const { x0, y0 } = openSquare(sim);
        const bp = sim.blueprints.find(1, cls)!;
        const at = (p: readonly number[]): [number, number] => [(x0 + p[0]) * TILE, (y0 + p[1]) * TILE];
        const offLine = label.includes('little off');
        // The other starts where `a` is going; in the off-line case it comes from the far corner, so the pair is not symmetric.
        const bFrom = offLine ? [13, 13] : to;
        const bTo = offLine ? [3, 7] : from;
        const a = sim.spawnUnit(bp, ...at(from));
        const b = sim.spawnUnit(bp, ...at(bFrom));
        sim.setDestination(a, ...at(to));
        sim.setDestination(b, ...at(bTo));
        const r = walk(sim, [a, b], [at(to), at(bTo)], 400);
        expect(r.arrivedAt).toBeGreaterThan(0);
        expect(r.arrivedAt).toBeLessThan(150);
        expect(Math.max(...r.detour)).toBeLessThan(1.6);
      });
    }
  }
});

describe('crowds moving diagonally make progress', () => {
  /** `n` units of the given classes start in one corner of the square and `n` in the opposite one, each group heading for the other's start. */
  function swap(classes: string[], n: number) {
    const sim = setup();
    const { x0, y0 } = openSquare(sim);
    const units: number[] = [];
    const goals: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const bp = sim.blueprints.find(1, classes[i % classes.length])!;
      const dx = (i % 2) * 2.5 * TILE;
      const dy = Math.floor(i / 2) * 2.5 * TILE;
      const ax = x0 * TILE + 3 * TILE + dx;
      const ay = y0 * TILE + 3 * TILE + dy;
      const bx = (x0 + 14) * TILE - dx;
      const by = (y0 + 14) * TILE - dy;
      const a = sim.spawnUnit(bp, ax, ay);
      const b = sim.spawnUnit(bp, bx, by);
      sim.setDestination(a, bx, by);
      sim.setDestination(b, ax, ay);
      units.push(a, b);
      goals.push([bx, by], [ax, ay]);
    }
    return walk(sim, units, goals, 1200);
  }

  for (const [label, classes, limit] of [
    ['Scouts', ['Scout'], 150],
    ['Tanks', ['Tank'], 200],
    ['Juggernauts', ['Juggernaut'], 300],
    ['a mix of hulls', ['Scout', 'Tank', 'Juggernaut'], 300],
  ] as const) {
    it(`two groups of 6 ${label} swapping corners all get across`, () => {
      const r = swap([...classes], 6);
      expect(r.arrivedAt).toBeGreaterThan(0);
      expect(r.arrivedAt).toBeLessThan(limit);
      expect(mean(r.detour)).toBeLessThan(1.8);
    });
  }

  it('a group sent diagonally to one spot gets there', () => {
    const sim = setup();
    const { x0, y0 } = openSquare(sim);
    const bp = sim.blueprints.find(1, 'Scout')!;
    const units: number[] = [];
    const goals: [number, number][] = [];
    const gx = (x0 + 13) * TILE;
    const gy = (y0 + 13) * TILE;
    for (let i = 0; i < 16; i++) {
      const u = sim.spawnUnit(bp, (x0 + 2 + (i % 4) * 1.2) * TILE, (y0 + 2 + Math.floor(i / 4) * 1.2) * TILE);
      sim.setDestination(u, gx, gy);
      units.push(u);
      goals.push([gx, gy]);
    }
    const r = walk(sim, units, goals, 600);
    expect(r.arrivedAt).toBeGreaterThan(0);
    expect(r.arrivedAt).toBeLessThan(100);
  });
});
