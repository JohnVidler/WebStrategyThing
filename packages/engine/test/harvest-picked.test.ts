import { describe, expect, it } from 'vitest';
import {
  compileUnitProgram, HARVESTER_CLASS, HQ_CLASS, Simulation, TaskType, TILE,
} from '../src';
import { prog } from './helpers';

/*
 * A field the player picks is kept across unloading (HarvestLoop with holdOrder), while harvesters nobody sent are
 * still spread by the depots. Near field at (14, 10), far one at (40, 10), the HQ between home and both.
 */
const OWNER = 1;

function world() {
  const sim = new Simulation({ width: 64, height: 32, seed: 1 });
  const define = (c: typeof HQ_CLASS) => {
    const d = sim.blueprints.define(OWNER, c.name, c.parts);
    sim.setProgram(d.id, c.program);
    return d;
  };
  const at = (tiles: number) => tiles * TILE + TILE / 2;
  const hq = sim.spawnStructure(define(HQ_CLASS), 6, 8);
  const near = sim.spawnResource(at(14), at(10), 2000);
  const far = sim.spawnResource(at(40), at(10), 2000);
  const e = sim.spawnUnit(define(HARVESTER_CLASS), at(11), at(13));
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      // Energy is not what is being tested.
      sim.energy.f.amount[e] = sim.stats(e).energyCapacity;
      sim.step();
      sim.commit();
    }
  };
  const runUntil = (done: () => boolean, max = 3000) => {
    for (let i = 0; i < max && !done(); i++) run(1);
    expect(done()).toBe(true);
  };
  const send = (field: number, queue = false) => sim.issueOrder(OWNER, e, 0, 0, field, queue);
  const target = () => sim.world.resolve(sim.tasks[e]!.target(0));
  const cargo = () => sim.cargo.f.amount[e];
  const full = () => sim.stats(e).cargo;
  /** Runs through `n` deliveries, checking the order still names `field` after each. */
  const delivers = (field: number, n: number) => {
    for (let i = 0; i < n; i++) {
      runUntil(() => cargo() >= full());
      expect(target()).toBe(field);
      runUntil(() => cargo() === 0);
      run(20);
      expect(sim.tasks[e]!.type(0)).toBe(TaskType.Harvest);
      expect(target()).toBe(field);
      expect(sim.tasks[e]!.count).toBe(1);
    }
  };
  return { sim, e, hq, near, far, run, runUntil, send, target, cargo, full, delivers };
}

describe('a field the player picked', () => {
  it('is left to the depot when nobody picked one', () => {
    const w = world();
    w.runUntil(() => w.cargo() >= w.full());
    expect(w.target()).toBe(w.near);
    w.runUntil(() => w.cargo() === 0);
    w.run(50);
    expect(w.target()).toBe(w.near);
  });

  it('is kept when ordered empty handed', () => {
    const w = world();
    w.run(5);
    w.send(w.far);
    w.delivers(w.far, 3);
  });

  it('is kept when ordered part loaded', () => {
    const w = world();
    w.runUntil(() => w.cargo() > 0 && w.cargo() < w.full());
    w.send(w.far);
    w.delivers(w.far, 2);
  });

  it('is kept when ordered with a full load', () => {
    const w = world();
    w.runUntil(() => w.cargo() >= w.full());
    w.send(w.far);
    w.delivers(w.far, 3);
  });

  it('is kept when ordered while docked, the depot having its own idea', () => {
    for (let delay = 0; delay < 4; delay++) {
      const w = world();
      w.runUntil(() => w.cargo() >= w.full());
      w.runUntil(() => w.cargo() === 0);
      w.run(delay);
      w.send(w.far);
      w.delivers(w.far, 2);
    }
  });

  it('is given up when spent, and the harvester finds other work', () => {
    const w = world();
    // Two loads' worth.
    w.sim.resource.f.amount[w.far] = w.full() * 2;
    w.send(w.far);
    w.runUntil(() => !w.sim.world.isAlive(w.far) || w.sim.resource.f.amount[w.far] <= 4);
    w.runUntil(() => w.target() === w.near);
    w.runUntil(() => w.cargo() >= w.full());
    w.runUntil(() => w.cargo() === 0);
  });

  it('is given up for another order', () => {
    const w = world();
    w.send(w.far);
    w.delivers(w.far, 1);
    w.sim.issueOrder(OWNER, w.e, 20, 20, -1, false);
    w.run(2);
    expect(w.sim.tasks[w.e]!.type(0)).toBe(TaskType.Move);
    w.send(w.near);
    w.delivers(w.near, 2);
  });

  it('gives way to a queued order after the load in hand', () => {
    const w = world();
    w.send(w.far);
    w.send(w.near, true);
    w.runUntil(() => w.target() === w.near);
    w.delivers(w.near, 2);
  });

  it('is kept while there is nowhere to unload', () => {
    const w = world();
    w.send(w.far);
    w.runUntil(() => w.cargo() > 0);
    const room = () => w.sim.stats(w.hq).resourceCapacity;
    w.sim.stockpile.f.amount[w.hq] = room();
    w.runUntil(() => w.cargo() >= w.full());
    w.run(400);
    expect(w.target()).toBe(w.far);
    expect(w.cargo()).toBe(w.full());
    w.sim.stockpile.f.amount[w.hq] = 0;
    w.delivers(w.far, 2);
  });

  it('is not what the starting orders or the Harvest button give', () => {
    const w = world();
    w.sim.issueOrder(OWNER, w.e, 0, 0, w.far, false, false);
    w.run(2);
    expect(w.sim.holdOrder(w.e)).toBe(0);
    w.sim.issueCommand(OWNER, w.e, TaskType.Harvest, 30, 10, -1, false);
    w.run(2);
    expect(w.sim.holdOrder(w.e)).toBe(0);
    w.sim.issueCommand(OWNER, w.e, TaskType.Harvest, 0, 0, w.far, false);
    w.run(2);
    expect(w.sim.holdOrder(w.e)).toBe(1);
  });

  it('compiles with the block settings turned off', () => {
    expect(() => compileUnitProgram(prog('use(HarvestLoop, { voice: 0 });'))).not.toThrow();
  });
});
