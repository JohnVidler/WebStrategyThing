import { describe, expect, it } from 'vitest';
import { HARVESTER_CLASS, Simulation, TaskFlag, TaskType, TILE, VoiceLine, type VoiceCue } from '../src';
import { prog } from './helpers';

/** The voice lines that are not orders or hits: each is said by the built-in VoiceLines block (or the block that knows the moment) through the real simulation. */

const parts = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];
/** Every line of the VoiceLines block always plays (VOICE_ALWAYS = 1), the idle one after 1 second. */
const ALL = 'use(VoiceLines, { spawn: 1, flat: 1, revived: 1, idle: 1, idleAfter: 5, kill: 1 });\n';

function run(sim: Simulation, n: number): VoiceCue[] {
  const out: VoiceCue[] = [];
  for (let i = 0; i < n; i++) {
    sim.step();
    out.push(...sim.voices.cues);
    sim.commit();
  }
  return out;
}
const lines = (cues: readonly VoiceCue[]): number[] => cues.map((c) => c.line);

function squad(source: string, count: number, seed = 1, warm = 12) {
  const sim = new Simulation({ width: 40, height: 40, seed });
  const bp = sim.blueprints.define(1, 'Trooper', parts);
  sim.setProgram(bp.id, prog(source));
  const ids: number[] = [];
  for (let i = 0; i < count; i++) ids.push(sim.spawnUnit(bp, (5 + i) * TILE, 5 * TILE));
  return { sim, bp, ids, first: run(sim, warm) };
}

describe('voice lines: moments in a unit\'s life', () => {
  it('says its spawn line once, when it is first built', () => {
    const { sim, first } = squad(ALL, 1, 1, 3);
    expect(lines(first)).toEqual([VoiceLine.Spawn]);
    expect(lines(run(sim, 20))).toEqual([]);
  });

  it('says it is flat the moment its energy runs out, and that it is back when supplied', () => {
    const { sim, ids } = squad(ALL, 1);
    sim.energy.f.amount[ids[0]] = 0;
    expect(lines(run(sim, 3))).toEqual([VoiceLine.Flat]);
    expect(lines(run(sim, 30))).toEqual([]); // stays silent while flat
    sim.energy.f.amount[ids[0]] = 80;
    expect(lines(run(sim, 3))).toEqual([VoiceLine.Revived]);
  });

  it('says it is low on energy (RechargeWhenLow) at its usual chance', () => {
    let said = 0;
    for (let seed = 1; seed <= 6 && said === 0; seed++) {
      const { sim, ids } = squad('use(RechargeWhenLow, { below: 25 });\nuse(VoiceLines);\n', 6, seed);
      for (const e of ids) sim.energy.f.amount[e] = 10;
      said = lines(run(sim, 5)).filter((l) => l === VoiceLine.LowEnergy).length;
    }
    expect(said).toBeGreaterThan(0);
  });

  it('says so when a player order is one it cannot take, and only then', () => {
    let said = 0;
    for (let seed = 1; seed <= 8 && said === 0; seed++) {
      const { sim, ids } = squad('use(VoiceLines);\n', 1, seed);
      sim.pushOrder(ids[0], TaskType.Move, 30, 30, -1, TaskFlag.Building);
      expect(lines(run(sim, 3))).toEqual([]); // not the player's order
      sim.orderGroup(() => sim.issueOrder(1, ids[0], 30, 30, -1, false));
      said = lines(run(sim, 3)).filter((l) => l === VoiceLine.OrderInvalid).length;
    }
    expect(said).toBe(1);
  });

  it('speaks up after standing idle for a long time, and not while it has something to do', () => {
    const { sim, ids } = squad(ALL + 'use(TakeOrders, { types: [MOVE, STOP, CHARGE] });\n', 1);
    sim.issueOrder(1, ids[0], 35, 5, -1, false);
    expect(lines(run(sim, 40))).not.toContain(VoiceLine.Idle); // walking
    sim.issueStop(1, ids[0], false);
    run(sim, 20);
    sim.tasks[ids[0]]!.clear();
    expect(lines(run(sim, 120))).toContain(VoiceLine.Idle);
  });

  it('tells the shooter when its weapon kills something', () => {
    const sim = new Simulation({ width: 40, height: 40, seed: 3 });
    const bp = sim.blueprints.define(1, 'Gunner', ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light']);
    sim.setProgram(bp.id, prog(ALL + "use(EngageEnemies, { watch: [ENEMY], interval: 5, holdFireKey: '' });\n"));
    const victim = sim.blueprints.define(2, 'Target', parts);
    const gunner = sim.spawnUnit(bp, 10 * TILE, 10 * TILE);
    const target = sim.spawnUnit(victim, 12 * TILE, 10 * TILE);
    run(sim, 2);
    let killed = false;
    const all: number[] = [];
    for (let i = 0; i < 600 && !killed; i++) {
      all.push(...lines(run(sim, 1)));
      killed = !sim.world.isAlive(target);
    }
    expect(killed).toBe(true);
    all.push(...lines(run(sim, 5)));
    expect(all).toContain(VoiceLine.Kill);
    expect(sim.world.isAlive(gunner)).toBe(true);
  });

  it('a full harvester with nowhere to put the load says so', () => {
    const sim = new Simulation({ width: 40, height: 40, seed: 5 });
    const bp = sim.blueprints.define(1, 'Harvester', HARVESTER_CLASS.parts);
    sim.setProgram(bp.id, prog(HARVESTER_CLASS.text!));
    sim.spawnResource(10, 10, 5000);
    for (let i = 0; i < 12; i++) sim.spawnUnit(bp, (8 + i) * TILE, 8 * TILE);
    const said = lines(run(sim, 900)).filter((l) => l === VoiceLine.CargoFull);
    expect(said.length).toBeGreaterThan(0);
  });

  it('a weapon user that is out of ammunition says so as it goes for more', () => {
    const sim = new Simulation({ width: 40, height: 40, seed: 5 });
    const bp = sim.blueprints.define(1, 'Tank', ['chassis.medium', 'cpu.basic', 'motor.large', 'sensor.short', 'gun.cannon', 'cargo.bay', 'battery.cell']);
    sim.setProgram(bp.id, prog('use(Resupply, { below: 6 });\nuse(VoiceLines);\n'));
    for (let i = 0; i < 10; i++) {
      const e = sim.spawnUnit(bp, (8 + i) * TILE, 8 * TILE);
      sim.cargo.f.amount[e] = 0; // the magazine is empty
    }
    const said = lines(run(sim, 100)).filter((l) => l === VoiceLine.NoAmmo);
    expect(said.length).toBeGreaterThan(0);
  });

  it('says it has spotted an enemy at its usual chance, when a unit that fights sees one', () => {
    let said = 0;
    for (let seed = 1; seed <= 10 && said === 0; seed++) {
      const sim = new Simulation({ width: 40, height: 40, seed });
      const bp = sim.blueprints.define(1, 'Scout', ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light']);
      sim.setProgram(bp.id, prog("use(EngageEnemies, { watch: [ENEMY], interval: 5, holdFireKey: '' });\nuse(VoiceLines);\n"));
      const foe = sim.blueprints.define(2, 'Foe', parts);
      for (let i = 0; i < 6; i++) sim.spawnUnit(bp, (8 + i) * TILE, 8 * TILE);
      sim.spawnUnit(foe, 12 * TILE, 11 * TILE);
      said = lines(run(sim, 40)).filter((l) => l === VoiceLine.EnemySpotted).length;
    }
    expect(said).toBeGreaterThan(0);
  });
});

describe('voice lines: the player selects a unit', () => {
  it('answers a click, and grumbles when it is clicked again; never for another player\'s unit', () => {
    const { sim, ids } = squad('use(VoiceLines);\n', 1);
    let said = 0;
    for (let i = 0; i < 20 && said === 0; i++) {
      said += sim.selectVoice(1, ids[0], false);
      run(sim, 20);
    }
    expect(said).toBeGreaterThan(0);
    run(sim, 20);
    expect(sim.selectVoice(1, ids[0], true)).toBe(1);
    expect(lines(run(sim, 1))).toContain(VoiceLine.SelectSpam);
    run(sim, 30);
    expect(sim.selectVoice(2, ids[0], true)).toBe(0); // not theirs
    expect(sim.selectVoice(1, 9999, false)).toBe(0); // not an entity
  });
});
