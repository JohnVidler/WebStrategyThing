import { describe, expect, it } from 'vitest';
import {
  DRONE_BAY_CAPACITY,
  DRONE_PRESETS,
  STARTER_CLASSES,
  Simulation,
  TILE,
  WASP_CLASS,
  bayCounts,
  defineClass,
  deriveStats,
  engage,
  fillBay,
  isDroneDesign,
  setDroneClass,
} from '../src';

const at = (tiles: number) => tiles * TILE + TILE / 2;
const tick = (sim: Simulation, n = 1) => {
  for (let i = 0; i < n; i++) {
    sim.step();
    sim.commit();
  }
};

const DRONE = ['chassis.drone', 'rotor', 'gun.light', 'battery.cell', 'battery.cell'];
const CARRIER = ['chassis.heavy', 'cpu.basic', 'motor.large', 'hangar.bay', 'cargo.hold', 'battery.large'];

describe('drone designs', () => {
  it('a drone airframe with no CPU and no sensor is valid and is the only chassis that makes a drone design', () => {
    expect(() => deriveStats(DRONE)).not.toThrow();
    expect(isDroneDesign(DRONE)).toBe(true);
    expect(isDroneDesign(['chassis.drone', 'cpu.basic', 'rotor', 'gun.light'])).toBe(false);
    expect(deriveStats(DRONE).cyclesPerTick).toBe(0);
    expect(deriveStats(DRONE).speed).toBeGreaterThan(0);
    // Only the drone airframe makes a drone design; another chassis without a CPU is a plain (mute) unit, never offered to a factory-less bay by the designer.
    expect(isDroneDesign(['chassis.light', 'rotor', 'gun.light'])).toBe(false);
    expect(isDroneDesign(['frame.large'])).toBe(false);
  });

  it('the Wasp is a preset drone design, not a starter class, and every player gets it', () => {
    expect(STARTER_CLASSES).not.toContain(WASP_CLASS);
    expect(DRONE_PRESETS).toContain(WASP_CLASS);
    expect(isDroneDesign(WASP_CLASS.parts)).toBe(true);
    expect(WASP_CLASS.program).toBe('');
    const sim = new Simulation({ width: 40, height: 30, seed: 2 });
    expect(defineClass(sim, 1, WASP_CLASS).name).toBe('Wasp');
    expect(sim.blueprints.find(1, 'Wasp')).toBeDefined();
  });

  it('a factory refuses to produce a drone design', () => {
    const sim = new Simulation({ width: 60, height: 40, seed: 3 });
    const wasp = defineClass(sim, 1, WASP_CLASS);
    const factory = sim.blueprints.define(1, 'Works', ['frame.large', 'cpu.basic', 'factory.light', 'factory.medium', 'factory.micro', 'battery.cell']);
    const f = sim.spawnStructure(factory, 20, 20);
    expect(() => sim.enqueueProduction(1, f, wasp.id)).toThrow(/drone design/);
  });

  it('a bay accepts it, builds it, launches it at a locked target and it damages the target without a CPU', () => {
    const sim = new Simulation({ width: 60, height: 40, seed: 6 });
    const wasp = defineClass(sim, 1, WASP_CLASS);
    const c = sim.spawnUnit(sim.blueprints.define(1, 'Hive', CARRIER), at(10), at(20));
    sim.energy.f.amount[c] = sim.stats(c).energyCapacity;
    sim.cargo.f.amount[c] = 400;
    expect(setDroneClass(sim, c, 0, 'Wasp')).toBe(true);
    tick(sim, wasp.stats.buildTime * 4 + 60);
    expect(bayCounts(sim, c, 0).docked).toBe(DRONE_BAY_CAPACITY);
    const foe = sim.spawnUnit(sim.blueprints.define(2, 'Dummy', ['chassis.heavy', 'cpu.basic', 'battery.cell']), at(20), at(20));
    sim.health.f.hp[foe] = 100000;
    let out = -1;
    for (let i = 0; i < 80; i++) {
      engage(sim, c, foe, 0);
      tick(sim);
      if (out < 0 && sim.bays.get(c)!.slots[0].out.length) out = sim.world.resolve(sim.bays.get(c)!.slots[0].out[0].h);
    }
    expect(out).toBeGreaterThanOrEqual(0);
    expect(sim.stats(out).cyclesPerTick).toBe(0);
    expect(sim.health.f.hp[foe]).toBeLessThan(100000);
    // It spent battery flying.
    expect(sim.energy.f.amount[out]).toBeLessThan(wasp.stats.energyCapacity);
  });

  it('a drone can fly a full sortie on its battery', () => {
    const s = deriveStats(DRONE);
    // Motor use per tick against the usable battery (80%): at least DRONE_SORTIE_TICKS of flight.
    expect((s.energyCapacity * 0.8) / s.motorUse).toBeGreaterThanOrEqual(400);
    const sim = new Simulation({ width: 40, height: 30, seed: 4 });
    defineClass(sim, 1, WASP_CLASS);
    const c = sim.spawnUnit(sim.blueprints.define(1, 'Hive', CARRIER), at(10), at(10));
    fillBay(sim, c);
    expect(bayCounts(sim, c, 0).docked).toBe(DRONE_BAY_CAPACITY);
  });
});
