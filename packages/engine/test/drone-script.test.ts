import { describe, expect, it } from 'vitest';
import { FLOW_HOST, Simulation, TILE, bayCounts, fillBay, parseText, printText } from '../src';
import { prog } from './helpers';

const at = (tiles: number) => tiles * TILE + TILE / 2;
const CARRIER2 = ['chassis.heavy', 'cpu.basic', 'motor.large', 'sensor.long', 'hangar.bay', 'hangar.bay', 'cargo.hold', 'battery.large'];
const DRONE = ['chassis.light', 'cpu.basic', 'rotor', 'gun.light'];
const DUMMY = ['chassis.heavy', 'cpu.basic', 'battery.cell'];

/** A two-bay carrier running `source`, with a tough enemy 12 tiles away. */
function setup(source: string) {
  const sim = new Simulation({ width: 60, height: 40, seed: 6 });
  sim.blueprints.define(1, 'Wasp', DRONE);
  const bp = sim.blueprints.define(1, 'Hive', CARRIER2);
  sim.setProgram(bp.id, prog(source));
  const c = sim.spawnUnit(bp, at(10), at(20));
  sim.energy.f.amount[c] = sim.stats(c).energyCapacity;
  sim.cargo.f.amount[c] = 400;
  const foe = sim.spawnUnit(sim.blueprints.define(2, 'Dummy', DUMMY), at(22), at(20));
  sim.health.f.hp[foe] = 100000;
  return { sim, c, foe };
}
const tick = (sim: Simulation, n = 1) => {
  for (let i = 0; i < n; i++) {
    sim.step();
    sim.commit();
  }
};
const errors = (src: string) => parseText(src, FLOW_HOST).errors.map((e) => e.message);

describe('fire(h, n) and the drone calls in scripts', () => {
  it('the optional count compiles in text form, round-trips, and a wrong count is still an error', () => {
    for (const call of ['fire(foe)', 'fire(foe, 2)']) {
      const src = `on(Every, { ticks: 5 }, () => {\n  const foe = scan();\n  ${call};\n});\n`;
      const parsed = parseText(src, FLOW_HOST);
      expect(parsed.errors).toEqual([]);
      expect(errors(printText(parsed.doc, FLOW_HOST))).toEqual([]);
    }
    expect(errors('on(Spawned, () => {\n  fire(1, 2, 3);\n});')[0]).toMatch(/takes 1 to 2 argument/);
    expect(errors('on(Spawned, () => {\n  fire();\n});')[0]).toMatch(/takes 1 to 2 argument/);
    expect(errors('on(Spawned, () => {\n  weaponFire(0);\n});')[0]).toMatch(/takes 2 argument/);
  });

  it('fire(h, n) sends at most n drones out; fire(h) sends them all', () => {
    for (const [call, want] of [['fire(foe, 1)', 1], ['fire(foe, 3)', 3], ['fire(foe, 0)', 4], ['fire(foe)', 4], ['fire(foe, 99)', 4]] as const) {
      const { sim, c } = setup(`on(Every, { ticks: 2 }, () => {\n  const foe = scan();\n  if (foe >= 0) {\n    ${call};\n  }\n});`);
      fillBay(sim, c);
      tick(sim, 150);
      const out = bayCounts(sim, c, -1);
      expect(out.out, call).toBe(want);
      expect(out.docked + out.out, call).toBe(out.capacity);
    }
  });

  it('fire with a handle that is not a unit is harmless', () => {
    const { sim, c } = setup('on(Every, { ticks: 2 }, () => {\n  fire(12345, 2);\n  fire(-1);\n});');
    fillBay(sim, c);
    tick(sim, 40);
    expect(bayCounts(sim, c, -1).out).toBe(0);
  });

  it('buildDrone sets a bay design and refuses a bad bay or an unknown design; the counts read back with two bays', () => {
    const { sim, c } = setup(
      [
        'on(Spawned, () => {',
        "  config.buildDrone(0, 'Nothing');",
        "  config.buildDrone(2, 'Wasp');",
        "  config.buildDrone(-1, 'Wasp');",
        "  config.buildDrone(1, 'Wasp');",
        "  notify('bays=' + bays() + ' cap=' + droneCapacity(-1) + '/' + droneCapacity(0) + ' d=' + dronesDocked(1) + ' o=' + dronesOut(-1), NOTE_INFO);",
        '});',
      ].join('\n'),
    );
    sim.step();
    expect(sim.notices.map((n) => n.text)).toEqual(['bays=2 cap=4/2 d=0 o=0']);
    // Only the valid call took effect; the bad ones were refused.
    const slots = sim.bays.get(c)!.slots;
    expect(slots[0].droneClass).toBe(-1);
    expect(slots[1].droneClass).toBeGreaterThanOrEqual(0);
    expect(slots.length).toBe(2);
  });

  it('the DroneBay block with a count compiles and limits the swarm', () => {
    const { sim, c } = setup('use(DroneBay, { class: "Wasp", interval: 2, count: 2 });');
    fillBay(sim, c);
    tick(sim, 150);
    expect(bayCounts(sim, c, -1).out).toBe(2);
  });
});
