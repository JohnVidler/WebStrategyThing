import { describe, expect, it } from 'vitest';
import { createLevelMatch, parseLevel, serialiseLevel, type LevelDoc } from '@wst/engine';
import { newLevel, withRows } from '../src/leveleditor/doc';
import { Occupancy, footOf } from '../src/leveleditor/footprint';
import {
  addFaction,
  addFeature,
  addField,
  addMarker,
  addPath,
  addPathPoint,
  addPlaced,
  addRegion,
  copyItems,
  deleteItems,
  duplicateItems,
  editFaction,
  freshName,
  itemAt,
  itemsInBox,
  moveItems,
  nameError,
  orphansOfFaction,
  pasteClip,
  patchObjects,
  removeFaction,
  removePathPoint,
  renameItem,
  sanitiseName,
  setRegionRect,
  type Item,
} from '../src/leveleditor/objects';
import { levelProblems, placementProblems } from '../src/leveleditor/problems';
import { TerrainStroke, type TerrainBrush } from '../src/leveleditor/strokes';
import { EditorSession } from '../src/leveleditor/session';

const stroke = (doc: LevelDoc, brush: TerrainBrush, pts: [number, number][]): LevelDoc => {
  const s = new TerrainStroke(doc, brush);
  const out: number[] = [];
  s.down(pts[0][0], pts[0][1], out);
  for (const [x, y] of pts.slice(1)) s.move(x, y, out);
  const last = pts[pts.length - 1];
  s.up(last[0], last[1], out);
  return s.finish();
};
const obj = (i: number): Item => ({ kind: 'object', i });

/** 32x32 open ground with a rock block at (10..13, 10..13) and a pond at (20..23, 4..7). */
const island = (): LevelDoc => {
  const doc = newLevel(32, 32);
  const rows = doc.terrain.rows.map((r, y) => {
    const cells = r.split('');
    for (let x = 0; x < 32; x++) {
      if (x >= 10 && x <= 13 && y >= 10 && y <= 13) cells[x] = '5';
      if (x >= 20 && x <= 23 && y >= 4 && y <= 7) cells[x] = 'g';
    }
    return cells.join('');
  });
  return withRows(doc, rows);
};

describe('adding and moving things', () => {
  it('adds a field, a unit, a building, a feature, a region, a marker and a path', () => {
    let doc = island();
    doc = addField(doc, 5, 5, 1200);
    doc = addPlaced(doc, 1, 'Scout', 6, 6);
    doc = addPlaced(doc, 1, 'Laser Turret', 7, 7);
    doc = addFeature(doc, 'hall', 2, 20);
    doc = addRegion(doc, 9, 3, 4, 8);
    doc = addMarker(doc, 15, 15);
    doc = addPath(doc, [{ x: 1, y: 1 }, { x: 5, y: 1 }]);
    expect(doc.objects).toHaveLength(3);
    expect(doc.objects[0]).toEqual({ type: 'field', x: 5, y: 5, amount: 1200 });
    expect(doc.regions[0]).toMatchObject({ name: 'Region1', x: 4, y: 3, w: 6, h: 6 });
    expect(doc.markers[0].name).toBe('Marker1');
    expect(doc.paths[0].name).toBe('Path1');
    expect(doc.features[0]).toEqual({ kind: 'hall', x: 2, y: 20 });
  });

  it('refuses edits that cannot be valid, returning the same document', () => {
    const doc = island();
    expect(addField(doc, -1, 0)).toBe(doc);
    expect(addField(doc, 32, 0)).toBe(doc);
    expect(addPlaced(doc, 1, 'No Such Class', 3, 3)).toBe(doc);
    expect(addPlaced(doc, 5, 'Scout', 3, 3)).toBe(doc); // no faction 5
    expect(addPlaced(doc, 1, 'HQ', 31, 31)).toBe(doc); // the building's box leaves the map
    expect(addFeature(doc, 'ruin', 31, 0)).toBe(doc); // 2x2 does not fit
    expect(addPath(doc, [])).toBe(doc);
    expect(addMarker(doc, 50, 2)).toBe(doc);
  });

  it('moves a mixed selection as one step and refuses to push any of it off the map', () => {
    let doc = addPlaced(addField(island(), 5, 5), 1, 'Scout', 6, 6);
    doc = addRegion(doc, 1, 1, 3, 3);
    const items: Item[] = [obj(0), obj(1), { kind: 'region', i: 0 }];
    const moved = moveItems(doc, items, 2, 3);
    expect(moved.objects[0]).toMatchObject({ x: 7, y: 8 });
    expect(moved.objects[1]).toMatchObject({ x: 8, y: 9 });
    expect(moved.regions[0]).toMatchObject({ x: 3, y: 4, w: 3, h: 3 });
    expect(moveItems(doc, items, -2, 0)).toBe(doc); // the region would leave the left edge
    expect(moveItems(doc, items, 0, 0)).toBe(doc);
  });

  it('deletes, and duplicates with fresh names', () => {
    let doc = addPlaced(island(), 1, 'Scout', 6, 6);
    doc = renameItem(doc, obj(0), 'Alpha').doc;
    doc = addRegion(doc, 1, 1, 4, 4);
    doc = addMarker(doc, 9, 9);
    const dup = duplicateItems(doc, [obj(0), { kind: 'region', i: 0 }, { kind: 'marker', i: 0 }], 5, 5);
    expect(dup.doc.objects).toHaveLength(2);
    expect(dup.doc.objects[1]).toMatchObject({ x: 11, y: 11 });
    expect((dup.doc.objects[1] as { name?: string }).name).toBeUndefined();
    expect(dup.doc.regions.map((r) => r.name)).toEqual(['Region1', 'Region2']);
    expect(dup.doc.markers.map((r) => r.name)).toEqual(['Marker1', 'Marker2']);
    expect(dup.items).toHaveLength(3);
    const gone = deleteItems(dup.doc, dup.items);
    expect(gone.objects).toHaveLength(1);
    expect(gone.regions).toHaveLength(1);
    expect(deleteItems(doc, [])).toBe(doc);
  });

  it('copies and pastes at a tile, skipping what would leave the map', () => {
    let doc = addPlaced(addPlaced(island(), 1, 'Scout', 2, 2), 1, 'Scout', 8, 2);
    const clip = copyItems(doc, [obj(0), obj(1)])!;
    expect(clip.x).toBe(2);
    const pasted = pasteClip(doc, clip, 20, 20);
    expect(pasted.doc.objects.slice(2)).toMatchObject([{ x: 20, y: 20 }, { x: 26, y: 20 }]);
    expect(pasted.items).toEqual([obj(2), obj(3)]);
    const partly = pasteClip(doc, clip, 28, 20); // the second copy would be at x=34
    expect(partly.items).toHaveLength(1);
    expect(pasteClip(doc, clip, 40, 40).doc).toBe(doc);
    doc = deleteItems(doc, [obj(0), obj(1)]);
    expect(pasteClip(doc, clip, 3, 3).doc.objects).toHaveLength(2); // a clip outlives the things it came from
  });

  it('points of a path can be added and removed; the last point takes the path away', () => {
    let doc = addPath(island(), [{ x: 1, y: 1 }]);
    doc = addPathPoint(doc, 0, 4, 4);
    doc = addPathPoint(doc, 0, 2, 2, 1);
    expect(doc.paths[0].points.map((p) => `${p.x},${p.y}`)).toEqual(['1,1', '2,2', '4,4']);
    expect(addPathPoint(doc, 0, 99, 1)).toBe(doc);
    doc = removePathPoint(doc, 0, 1);
    expect(doc.paths[0].points).toHaveLength(2);
    expect(removePathPoint(removePathPoint(doc, 0, 0), 0, 0).paths).toHaveLength(0);
  });

  it('resizes a region by its edges, kept on the map and at least one tile', () => {
    const doc = addRegion(island(), 4, 4, 8, 8);
    expect(setRegionRect(doc, 0, 4, 4, 10, 2).regions[0]).toMatchObject({ w: 10, h: 2 });
    expect(setRegionRect(doc, 0, 4, 4, 99, 0).regions[0]).toMatchObject({ w: 28, h: 1 });
    expect(setRegionRect(doc, 0, 4, 4, 5, 5)).toBe(doc);
  });

  it('finds what is under a tile and in a box', () => {
    let doc = addPlaced(addRegion(island(), 0, 0, 20, 20), 1, 'HQ', 5, 5);
    doc = addMarker(doc, 9, 9);
    expect(itemAt(doc, 6, 6)).toEqual(obj(0)); // inside the HQ's box, on top of the region
    expect(itemAt(doc, 9, 9)).toEqual({ kind: 'marker', i: 0 });
    expect(itemAt(doc, 15, 15)).toEqual({ kind: 'region', i: 0 });
    expect(itemAt(doc, 15, 15, { objects: true, markup: false })).toBeUndefined();
    const box = itemsInBox(doc, 4, 4, 10, 10);
    expect(box).toContainEqual(obj(0));
    expect(box).toContainEqual({ kind: 'marker', i: 0 });
    expect(box).not.toContainEqual({ kind: 'region', i: 0 }); // not wholly inside
  });
});

describe('names', () => {
  it('limits names to what the level reader keeps', () => {
    expect(sanitiseName(' my gate-1 ')).toBe('my_gate_1');
    expect(sanitiseName('1abc')).toBe('abc');
    expect(sanitiseName('a!b?')).toBe('ab');
    const doc = island();
    expect(nameError(doc, 'ok_name2')).toBeUndefined();
    expect(nameError(doc, 'has space')).toMatch(/starts with a letter/);
    expect(nameError(doc, '9lives')).toBeDefined();
    expect(nameError(doc, '')).toBeDefined();
    expect(nameError(doc, 'x'.repeat(33))).toBeDefined();
  });

  it('keeps names unique across objects, regions, markers and paths, ignoring case', () => {
    let doc = addPlaced(island(), 1, 'Scout', 3, 3);
    doc = renameItem(doc, obj(0), 'Gate').doc;
    expect(renameItem(addRegion(doc, 1, 1, 2, 2), { kind: 'region', i: 0 }, 'gate').error).toMatch(/already/);
    expect(addRegion(doc, 1, 1, 2, 2, 'GATE')).toBe(doc);
    expect(addMarker(doc, 4, 4, 'Gate')).toBe(doc);
    expect(addPath(doc, [{ x: 1, y: 1 }], 'gate')).toBe(doc);
    expect(freshName(doc, 'Gate')).toBe('Gate1');
    // an item keeps its own name when renamed to it again
    expect(renameItem(doc, obj(0), 'Gate').error).toBeUndefined();
    // clearing a unit's name is fine, but a region cannot lose its
    expect((renameItem(doc, obj(0), '').doc.objects[0] as { name?: string }).name).toBeUndefined();
    const withRegion = addRegion(doc, 1, 1, 2, 2);
    expect(renameItem(withRegion, { kind: 'region', i: 0 }, '').error).toMatch(/needs a name/);
  });
});

describe('object properties', () => {
  it('changes owner, hp, energy, cargo, site and class, clamped, for one or several', () => {
    let doc = addFaction(island(), 'scripted'); // slot 2
    doc = addPlaced(addPlaced(addPlaced(doc, 1, 'Scout', 3, 3), 1, 'Scout', 4, 4), 1, 'Laser Turret', 8, 8);
    const hp = patchObjects(doc, [0, 1], { hp: 250, energy: -5 });
    expect(hp.objects[0]).toMatchObject({ hp: 100, energy: 0 });
    const low = patchObjects(doc, [0, 1], { hp: 40, cargo: 10 });
    expect(low.objects[1]).toMatchObject({ hp: 40, cargo: 10 });
    expect(patchObjects(low, [1], { cargo: null }).objects[1]).not.toHaveProperty('cargo');
    const owned = patchObjects(doc, [0, 2], { owner: 2 });
    expect(owned.objects[0]).toMatchObject({ owner: 2 });
    expect(owned.objects[2]).toMatchObject({ owner: 2 });
    expect(patchObjects(doc, [0], { owner: 7 })).toBe(doc); // no such faction
    // a site flag only sticks to a building
    const site = patchObjects(doc, [0, 2], { site: true });
    expect(site.objects[0]).not.toHaveProperty('site');
    expect(site.objects[2]).toMatchObject({ site: true });
    expect(patchObjects(site, [2], { site: false }).objects[2]).not.toHaveProperty('site');
    expect(patchObjects(doc, [0], { hp: 100 })).toBe(doc); // nothing changed
  });

  it('changes a field amount, and a class to another the faction may have', () => {
    let doc = addPlaced(addField(island(), 3, 3, 500), 1, 'Scout', 8, 8);
    expect(patchObjects(doc, [0], { amount: 900 }).objects[0]).toMatchObject({ amount: 900 });
    expect(patchObjects(doc, [1], { class: 'Tank' }).objects[1]).toMatchObject({ class: 'Tank' });
    expect(patchObjects(doc, [1], { class: 'Nonesuch' })).toBe(doc);
    doc = patchObjects(doc, [1], { class: 'HQ' });
    expect(doc.objects[1]).toMatchObject({ class: 'HQ' });
  });
});

describe('footprints on rock and water', () => {
  const doc = island();
  const occ = Occupancy.of(doc);
  const small = footOf(doc, 1, 'Laser Turret')!;
  const big = footOf(doc, 1, 'HQ')!;
  const scout = footOf(doc, 1, 'Scout')!;

  it('knows what is a building, how big, and how a unit moves', () => {
    expect(small).toMatchObject({ structure: true, size: 1 });
    expect(big.structure).toBe(true);
    expect(big.size).toBeGreaterThan(1);
    expect(scout.structure).toBe(false);
    expect(footOf(doc, 1, 'Nonesuch')).toBeUndefined();
  });

  it('refuses rock, liquid, and the edge of the map', () => {
    expect(occ.buildingFits(small, 5, 5)).toBe(true);
    expect(occ.buildingFits(small, 11, 11)).toBe(false); // rock
    expect(occ.buildingFits(small, 21, 5)).toBe(false); // water
    expect(occ.buildingFits(small, -1, 5)).toBe(false);
    expect(occ.buildingFits(small, 32, 5)).toBe(false);
    expect(occ.buildingFits(big, 31, 31)).toBe(false);
    expect(occ.buildingFits(big, 9, 9)).toBe(false); // box overlaps the rock corner
    expect(occ.unitFits(scout, 11, 11)).toBe(false);
    expect(occ.unitFits(scout, 21, 5)).toBe(false);
    expect(occ.unitFits(scout, 5, 5)).toBe(true);
    expect(occ.fieldFits(11, 11)).toBe(false);
    expect(occ.featureFits('vent', 21, 5)).toBe(false);
    expect(occ.featureFits('hall', 5, 5)).toBe(true);
  });

  it('lets resource fields overlap one another, but not buildings or scenery', () => {
    const two = addField(addField(doc, 5, 5, 1200), 5, 5, 800);
    expect(Occupancy.of(addField(doc, 5, 5, 1200)).fieldFits(5, 5)).toBe(true);
    expect(placementProblems(two).filter((p) => /resource field/i.test(p.text))).toEqual([]);
    expect(Occupancy.of(addFeature(doc, 'hall', 5, 5)).fieldFits(5, 5)).toBe(false);
  });

  it('refuses overlapping footprints, but lets units share a tile', () => {
    const placed = addPlaced(addPlaced(addFeature(doc, 'hall', 2, 20), 1, 'Laser Turret', 5, 5), 1, 'Scout', 7, 7);
    const o = Occupancy.of(placed);
    expect(o.buildingFits(small, 5, 5)).toBe(false);
    expect(o.buildingFits(small, 6, 5)).toBe(true);
    expect(o.buildingFits(small, 3, 21)).toBe(false); // inside the hall
    expect(o.unitFits(scout, 5, 5)).toBe(false); // on the turret
    expect(o.unitFits(scout, 7, 7)).toBe(true); // on another unit
    expect(o.buildingFits(small, 7, 7)).toBe(true);
    // a selection being moved leaves its own place free
    const without = Occupancy.of(placed, { objects: new Set([0]) });
    expect(without.buildingFits(small, 5, 5)).toBe(true);
  });

  it('lists placement problems: bad ground, overlaps, names, no player, an empty faction', () => {
    let bad = addPlaced(doc, 1, 'Laser Turret', 11, 11);
    bad = addPlaced(bad, 1, 'Laser Turret', 5, 5);
    bad = addPlaced(bad, 1, 'Laser Turret', 5, 5);
    bad = addField(bad, 21, 5);
    bad = addFaction(bad, 'scripted');
    bad = addMarker(bad, 3, 3, 'Gate');
    bad = addRegion(bad, 1, 1, 2, 2, 'gate');
    expect(bad.regions).toHaveLength(0); // refused
    const text = placementProblems(bad).map((p) => p.text).join('\n');
    expect(text).toMatch(/Laser Turret at 11,11 does not fit/);
    expect(text).toMatch(/Laser Turret at 5,5 does not fit/);
    expect(text).toMatch(/resource field at 21,5 does not fit/);
    expect(text).toMatch(/Faction 2 has no units/);
    const noPlayer = { ...doc, factions: [] };
    expect(placementProblems(noPlayer).map((p) => p.text).join()).toMatch(/no player faction/);
    const duplicate: LevelDoc = { ...doc, markers: [{ name: 'A', x: 1, y: 1 }, { name: 'a', x: 2, y: 2 }], paths: [{ name: 'B d', points: [{ x: 1, y: 2 }] }] };
    const names = placementProblems(duplicate).map((p) => p.text).join('\n');
    expect(names).toMatch(/used by both/);
    expect(names).toMatch(/not valid/);
    expect(levelProblems(doc, []).filter((p) => p.level === 'error')).toEqual([]);
  });

  it('asks without allocating per question', () => {
    const o = Occupancy.of(doc);
    // not a measurement: the question is index arithmetic over typed arrays, so a burst of them must simply be fast.
    const t = performance.now();
    let hits = 0;
    for (let n = 0; n < 200_000; n++) if (o.buildingFits(big, n % 32, (n >> 5) % 32)) hits++;
    expect(performance.now() - t).toBeLessThan(500);
    expect(hits).toBeGreaterThan(0);
  });
});

describe('factions', () => {
  it('adds factions in free slots with their default colours, up to the format limit', () => {
    let doc = addFaction(island(), 'bot');
    expect(doc.factions.map((f) => f.slot)).toEqual([1, 2]);
    expect(doc.factions[1]).toMatchObject({ kind: 'bot', bot: { skill: 2, pace: 1 }, start: { type: 'none' } });
    for (let n = 0; n < 10; n++) doc = addFaction(doc, 'scripted');
    expect(doc.factions).toHaveLength(8); // slots 1 to 8 (the neutral slot 0 is not listed in a new level)
    expect(addFaction(doc, 'scripted')).toBe(doc);
    expect(addFaction(island(), 'player')).toEqual(island()); // there is one already
  });

  it('edits a faction with the rules of the format', () => {
    const base = addFaction(island(), 'scripted'); // slot 2
    expect(editFaction(base, 2, { name: 'Drones', colour: 0xff0000, team: 3, matter: 750, start: { type: 'base', x: 20, y: 20 } }).doc.factions[1]).toMatchObject({ name: 'Drones', colour: 0xff0000, team: 3, matter: 750, start: { type: 'base', x: 20, y: 20 } });
    expect(editFaction(base, 2, { name: '  ' }).error).toBeDefined();
    expect(editFaction(base, 2, { name: 'you' }).error).toMatch(/already called/);
    expect(editFaction(base, 2, { kind: 'player' }).error).toMatch(/exactly one player/);
    expect(editFaction(base, 1, { kind: 'bot' }).error).toMatch(/exactly one player/);
    expect(editFaction(base, 1, { kind: 'neutral' }).error).toMatch(/exactly one player/);
    expect(editFaction(base, 2, { start: { type: 'drop', x: 99, y: 0 } }).error).toBeDefined();
    const bot = editFaction(base, 2, { kind: 'bot' }).doc;
    expect(bot.factions[1].bot).toEqual({ skill: 2, pace: 1 });
    const tuned = editFaction(bot, 2, { bot: { skill: 99, pace: 100, home: { x: 5, y: 6 } } }).doc;
    expect(tuned.factions[1].bot).toEqual({ skill: 5, pace: 8, home: { x: 5, y: 6 } });
    expect(editFaction(tuned, 2, { bot: { home: null } }).doc.factions[1].bot).toEqual({ skill: 5, pace: 8 });
    expect(editFaction(tuned, 2, { kind: 'scripted' }).doc.factions[1]).not.toHaveProperty('bot');
  });

  it('adds and edits neutral factions: any number, no start, team and matter allowed, slot 0 stays the built-in one', () => {
    let doc = addFaction(addFaction(island(), 'neutral'), 'neutral');
    expect(doc.factions.map((f) => [f.slot, f.kind, f.name])).toEqual([
      [1, 'player', expect.any(String)],
      [2, 'neutral', 'Neutral 2'],
      [3, 'neutral', 'Neutral 3'],
    ]);
    expect(doc.factions[1]).toMatchObject({ team: 0, matter: 0, start: { type: 'none' } });
    expect(doc.factions[1]).not.toHaveProperty('bot');
    doc = editFaction(doc, 2, { name: 'Wildlife', colour: 0x00ff00, team: 1, matter: 50 }).doc;
    expect(doc.factions[1]).toMatchObject({ name: 'Wildlife', kind: 'neutral', colour: 0x00ff00, team: 1, matter: 50 });
    expect(editFaction(doc, 2, { start: { type: 'drop', x: 5, y: 5 } }).error).toMatch(/neutral faction has none/);
    // To and from neutral: a start and bot settings go with the old kind.
    const bot = editFaction(addFaction(island(), 'bot'), 2, { start: { type: 'base', x: 20, y: 20 } }).doc;
    const calm = editFaction(bot, 2, { kind: 'neutral' }).doc;
    expect(calm.factions[1]).toMatchObject({ kind: 'neutral', start: { type: 'none' } });
    expect(calm.factions[1]).not.toHaveProperty('bot');
    expect(editFaction(calm, 2, { kind: 'bot' }).doc.factions[1]).toMatchObject({ kind: 'bot', bot: { skill: 2, pace: 1 } });
    expect(editFaction(calm, 2, { kind: 'player' }).error).toMatch(/exactly one player/);
    // Slot 0 cannot change kind.
    const withZero = { ...doc, factions: [{ slot: 0, name: 'Neutral', colour: 0x888888, kind: 'neutral' as const, team: 0, matter: 0, start: { type: 'none' as const } }, ...doc.factions] };
    expect(editFaction(withZero, 0, { kind: 'scripted' }).error).toMatch(/stays neutral/);
    // Placing for a neutral faction, and removing it with a count of what goes.
    const placed = addPlaced(doc, 2, 'Wanderer', 6, 6);
    expect(orphansOfFaction(placed, 2)).toEqual({ objects: 1, classes: 0 });
    expect(removeFaction(placed, 2, false).error).toMatch(/still owns/);
    expect(removeFaction(placed, 2, true).doc.factions.map((f) => f.slot)).toEqual([1, 3]);
    expect(parseLevel(JSON.parse(serialiseLevel(placed))).warnings).toEqual([]);
    expect(placementProblems(placed).filter((p) => /Wildlife/.test(p.text))).toEqual([]);
    expect(placementProblems(doc).some((p) => p.level === 'warning' && /Neutral 3 is a neutral faction with no units/.test(p.text))).toBe(true);
  });

  it('says what removing a faction would orphan, and removes it all as one step', () => {
    let doc = addFaction(island(), 'scripted');
    doc = addPlaced(addPlaced(doc, 2, 'Laser Turret', 5, 5), 2, 'Scout', 7, 7);
    doc = addPlaced(doc, 1, 'Scout', 9, 9);
    expect(orphansOfFaction(doc, 2)).toEqual({ objects: 2, classes: 0 });
    const refused = removeFaction(doc, 2, false);
    expect(refused.doc).toBe(doc);
    expect(refused.error).toMatch(/2 placed units and buildings/);
    const cascaded = removeFaction(doc, 2, true);
    expect(cascaded.doc.factions.map((f) => f.slot)).toEqual([1]);
    expect(cascaded.doc.objects).toHaveLength(1);
    const session = new EditorSession(doc);
    session.commit(cascaded.doc);
    expect(session.undo()).toBe(true);
    expect(session.doc).toBe(doc); // one undo step brings the faction and its forces back
    expect(removeFaction(doc, 1, true).error).toMatch(/needs its player/);
    expect(removeFaction(doc, 0, true).error).toBeDefined();
    expect(removeFaction(addFaction(island(), 'bot'), 2, false).doc.factions).toHaveLength(1); // nothing orphaned
  });
});

describe('undo across terrain and object edits', () => {
  it('steps back through mixed edits one at a time', () => {
    const start = newLevel(32, 32);
    const session = new EditorSession(start);
    session.commit(stroke(session.doc, { tool: 'rect', elevation: 4, size: 1, mirror: 'off' }, [[10, 10], [14, 14]]));
    const painted = session.doc;
    session.commit(addPlaced(session.doc, 1, 'Scout', 3, 3));
    session.commit(addField(session.doc, 4, 4));
    session.commit(addRegion(session.doc, 1, 1, 5, 5));
    expect(session.commit(session.doc)).toBe(false); // an edit that changed nothing is not a step
    expect(session.doc.objects).toHaveLength(2);
    session.undo();
    expect(session.doc.regions).toHaveLength(0);
    session.undo();
    session.undo();
    expect(session.doc).toBe(painted);
    expect(session.doc.objects).toHaveLength(0);
    session.undo();
    expect(session.doc).toBe(start);
    session.redo();
    session.redo();
    expect(session.doc.objects).toHaveLength(1);
    expect(Occupancy.of(session.doc).buildingFits(footOf(session.doc, 1, 'Laser Turret')!, 11, 11)).toBe(false); // the painted rock came back
  });
});

describe('a level made only with these functions', () => {
  it('parses without errors and builds without problems (First Steps, laid out by hand)', () => {
    let doc = newLevel(48, 48, 'First steps');
    // The player drops in the top left; six resource fields, a scripted faction camp with two turrets and three units.
    doc = editFaction(doc, 1, { start: { type: 'drop', x: 8, y: 8 }, matter: 400 }).doc;
    for (const [x, y] of [[14, 8], [15, 9], [14, 10], [16, 8], [16, 10], [15, 11]]) doc = addField(doc, x, y, 2000);
    doc = editFaction(addFaction(doc, 'scripted'), 2, { name: 'Drones', colour: 0xff6b5b, start: { type: 'none' } }).doc;
    doc = addPlaced(doc, 2, 'Laser Turret', 36, 36);
    doc = addPlaced(doc, 2, 'Laser Turret', 38, 36);
    for (const [x, y] of [[36, 39], [37, 39], [38, 39]]) doc = addPlaced(doc, 2, 'Scout', x, y);
    doc = renameItem(doc, obj(8), 'Guard').doc;
    doc = addRegion(doc, 12, 6, 18, 12, 'Fields');
    doc = addRegion(doc, 34, 34, 40, 41, 'DroneCamp');
    doc = addMarker(doc, 25, 25, 'Meeting');
    doc = addFeature(doc, 'vent', 20, 20);
    expect(placementProblems(doc)).toEqual([]);
    const parsed = parseLevel(JSON.parse(serialiseLevel(doc)));
    expect(parsed.errors).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.doc).toEqual(doc);
    const built = createLevelMatch(parsed.doc!);
    expect(built.problems).toEqual([]);
    expect(built.named.has('Guard')).toBe(true);
    expect(parsed.doc!.objects.filter((o) => o.type === 'field')).toHaveLength(6);
    expect(parsed.doc!.regions.map((r) => r.name)).toEqual(['Fields', 'DroneCamp']);
  });
});
