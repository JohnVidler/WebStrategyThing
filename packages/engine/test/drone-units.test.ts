import { describe, expect, it } from 'vitest';
import { CommandError, Simulation, TILE, engage, fillBay } from '../src';

const at = (tiles: number) => tiles * TILE + TILE / 2;
const tick = (sim: Simulation, n = 1) => {
  for (let i = 0; i < n; i++) {
    sim.step();
    sim.commit();
  }
};

/** A carrier with full bays and a launched drone. */
function launched() {
  const sim = new Simulation({ width: 60, height: 40, seed: 6 });
  sim.blueprints.define(1, 'Wasp', ['chassis.light', 'cpu.basic', 'rotor', 'gun.light']);
  const c = sim.spawnUnit(sim.blueprints.define(1, 'Hive', ['chassis.heavy', 'cpu.basic', 'motor.large', 'hangar.bay', 'cargo.hold', 'battery.large']), at(10), at(20));
  sim.energy.f.amount[c] = sim.stats(c).energyCapacity;
  sim.cargo.f.amount[c] = 400;
  fillBay(sim, c);
  const foe = sim.spawnUnit(sim.blueprints.define(2, 'Dummy', ['chassis.heavy', 'cpu.basic', 'battery.cell']), at(22), at(20));
  sim.health.f.hp[foe] = 100000;
  engage(sim, c, foe, 1);
  tick(sim, 30);
  const drone = sim.unit.dense.find((e) => sim.drone.has(e));
  if (drone === undefined) throw new Error('no drone launched');
  return { sim, c, drone };
}

describe('drones are not player units', () => {
  it('refuse every player order, command, button and stop', () => {
    const { sim, drone } = launched();
    expect(() => sim.issueOrder(1, drone, at(5), at(5), -1, false)).toThrow(CommandError);
    expect(() => sim.issueStop(1, drone, false)).toThrow(CommandError);
    expect(() => sim.issueControl(1, drone, 'x', 1)).toThrow(CommandError);
    expect(() => sim.demolish(1, drone)).toThrow(CommandError);
  });

  it('are the only owned mobile entities flagged, so a cap that skips them counts only the carrier', () => {
    const { sim } = launched();
    const owned = sim.unit.dense.filter((e) => sim.unit.f.owner[e] === 1 && !sim.stats(e).structure);
    const counted = owned.filter((e) => !sim.drone.has(e));
    expect(owned.length).toBeGreaterThan(counted.length);
    expect(counted.length).toBe(1);
  });
});
