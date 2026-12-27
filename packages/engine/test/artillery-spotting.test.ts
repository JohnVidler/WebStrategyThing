import { describe, expect, it } from 'vitest';
import { ARTILLERY_CLASS, HOWITZER_CLASS, MORTAR_CLASS, MORTAR_TOWER_CLASS, Simulation, TANK_CLASS, TaskType, TILE, type ClassTemplate } from '../src';

const at = (tiles: number) => tiles * TILE + TILE / 2;
const FULL = 1_000_000;

/** `cls` at (5, 10), ordered to Attack an enemy 20 tiles east (beyond every sensor), with or without a friendly scout beside it. */
function order(cls: ClassTemplate, spotter: boolean) {
  const sim = new Simulation({ width: 60, height: 40, seed: 1 });
  const bp = sim.blueprints.define(1, cls.name, [...cls.parts]);
  sim.setProgram(bp.id, cls.program);
  const e = bp.stats.structure ? sim.spawnStructure(bp, 5, 10) : sim.spawnUnit(bp, at(5), at(10));
  const dummy = sim.blueprints.define(2, 'Dummy', ['chassis.heavy', 'cpu.basic', 'battery.cell']);
  const d = sim.spawnUnit(dummy, at(25), at(10));
  const scoutBp = sim.blueprints.define(1, 'Scout', ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.long']);
  const scout = spotter ? sim.spawnUnit(scoutBp, at(25), at(14)) : -1;
  if (sim.cargo.has(e)) sim.cargo.f.amount[e] = 200;
  if (sim.stockpile.has(e)) sim.stockpile.f.amount[e] = 200;
  if (sim.energy.has(e)) sim.energy.f.amount[e] = bp.stats.energyCapacity;
  sim.health.f.hp[d] = FULL;
  const step = () => {
    sim.step();
    sim.commit();
  };
  step();
  const x0 = sim.pos.f.x[e];
  sim.issueCommand(1, e, TaskType.Attack, 25, 10, d, false);
  /** Steps until the enemy is hurt (or `ticks` pass) and says how far the shooter has moved, in tiles. */
  const fight = (ticks = 200) => {
    for (let i = 0; i < ticks && sim.health.f.hp[d] === FULL; i++) step();
    return { hit: sim.health.f.hp[d] < FULL, moved: Math.abs(sim.pos.f.x[e] - x0) / TILE };
  };
  return { sim, e, d, scout, fight };
}

describe('artillery ordered onto a target only an ally sees', () => {
  for (const cls of [MORTAR_CLASS, MORTAR_TOWER_CLASS, HOWITZER_CLASS, ARTILLERY_CLASS]) {
    it(`${cls.name} fires from where it stands`, () => {
      const r = order(cls, true).fight();
      expect(r.hit).toBe(true);
      expect(r.moved).toBeLessThan(1);
    });
  }

  it('drives in when nobody on its side sees the target', () => {
    const r = order(MORTAR_CLASS, false).fight(300);
    expect(r.moved).toBeGreaterThan(5);
  });

  it('leaves other guns as they were: a Tank closes in until its own sensor finds the target', () => {
    const r = order(TANK_CLASS, true).fight(300);
    expect(r.moved).toBeGreaterThan(5);
  });
});
