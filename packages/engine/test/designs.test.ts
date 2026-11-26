import { describe, expect, it } from 'vitest';
import { prog } from './helpers';
import {
  classifyDesigns,
  CORNERS,
  createMatch,
  defaultDesigns,
  defaultHash,
  DESIGNS_BUILD,
  designHash,
  makeDesignFile,
  MAX_CLASSES_PER_PLAYER,
  NEW_CLASS_PROGRAM,
  parseDesignFile,
  resolveDesigns,
  SCOUT_CLASS,
  setUpPlayer,
  type DesignEntry,
} from '../src';

const rest = (n: number) => prog(`on(Idle, () => {\n  config.rest(${n});\n});`);
const [REST1, REST2, REST3, REST4, REST5, REST9] = [1, 2, 3, 4, 5, 9].map(rest);
const scout = (program = SCOUT_CLASS.program): DesignEntry => ({ name: 'Scout', parts: [...SCOUT_CLASS.parts], program });

describe('design files', () => {
  it('replaces old-language programs from version 1 files with the default of that name or the new-class starter', () => {
    const old = {
      format: 'wst-designs',
      version: 1,
      build: 'ancient',
      savedAt: '',
      classes: [
        { name: 'Scout', parts: [...SCOUT_CLASS.parts], program: 'var t = 0\nt = taskType(0)\nsleep(5)' },
        { name: 'Mine', parts: ['chassis.light', 'cpu.basic'], program: 'sleep(3)' },
        { name: 'Pad', parts: ['frame.small', 'charger.pad'], program: '' },
      ],
    };
    const file = parseDesignFile(old);
    expect(file.version).toBe(3);
    expect(file.migrated).toEqual(['Scout', 'Mine']);
    expect(file.classes[0].program).toBe(SCOUT_CLASS.program);
    expect(file.classes[1].program).toBe(NEW_CLASS_PROGRAM);
    expect(file.classes[2].program).toBe('');
    // A current file with a broken program is reported, not quietly replaced.
    const current = parseDesignFile({ ...old, version: 2 });
    expect(current.migrated).toBeUndefined();
    expect(classifyDesigns(current).map((c) => c.status)).toEqual(['invalid', 'invalid', 'custom']);
  });

  it('round-trips through JSON and records the build and per-class base', () => {
    const file = makeDesignFile([scout(), { name: 'Mine', parts: ['chassis.light', 'cpu.basic'], program: REST5 }]);
    const back = parseDesignFile(JSON.parse(JSON.stringify(file)));
    expect(back.build).toBe(DESIGNS_BUILD);
    expect(back.classes[0].base).toBe(defaultHash('Scout'));
    expect(back.classes[1].base).toBeNull();
    expect(() => parseDesignFile({ format: 'nope' })).toThrow(/Not a WebStrategyThing/);
  });

  it('carries the deck flag: absent means in the deck, and it survives a round trip', () => {
    const old = { format: 'wst-designs', version: 2, build: '', savedAt: '', classes: [{ name: 'Mine', parts: ['chassis.light', 'cpu.basic'], program: '' }, { name: 'Odd', parts: [], program: '', deck: 'no', extra: 1 }] };
    const parsed = parseDesignFile(old);
    expect(parsed.classes.map((c) => c.deck)).toEqual([true, true]); // only an explicit false takes a design out
    const file = makeDesignFile([{ name: 'In', parts: ['chassis.light'], program: '' }, { name: 'Out', parts: ['chassis.light'], program: '', deck: false }]);
    const back = parseDesignFile(JSON.parse(JSON.stringify(file)));
    expect(back.version).toBe(3);
    expect(back.classes.map((c) => c.deck)).toEqual([true, false]);
    expect(() => parseDesignFile({ ...old, version: 4 })).toThrow(/Unsupported/);
  });

  it('tells player edits, outdated defaults, upstream conflicts and broken classes apart', () => {
    const old = designHash(SCOUT_CLASS.parts, REST1); // pretend this was the default when saved
    const file = parseDesignFile({
      format: 'wst-designs',
      version: 2,
      build: 'older',
      savedAt: '',
      classes: [
        { ...scout(), base: old }, // identical to today's default
        { ...scout(REST1), name: 'Scout', base: old }, // the old default, untouched -> take the new one
        { ...scout(REST2), name: 'Scout', base: old }, // edited an old default -> ask
        { ...scout(REST3), name: 'Scout', base: defaultHash('Scout') }, // edited today's default -> keep
        { name: 'Custom', parts: ['chassis.light', 'cpu.basic'], program: REST5 },
        { name: 'Broken', parts: ['chassis.light', 'no.such.part'], program: '' },
        { name: 'Bad code', parts: ['chassis.light', 'cpu.basic'], program: 'nonsense(' },
      ],
    });
    const statuses = classifyDesigns(file).map((c) => c.status);
    expect(statuses).toEqual(['default', 'outdated', 'conflict', 'modified', 'custom', 'invalid', 'invalid']);
    const keepMine = resolveDesigns(classifyDesigns(file), () => true).map((e) => e.program);
    expect(keepMine).toEqual([SCOUT_CLASS.program, SCOUT_CLASS.program, REST2, REST3, REST5]);
    const takeDefault = resolveDesigns(classifyDesigns(file), () => false).map((e) => e.program);
    expect(takeDefault[2]).toBe(SCOUT_CLASS.program);
  });
});

describe('loading designs into a match', () => {
  it('updates programs in place, replaces changed parts, retires classes not in the set', () => {
    const sim = createMatch(5);
    setUpPlayer(sim, 1, CORNERS[0], 300);
    const original = sim.blueprints.find(1, 'Scout')!;
    const custom = sim.blueprints.define(1, 'Old custom', ['chassis.light', 'cpu.basic']);
    const entries: DesignEntry[] = defaultDesigns().map((d) =>
      d.name === 'Scout' ? { ...d, program: REST9 } : d.name === 'Hawk' ? { ...d, parts: d.parts.map((p) => (p === 'gun.light' ? 'armor.plate' : p)) } : d,
    );
    entries.push({ name: 'New custom', parts: ['chassis.light', 'cpu.basic'], program: REST4 });
    const report = sim.loadDesigns(1, entries, MAX_CLASSES_PER_PLAYER);
    expect(report.errors).toEqual([]);
    expect(original.program?.source).toBe(REST9); // same parts: updated in place
    expect(report.updated).toBe(1);
    const hawks = sim.blueprints.ownedBy(1).filter((b) => b.name === 'Hawk');
    expect(hawks.map((b) => b.retired)).toEqual([true, false]); // new parts: new class, old one retired
    expect(custom.retired).toBe(true); // not in the set
    expect(sim.blueprints.find(1, 'New custom')?.program?.source).toBe(REST4);
    expect(report.defined).toBe(2);

    // Reset: back to the defaults (the replacement Hawk steps aside for the default one).
    const reset = sim.loadDesigns(1, defaultDesigns(), MAX_CLASSES_PER_PLAYER);
    expect(reset.errors).toEqual([]);
    expect(original.program?.source).toBe(SCOUT_CLASS.program);
    const active = sim.blueprints.ownedBy(1).filter((b) => !b.retired);
    expect(active.map((b) => b.name).sort()).toEqual(defaultDesigns().map((d) => d.name).sort());
    expect(active.find((b) => b.name === 'Hawk')!.parts).toEqual(defaultDesigns().find((d) => d.name === 'Hawk')!.parts);
  });

  it('reports bad entries without stopping the rest', () => {
    const sim = createMatch(5);
    setUpPlayer(sim, 1, CORNERS[0], 300);
    const report = sim.loadDesigns(
      1,
      [...defaultDesigns(), { name: 'Bad', parts: ['nope'], program: '' }, { name: 'Bad code', parts: ['chassis.light', 'cpu.basic'], program: 'x(' }],
      MAX_CLASSES_PER_PLAYER,
    );
    expect(report.errors.length).toBe(2);
    expect(sim.blueprints.find(1, 'Bad code')).toBeDefined(); // defined; only its program was rejected
  });
});
