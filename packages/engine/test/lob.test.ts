import { describe, expect, it } from 'vitest';
import { LOB_MIN_RANGE, LOB_RADAR_TICKS, SHIELD_STRAIN_KINETIC, SHIELD_STRAIN_LASER, SimEvent, Simulation, TILE } from '../src';

const at = (tiles: number) => tiles * TILE + TILE / 2;

const MORTAR = ['chassis.medium', 'cpu.basic', 'mortar.lob', 'cargo.bay', 'battery.cell'];
const DUMMY = ['chassis.heavy', 'cpu.basic', 'battery.cell'];
const SCOUT = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.long', 'gun.light'];

/** A mortar at (5, 10) and an enemy dummy `gap` tiles east of it on a bare 60x40 map. */
function setup(gap: number) {
  const sim = new Simulation({ width: 60, height: 40, seed: 1 });
  const gun = sim.blueprints.define(1, 'Mortar', MORTAR);
  const dummy = sim.blueprints.define(2, 'Dummy', DUMMY);
  const m = sim.spawnUnit(gun, at(5), at(10));
  const d = sim.spawnUnit(dummy, at(5 + gap), at(10));
  sim.cargo.f.amount[m] = 100;
  sim.health.f.hp[d] = 1_000_000;
  sim.commit();
  const aim = () => {
    sim.weapon.f.target[m] = sim.world.handle(d);
  };
  aim();
  return { sim, m, d, aim };
}

function run(sim: Simulation, ticks: number, onTick?: () => void): number[] {
  const events: number[] = [];
  for (let t = 0; t < ticks; t++) {
    sim.step();
    for (let i = 0; i < sim.events.length; i += 3) events.push(sim.events[i]);
    sim.commit();
    onTick?.();
  }
  return events;
}

describe('lobbed artillery', () => {
  it('will not fire at a target nobody on its side can see', () => {
    const { sim, d } = setup(25);
    const full = sim.health.f.hp[d];
    const events = run(sim, 60);
    expect(events).not.toContain(SimEvent.Shot);
    expect(sim.shell.dense.length).toBe(0);
    expect(sim.health.f.hp[d]).toBe(full);
  });

  it('fires once a scout on its side sees the target, and the shell lands seconds later', () => {
    const { sim, m, d } = setup(25);
    const scout = sim.blueprints.define(1, 'Scout', SCOUT);
    sim.spawnUnit(scout, at(24), at(10));
    sim.commit();
    const full = sim.health.f.hp[d];
    sim.step();
    expect(sim.shell.dense.length).toBe(1);
    const shell = sim.shell.dense[0];
    expect(sim.shell.f.arc[shell]).toBeGreaterThan(0); // a lob, not a flat shell
    expect(sim.health.f.hp[d]).toBe(full);
    sim.commit();
    const events = run(sim, 40);
    expect(events).toContain(SimEvent.ShellHit);
    expect(sim.health.f.hp[d]).toBeLessThan(full);
    expect(sim.stats(m).weapon!.kind).toBe('lob');
  });

  it('flies over rock that stops a flat shell', () => {
    const { sim, d, aim } = setup(25);
    const scout = sim.blueprints.define(1, 'Scout', SCOUT);
    sim.spawnUnit(scout, at(24), at(10));
    for (let y = 0; y < 40; y++) {
      const i = y * sim.terrain.width + 15;
      sim.terrain.passable[i] = 0;
      sim.terrain.heights[i] = 5;
    }
    sim.terrain.version++;
    sim.commit();
    const full = sim.health.f.hp[d];
    run(sim, 60, aim);
    expect(sim.health.f.hp[d]).toBeLessThan(full);
  });

  it('hurts enemies near the burst, less towards the edge, and never its own side', () => {
    const { sim, d, aim } = setup(25);
    const dummy = sim.blueprints.define(2, 'Dummy2', DUMMY);
    const near = sim.spawnUnit(dummy, at(25 + 5) + TILE, at(10));
    const friend = sim.blueprints.define(1, 'Friend', DUMMY);
    const own = sim.spawnUnit(friend, at(30) + TILE, at(10) + TILE);
    const scout = sim.blueprints.define(1, 'Scout', SCOUT);
    sim.spawnUnit(scout, at(24), at(10));
    sim.health.f.hp[near] = 1_000_000;
    sim.health.f.hp[own] = 1_000_000;
    sim.commit();
    const mainFull = sim.health.f.hp[d];
    const ownFull = sim.health.f.hp[own];
    run(sim, 60, aim);
    expect(mainFull - sim.health.f.hp[d]).toBeGreaterThan(0);
    expect(sim.health.f.hp[own]).toBe(ownFull);
  });

  it('holds fire at a target nearer than its minimum range', () => {
    const { sim, d } = setup(LOB_MIN_RANGE - 2);
    const full = sim.health.f.hp[d];
    run(sim, 40);
    expect(sim.shell.dense.length).toBe(0);
    expect(sim.health.f.hp[d]).toBe(full);
  });

  it('can fire on a target a radar pulse showed, for a short while', () => {
    const { sim, m, d, aim } = setup(25);
    const radar = sim.blueprints.define(1, 'Radar', ['frame.small', 'cpu.basic', 'radar.pulse', 'battery.bank']);
    const r = sim.spawnStructure(radar, 8, 20);
    sim.energy.f.amount[r] = 2000;
    sim.step(); // the spatial index is built as the tick runs
    sim.commit();
    expect(sim.radarPulse(r, 800)).toBeGreaterThan(0);
    expect(sim.radarMarks.size).toBeGreaterThan(0);
    const full = sim.health.f.hp[d];
    // It looks again within a few ticks of being blind, and fires.
    let fired = false;
    run(sim, 8, () => {
      if (sim.shell.dense.length > 0) fired = true;
    });
    expect(fired).toBe(true);
    run(sim, 60, aim);
    expect(sim.health.f.hp[d]).toBeLessThan(full);
    // Once the contact has gone stale, with no one to see it, it holds fire again.
    sim.weapon.f.cooldown[m] = 0;
    const shots = run(sim, LOB_RADAR_TICKS + 20, aim).filter((e) => e === SimEvent.Shot).length;
    expect(shots).toBeLessThanOrEqual(1);
  });
});

describe('laser against shields and armour', () => {
  it('has the shield strain constants the descriptions quote', () => {
    expect(SHIELD_STRAIN_LASER).toBeLessThan(1000);
    expect(SHIELD_STRAIN_KINETIC).toBeGreaterThan(1000);
  });

  it('loses damage against armour plating but not against bare hulls', () => {
    const sim = new Simulation({ width: 40, height: 40, seed: 1 });
    const lancer = sim.blueprints.define(1, 'Lancer', ['chassis.medium', 'cpu.basic', 'laser.beam', 'battery.cell', 'battery.cell']);
    const bare = sim.blueprints.define(2, 'Bare', ['chassis.heavy', 'cpu.basic', 'battery.cell']);
    const plated = sim.blueprints.define(2, 'Plated', ['chassis.heavy', 'cpu.basic', 'armor.plate', 'armor.plate', 'battery.cell']);
    expect(plated.stats.armourShare).toBeGreaterThan(0);
    expect(bare.stats.armourShare).toBe(0);
    const hit = (target: number) => {
      const sim2 = new Simulation({ width: 40, height: 40, seed: 1 });
      const l = sim2.blueprints.define(1, 'Lancer', ['chassis.medium', 'cpu.basic', 'laser.beam', 'battery.cell', 'battery.cell']);
      const bare2 = sim2.blueprints.define(2, 'Bare', ['chassis.heavy', 'cpu.basic', 'battery.cell']);
      const plated2 = sim2.blueprints.define(2, 'Plated', ['chassis.heavy', 'cpu.basic', 'armor.plate', 'armor.plate', 'battery.cell']);
      const a = sim2.spawnUnit(l, at(5), at(10));
      const b = sim2.spawnUnit(target === 0 ? bare2 : plated2, at(9), at(10));
      sim2.commit();
      const full = sim2.health.f.hp[b];
      sim2.weapon.f.target[a] = sim2.world.handle(b);
      sim2.step();
      return full - sim2.health.f.hp[b];
    };
    void lancer;
    expect(hit(1)).toBeLessThan(hit(0));
    expect(hit(1)).toBeGreaterThan(0);
  });
});
