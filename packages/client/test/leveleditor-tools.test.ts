import { describe, expect, it } from 'vitest';
import { newLevel, withRows } from '../src/leveleditor/doc';
import { ObjectTools } from '../src/leveleditor/objectTools';
import { movePathPoint } from '../src/leveleditor/handles';
import { addField, addPath, addPlaced, addRegion, type Item } from '../src/leveleditor/objects';
import { PALETTE } from '../src/leveleditor/palette';
import { placementProblems } from '../src/leveleditor/problems';
import { scatterObjects } from '../src/leveleditor/scatter';

const none = { alt: false, shift: false, ctrl: false };
const unit = PALETTE.find((s) => s.id === 'units')!.items[0];
const building = PALETTE.find((s) => s.id === 'buildings')!.items[0];

describe('palette items', () => {
  it('units and buildings split by what the class is', () => {
    expect(unit.place?.type).toBe('unit');
    expect(building.place?.type).toBe('unit');
    const doc = newLevel(40, 40);
    const t = new ObjectTools();
    t.setDoc(doc);
    t.setMode('place', building.place!);
    t.move(10, 10);
    expect(t.ghostSize).toBeGreaterThan(1);
  });
});

describe('placing', () => {
  it('places a unit on open ground and refuses rock, with the ghost saying so', () => {
    let doc = newLevel(40, 40);
    const rows = doc.terrain.rows.slice();
    rows[20] = rows[20].slice(0, 20) + '5' + rows[20].slice(21);
    doc = withRows(doc, rows);
    const t = new ObjectTools();
    t.setDoc(doc);
    t.setMode('place', unit.place!);
    t.move(20, 20);
    expect(t.ghostOk).toBe(false);
    expect(t.down(doc, 20, 20, none)).toBe(doc);
    t.move(10, 10);
    expect(t.ghostOk).toBe(true);
    const next = t.down(doc, 10, 10, none);
    expect(next.objects.length).toBe(1);
    expect(placementProblems(next).filter((p) => p.level === 'error')).toEqual([]);
  });

  it('a field may overlap another field (the glow is only a look)', () => {
    const doc = addField(newLevel(40, 40), 5, 5);
    const t = new ObjectTools();
    t.setDoc(doc);
    t.setMode('place', { type: 'field', name: 'field' });
    t.move(5, 5);
    expect(t.ghostOk).toBe(true);
    t.move(6, 5);
    expect(t.ghostOk).toBe(true);
  });
});

describe('select, move, duplicate, box, delete', () => {
  const base = () => addPlaced(addPlaced(newLevel(40, 40), 1, unit.place!.name, 10, 10), 1, unit.place!.name, 12, 10);

  it('click selects, drag moves as one step, an invalid drop changes nothing', () => {
    const doc = base();
    const t = new ObjectTools();
    t.setMode('select');
    t.down(doc, 10, 10, none);
    expect(t.selection).toEqual([{ kind: 'object', i: 0 }]);
    t.move(14, 12);
    expect(t.ghostOk).toBe(true);
    const moved = t.up(doc, 14, 12, none);
    expect(moved.objects[0]).toMatchObject({ x: 14, y: 12 });
    t.down(doc, 10, 10, none);
    t.move(-3, 10);
    expect(t.ghostOk).toBe(false);
    expect(t.up(doc, -3, 10, none)).toBe(doc);
  });

  it('Alt-drag duplicates and selects the copies', () => {
    const doc = base();
    const t = new ObjectTools();
    t.setMode('select');
    t.down(doc, 10, 10, { ...none, alt: true });
    t.move(10, 15);
    const out = t.up(doc, 10, 15, { ...none, alt: true });
    expect(out.objects.length).toBe(3);
    expect(t.selection).toEqual([{ kind: 'object', i: 2 }]);
  });

  it('box select takes what it touches, shift adds, Delete removes, Esc clears', () => {
    let doc = base();
    doc = addRegion(doc, 0, 30, 3, 33, 'Zone');
    const t = new ObjectTools();
    t.setMode('select');
    t.down(doc, 9, 9, none);
    t.up(doc, 13, 11, none);
    expect(t.selection.length).toBe(2);
    const del = t.deleteSelection(doc);
    expect(del.objects.length).toBe(0);
    expect(t.selection).toEqual([]);
    t.down(doc, 0, 30, none);
    t.up(doc, 0, 30, none);
    expect(t.selection).toEqual([{ kind: 'region', i: 0 } as Item]);
    expect(t.escape()).toBe(true);
    expect(t.selection).toEqual([]);
  });

  it('copy and paste puts the things at the pointer', () => {
    const doc = base();
    const t = new ObjectTools();
    t.setMode('select');
    t.down(doc, 9, 9, none);
    t.up(doc, 13, 11, none);
    t.copy(doc);
    t.move(20, 20);
    const out = t.paste(doc);
    expect(out.objects.length).toBe(4);
    expect(out.objects[2]).toMatchObject({ x: 20, y: 20 });
  });
});

describe('regions, markers, paths', () => {
  it('a region drags out, a marker clicks, a path takes points and Enter finishes it', () => {
    let doc = newLevel(40, 40);
    const t = new ObjectTools();
    t.setMode('region');
    t.down(doc, 5, 5, none);
    doc = t.up(doc, 8, 7, none);
    expect(doc.regions[0]).toMatchObject({ x: 5, y: 5, w: 4, h: 3 });
    t.setMode('marker');
    doc = t.down(doc, 2, 2, none);
    expect(doc.markers.length).toBe(1);
    t.setMode('path');
    t.down(doc, 1, 1, none);
    t.down(doc, 1, 1, none); // the second press of a double-click adds nothing
    t.down(doc, 4, 4, none);
    expect(t.pathPoints.length).toBe(2);
    doc = t.finishPath(doc);
    expect(doc.paths[0].points).toEqual([{ x: 1, y: 1 }, { x: 4, y: 4 }]);
    expect(new Set([doc.regions[0].name, doc.markers[0].name, doc.paths[0].name]).size).toBe(3);
  });

  it('Esc cancels a path in progress, then goes back to Select', () => {
    const doc = newLevel(40, 40);
    const t = new ObjectTools();
    t.setMode('path');
    t.down(doc, 1, 1, none);
    expect(t.escape()).toBe(true);
    expect(t.pathPoints).toEqual([]);
    expect(t.escape()).toBe(true);
    expect(t.mode).toBe('select');
  });
});

describe('scatter', () => {
  it('adds fields and features that all fit, the same for the same seed, and keeps units', () => {
    const doc = addPlaced(newLevel(64, 64), 1, unit.place!.name, 20, 20);
    const a = scatterObjects(doc, 7);
    expect(a.objects.filter((o) => o.type === 'field').length).toBeGreaterThan(2);
    expect(a.features.length).toBeGreaterThan(0);
    expect(a.objects.some((o) => o.type === 'unit')).toBe(true);
    expect(placementProblems(a).filter((p) => p.level === 'error')).toEqual([]);
    expect(scatterObjects(doc, 7)).toEqual(a);
    expect(scatterObjects(doc, 8)).not.toEqual(a);
  });
});

describe('nudging, region edges and path points', () => {
  it('arrow nudges move the selection under the fit rules, and a burst is one undo step', async () => {
    const { EditorSession } = await import('../src/leveleditor/session');
    let doc = addPlaced(newLevel(40, 40), 1, unit.place!.name, 10, 10);
    const t = new ObjectTools();
    t.setDoc(doc);
    expect(t.nudge(doc, 1, 0)).toBe(doc); // nothing selected
    t.selection = [{ kind: 'object', i: 0 }];
    const s = new EditorSession(doc);
    s.commitBurst(t.nudge(s.doc, 1, 0), false);
    s.commitBurst(t.nudge(s.doc, 5, 0), true);
    s.commitBurst(t.nudge(s.doc, 0, 1), true);
    expect(s.doc.objects[0]).toMatchObject({ x: 16, y: 11 });
    expect(s.undo()).toBe(true);
    expect(s.doc.objects[0]).toMatchObject({ x: 10, y: 10 });
    expect(s.undo()).toBe(false);
    // A new burst after an ordinary commit is a new step.
    s.commit(addField(s.doc, 1, 1));
    s.commitBurst(t.nudge(s.doc, 1, 0), true);
    s.undo();
    expect(s.doc.objects.length).toBe(2);
    // Off the map: refused.
    doc = addPlaced(newLevel(40, 40), 1, unit.place!.name, 0, 0);
    t.setDoc(doc);
    t.selection = [{ kind: 'object', i: 0 }];
    expect(t.nudge(doc, -1, 0)).toBe(doc);
  });

  it('dragging a region edge or corner resizes it as one step, keeping one tile and the map', () => {
    const doc = addRegion(newLevel(40, 40), 10, 10, 19, 19, 'R');
    const t = new ObjectTools();
    t.setDoc(doc);
    t.selection = [{ kind: 'region', i: 0 }];
    t.down(doc, 19, 15, none); // right edge
    expect(t.drag?.t).toBe('resize');
    t.move(25, 3); // y is untouched on an edge handle
    const next = t.up(doc, 25, 3, none);
    expect(next.regions[0]).toMatchObject({ x: 10, y: 10, w: 16, h: 10 });
    t.selection = [{ kind: 'region', i: 0 }];
    t.down(doc, 10, 10, none); // top-left corner, dragged past the opposite one
    expect(t.up(doc, 30, 30, none).regions[0]).toMatchObject({ x: 19, y: 19, w: 1, h: 1 });
    t.selection = [{ kind: 'region', i: 0 }];
    t.down(doc, 19, 19, none);
    expect(t.up(doc, 99, 99, none).regions[0]).toMatchObject({ x: 10, y: 10, w: 30, h: 30 });
    // An interior press still moves it.
    t.selection = [{ kind: 'region', i: 0 }];
    t.down(doc, 14, 14, none);
    expect(t.drag?.t).toBe('move');
  });

  it('small regions have no edge handles', () => {
    const doc = addRegion(newLevel(40, 40), 5, 5, 6, 8, 'S');
    const t = new ObjectTools();
    t.setDoc(doc);
    t.selection = [{ kind: 'region', i: 0 }];
    t.down(doc, 5, 5, none);
    expect(t.drag?.t).toBe('move');
  });

  it('dragging one path point moves just that point, refused off the map or onto a neighbour', () => {
    const doc = addPath(newLevel(40, 40), [{ x: 2, y: 2 }, { x: 8, y: 2 }, { x: 8, y: 9 }], 'P');
    const t = new ObjectTools();
    t.setDoc(doc);
    t.selection = [{ kind: 'path', i: 0 }];
    t.down(doc, 8, 2, none);
    expect(t.drag?.t).toBe('point');
    const next = t.up(doc, 12, 5, none);
    expect(next.paths[0].points).toEqual([{ x: 2, y: 2 }, { x: 12, y: 5 }, { x: 8, y: 9 }]);
    t.selection = [{ kind: 'path', i: 0 }];
    t.down(doc, 8, 2, none);
    expect(t.up(doc, 99, 5, none)).toBe(doc);
    t.selection = [{ kind: 'path', i: 0 }];
    t.down(doc, 8, 2, none);
    expect(t.up(doc, 8, 9, none)).toBe(doc);
    expect(movePathPoint(doc, 0, 0, 0, 0).paths[0].points[0]).toEqual({ x: 0, y: 0 });
  });
});
