import { describe, expect, it } from 'vitest';
import { parseLevel, serialiseLevel, type LevelDoc } from '@wst/engine';
import { menuFor, menuTargets, startAt, type MenuItem } from '../src/leveleditor/contextMenu';
import { newLevel, withRows } from '../src/leveleditor/doc';
import { BUILT_IN_TEMPLATES } from '../src/leveleditor/footprint';
import {
  addDestroyedTrigger,
  applyFactionDraft,
  applyFeatureDraft,
  applyFieldDraft,
  applyMarkerDraft,
  applyMulti,
  applyPathDraft,
  applyRegionDraft,
  applyUnitDraft,
  changeFaction,
  classesFor,
  duplicateNearby,
  factionDraftOf,
  featureDraftOf,
  fieldDraftOf,
  markerDraftOf,
  pathDraftOf,
  placeAt,
  regionDraftOf,
  renameClass,
  scriptRefs,
  selectAllOf,
  sharedOf,
  unitDraftOf,
  validateFactionDraft,
  validateMulti,
  validateUnitDraft,
  watchedBy,
} from '../src/leveleditor/itemEdits';
import { addFaction, addFeature, addField, addMarker, addPath, addPlaced, addRegion, renameItem, type Item } from '../src/leveleditor/objects';
import { addTrigger, missionState, setTriggerText } from '../src/leveleditor/triggers';
import { EditorSession } from '../src/leveleditor/session';

const obj = (i: number): Item => ({ kind: 'object', i });
const labels = (items: readonly MenuItem[]): string[] => items.map((i) => i.label);
const find = (items: readonly MenuItem[], id: string): MenuItem | undefined => items.find((i) => i.id === id);
const roundTrip = (doc: LevelDoc): LevelDoc => {
  const r = parseLevel(JSON.parse(serialiseLevel(doc)));
  expect(r.errors).toEqual([]);
  return r.doc!;
};

/** 40x40 open ground with a rock block at (20..23, 20..23); the player (slot 1), a scripted faction (slot 2) and a bot (slot 3). A level class "Gate Guard" is the scripted faction's alone. */
const world = (): LevelDoc => {
  let doc = newLevel(40, 40);
  doc = withRows(doc, doc.terrain.rows.map((r, y) => (y >= 20 && y <= 23 ? r.slice(0, 20) + '5555' + r.slice(24) : r)));
  doc = addFaction(doc, 'scripted');
  doc = addFaction(doc, 'bot');
  const scout = BUILT_IN_TEMPLATES.find((c) => c.name === 'Scout')!;
  doc = { ...doc, classes: [{ name: 'Gate Guard', parts: [...scout.parts], program: '', owners: [2], playerMay: false, required: false, lock: 'none' }] };
  return doc;
};

describe('menuFor', () => {
  it('has a menu for every kind of thing', () => {
    let doc = world();
    doc = addPlaced(doc, 1, 'Scout', 5, 5); // 0
    doc = addPlaced(doc, 1, 'HQ', 10, 10); // 1
    doc = addField(doc, 15, 15, 800); // 2
    doc = addFeature(doc, 'hall', 30, 30);
    doc = addRegion(doc, 1, 30, 4, 33);
    doc = addMarker(doc, 35, 5);
    doc = addPath(doc, [{ x: 2, y: 2 }, { x: 8, y: 2 }]);
    const unit = menuFor(doc, obj(0), []);
    expect(labels(unit)).toEqual(expect.arrayContaining(['Properties…', 'Rename…', 'Duplicate', 'Copy', 'Delete', 'Select all Scout units', 'Select all of You']));
    expect(find(unit, 'const')?.disabled).toMatch(/name/i); // not named yet
    expect(find(unit, 'make-trigger')?.disabled).toMatch(/name/i);
    expect(find(menuFor(doc, obj(1), []), 'select-kind')?.label).toBe('Select all HQ buildings');
    const field = menuFor(doc, obj(2), []);
    expect(labels(field)).toContain('Select all resource fields');
    expect(field.some((i) => i.id === 'rename')).toBe(false);
    const feature = menuFor(doc, { kind: 'feature', i: 0 }, []);
    expect(find(feature, 'properties')?.act).toEqual({ t: 'properties' });
    expect(find(feature, 'const')?.disabled).toBeTruthy();
    for (const kind of ['region', 'marker', 'path'] as const) {
      const m = menuFor(doc, { kind, i: 0 }, []);
      expect(find(m, 'rename')).toBeTruthy();
      expect(find(m, 'const')?.act).toMatchObject({ t: 'copyConstant' });
      expect(find(m, 'delete')?.danger).toBe(true);
    }
    expect(find(menuFor(doc, { kind: 'region', i: 0 }, []), 'const')?.act).toEqual({ t: 'copyConstant', text: 'R_REGION1' });
  });

  it('offers the constant and the trigger shortcut once a unit has a name', () => {
    let doc = addPlaced(world(), 2, 'Gate Guard', 5, 5);
    doc = renameItem(doc, obj(0), 'Gate_Turret').doc;
    const m = menuFor(doc, obj(0), []);
    expect(find(m, 'const')?.act).toEqual({ t: 'copyConstant', text: 'U_GATE_TURRET' });
    expect(find(m, 'make-trigger')?.disabled).toBeUndefined();
    expect(labels(m)).toContain('Rename class Gate Guard…');
    expect(labels(menuFor(addPlaced(world(), 1, 'Scout', 5, 5), obj(0), []))).not.toContain('Rename class Scout…'); // starter classes are the game's
  });

  it('works on the whole selection when the pointer is on a selected item, and only common actions for a mix', () => {
    let doc = addPlaced(world(), 1, 'Scout', 5, 5);
    doc = addPlaced(doc, 1, 'Scout', 6, 5);
    doc = addMarker(doc, 9, 9);
    const sel = [obj(0), obj(1)];
    expect(menuTargets(obj(1), sel)).toEqual(sel);
    expect(menuTargets(obj(0), [obj(1)])).toEqual([obj(0)]); // outside the selection: just it
    const two = menuFor(doc, obj(0), sel);
    expect(two[0].label).toBe('2 things selected');
    expect(find(two, 'properties')?.act).toEqual({ t: 'properties' });
    expect(find(two, 'rename')).toBeUndefined();
    const mixed = menuFor(doc, obj(0), [obj(0), { kind: 'marker', i: 0 }]);
    expect(find(mixed, 'properties')?.disabled).toBeTruthy();
    expect(labels(mixed)).toEqual(expect.arrayContaining(['Duplicate', 'Copy', 'Delete']));
    expect(mixed.some((i) => i.id === 'select-kind')).toBe(false);
  });

  it('gives empty ground Paste, Place here and new region, marker and path', () => {
    const doc = world();
    const none = menuFor(doc, null, [], { owner: 1 });
    expect(find(none, 'paste')?.disabled).toBeTruthy();
    expect(find(menuFor(doc, null, [], { owner: 1, hasClip: true }), 'paste')?.disabled).toBeUndefined();
    const place = find(none, 'place')!;
    expect(place.children!.map((c) => c.id)).toEqual(expect.arrayContaining(['place:resources', 'place:features', 'place:units', 'place:buildings']));
    expect(place.children!.find((c) => c.id === 'place:units')!.children!.map((c) => c.label)).toContain('Scout');
    expect(find(none, 'new-region')?.act).toEqual({ t: 'place', what: { kind: 'region' } });
    expect(find(none, 'new-marker')).toBeTruthy();
    expect(find(none, 'new-path')).toBeTruthy();
  });

  it('opens the faction for a start ring', () => {
    const doc = world();
    const start = doc.factions.find((f) => f.slot === 1)!.start as { x: number; y: number };
    expect(startAt(doc, start.x, start.y)).toBe(1);
    expect(startAt(doc, start.x + 1, start.y + 1)).toBe(1);
    expect(startAt(doc, 30, 30)).toBeUndefined();
    const m = menuFor(doc, { kind: 'start', slot: 1 }, []);
    expect(find(m, 'faction')?.act).toEqual({ t: 'faction', slot: 1 });
    expect(find(m, 'const')?.act).toEqual({ t: 'copyConstant', text: 'F_YOU' });
  });
});

describe('unit and building drafts', () => {
  it('changes the faction of a unit in one step, and refuses with a reason when the class is not theirs', () => {
    let doc = addPlaced(world(), 1, 'Scout', 5, 5);
    doc = addPlaced(doc, 2, 'Gate Guard', 8, 8);
    const to2 = changeFaction(doc, 0, 2);
    expect(to2.error).toBeUndefined();
    expect((to2.doc.objects[0] as { owner: number }).owner).toBe(2);
    const refused = changeFaction(doc, 1, 3);
    expect(refused.error).toMatch(/does not have the class Gate Guard/);
    expect(refused.doc).toBe(doc);
    const shared = changeFaction(doc, 1, 3, true);
    expect(shared.error).toBeUndefined();
    expect((shared.doc.objects[1] as { owner: number }).owner).toBe(3);
    expect(shared.doc.classes[0].owners).toEqual([2, 3]);
    expect(changeFaction(doc, 0, 9).error).toMatch(/no such faction/);
    // The faction change is one undo step.
    const session = new EditorSession(doc);
    expect(session.commit(to2.doc)).toBe(true);
    expect(session.undo()).toBe(true);
    expect(session.doc).toBe(doc);
  });

  it('filters classes to the faction', () => {
    const doc = world();
    expect(classesFor(doc, 2)).toContain('Gate Guard');
    expect(classesFor(doc, 1)).not.toContain('Gate Guard');
    expect(classesFor(doc, 1)).toContain('Scout');
  });

  it('validates tile, ranges, building fit and names with reasons', () => {
    let doc = addPlaced(world(), 1, 'Scout', 5, 5);
    doc = addPlaced(doc, 1, 'HQ', 10, 10);
    doc = renameItem(doc, obj(0), 'Alpha').doc;
    const d = unitDraftOf(doc, 0)!;
    expect(validateUnitDraft(doc, 0, d)).toEqual({});
    expect(validateUnitDraft(doc, 0, { ...d, x: 21, y: 21 }).x).toMatch(/cannot stand/); // rock
    expect(validateUnitDraft(doc, 0, { ...d, x: 99 }).x).toMatch(/0 to 39/);
    expect(validateUnitDraft(doc, 0, { ...d, hp: 0 }).hp).toMatch(/1 to 100/);
    expect(validateUnitDraft(doc, 0, { ...d, energy: 120 }).energy).toBeTruthy();
    expect(validateUnitDraft(doc, 0, { ...d, hp: NaN }).hp).toMatch(/whole number/);
    expect(validateUnitDraft(doc, 0, { ...d, site: true }).site).toMatch(/Only buildings/);
    expect(validateUnitDraft(doc, 0, { ...d, name: 'bad name' }).name).toBeTruthy();
    const hq = unitDraftOf(doc, 1)!;
    expect(validateUnitDraft(doc, 1, { ...hq, x: 38, y: 38 }).x).toBeTruthy(); // box leaves the map
    expect(validateUnitDraft(doc, 1, { ...hq, x: 21, y: 21 }).x).toMatch(/does not fit/);
    // A second unit may not take the first one's name.
    doc = addPlaced(doc, 1, 'Scout', 7, 7);
    expect(validateUnitDraft(doc, 2, { ...unitDraftOf(doc, 2)!, name: 'alpha' }).name).toMatch(/already/);
  });

  it('applies a draft: every field round-trips through serialise and parse, and a rename follows into the script', () => {
    let doc = addPlaced(world(), 1, 'HQ', 10, 10);
    doc = renameItem(doc, obj(0), 'Base').doc;
    const added = addTrigger(doc, 'Destroyed');
    doc = setTriggerText(added.doc, added.index!, 'on(Destroyed, { unit: U_BASE }, () => {\n  \n});').doc;
    const d = { ...unitDraftOf(doc, 0)!, x: 12, y: 13, hp: 60, energy: 30, site: true, cargo: 250, name: 'Main_Base' };
    const r = applyUnitDraft(doc, 0, d);
    expect(r.error).toBeUndefined();
    expect(r.doc.objects[0]).toEqual({ type: 'unit', owner: 1, class: 'HQ', x: 12, y: 13, hp: 60, energy: 30, site: true, cargo: 250, name: 'Main_Base' });
    expect(missionState(r.doc).handlers[0]).toContain('U_MAIN_BASE');
    expect(missionState(r.doc).handlers[0]).not.toContain('U_BASE ');
    expect(roundTrip(r.doc).objects[0]).toEqual(r.doc.objects[0]);
    expect(applyUnitDraft(doc, 0, unitDraftOf(doc, 0)!).doc).toBe(doc); // nothing changed
    expect(applyUnitDraft(doc, 0, { ...d, hp: 0 }).doc).toBe(doc); // invalid: refused
  });
});

describe('the other drafts', () => {
  it('edits a field, a feature, a region, a marker and a path, and round-trips them', () => {
    let doc = world();
    doc = addField(doc, 15, 15, 800);
    doc = addFeature(doc, 'hall', 30, 30);
    doc = addRegion(doc, 1, 30, 4, 33);
    doc = addMarker(doc, 35, 5);
    doc = addPath(doc, [{ x: 2, y: 2 }, { x: 8, y: 2 }]);
    doc = addPlaced(doc, 1, 'Scout', 6, 6);
    const field = applyFieldDraft(doc, 0, { ...fieldDraftOf(doc, 0)!, x: 16, amount: 1500 });
    expect(field.doc.objects[0]).toEqual({ type: 'field', x: 16, y: 15, amount: 1500 });
    expect(applyFieldDraft(doc, 0, { x: 21, y: 21, amount: 5 }).error).toMatch(/open ground/);
    const feature = applyFeatureDraft(doc, 0, { kind: 'tank', x: 31, y: 31 });
    expect(feature.doc.features[0]).toEqual({ kind: 'tank', x: 31, y: 31 });
    expect(applyFeatureDraft(doc, 0, { kind: 'hall', x: 21, y: 21 }).error).toBeTruthy();
    const added = addTrigger(doc, 'Entered');
    const scripted = setTriggerText(added.doc, added.index!, 'on(Entered, { region: R_REGION1 }, () => {\n  \n});').doc;
    expect(watchedBy(scripted, { kind: 'region', i: 0 })).toEqual(['trigger1']);
    const region = applyRegionDraft(scripted, 0, { name: 'North_Gate', x: 2, y: 30, w: 5, h: 2 });
    expect(region.doc.regions[0]).toEqual({ name: 'North_Gate', x: 2, y: 30, w: 5, h: 2 });
    expect(missionState(region.doc).handlers[0]).toContain('R_NORTH_GATE');
    expect(applyRegionDraft(doc, 0, { ...regionDraftOf(doc, 0)!, w: 80 }).error).toBeTruthy();
    expect(applyRegionDraft(doc, 0, { ...regionDraftOf(doc, 0)!, name: 'Marker1' }).error).toMatch(/already/);
    const marker = applyMarkerDraft(doc, 0, { name: 'Spot', x: 36, y: 6 });
    expect(marker.doc.markers[0]).toEqual({ name: 'Spot', x: 36, y: 6 });
    expect(applyMarkerDraft(doc, 0, { ...markerDraftOf(doc, 0)!, x: -1 }).error).toBeTruthy();
    const path = applyPathDraft(doc, 0, { name: 'Patrol', points: [{ x: 8, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 2 }] });
    expect(path.doc.paths[0]).toEqual({ name: 'Patrol', points: [{ x: 8, y: 2 }, { x: 4, y: 4 }, { x: 2, y: 2 }] });
    expect(applyPathDraft(doc, 0, { ...pathDraftOf(doc, 0)!, points: [] }).error).toMatch(/at least one/);
    expect(applyPathDraft(doc, 0, { ...pathDraftOf(doc, 0)!, points: [{ x: 99, y: 0 }] }).error).toMatch(/Point 1/);
    for (const next of [field.doc, feature.doc, region.doc, marker.doc, path.doc]) {
      const back = roundTrip(next);
      expect(back.objects).toEqual(next.objects);
      expect(back.features).toEqual(next.features);
      expect(back.regions).toEqual(next.regions);
      expect(back.markers).toEqual(next.markers);
      expect(back.paths).toEqual(next.paths);
    }
  });

  it('edits a faction in full, with reasons', () => {
    const doc = world();
    const d = factionDraftOf(doc, 3)!; // the bot
    expect(d.kind).toBe('bot');
    const r = applyFactionDraft(doc, 3, { ...d, name: 'Raiders', colour: '#ff0000', team: 2, matter: 900, startType: 'base', startX: 30, startY: 30, skill: 4, pace: 2, hasHome: true, homeX: 31, homeY: 31 });
    expect(r.error).toBeUndefined();
    expect(r.doc.factions.find((f) => f.slot === 3)).toMatchObject({ name: 'Raiders', colour: 0xff0000, team: 2, matter: 900, start: { type: 'base', x: 30, y: 30 }, bot: { skill: 4, pace: 2, home: { x: 31, y: 31 } } });
    expect(roundTrip(r.doc).factions).toEqual(r.doc.factions);
    expect(validateFactionDraft(doc, 3, { ...d, name: 'You' }).name).toMatch(/already/);
    expect(validateFactionDraft(doc, 3, { ...d, startType: 'drop', startX: 99, startY: 0 }).startX).toMatch(/on the map/);
    expect(validateFactionDraft(doc, 3, { ...d, pace: 99 }).pace).toBeTruthy();
    expect(validateFactionDraft(doc, 3, { ...d, kind: 'player' })['kind']).toMatch(/exactly one player/);
    expect(validateFactionDraft(doc, 1, { ...factionDraftOf(doc, 1)!, kind: 'bot' })['kind']).toMatch(/exactly one player/);
    // Changing the name of a faction follows into the script.
    const added = addTrigger(doc, 'Destroyed');
    const scripted = setTriggerText(added.doc, added.index!, 'on(Destroyed, { faction: F_RIVAL_3 }, () => {\n  \n});').doc;
    const renamed = applyFactionDraft(scripted, 3, { ...factionDraftOf(scripted, 3)!, name: 'Raiders' });
    expect(missionState(renamed.doc).handlers[0]).toContain('F_RAIDERS');
  });
});

describe('several objects at once', () => {
  const crowd = (): LevelDoc => {
    let doc = world();
    doc = addPlaced(doc, 1, 'Scout', 5, 5);
    doc = addPlaced(doc, 1, 'Scout', 6, 5, { hp: 50 });
    doc = addPlaced(doc, 1, 'HQ', 10, 10);
    doc = addPlaced(doc, 2, 'Gate Guard', 14, 5);
    doc = addField(doc, 15, 15, 800);
    return doc;
  };

  it('reports what is shared and what differs', () => {
    const doc = crowd();
    const s = sharedOf(doc, [0, 1]);
    expect(s).toMatchObject({ units: 2, owner: 1, hp: null, energy: 100, site: undefined, amount: undefined });
    expect(sharedOf(doc, [0, 2]).site).toBe(false);
    expect(sharedOf(doc, [0, 3]).owner).toBeNull();
    expect(sharedOf(doc, [4])).toMatchObject({ fields: 1, amount: 800, owner: undefined });
  });

  it('applies only the touched fields', () => {
    const doc = crowd();
    const r = applyMulti(doc, [0, 1], { energy: 40 });
    expect(r.doc.objects[0]).toMatchObject({ hp: 100, energy: 40 });
    expect(r.doc.objects[1]).toMatchObject({ hp: 50, energy: 40 }); // hp left alone: they differed and were not touched
    expect(r.doc.objects[2]).toBe(doc.objects[2]);
    const none = applyMulti(doc, [0, 1], {});
    expect(none.doc).toBe(doc);
    const amount = applyMulti(doc, [4], { amount: 1200 });
    expect(amount.doc.objects[4]).toEqual({ type: 'field', x: 15, y: 15, amount: 1200 });
    const site = applyMulti(doc, [0, 2], { site: true });
    expect((site.doc.objects[2] as { site?: boolean }).site).toBe(true);
    expect((site.doc.objects[0] as { site?: boolean }).site).toBeUndefined(); // a unit cannot be a site
    expect(roundTrip(r.doc).objects).toEqual(r.doc.objects);
  });

  it('refuses a faction that lacks one of the classes, with a reason', () => {
    const doc = crowd();
    expect(validateMulti(doc, [0, 3], { owner: 1 }).owner).toMatch(/does not have the class Gate Guard/);
    expect(applyMulti(doc, [0, 3], { owner: 1 }).doc).toBe(doc);
    const ok = applyMulti(doc, [0, 1], { owner: 3 });
    expect(ok.doc.objects.slice(0, 2).every((o) => (o as { owner: number }).owner === 3)).toBe(true);
    expect(validateMulti(doc, [0], { hp: 500 }).hp).toBeTruthy();
    expect(validateMulti(doc, [0], { site: true }).site).toMatch(/building/);
  });
});

describe('class rename, selection, deleting, placing, triggers', () => {
  it('renames a level class everywhere, and refuses starter classes and clashes', () => {
    let doc = addPlaced(world(), 2, 'Gate Guard', 5, 5);
    const added = addTrigger(doc, 'Built');
    doc = setTriggerText(added.doc, added.index!, 'on(Built, { class: C_GATE_GUARD }, () => {\n  \n});').doc;
    const r = renameClass(doc, 'Gate Guard', 'Watcher');
    expect(r.error).toBeUndefined();
    expect(r.doc.classes[0].name).toBe('Watcher');
    expect((r.doc.objects[0] as { class: string }).class).toBe('Watcher');
    expect(missionState(r.doc).handlers[0]).toContain('C_WATCHER');
    expect(renameClass(doc, 'Scout', 'Spy').error).toMatch(/starter/);
    expect(renameClass(doc, 'Gate Guard', 'Scout').error).toMatch(/starter class name/);
    expect(renameClass(doc, 'Gate Guard', '').error).toBeTruthy();
    expect(renameClass(doc, 'Gate Guard', 'Gate Guard').doc).toBe(doc);
    expect(roundTrip(r.doc).classes[0].name).toBe('Watcher');
  });

  it('selects all of a kind or an owner', () => {
    let doc = world();
    doc = addPlaced(doc, 1, 'Scout', 5, 5);
    doc = addPlaced(doc, 2, 'Gate Guard', 6, 5);
    doc = addPlaced(doc, 1, 'HQ', 10, 10);
    doc = addPlaced(doc, 1, 'Scout', 7, 5);
    doc = addMarker(addMarker(doc, 1, 1), 2, 2);
    expect(selectAllOf(doc, obj(0), 'kind')).toEqual([obj(0), obj(3)]);
    expect(selectAllOf(doc, obj(0), 'owner')).toEqual([obj(0), obj(2), obj(3)]);
    expect(selectAllOf(doc, { kind: 'marker', i: 0 }, 'kind')).toHaveLength(2);
  });

  it('finds what the script uses, for the delete confirmation', () => {
    let doc = addMarker(addRegion(world(), 1, 1, 3, 3), 20, 5);
    const added = addTrigger(doc, 'Entered');
    doc = setTriggerText(added.doc, added.index!, 'on(Entered, { region: R_REGION1 }, () => {\n  spawn(C_SCOUT, F_YOU, MK_MARKER1, 1);\n  spawn(C_SCOUT, F_YOU, MK_MARKER1, 1);\n});').doc;
    const refs = scriptRefs(doc, [{ kind: 'region', i: 0 }, { kind: 'marker', i: 0 }]);
    expect(refs.map((r) => [r.constant, r.uses])).toEqual([['R_REGION1', 1], ['MK_MARKER1', 2]]);
    expect(scriptRefs(world(), [{ kind: 'region', i: 0 }])).toEqual([]);
  });

  it('makes a Destroyed trigger for a named unit', () => {
    let doc = addPlaced(world(), 2, 'Gate Guard', 5, 5);
    expect(addDestroyedTrigger(doc, 0).error).toMatch(/name/);
    doc = renameItem(doc, obj(0), 'Gate_Turret').doc;
    const r = addDestroyedTrigger(doc, 0);
    expect(r.error).toBeUndefined();
    const st = missionState(r.doc);
    expect(st.handlers).toHaveLength(1);
    expect(st.handlers[0]).toContain('on(Destroyed, { unit: U_GATE_TURRET }');
    expect(st.triggers[0].name).toBe('Gate_Turret_destroyed');
    expect(watchedBy(r.doc, obj(0))).toEqual(['Gate_Turret_destroyed']);
    expect(roundTrip(r.doc).triggers).toEqual(r.doc.triggers);
  });

  it('places things from the empty-ground menu where they fit', () => {
    const doc = world();
    const unit = placeAt(doc, { kind: 'class', name: 'Scout' }, 1, 5, 5);
    expect(unit.doc.objects[0]).toMatchObject({ owner: 1, class: 'Scout', x: 5, y: 5 });
    expect(unit.item).toEqual(obj(0));
    expect(placeAt(doc, { kind: 'class', name: 'Scout' }, 1, 21, 21).error).toMatch(/cannot stand/);
    expect(placeAt(doc, { kind: 'class', name: 'Gate Guard' }, 1, 5, 5).error).toMatch(/does not have/);
    const hq = placeAt(doc, { kind: 'class', name: 'HQ' }, 1, 10, 10);
    expect(hq.doc.objects).toHaveLength(1);
    expect(placeAt(hq.doc, { kind: 'field' }, 1, 5, 5, 700).doc.objects[1]).toEqual({ type: 'field', x: 5, y: 5, amount: 700 });
    expect(placeAt(doc, { kind: 'field' }, 1, 21, 21).error).toBeTruthy();
    expect(placeAt(doc, { kind: 'feature', name: 'hall' }, 1, 2, 2).doc.features).toHaveLength(1);
    expect(placeAt(doc, { kind: 'region' }, 1, 38, 38).doc.regions[0]).toMatchObject({ x: 38, y: 38, w: 2, h: 2 });
    expect(placeAt(doc, { kind: 'marker' }, 1, 9, 9).doc.markers).toHaveLength(1);
    expect(placeAt(doc, { kind: 'path' }, 1, 9, 9).doc.paths[0].points).toEqual([{ x: 9, y: 9 }]);
  });

  it('duplicates beside the original, on ground that fits', () => {
    let doc = addPlaced(world(), 1, 'Scout', 19, 21);
    const r = duplicateNearby(doc, [obj(0)]);
    expect(r.error).toBeUndefined();
    expect(r.doc.objects).toHaveLength(2);
    expect(r.items).toEqual([obj(1)]);
    const copy = r.doc.objects[1] as { x: number; y: number };
    expect([copy.x, copy.y]).not.toEqual([19, 21]);
    expect(copy.x === 20 && copy.y >= 20 && copy.y <= 23).toBe(false); // not onto the rock
    doc = addRegion(doc, 1, 1, 4, 4);
    expect(duplicateNearby(doc, [{ kind: 'region', i: 0 }]).doc.regions).toHaveLength(2);
  });
});
