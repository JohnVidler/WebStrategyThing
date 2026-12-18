import { describe, expect, it } from 'vitest';
import { parseLevel, serialiseLevel, type LevelDoc } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import { editClass, limitWarnings, mergeDesigns, partsOf, setAllowed, setLimited, starterNames } from '../src/leveleditor/levelRules';
import { PALETTE } from '../src/leveleditor/palette';
import { syncClassPalette } from '../src/leveleditor/rulesTab';

const LIGHT = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'];

function level(): LevelDoc {
  const doc = newLevel(40, 40, 'Rules');
  const factions = [...doc.factions, { slot: 2, name: 'Raiders', colour: 0xff6b5b, kind: 'scripted' as const, team: 0, matter: 0, start: { type: 'none' as const } }];
  return { ...doc, factions };
}

describe('level classes in the editor', () => {
  it('a new design belongs to the player and may be produced; the file round-trips', () => {
    const { doc, skipped } = mergeDesigns(level(), [{ name: 'Guard', parts: LIGHT, program: '' }]);
    expect(skipped).toEqual([]);
    expect(doc.classes).toEqual([{ name: 'Guard', parts: LIGHT, program: '', owners: [1], playerMay: true, required: false, lock: 'none' }]);
    const back = parseLevel(JSON.parse(serialiseLevel(doc)));
    expect(back.warnings).toEqual([]);
    expect(back.doc!.classes).toEqual(doc.classes);
  });

  it('keeps the settings of a class that was edited, and drops what was removed with its placed units', () => {
    let doc = mergeDesigns(level(), [{ name: 'Guard', parts: LIGHT, program: '' }, { name: 'Gone', parts: LIGHT, program: '' }]).doc;
    doc = editClass(doc, 'Guard', { lock: 'both', required: true, owner: { slot: 2, on: true } });
    doc = { ...doc, objects: [{ type: 'unit', owner: 2, class: 'Gone', x: 5, y: 5, hp: 100, energy: 100 }, ...doc.objects] };
    const r = mergeDesigns(doc, [{ name: 'Guard', parts: [...LIGHT, 'battery.cell'], program: 'x' }]);
    expect(r.doc.classes).toHaveLength(1);
    expect(r.doc.classes[0]).toMatchObject({ name: 'Guard', lock: 'both', required: true, owners: [1, 2], program: 'x' });
    expect(r.doc.classes[0].parts).toHaveLength(6);
    expect(r.removedObjects).toBe(1);
  });

  it('refuses names the file would drop (a starter class, a repeat)', () => {
    const r = mergeDesigns(level(), [{ name: 'Harvester', parts: LIGHT, program: '' }, { name: 'A', parts: LIGHT, program: '' }, { name: 'A', parts: LIGHT, program: '' }]);
    expect(r.skipped).toEqual(['Harvester', 'A']);
    expect(r.doc.classes.map((c) => c.name)).toEqual(['A']);
  });

  it('lock, required and player-may only apply while the player owns the class', () => {
    let doc = mergeDesigns(level(), [{ name: 'Guard', parts: LIGHT, program: '' }]).doc;
    doc = editClass(doc, 'Guard', { lock: 'script', required: true });
    expect(doc.classes[0]).toMatchObject({ lock: 'script', required: true });
    doc = editClass(doc, 'Guard', { owner: { slot: 1, on: false } });
    expect(doc.classes[0]).toMatchObject({ owners: [], lock: 'none', required: false, playerMay: false });
    expect(editClass(doc, 'Nope', { lock: 'both' })).toBe(doc);
  });

  it('shows the classes in the palette, units and buildings apart', () => {
    const doc = mergeDesigns(level(), [{ name: 'Guard', parts: LIGHT, program: '' }, { name: 'Bunker', parts: ['frame.small', 'solar.panel'], program: '' }]).doc;
    syncClassPalette(doc);
    expect(PALETTE.find((s) => s.id === 'units')!.items.some((i) => i.place?.name === 'Guard')).toBe(true);
    expect(PALETTE.find((s) => s.id === 'buildings')!.items.some((i) => i.place?.name === 'Bunker')).toBe(true);
    syncClassPalette(level());
    expect(PALETTE.find((s) => s.id === 'units')!.items.some((i) => i.place?.name === 'Guard')).toBe(false);
  });
});

describe('part limits in the editor', () => {
  it('limiting a kind ticks every part; unticking one leaves the rest; switching off removes the list', () => {
    let doc = setLimited(level(), 'chassis', true);
    expect(doc.limits?.chassis).toEqual(partsOf('chassis'));
    doc = setAllowed(doc, 'chassis', 'chassis.heavy', false);
    expect(doc.limits?.chassis).not.toContain('chassis.heavy');
    expect(doc.limits?.chassis).toContain('chassis.light');
    expect(setAllowed(level(), 'chassis', 'chassis.heavy', false).limits).toBeUndefined();
    doc = setLimited(doc, 'chassis', false);
    expect(doc.limits).toBeUndefined();
    expect(setLimited(setLimited(level(), 'starters', true), 'starters', true).limits?.starters).toEqual(starterNames());
  });

  it('the saved limits round-trip through the file', () => {
    const doc = setAllowed(setLimited(level(), 'chassis', true), 'chassis', 'chassis.heavy', false);
    expect(parseLevel(JSON.parse(serialiseLevel(doc))).doc!.limits).toEqual(doc.limits);
  });

  it('warns about a changeable class that uses a forbidden part, but not a locked one', () => {
    let doc = mergeDesigns(level(), [{ name: 'Guard', parts: LIGHT, program: '' }]).doc;
    doc = setAllowed(setLimited(doc, 'chassis', true), 'chassis', 'chassis.light', false);
    expect(limitWarnings(doc)).toHaveLength(1);
    expect(limitWarnings(editClass(doc, 'Guard', { lock: 'design' }))).toEqual([]);
    expect(limitWarnings(editClass(doc, 'Guard', { lock: 'script' }))).toHaveLength(1);
  });
});
