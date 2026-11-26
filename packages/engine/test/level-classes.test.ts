import { describe, expect, it } from 'vitest';
import { applyLevelLimits, BlueprintError, BlueprintRegistry, createLevelMatch, parseLevel, serialiseLevel, Simulation, toInfo } from '../src';
import { prog } from './helpers';

/** M3b: the origin flag, the lock fields on a class, and the per-owner part limits, at the engine level. */

const PARTS = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];
const GUN = [...PARTS, 'gun.light'];
const rows = Array.from({ length: 24 }, () => '0'.repeat(24));
const doc = (classes: unknown[], extra: Record<string, unknown> = {}) =>
  parseLevel({
    format: 'wst-level',
    version: 2,
    terrain: { rows },
    factions: [
      { slot: 1, name: 'You', kind: 'player', start: { type: 'none' } },
      { slot: 2, name: 'Them', kind: 'scripted', start: { type: 'none' } },
    ],
    classes,
    objects: [{ type: 'unit', owner: 2, class: 'Grunt', x: 12, y: 12 }],
    ...extra,
  });

describe('level classes in a built level', () => {
  const classes = [
    { name: 'Grunt', parts: PARTS, program: prog('on(Order, { types: [MOVE] }, (type, tx, ty) => {\n  goTo(tx, ty);\n});'), owners: [2], playerMay: false, required: false, lock: 'none' },
    { name: 'Gift', parts: PARTS, program: '', owners: [1], playerMay: true, required: true, lock: 'both' },
  ];

  it('are flagged origin level with their rules, and survive a round trip', () => {
    const parsed = doc(classes);
    expect(parsed.errors).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    const again = parseLevel(JSON.parse(serialiseLevel(parsed.doc!)));
    expect(again.doc!.classes).toEqual(parsed.doc!.classes);
    const build = createLevelMatch(parsed.doc!);
    expect(build.problems).toEqual([]);
    const gift = build.sim.blueprints.find(1, 'Gift')!;
    expect(gift).toMatchObject({ origin: 'level', lock: 'both', required: true, playerMay: true });
    expect(toInfo(gift)).toMatchObject({ origin: 'level', lock: 'both', required: true, playerMay: true });
    const grunt = build.sim.blueprints.find(2, 'Grunt')!;
    expect(grunt.origin).toBe('level');
    expect(build.sim.unit.dense.some((e) => build.sim.unit.f.blueprint[e] === grunt.id)).toBe(true);
    // The wire form round-trips through a mirror registry.
    const mirror = new BlueprintRegistry();
    expect(mirror.register(toInfo(gift))).toMatchObject({ origin: 'level', lock: 'both', required: true });
  });

  it('are not retired or matched by a saved set, and the saved class of the same name is reported unavailable', () => {
    const { sim } = createLevelMatch(doc(classes).doc!);
    const gift = sim.blueprints.find(1, 'Gift')!;
    const report = sim.loadDesigns(1, [{ name: 'Gift', parts: GUN, program: '', retired: false }], 24);
    expect(report.unavailable).toEqual(['Gift']);
    expect(report.errors).toEqual([]);
    expect(gift.retired).toBe(false);
    expect(sim.blueprints.ownedBy(1)).toHaveLength(1);
    // An empty set retires every own class of the player, but not the level's.
    sim.loadDesigns(1, [], 24);
    expect(gift.retired).toBe(false);
  });

  it('refuse retiring a design-locked or required class and bringing back a forbidden one', () => {
    const { sim } = createLevelMatch(doc(classes).doc!);
    const gift = sim.blueprints.find(1, 'Gift')!;
    expect(() => sim.retireClass(1, gift.id, true)).toThrow(/part of this mission/);
    const own = sim.blueprints.define(1, 'Mine', PARTS);
    sim.retireClass(1, own.id, true);
    expect(own.retired).toBe(true);
    sim.blueprints.restrict(1, { chassis: ['frame.large'] });
    expect(() => sim.retireClass(1, own.id, false)).toThrow(/not available in this mission/);
  });
});

describe('part limits', () => {
  it('apply to a player definition only, per owner, and leave trusted and level definitions alone', () => {
    const sim = new Simulation({ width: 24, height: 24, seed: 1 });
    sim.blueprints.restrict(1, { chassis: ['chassis.light'], modules: ['cpu.basic', 'motor.small', 'battery.cell'] });
    expect(sim.blueprints.isRestricted(1)).toBe(true);
    expect(sim.blueprints.define(1, 'Ok', PARTS)).toBeDefined();
    expect(() => sim.blueprints.define(1, 'Gun', GUN)).toThrow(BlueprintError);
    expect(() => sim.blueprints.define(1, 'Big', ['frame.large', 'cpu.basic'])).toThrow(/not available in this mission/);
    // Another owner is unrestricted; trusted definitions are exempt; a level class is flagged and exempt.
    expect(sim.blueprints.define(2, 'Gun', GUN)).toBeDefined();
    expect(sim.blueprints.define(1, 'Template', GUN, 'template')).toBeDefined();
    expect(sim.blueprints.define(1, 'Lvl', GUN, { level: { lock: 'none', required: false, playerMay: true } }).origin).toBe('level');
    // Clearing the limits lifts them.
    sim.blueprints.restrict(1, undefined);
    expect(sim.blueprints.define(1, 'Gun', GUN)).toBeDefined();
  });

  it('applyLevelLimits holds back starters the level does not list, and only those', () => {
    const sim = new Simulation({ width: 24, height: 24, seed: 1 });
    const hq = sim.blueprints.define(1, 'HQ', PARTS, 'template');
    const wind = sim.blueprints.define(1, 'Wind Turbine', PARTS, 'template');
    const other = sim.blueprints.define(1, 'Custom', PARTS);
    applyLevelLimits(sim, 1, { starters: ['HQ'], chassis: ['chassis.light'] });
    expect(hq.retired).toBe(false);
    expect(wind.retired).toBe(true);
    expect(other.retired).toBe(false);
    expect(sim.blueprints.refuseRestore(wind)).toMatch(/not available/);
  });
});
