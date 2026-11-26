import { describe, expect, it } from 'vitest';
import { parseLevel, serialiseLevel, setLightRange, setStartSky, setTimeOfDay, setUnitCap, type LevelDoc } from '@wst/engine';
import { groupedParts } from '../src/designer/partGroups';
import { newLevel } from '../src/leveleditor/doc';
import { addMarker, addPlaced, addRegion, addFaction, renameItem } from '../src/leveleditor/objects';
import {
  allPartIds,
  classNameError,
  conditionError,
  conditionOfKind,
  forbiddenPartOf,
  isNaturalSky,
  limitProblems,
  partKind,
  patchClass,
  removeClass,
  reseed,
  ruleProblems,
  setCondition,
  setFog,
  setLimitIds,
  setLimitOn,
  setNaturalSky,
  setRange,
  setSeed,
  setSkyWeights,
  setSpellSeconds,
  skyWeights,
  syncClasses,
  timeLabel,
} from '../src/leveleditor/rules';

const GRUNT = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];
const TOUGH = ['chassis.heavy', 'cpu.basic', 'motor.large', 'battery.cell'];
const roundTrip = (doc: LevelDoc): LevelDoc => parseLevel(JSON.parse(serialiseLevel(doc))).doc!;

/** A level with a bot faction (slot 2) that owns a class and has two of them placed. */
function withClass(): LevelDoc {
  let doc = addFaction(newLevel(32, 32), 'bot');
  const bot = doc.factions.find((f) => f.kind === 'bot')!.slot;
  doc = syncClasses(doc, [{ name: 'Grunt', parts: GRUNT, program: '' }], bot).doc;
  doc = addPlaced(doc, bot, 'Grunt', 20, 20);
  doc = addPlaced(doc, bot, 'Grunt', 22, 20);
  return doc;
}

describe('weather', () => {
  it('weights are repeats in the sky list and round trip through the file', () => {
    const doc = setSkyWeights(newLevel(32, 32), { dry: 2, rain: 1, storm: 0 });
    expect(doc.climate?.skies).toEqual(['dry', 'dry', 'rain']);
    expect(skyWeights(roundTrip(doc))).toMatchObject({ dry: 2, rain: 1, storm: 0, heat: 0 });
    expect(isNaturalSky(doc)).toBe(false);
  });

  it('natural sky clears skies, spell length, wind and sunlight but not the opening sky or the time', () => {
    let doc = setSkyWeights(newLevel(32, 32), { dry: 1, heat: 3 });
    doc = setSpellSeconds(doc, 90);
    doc = setRange(doc, 'wind', 60, 20);
    doc = setRange(doc, 'solar', 10, 70);
    doc = setStartSky(setTimeOfDay(doc, 90, true), 'storm');
    expect(doc.climate).toMatchObject({ spellSeconds: 90, windMin: 20, windMax: 60, solarMin: 10, solarMax: 70 });
    const natural = setNaturalSky(doc, true);
    expect(isNaturalSky(natural)).toBe(true);
    expect(natural.climate).toEqual({ dayStart: 90, dayFixed: true, startSky: 'storm' });
    expect(setNaturalSky(newLevel(32, 32), true).climate).toBeUndefined();
  });

  it('turning natural sky off starts from every sky once, and a full range is not stored', () => {
    const doc = setNaturalSky(newLevel(32, 32), false);
    expect(Object.values(skyWeights(doc)).every((w) => w === 1)).toBe(true);
    expect(setRange(doc, 'wind', 0, 100).climate?.windMin).toBeUndefined();
    expect(setSpellSeconds(doc, 5).climate?.spellSeconds).toBe(10);
    expect(setSpellSeconds(setSpellSeconds(doc, 60), undefined).climate?.spellSeconds).toBeUndefined();
  });

  it('keeps the engine helpers for time and light working beside it', () => {
    let doc = setTimeOfDay(newLevel(32, 32), 84, true);
    doc = setLightRange(doc, 70, 20);
    expect(roundTrip(doc).climate).toMatchObject({ dayStart: 84, dayFixed: true, lightMin: 20, lightMax: 70 });
    expect(setUnitCap(doc, 40).unitCap).toBe(40);
    expect(timeLabel(42)).toContain('daytime');
  });
});

describe('fog and seed', () => {
  it('toggle and clamp, returning the same document when nothing changes', () => {
    const doc = newLevel(32, 32);
    expect(setFog(doc, doc.fog)).toBe(doc);
    expect(setFog(doc, !doc.fog).fog).toBe(!doc.fog);
    expect(setSeed(doc, -5).seed).toBe(0);
    expect(setSeed(doc, doc.seed)).toBe(doc);
    expect(reseed(doc, 0.5).seed).toBe(500_000);
  });
});

describe('victory and defeat', () => {
  it('offers only names the level has, and refuses a missing one', () => {
    const doc = newLevel(32, 32);
    expect(conditionOfKind(doc, 'reach-region')).toBeUndefined();
    expect(conditionOfKind(doc, 'destroy-named')).toBeUndefined();
    expect(conditionOfKind(doc, 'survive')).toEqual({ type: 'survive', seconds: 600 });
    const refused = setCondition(doc, 'victory', { type: 'reach-region', region: 'Gate' });
    expect(refused.error).toBeTruthy();
    expect(refused.doc).toBe(doc);
  });

  it('points at a region or a named object, and warns when the name goes', () => {
    let doc = addRegion(newLevel(32, 32), 4, 4, 8, 8, 'Gate');
    const set = setCondition(doc, 'victory', conditionOfKind(doc, 'reach-region')!);
    expect(set.doc.victory).toEqual({ type: 'reach-region', region: 'Gate' });
    expect(roundTrip(set.doc).victory).toEqual({ type: 'reach-region', region: 'Gate' });
    doc = renameItem(set.doc, { kind: 'region', i: 0 }, 'Door').doc;
    expect(ruleProblems(doc).some((p) => p.text.includes('victory'))).toBe(true);

    let named = addPlaced(newLevel(32, 32), 1, 'Tank', 10, 10);
    named = renameItem(named, { kind: 'object', i: 0 }, 'Tower').doc;
    const cond = conditionOfKind(named, 'destroy-named')!;
    expect(cond).toEqual({ type: 'destroy-named', names: ['Tower'] });
    expect(conditionError(named, { type: 'destroy-named', names: [] })).toBeTruthy();
    expect(setCondition(named, 'defeat', cond).doc.defeat).toEqual(cond);
  });

  it('a marker alone is not a region', () => {
    expect(conditionOfKind(addMarker(newLevel(32, 32), 3, 3, 'Spot'), 'reach-region')).toBeUndefined();
  });
});

describe('level classes', () => {
  it('a class from the designer gets its owner and no rules, and shows up for that faction', () => {
    const doc = withClass();
    const bot = doc.factions.find((f) => f.kind === 'bot')!.slot;
    expect(doc.classes).toEqual([{ name: 'Grunt', parts: GRUNT, program: '', owners: [bot], playerMay: false, required: false, lock: 'none' }]);
    expect(doc.objects.filter((o) => o.type === 'unit')).toHaveLength(2);
    expect(roundTrip(doc).classes).toEqual(doc.classes);
  });

  it('refuses starter names, empty and over-long names', () => {
    const doc = newLevel(32, 32);
    expect(classNameError(doc, 'Tank')).toBeTruthy();
    expect(classNameError(doc, '  ')).toBeTruthy();
    expect(classNameError(doc, 'x'.repeat(25))).toBeTruthy();
    expect(classNameError(doc, 'Grunt')).toBeUndefined();
    expect(syncClasses(doc, [{ name: 'Tank', parts: GRUNT, program: '' }], 1).doc.classes).toEqual([]);
  });

  it('keeps owners and rules when the designer changes the parts, and removes a class that is gone with its units', () => {
    let doc = withClass();
    const bot = doc.classes[0].owners[0];
    doc = patchClass(doc, 'Grunt', { lock: 'both' }).doc;
    const changed = syncClasses(doc, [{ name: 'Grunt', parts: TOUGH, program: '' }], 1).doc;
    expect(changed.classes[0]).toMatchObject({ parts: TOUGH, owners: [bot], lock: 'both' });
    const gone = syncClasses(doc, [], 1);
    expect(gone.doc.classes).toEqual([]);
    expect(gone.removed).toBe(2);
    expect(gone.doc.objects.filter((o) => o.type === 'unit')).toHaveLength(0);
    expect(removeClass(doc, 'Grunt').removed).toBe(2);
  });

  it('player rules need the player as an owner', () => {
    let doc = withClass();
    const bot = doc.classes[0].owners[0];
    expect(patchClass(doc, 'Grunt', { playerMay: true }).doc.classes[0].playerMay).toBe(false);
    doc = patchClass(doc, 'Grunt', { owners: [1, bot] }).doc;
    doc = patchClass(doc, 'Grunt', { playerMay: true, required: true, lock: 'script' }).doc;
    expect(doc.classes[0]).toMatchObject({ owners: [1, bot], playerMay: true, required: true, lock: 'script' });
    // taking the player off the owners switches those off again
    doc = patchClass(doc, 'Grunt', { owners: [bot] }).doc;
    expect(doc.classes[0]).toMatchObject({ playerMay: false, required: false });
    expect(roundTrip(doc).classes[0]).toEqual(doc.classes[0]);
  });

  it('taking an owner away removes what that faction placed of it; no owner is refused', () => {
    const doc = withClass();
    const bot = doc.classes[0].owners[0];
    const r = patchClass(doc, 'Grunt', { owners: [1] });
    expect(r.removed).toBe(2);
    expect(patchClass(doc, 'Grunt', { owners: [] }).error).toBeTruthy();
    expect(patchClass(doc, 'Grunt', { owners: [bot] }).doc).toBe(doc);
  });
});

describe('part limits', () => {
  it('lists the parts as the Designer groups them, chassis apart from modules', () => {
    const groups = groupedParts();
    expect(groups.map((g) => g.title)).toContain('Unit bodies');
    expect(groups.find((g) => g.title === 'Unit bodies')!.parts.every((p) => partKind(p.id) === 'chassis')).toBe(true);
    expect(groups.find((g) => g.title === 'Movement')!.parts.every((p) => partKind(p.id) === 'modules')).toBe(true);
    const grouped = new Set(groups.flatMap((g) => g.parts.map((p) => p.id)));
    expect(allPartIds('chassis').every((id) => grouped.has(id))).toBe(true);
  });

  it('a limit starts with everything allowed and goes away when switched off', () => {
    let doc = setLimitOn(newLevel(32, 32), 'chassis', true);
    expect(doc.limits?.chassis).toEqual(allPartIds('chassis'));
    expect(doc.limits?.modules).toBeUndefined();
    doc = setLimitIds(doc, 'chassis', ['chassis.heavy'], false);
    expect(doc.limits!.chassis).not.toContain('chassis.heavy');
    expect(setLimitIds(doc, 'modules', ['motor.small'], false)).toBe(doc);
    expect(roundTrip(doc).limits?.chassis).toEqual(doc.limits!.chassis);
    expect(setLimitOn(doc, 'chassis', false).limits).toBeUndefined();
    expect(setLimitOn(doc, 'chassis', true)).toBe(doc);
  });

  it('starter classes can be limited too', () => {
    let doc = setLimitOn(newLevel(32, 32), 'starters', true);
    doc = setLimitIds(doc, 'starters', ['Tank'], false);
    expect(doc.limits?.starters).not.toContain('Tank');
    expect(doc.limits?.starters?.length).toBeGreaterThan(3);
    expect(roundTrip(doc).limits?.starters).toEqual(doc.limits?.starters);
  });

  it('warns about a class the player may edit that uses a forbidden part, unless its design is locked', () => {
    let doc = withClass();
    doc = patchClass(doc, 'Grunt', { owners: [1, doc.classes[0].owners[0]] }).doc;
    doc = setLimitOn(doc, 'chassis', true);
    doc = setLimitIds(doc, 'chassis', ['chassis.light'], false);
    expect(forbiddenPartOf(doc.limits, GRUNT)).toBe('chassis.light');
    expect(limitProblems(doc)).toHaveLength(1);
    expect(limitProblems(patchClass(doc, 'Grunt', { lock: 'script' }).doc)).toHaveLength(1);
    expect(limitProblems(patchClass(doc, 'Grunt', { lock: 'design' }).doc)).toHaveLength(0);
    expect(limitProblems(patchClass(doc, 'Grunt', { lock: 'both' }).doc)).toHaveLength(0);
    // a class only the enemy owns is the player's business no more
    expect(limitProblems(patchClass(doc, 'Grunt', { owners: [doc.classes[0].owners[1]] }).doc)).toHaveLength(0);
  });
});
