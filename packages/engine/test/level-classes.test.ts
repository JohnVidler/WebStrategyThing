import { describe, expect, it } from 'vitest';
import { applyStarterLimits, BlueprintError, CommandError, createLevelMatch, loadDesignsInto, parseLevel, programFromText, setUpPlayer, STARTER_CLASSES, toInfo, type LevelDoc } from '../src';

const rows = Array.from({ length: 32 }, () => '0'.repeat(32));
const LIGHT = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'];

function doc(extra: Record<string, unknown> = {}): LevelDoc {
  const parsed = parseLevel({
    format: 'wst-level',
    version: 2,
    meta: { name: 'Classes' },
    terrain: { rows },
    factions: [
      { slot: 1, name: 'You', kind: 'player', start: { type: 'none' } },
      { slot: 2, name: 'Them', kind: 'scripted', start: { type: 'none' } },
    ],
    classes: [
      { name: 'Hero', parts: ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'], owners: [1], playerMay: true, required: true, lock: 'both' },
      { name: 'Pet', parts: LIGHT, owners: [1], playerMay: false, lock: 'design' },
      { name: 'Free', parts: LIGHT, owners: [1], playerMay: true, lock: 'script' },
      { name: 'Guard', parts: LIGHT, owners: [2], lock: 'both' },
    ],
    limits: { chassis: ['chassis.light'], starters: ['Harvester'] },
    ...extra,
  });
  expect(parsed.errors).toEqual([]);
  return parsed.doc!;
}

describe('level classes', () => {
  it('are defined with an origin, and lock, required and noProduce only for the player', () => {
    const { sim, problems } = createLevelMatch(doc());
    expect(problems).toEqual([]);
    const info = (owner: number, name: string) => toInfo(sim.blueprints.find(owner, name)!);
    expect(info(1, 'Hero')).toMatchObject({ origin: 'level', lock: 'both', required: true });
    expect(info(1, 'Hero').noProduce).toBeUndefined();
    expect(info(1, 'Pet')).toMatchObject({ origin: 'level', lock: 'design', noProduce: true });
    expect(info(1, 'Free')).toMatchObject({ origin: 'level', lock: 'script' });
    expect(info(2, 'Guard').origin).toBe('level');
    expect(info(2, 'Guard').lock).toBeUndefined();
    expect(sim.blueprints.find(1, 'Hero')!.stats).toBeDefined();
  });

  it('are exempt from the part limits (a medium chassis under a light-only limit)', () => {
    const { sim } = createLevelMatch(doc());
    expect(sim.blueprints.find(1, 'Hero')).toBeDefined();
  });
});

describe('level class programs', () => {
  it('may be written as text (stored as JSON) or already stored, and a bad one is reported and skipped', () => {
    const text = 'let n = 0;\non(Free, () => {\n  n = n + 1;\n});';
    const classes = [
      { name: 'Texty', parts: LIGHT, owners: [1], playerMay: true, lock: 'none', program: text },
      { name: 'Stored', parts: LIGHT, owners: [1], playerMay: true, lock: 'none', program: programFromText('s', text) },
      { name: 'Broken', parts: LIGHT, owners: [1], playerMay: true, lock: 'none', program: 'on(Nonsense, () => {' },
    ];
    const { sim, problems } = createLevelMatch(doc({ classes }));
    expect(sim.blueprints.find(1, 'Texty')!.program).not.toBeNull();
    expect(sim.blueprints.find(1, 'Stored')!.program).not.toBeNull();
    expect(sim.blueprints.find(1, 'Broken')!.program).toBeNull();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/Broken/);
  });
});

describe('part limits', () => {
  it('are enforced in define for the player only, for chassis and modules', () => {
    const { sim } = createLevelMatch(doc({ limits: { chassis: ['chassis.light'], modules: ['cpu.basic', 'motor.small', 'sensor.short', 'gun.light'] } }));
    expect(() => sim.blueprints.define(1, 'Big', ['chassis.heavy', 'cpu.basic', 'motor.small'])).toThrow(BlueprintError);
    expect(() => sim.blueprints.define(1, 'Big', ['chassis.heavy', 'cpu.basic', 'motor.small'])).toThrow(/Not available in this mission/);
    expect(() => sim.blueprints.define(1, 'Odd', ['chassis.light', 'cpu.basic', 'motor.small', 'gun.heavy'])).toThrow(/Not available/);
    expect(sim.blueprints.define(1, 'Small', LIGHT).owner).toBe(1);
    expect(sim.blueprints.define(2, 'Theirs', ['chassis.heavy', 'cpu.basic', 'motor.small']).owner).toBe(2);
  });

  it('leave a level with no limits as before', () => {
    const { sim } = createLevelMatch(doc({ limits: undefined }));
    expect(sim.blueprints.define(1, 'Big', ['chassis.heavy', 'cpu.basic', 'motor.small']).owner).toBe(1);
  });

  it('refuse a saved class that uses a forbidden part, reporting it by name', () => {
    const { sim } = createLevelMatch(doc());
    const report = loadDesignsInto(sim, 1, [{ name: 'Big', parts: ['chassis.heavy', 'cpu.basic', 'motor.small'], program: '' }, { name: 'Small', parts: LIGHT, program: '' }], 16);
    expect(report.errors).toEqual([expect.stringMatching(/^Big: Not available in this mission/)]);
    expect(report.defined).toBe(1);
  });

  it('bar the starter classes a level does not list: retired, and cannot be produced, placed or restored', () => {
    const d = doc();
    const { sim } = createLevelMatch(d);
    setUpPlayer(sim, 1, { flipX: false, flipY: false, offsetX: 0, offsetY: 0 }, 500);
    const changed = applyStarterLimits(sim, d, 1);
    expect(changed.length).toBeGreaterThan(0);
    const harvester = sim.blueprints.find(1, 'Harvester')!;
    expect(harvester.retired).toBe(false);
    const solar = sim.blueprints.find(1, 'Solar Array')!;
    expect(solar).toMatchObject({ retired: true, barred: true });
    expect(toInfo(solar)).toMatchObject({ retired: true, barred: true });
    expect(() => sim.retireClass(1, solar.id, false)).toThrow(CommandError);
    expect(() => sim.placeBlueprint(1, solar.id, 10, 10, [], false)).toThrow(/retired/);
    const report = loadDesignsInto(sim, 1, [{ name: 'Solar Array', parts: solar.parts, program: '', retired: false }], 16, true);
    expect(report.errors).toEqual(['Solar Array: not available in this mission']);
    expect(solar.retired).toBe(true);
    solar.retired = false; // even if something un-retired it, the bar holds
    expect(() => sim.placeBlueprint(1, solar.id, 10, 10, [], false)).toThrow(/not available/);
    expect(STARTER_CLASSES.some((c) => c.name === 'Solar Array')).toBe(true);
  });

  it('refuse to place or produce a level class the player may not make', () => {
    const { sim } = createLevelMatch(doc({ classes: [{ name: 'Wall', parts: ['frame.small', 'solar.panel'], owners: [1], playerMay: false }] }));
    const wall = sim.blueprints.find(1, 'Wall')!;
    expect(() => sim.placeBlueprint(1, wall.id, 5, 5, [], false)).toThrow(/not available/);
  });
});

describe('locks and saved designs', () => {
  it('a saved set never matches, replaces or retires a level class', () => {
    const { sim } = createLevelMatch(doc());
    setUpPlayer(sim, 1, { flipX: false, flipY: false, offsetX: 0, offsetY: 0 }, 500);
    const hero = sim.blueprints.find(1, 'Hero')!;
    const before = sim.blueprints.ownedBy(1).length;
    // A saved class named like a level class, with other parts and a program, and a set that mentions none of them.
    const report = loadDesignsInto(sim, 1, [{ name: 'Hero', parts: LIGHT, program: 'x', retired: true }, { name: 'Harvester', parts: sim.blueprints.find(1, 'Harvester')!.parts, program: sim.blueprints.find(1, 'Harvester')!.program?.source ?? '' }], 16);
    expect(report.errors).toEqual([]);
    expect(hero.retired).toBe(false);
    expect(hero.program).toBeNull();
    expect(sim.blueprints.ownedBy(1).length).toBe(before);
    for (const n of ['Hero', 'Pet', 'Free']) expect(sim.blueprints.find(1, n)!.retired).toBe(false);
  });

  it('a design lock refuses retiring, and a required class cannot be retired', () => {
    const { sim } = createLevelMatch(doc());
    const id = (n: string) => sim.blueprints.find(1, n)!.id;
    expect(() => sim.retireClass(1, id('Hero'), true)).toThrow(CommandError);
    expect(() => sim.retireClass(1, id('Pet'), true)).toThrow(/locked/);
    expect(sim.retireClass(1, id('Free'), true).retired).toBe(true);
  });
});

describe('part count caps and the design cap', () => {
  it('parse, validate and round trip through the serialiser', async () => {
    const { serialiseLevel } = await import('../src');
    const parsed = parseLevel({
      format: 'wst-level', version: 2, meta: { name: 'Caps' }, terrain: { rows },
      factions: [{ slot: 1, name: 'You', kind: 'player', start: { type: 'none' } }],
      limits: { counts: { 'gun.light': 2, 'nope.x': 1, 'cpu.basic': -1 }, designs: 3.7 },
    });
    expect(parsed.doc!.limits).toEqual({ counts: { 'gun.light': 2 }, designs: 3 });
    expect(parsed.warnings.length).toBeGreaterThan(0);
    expect(parseLevel(JSON.parse(serialiseLevel(parsed.doc!))).doc!.limits).toEqual({ counts: { 'gun.light': 2 }, designs: 3 });
  });

  it('are enforced in define: too many of a part, too many designs; level and starter classes are exempt', () => {
    const { sim } = createLevelMatch(doc({ limits: { counts: { 'gun.light': 1 }, designs: 2 } }));
    expect(() => sim.blueprints.define(1, 'Twin', [...LIGHT, 'gun.light'])).toThrow(/at most 1 .* per design/);
    const a = sim.blueprints.define(1, 'A', LIGHT);
    const b = sim.blueprints.define(1, 'B', LIGHT);
    expect(() => sim.blueprints.define(1, 'C', LIGHT)).toThrow(/at most 2 designs/);
    expect(sim.blueprints.define(1, 'B', LIGHT).name).toBe('B'); // replacing a name does not count twice
    a.retired = true;
    b.retired = true;
    expect(sim.blueprints.define(1, 'C', LIGHT).name).toBe('C');
    expect(sim.blueprints.define(2, 'Theirs', ['chassis.medium', 'cpu.basic', 'motor.small', 'gun.light', 'gun.light']).owner).toBe(2);
  });
});
