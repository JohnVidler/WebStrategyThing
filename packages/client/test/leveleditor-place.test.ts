import { describe, expect, it } from 'vitest';
import type { LevelDoc } from '@wst/engine';
import { newLevel, withRows } from '../src/leveleditor/doc';
import { MapTool, SELECT_MODE, type ToolHost } from '../src/leveleditor/mapTool';
import type { Item } from '../src/leveleditor/objects';
import { addPlaced, addFaction, editFaction } from '../src/leveleditor/objects';
import { objectSections, samePlace, type PlaceWhat } from '../src/leveleditor/palette';
import { placementProblems } from '../src/leveleditor/problems';
import { scatterLevel } from '../src/leveleditor/scatter';

/** 32x32 open ground with a rock block at (10..13, 10..13). */
const world = (): LevelDoc => {
  const doc = newLevel(32, 32);
  return withRows(
    doc,
    doc.terrain.rows.map((r, y) => r.split('').map((c, x) => (x >= 10 && x <= 13 && y >= 10 && y <= 13 ? '5' : c)).join('')),
  );
};

/** A tool over a document it keeps current, recording what it commits and says. */
function rig(start = world()) {
  const log = { commits: 0, notices: [] as string[] };
  const state = { doc: start, owner: 1 };
  let tool!: MapTool;
  const host: ToolHost = {
    doc: () => state.doc,
    commit: (next, selection) => {
      state.doc = next;
      log.commits++;
      tool.setSelection(selection);
    },
    notice: (text) => void log.notices.push(text),
    owner: () => state.owner,
    layers: () => ({ objects: true, markup: true }),
    amount: () => 2500,
  };
  tool = new MapTool(host);
  const place = (what: PlaceWhat) => tool.setMode({ kind: 'place', what });
  const press = (x: number, y: number, mods = { alt: false, shift: false }) => (tool.move(x, y), tool.down(x, y, mods));
  const drag = (x0: number, y0: number, x1: number, y1: number, mods = { alt: false, shift: false }) => {
    tool.move(x0, y0);
    tool.down(x0, y0, mods);
    tool.move(x1, y1);
    tool.up(x1, y1);
  };
  return { tool, state, log, place, press, drag };
}

const obj = (i: number): Item => ({ kind: 'object', i });
const classItem = (name: string): PlaceWhat => ({ kind: 'class', name });

describe('the placing palette', () => {
  it('lists starter units and buildings, fields, scenery and markup, and the level classes of the owner', () => {
    let doc = world();
    doc = { ...doc, classes: [{ name: 'Training Drone', parts: ['chassis.light', 'cpu.basic', 'motor.small'], program: '', owners: [2], playerMay: false, required: false, lock: 'none' } as never] };
    const forPlayer = objectSections(doc, 1);
    expect(forPlayer.map((s) => s.label)).toEqual(['Resources', 'Features', 'Units', 'Buildings', 'Markup']);
    const names = (id: string, secs = forPlayer) => secs.find((s) => s.id === id)!.items.map((i) => i.label);
    expect(names('units')).toContain('Harvester');
    expect(names('units')).not.toContain('HQ');
    expect(names('buildings')).toEqual(expect.arrayContaining(['HQ', 'Solar Array', 'Laser Turret']));
    expect(names('features')).toEqual(['Steam vent', 'Shack', 'Storage tank', 'Hall', 'Ruin']);
    expect(names('markup')).toEqual(['Region', 'Marker', 'Path']);
    expect(names('units')).not.toContain('Training Drone');
    // The class belongs to faction slot 2 only.
    doc = addFaction(doc, 'bot');
    expect(names('units', objectSections(doc, 2))).toContain('Training Drone');
    expect(samePlace(classItem('A'), classItem('A'))).toBe(true);
    expect(samePlace(classItem('A'), classItem('B'))).toBe(false);
    expect(samePlace({ kind: 'field' }, { kind: 'field' })).toBe(true);
  });

  it('wears the colour of the owner', () => {
    let doc = world();
    doc = editFaction(doc, 1, { colour: 0x123456 }).doc;
    expect(objectSections(doc, 1)[2].items[0].swatch).toBe('#123456');
  });
});

describe('placing with the mouse', () => {
  it('a click places one unit, in one commit, and selects it', () => {
    const r = rig();
    r.place(classItem('Harvester'));
    r.tool.move(5, 5);
    expect(r.tool.ghostCount).toBe(1);
    expect(r.tool.ghost[4]).toBe(1);
    r.tool.down(5, 5, { alt: false, shift: false });
    r.tool.up(5, 5);
    expect(r.log.commits).toBe(1);
    expect(r.state.doc.objects).toEqual([expect.objectContaining({ type: 'unit', owner: 1, class: 'Harvester', x: 5, y: 5 })]);
    expect(r.tool.selection).toEqual([obj(0)]);
  });

  it('shows a red ghost on rock and places nothing there', () => {
    const r = rig();
    r.place(classItem('Harvester'));
    r.tool.move(11, 11);
    expect(r.tool.ghost[4]).toBe(0);
    r.drag(11, 11, 11, 11);
    expect(r.state.doc.objects).toHaveLength(0);
    expect(r.log.notices[0]).toMatch(/does not fit/);
  });

  it('centres a building on the pointer and checks its whole footprint', () => {
    const r = rig();
    r.place(classItem('Solar Array')); // 2x2
    r.tool.move(9, 11); // its box would cover the rock block
    expect(r.tool.ghostCount).toBe(1);
    expect(r.tool.ghost[2]).toBe(2);
    expect(r.tool.ghost[0]).toBe(9);
    expect(r.tool.ghost[4]).toBe(0);
    r.tool.move(20, 20);
    expect(r.tool.ghost[4]).toBe(1);
    r.tool.down(20, 20, { alt: false, shift: false });
    r.tool.up(20, 20);
    expect(r.state.doc.objects[0]).toMatchObject({ class: 'Solar Array', x: 20, y: 20 });
  });

  it('a drag places a row in one undo step, leaving out what does not fit', () => {
    const r = rig();
    r.place({ kind: 'field' });
    r.drag(5, 5, 9, 5);
    expect(r.state.doc.objects).toHaveLength(5);
    expect(r.state.doc.objects[0]).toMatchObject({ type: 'field', amount: 2500 });
    expect(r.log.commits).toBe(1);
    expect(r.tool.selection).toHaveLength(5);
    // A row across the rock: the tiles on rock are left out and the rest placed.
    r.drag(8, 11, 15, 11);
    expect(r.state.doc.objects).toHaveLength(5 + 4);
    expect(r.log.commits).toBe(2);
    expect(r.log.notices.join()).toMatch(/4 did not fit/);
  });

  it('a row of buildings steps by the building size', () => {
    const r = rig();
    r.place(classItem('Solar Array'));
    r.drag(3, 3, 12, 3);
    expect(r.state.doc.objects.map((o) => (o as { x: number }).x)).toEqual([3, 5, 7, 9, 11]);
  });

  it('places scenery and vents, and refuses a vent on rock', () => {
    const r = rig();
    r.place({ kind: 'feature', name: 'hall' });
    r.drag(2, 2, 2, 2);
    expect(r.state.doc.features).toEqual([{ kind: 'hall', x: 2, y: 2 }]);
    r.place({ kind: 'feature', name: 'vent' });
    r.drag(11, 11, 11, 11);
    expect(r.state.doc.features).toHaveLength(1);
  });

  it('drags a region out, clicks a marker, and draws a path point by point', () => {
    const r = rig();
    r.place({ kind: 'region' });
    r.tool.move(2, 2);
    r.tool.down(2, 2, { alt: false, shift: false });
    r.tool.move(6, 4);
    expect(r.tool.dragRectOn).toBe(true);
    expect(r.tool.dragRect).toEqual({ x: 2, y: 2, w: 5, h: 3 });
    r.tool.up(6, 4);
    expect(r.state.doc.regions[0]).toMatchObject({ name: 'Region1', x: 2, y: 2, w: 5, h: 3 });
    r.place({ kind: 'marker' });
    r.press(20, 20);
    r.tool.up(20, 20);
    expect(r.state.doc.markers[0]).toMatchObject({ name: 'Marker1', x: 20, y: 20 });
    r.place({ kind: 'path' });
    for (const [x, y] of [[1, 1], [1, 1], [5, 1], [5, 5]]) {
      r.press(x, y);
      r.tool.up(x, y);
    }
    expect(r.tool.pathPoints).toHaveLength(3); // the repeated click is not a new point
    expect(r.log.commits).toBe(2);
    r.tool.finishPath();
    expect(r.state.doc.paths[0].points).toEqual([{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 5 }]);
    expect(r.tool.pathPoints).toHaveLength(0);
    expect(r.log.commits).toBe(3);
  });

  it('Escape and right click: cancel what is under way, then drop the tool', () => {
    const r = rig();
    r.place({ kind: 'path' });
    r.press(3, 3);
    r.tool.up(3, 3);
    expect(r.tool.busy).toBe(true);
    expect(r.tool.escape()).toBe(true);
    expect(r.tool.pathPoints).toHaveLength(0);
    expect(r.tool.mode.kind).toBe('place');
    r.tool.escape();
    expect(r.tool.mode).toBe(SELECT_MODE);
    r.place({ kind: 'path' });
    r.press(3, 3);
    r.tool.up(3, 3);
    r.tool.rightClick(); // finishes the path
    expect(r.state.doc.paths).toHaveLength(1);
    r.tool.rightClick(); // drops the tool
    expect(r.tool.mode).toBe(SELECT_MODE);
  });

  it('a pick hands the clicked tile over and goes back to select', () => {
    const r = rig();
    let got: [number, number] | undefined;
    r.tool.setMode({ kind: 'pick', label: 'x', apply: (x, y) => (got = [x, y]) });
    r.tool.down(7, 8, { alt: false, shift: false });
    expect(got).toEqual([7, 8]);
    expect(r.tool.mode).toBe(SELECT_MODE);
  });
});

describe('selecting, moving, copying and deleting', () => {
  const stocked = (): ReturnType<typeof rig> => {
    const r = rig();
    r.state.doc = addPlaced(addPlaced(r.state.doc, 1, 'Scout', 3, 3), 1, 'Laser Turret', 6, 6);
    return r;
  };

  it('a click selects, shift adds, a click on empty ground clears', () => {
    const r = stocked();
    r.press(3, 3);
    r.tool.up(3, 3);
    expect(r.tool.selection).toEqual([obj(0)]);
    r.press(6, 6, { alt: false, shift: true });
    r.tool.up(6, 6);
    expect(r.tool.selection).toEqual([obj(0), obj(1)]);
    r.press(20, 20);
    r.tool.up(20, 20);
    expect(r.tool.selection).toEqual([]);
  });

  it('a box selects what it touches', () => {
    const r = stocked();
    r.drag(1, 1, 7, 7);
    expect(r.tool.selection).toEqual([obj(0), obj(1)]);
  });

  it('dragging a selection moves it in one step; a bad drop is refused', () => {
    const r = stocked();
    r.drag(3, 3, 8, 4);
    expect(r.state.doc.objects[0]).toMatchObject({ x: 8, y: 4 });
    expect(r.log.commits).toBe(1);
    // Onto the rock: the ghost is red and nothing moves.
    r.tool.move(8, 4);
    r.tool.down(8, 4, { alt: false, shift: false });
    r.tool.move(11, 11);
    expect(r.tool.ghost[4]).toBe(0);
    r.tool.up(11, 11);
    expect(r.state.doc.objects[0]).toMatchObject({ x: 8, y: 4 });
    expect(r.log.commits).toBe(1);
    expect(r.log.notices.at(-1)).toMatch(/does not fit/);
  });

  it('Alt+drag duplicates and leaves the original', () => {
    const r = stocked();
    r.drag(3, 3, 3, 9, { alt: true, shift: false });
    expect(r.state.doc.objects).toHaveLength(3);
    expect(r.state.doc.objects[0]).toMatchObject({ x: 3, y: 3 });
    expect(r.state.doc.objects[2]).toMatchObject({ x: 3, y: 9 });
    expect(r.tool.selection).toEqual([obj(2)]);
  });

  it('Delete removes the selection; copy and paste put it at the pointer', () => {
    const r = stocked();
    r.drag(1, 1, 7, 7);
    expect(r.tool.copySelection()).toBe(true);
    r.tool.move(20, 20);
    expect(r.tool.paste()).toBe(true);
    expect(r.state.doc.objects).toHaveLength(4);
    expect(r.state.doc.objects[2]).toMatchObject({ x: 20, y: 20 });
    r.drag(1, 1, 7, 7);
    expect(r.tool.deleteSelection()).toBe(true);
    expect(r.state.doc.objects).toHaveLength(2);
    expect(r.tool.selection).toEqual([]);
  });

  it('a click on one of several selected things narrows to it', () => {
    const r = stocked();
    r.drag(1, 1, 7, 7);
    r.press(6, 6);
    r.tool.up(6, 6);
    expect(r.tool.selection).toEqual([obj(1)]);
    expect(r.log.commits).toBe(0);
  });
});

describe('scatter on generate', () => {
  it('places fields near the starts and scenery, all on ground that fits, the same way every time', () => {
    let doc = newLevel(64, 64);
    doc = editFaction(doc, 1, { start: { type: 'drop', x: 8, y: 8 } }).doc;
    doc = addFaction(doc, 'bot');
    doc = editFaction(doc, 2, { start: { type: 'base', x: 54, y: 54 } }).doc;
    const a = scatterLevel(doc, 7);
    const b = scatterLevel(doc, 7);
    expect(b).toEqual(a);
    expect(scatterLevel(doc, 8)).not.toEqual(a);
    expect(a.objects.filter((o) => o.type === 'field').length).toBeGreaterThan(6);
    expect(a.features.length).toBeGreaterThan(0);
    expect(placementProblems(a).filter((p) => p.level === 'error')).toEqual([]);
  });

  it('keeps placed units and replaces old fields and features', () => {
    let doc = addPlaced(newLevel(64, 64), 1, 'Scout', 30, 30);
    doc = scatterLevel(doc, 1);
    const again = scatterLevel(doc, 2);
    expect(again.objects.filter((o) => o.type === 'unit')).toHaveLength(1);
    expect(again.objects.filter((o) => o.type === 'field')).not.toEqual(doc.objects.filter((o) => o.type === 'field'));
  });
});
