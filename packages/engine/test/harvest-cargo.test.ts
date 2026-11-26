import { describe, expect, it } from 'vitest';
import {
  BOT_ASSEMBLER_CLASS,
  BOT_CORE_CLASS,
  BOT_UNIT_CLASSES,
  BlueprintError,
  BlueprintRegistry,
  compileUnitProgram,
  CORNERS,
  createLevelMatch,
  createMatch,
  deriveStats,
  DRONE_PRESETS,
  harvestingProblems,
  HARVESTER_CLASS,
  NEUTRAL_CLASS,
  parseLevel,
  STARTER_CLASSES,
  UNIT_BLOCKS,
  type ClassTemplate,
} from '../src';
import { prog } from './helpers';

/** "A program that harvests needs a cargo bay or hold": the rule, what counts as harvesting, and that nothing shipped breaks it. */

const BODY = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];
const WITH_CARGO = [...BODY, 'cargo.bay'];
const call = (text: string): string => prog(`on(Idle, () => {\n  ${text}\n});`);
const callsOf = (text: string): readonly string[] => compileUnitProgram(call(text)).calls;
const install = (parts: readonly string[], program: string): void => {
  const reg = new BlueprintRegistry();
  const bp = reg.define(1, 'T', parts);
  reg.setProgram(bp.id, compileUnitProgram(program));
};

describe('which programs count as harvesting', () => {
  it('records the host calls a program makes, blocks expanded', () => {
    expect(callsOf('harvest(0);')).toContain('harvest');
    expect(callsOf('dock(nearestDepot());')).toEqual(expect.arrayContaining(['dock', 'nearestDepot']));
    expect(callsOf('stop();')).toEqual(['stop']);
    expect(compileUnitProgram(prog('use(HarvestLoop);')).calls).toEqual(expect.arrayContaining(['harvest', 'dock']));
  });

  it.each([
    ['harvest', 'harvest(0);'],
    ['dock', 'dock(nearestDepot());'],
    ['a call with a chain', 'harvest(0, { full: () => { stop(); } });'],
  ])('%s is refused without cargo and accepted with it', (_name, text) => {
    expect(() => install(BODY, call(text))).toThrow(BlueprintError);
    expect(() => install(BODY, call(text))).toThrow(/no cargo bay or cargo hold/);
    expect(() => install(WITH_CARGO, call(text))).not.toThrow();
  });

  it('does not count ordering other units, building, or moving', () => {
    for (const text of ['order(HARVEST, 0, 0, 3);', 'take(nearestStock(), 10);', 'goTo(3, 4);', 'stop();', 'build(0);', 'repair(nearestDamaged());']) {
      expect(harvestingProblems(callsOf(text), 0), text).toEqual([]);
    }
  });

  it('a unit with ammo-only cargo and no harvesting program passes', () => {
    const tank = STARTER_CLASSES.find((c) => c.name === 'Tank')!;
    expect(deriveStats(tank.parts).cargo).toBeGreaterThan(0);
    expect(() => install(['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'], call('goTo(1, 2);'))).not.toThrow();
  });

  it('names the calls in the message', () => {
    expect(harvestingProblems(['dock', 'harvest', 'stop'], 0)[0]).toMatch(/harvest\(\), dock\(\)/);
    expect(harvestingProblems(['harvest'], 5)).toEqual([]);
  });

  it('lists every built-in block that harvests (a block for buildings that only sends harvesters elsewhere does not)', () => {
    const harvesting: string[] = [];
    for (const b of UNIT_BLOCKS.byName.values()) {
      let calls: readonly string[];
      try {
        calls = compileUnitProgram(prog(`use(${b.name});`)).calls;
      } catch {
        continue; // a block that needs settings to compile on its own
      }
      if (harvestingProblems(calls, 0).length) harvesting.push(b.name);
    }
    expect(harvesting).toEqual(['HarvestLoop']);
    expect(harvesting).not.toContain('DispatchHarvesters');
  });
});

describe('nothing shipped breaks the rule', () => {
  const ok = (c: ClassTemplate): void => {
    if (!c.program) return;
    expect(() => install(c.parts, c.program), c.name).not.toThrow();
  };
  it('starter classes, drone presets, the neutral class and the bot classes', () => {
    for (const c of [...STARTER_CLASSES, ...DRONE_PRESETS, NEUTRAL_CLASS, BOT_CORE_CLASS, BOT_ASSEMBLER_CLASS, ...BOT_UNIT_CLASSES]) ok(c);
    ok(HARVESTER_CLASS);
  });

});

describe('where a violating program arrives', () => {
  const harvestNoCargo = call('harvest(0);');

  it('an uploaded design keeps its class and parts, reports the problem and leaves the program unset', () => {
    const sim = createMatch(5);
    const report = sim.loadDesigns(1, [{ name: 'Digger', parts: BODY, program: harvestNoCargo }], 24, true);
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]).toMatch(/^Digger: .*no cargo bay or cargo hold/);
    expect(report.defined).toBe(1);
    const bp = sim.blueprints.find(1, 'Digger')!;
    expect(bp.retired).toBe(false);
    expect(bp.program).toBeNull();
  });

  it('a class that already had a program keeps it', () => {
    const sim = createMatch(5);
    const stay = call('goTo(1, 1);');
    sim.loadDesigns(1, [{ name: 'Digger', parts: BODY, program: stay }], 24, true);
    const report = sim.loadDesigns(1, [{ name: 'Digger', parts: BODY, program: harvestNoCargo }], 24, true);
    expect(report.errors).toHaveLength(1);
    expect(sim.blueprints.find(1, 'Digger')!.program!.source).toBe(stay);
  });

  it('the setProgram command path refuses it', () => {
    const sim = createMatch(5);
    const bp = sim.blueprints.define(1, 'Digger', BODY);
    expect(() => sim.setProgram(bp.id, harvestNoCargo)).toThrow(/no cargo bay or cargo hold/);
    const cargo = sim.blueprints.define(1, 'Hauler', WITH_CARGO);
    expect(() => sim.setProgram(cargo.id, harvestNoCargo)).not.toThrow();
  });

  it('a level class that violates it is built without the program and a warning', () => {
    const rows = Array.from({ length: 24 }, () => '0'.repeat(24));
    const parsed = parseLevel({
      format: 'wst-level',
      version: 2,
      terrain: { rows },
      factions: [{ slot: 1, name: 'You', kind: 'player', start: { type: 'none' } }],
      classes: [{ name: 'Digger', parts: BODY, program: harvestNoCargo, owners: [1], playerMay: true, required: false, lock: 'none' }],
      objects: [],
    });
    expect(parsed.errors).toEqual([]);
    const build = createLevelMatch(parsed.doc!);
    expect(build.problems.join('\n')).toMatch(/Digger.*no cargo bay or cargo hold/);
    expect(build.sim.blueprints.find(1, 'Digger')!.program).toBeNull();
  });
});
