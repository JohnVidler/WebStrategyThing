import { describe, expect, it } from 'vitest';
import { parseLevel, serialiseLevel, type LevelDoc } from '@wst/engine';
import { gridOf, newLevel, sameTerrain } from '../src/leveleditor/doc';
import { clearDraft, loadDraft, saveDraft, type DraftStorage } from '../src/leveleditor/draft';
import { History } from '../src/leveleditor/history';
import { levelProblems, unreachableGround } from '../src/leveleditor/problems';
import { linesOf, paragraphsOf, EditorSession, withBriefing } from '../src/leveleditor/session';
import { FileStore, fileNameOf } from '../src/leveleditor/store';
import { TerrainStroke, type TerrainBrush } from '../src/leveleditor/strokes';
import { ANCHORS, featherCore, fillFrom, generateLevel, mirrorPoints, paintDisc, paintLine, paintRect, resizeLevel } from '../src/leveleditor/terrainTools';
import { PALETTE } from '../src/leveleditor/palette';

const at = (doc: LevelDoc, x: number, y: number): number => gridOf(doc)[y * doc.terrain.width + x];
const stroke = (doc: LevelDoc, brush: TerrainBrush, pts: [number, number][]): LevelDoc => {
  const s = new TerrainStroke(doc, brush);
  const out: number[] = [];
  s.down(pts[0][0], pts[0][1], out);
  for (const [x, y] of pts.slice(1)) s.move(x, y, out);
  const last = pts[pts.length - 1];
  s.up(last[0], last[1], out);
  return s.finish();
};
const brush = (tool: TerrainBrush['tool'], elevation: number, size = 1, mirror: TerrainBrush['mirror'] = 'off'): TerrainBrush => ({ tool, elevation, size, mirror });

describe('terrain tools', () => {
  it('brush paints a disc and reports the patch cells', () => {
    const doc = newLevel(24, 24);
    const grid = gridOf(doc);
    const out: number[] = [];
    paintDisc(grid, 24, 24, 10, 10, 1, 5, 'off', out);
    expect(out.length / 2).toBe(9); // r=1: dx*dx+dy*dy <= r*r+r = 2 takes the whole 3x3
    expect(out.slice(0, 2)).toEqual([9 * 24 + 9, 5]);
  });

  it('brush size 1 is a single cell, size 3 a rounded 3x3', () => {
    const one = stroke(newLevel(24, 24), brush('brush', 3, 1), [[5, 5]]);
    expect(gridOf(one).filter((e) => e === 3).length).toBe(1);
    const three = stroke(newLevel(24, 24), brush('brush', 3, 3), [[5, 5]]);
    expect(gridOf(three).filter((e) => e === 3).length).toBeGreaterThan(9);
  });

  it('a fast drag leaves no gap', () => {
    const doc = stroke(newLevel(48, 24), brush('brush', 2), [[2, 5], [40, 5]]);
    for (let x = 2; x <= 40; x++) expect(at(doc, x, 5)).toBe(2);
  });

  it('eraser puts ground back', () => {
    const rock = stroke(newLevel(24, 24), brush('rect', 4), [[2, 2], [8, 8]]);
    expect(at(rock, 5, 5)).toBe(4);
    const erased = stroke(rock, brush('eraser', 7, 3), [[5, 5]]);
    expect(at(erased, 5, 5)).toBe(0);
    expect(at(erased, 2, 2)).toBe(4);
  });

  it('rectangle fills corners in any order and clips to the map', () => {
    const doc = stroke(newLevel(24, 24), brush('rect', -4), [[10, 10], [3, 20]]);
    expect(at(doc, 3, 10)).toBe(-4);
    expect(at(doc, 10, 20)).toBe(-4);
    expect(at(doc, 11, 10)).toBe(0);
    const grid = gridOf(newLevel(24, 24));
    const out: number[] = [];
    paintRect(grid, 24, 24, -5, -5, 2, 2, 1, 'off', out);
    expect(out.length / 2).toBe(9);
  });

  it('mirror modes copy to the reflections', () => {
    const base = newLevel(30, 24);
    const two = stroke(base, brush('brush', 5, 1, '2way'), [[4, 3]]);
    expect(at(two, 4, 3)).toBe(5);
    expect(at(two, 25, 3)).toBe(5);
    expect(gridOf(two).filter((e) => e === 5).length).toBe(2);
    const four = stroke(base, brush('brush', 5, 1, '4way'), [[4, 3]]);
    expect(gridOf(four).filter((e) => e === 5).length).toBe(4);
    expect(at(four, 4, 20)).toBe(5);
    expect(at(four, 25, 20)).toBe(5);
    const pts: number[] = [];
    expect(mirrorPoints(14, 3, 29, 24, '2way', pts)).toBe(1); // on the axis of an odd width: one point
  });

  it('flood fill stays inside its region and never leaves the map', () => {
    let doc = stroke(newLevel(24, 24), brush('rect', 3), [[10, 0], [10, 23]]); // a wall splits the map
    doc = stroke(doc, brush('fill', 6), [[2, 2]]);
    expect(at(doc, 0, 0)).toBe(6);
    expect(at(doc, 9, 23)).toBe(6);
    expect(at(doc, 10, 5)).toBe(3);
    expect(at(doc, 11, 5)).toBe(0);
    expect(at(doc, 23, 23)).toBe(0);
    const same = stroke(doc, brush('fill', 6), [[2, 2]]);
    expect(same).toBe(doc); // nothing changed: the same document, so no undo step
  });

  it('flood fill with mirroring fills the other side too', () => {
    let doc = stroke(newLevel(24, 24), brush('rect', 3), [[10, 0], [10, 23]]);
    doc = stroke(doc, brush('rect', 3), [[13, 0], [13, 23]]);
    doc = stroke(doc, brush('fill', 7, 1, '2way'), [[2, 2]]);
    expect(at(doc, 21, 2)).toBe(7);
    expect(at(doc, 11, 2)).toBe(0);
  });

  it('paintLine reports each changed cell once', () => {
    const grid = gridOf(newLevel(24, 24));
    const out: number[] = [];
    paintLine(grid, 24, 24, 0, 0, 10, 0, 0, 2, 'off', out);
    expect(out.length / 2).toBe(11);
    expect(new Set(out.filter((_, i) => i % 2 === 0)).size).toBe(11);
  });
});

describe('resize', () => {
  const marked = (() => {
    let d = newLevel(30, 30);
    d = stroke(d, brush('brush', 9), [[0, 0]]);
    d = stroke(d, brush('brush', 8), [[29, 29]]);
    return d;
  })();

  it('every anchor holds the old map where it says', () => {
    for (const anchor of ANCHORS) {
      const big = resizeLevel(marked, 40, 36, anchor);
      expect(big.terrain.width).toBe(40);
      expect(big.terrain.rows.every((r) => r.length === 40)).toBe(true);
      const g = gridOf(big);
      expect(g.filter((e) => e === 9).length).toBe(1);
      expect(g.filter((e) => e === 8).length).toBe(1);
      const dx = anchor.includes('w') ? 0 : anchor.includes('e') ? 10 : 5;
      const dy = anchor.includes('n') ? 0 : anchor.includes('s') ? 6 : 3;
      expect(at(big, dx, dy)).toBe(9);
      expect(at(big, 29 + dx, 29 + dy)).toBe(8);
    }
  });

  it('shrinking cuts what falls off and moves the start inside', () => {
    const small = resizeLevel(marked, 24, 24, 'se');
    expect(small.terrain.width).toBe(24);
    expect(at(small, 23, 23)).toBe(8);
    const start = small.factions[0].start;
    expect(start.type === 'drop' && start.x >= 0 && start.x < 24).toBe(true);
  });

  it('clamps to the allowed size and returns the same document if nothing changes', () => {
    expect(resizeLevel(marked, 30, 30, 'c')).toBe(marked);
    expect(resizeLevel(marked, 1000, 5, 'nw').terrain.width).toBe(192);
    expect(resizeLevel(marked, 1000, 5, 'nw').terrain.height).toBe(24);
  });

  it('the result still parses', () => {
    expect(parseLevel(JSON.parse(serialiseLevel(resizeLevel(marked, 50, 24, 'c')))).doc).toBeDefined();
  });
});

describe('generate', () => {
  it('generate, serialise and parse gives the same document, and the seed decides the ground', () => {
    const doc = generateLevel(newLevel(48, 48), 'scattered', 7, 'lakes');
    const parsed = parseLevel(JSON.parse(serialiseLevel(doc))).doc!;
    expect(parsed).toEqual(doc);
    expect(sameTerrain(doc, generateLevel(newLevel(48, 48), 'scattered', 7, 'lakes'))).toBe(true);
    expect(sameTerrain(doc, generateLevel(newLevel(48, 48), 'scattered', 8, 'lakes'))).toBe(false);
    expect(gridOf(doc).some((e) => e > 0)).toBe(true);
  });
});

describe('undo and redo', () => {
  it('returns the exact previous document over a mixed sequence', () => {
    const s = new EditorSession(newLevel(32, 32));
    const docs: LevelDoc[] = [s.doc];
    const steps: ((d: LevelDoc) => LevelDoc)[] = [
      (d) => stroke(d, brush('rect', 4), [[3, 3], [9, 9]]),
      (d) => stroke(d, brush('brush', -1, 3), [[15, 15], [25, 20]]),
      (d) => resizeLevel(d, 40, 28, 'se'),
      (d) => generateLevel(d, 'ridges', 3),
      (d) => withBriefing(d, 'Renamed', { title: 'T', story: ['One'], objectives: ['Win'], tips: [] }),
      (d) => stroke(d, brush('fill', 2), [[1, 1]]),
    ];
    for (const step of steps) {
      expect(s.commit(step(s.doc))).toBe(true);
      docs.push(s.doc);
    }
    for (let i = docs.length - 2; i >= 0; i--) {
      expect(s.undo()).toBe(true);
      expect(s.doc).toBe(docs[i]);
    }
    expect(s.undo()).toBe(false);
    for (let i = 1; i < docs.length; i++) {
      expect(s.redo()).toBe(true);
      expect(s.doc).toBe(docs[i]);
    }
    expect(s.redo()).toBe(false);
  });

  it('a new change forgets the redo list, a no-op change is not a step, and dirty follows saves', () => {
    const s = new EditorSession(newLevel(24, 24));
    expect(s.dirty).toBe(false);
    s.commit(stroke(s.doc, brush('brush', 3), [[2, 2]]));
    expect(s.dirty).toBe(true);
    s.undo();
    expect(s.dirty).toBe(false);
    expect(s.commit(s.doc)).toBe(false);
    s.commit(stroke(s.doc, brush('brush', 3), [[2, 2]]));
    s.markSaved();
    expect(s.dirty).toBe(false);
    s.undo();
    expect(s.dirty).toBe(true);
    s.redo();
    s.undo();
    s.commit(stroke(s.doc, brush('brush', 4), [[3, 3]]));
    expect(s.redo()).toBe(false);
  });

  it('history keeps at most its limit', () => {
    const h = new History<number>(3);
    for (let i = 0; i < 10; i++) h.push(i);
    let n = 0;
    let cur = 10;
    for (let b = h.undo(cur); b !== undefined; b = h.undo(cur)) (cur = b), n++;
    expect(n).toBe(3);
  });
});

describe('draft', () => {
  const memory = (): DraftStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  };

  it('round trips a document and clears', () => {
    const store = memory();
    const doc = generateLevel(newLevel(32, 32, 'Draft me'), 'open', 1);
    expect(loadDraft(store)).toBeUndefined();
    expect(saveDraft(doc, store)).toBe(true);
    expect(loadDraft(store)).toEqual(doc);
    clearDraft(store);
    expect(loadDraft(store)).toBeUndefined();
  });

  it('ignores a damaged draft and a missing store', () => {
    const store = memory();
    store.setItem('wst-level-editor-draft', '{not json');
    expect(loadDraft(store)).toBeUndefined();
    expect(saveDraft(newLevel(24, 24), undefined)).toBe(false);
    expect(loadDraft(undefined)).toBeUndefined();
  });
});

describe('problems', () => {
  it('flags an enclosed pocket of open ground', () => {
    let doc = newLevel(48, 48);
    doc = stroke(doc, brush('rect', 5), [[30, 30], [40, 40]]);
    doc = stroke(doc, brush('rect', 0), [[33, 33], [37, 37]]);
    const found = unreachableGround(doc);
    expect(found.length).toBe(1);
    expect(found[0].text).toContain('25 tiles');
    expect(found[0].level).toBe('warning');
    expect(unreachableGround(newLevel(48, 48))).toEqual([]);
  });

  it('flags a start on rock, and merges the build and parse messages', () => {
    const doc = stroke(newLevel(48, 48), brush('rect', 6), [[0, 0], [20, 20]]);
    expect(unreachableGround(doc)[0].level).toBe('error');
    const all = levelProblems(newLevel(48, 48), ['a thing was not placed'], ['a part was dropped']);
    expect(all.map((p) => p.text)).toEqual(['a thing was not placed', 'When the file was read: a part was dropped']);
  });
});

describe('files and briefing', () => {
  it('file store opens text through the parser and downloads through the serialiser', async () => {
    const downloads: { name: string; text: string }[] = [];
    const store = new FileStore({ download: (name, text) => void downloads.push({ name, text }) });
    const doc = newLevel(24, 24, 'Hello, World!');
    expect(fileNameOf(doc)).toBe('hello-world.json');
    const ref = await store.create(doc);
    expect(downloads[0].text).toBe(serialiseLevel(doc));
    const opened = await store.openText('x.json', downloads[0].text);
    expect(opened.doc).toEqual(doc);
    expect((await store.open(ref.id)).doc).toEqual(doc);
    await expect(store.openText('bad.json', '{nope')).rejects.toThrow(/not JSON/);
    await expect(store.openText('bad.json', '{"format":"other"}')).rejects.toThrow();
  });

  it('briefing text helpers', () => {
    expect(linesOf(' a \n\n b\r\n')).toEqual(['a', 'b']);
    expect(paragraphsOf('One\ntwo\n\nThree\n\n\n')).toEqual(['One two', 'Three']);
    const doc = withBriefing(newLevel(24, 24), 'Name', { title: 'Hi', story: ['s'], objectives: ['o'], tips: ['t'] });
    expect(doc.meta.name).toBe('Name');
    expect(doc.meta.briefing.objectives).toEqual(['o']);
  });

  it('the palette lists every terrain, then resources, features, units, buildings and markup', () => {
    const terrain = PALETTE[0].items;
    expect(terrain.map((i) => i.elevation)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, -1, -4, -7, -9]);
    expect(PALETTE.slice(1).map((s) => s.label)).toEqual(['Resources', 'Features', 'Units', 'Buildings', 'Markup']);
    expect(PALETTE.slice(1).every((s) => s.items.length > 0)).toBe(true);
    // fillFrom is exported for the fill tool
    expect(typeof fillFrom).toBe('function');
  });
});

describe('brush feathering', () => {
  const fb = (elevation: number, size: number, feather: number, mirror: TerrainBrush['mirror'] = 'off'): TerrainBrush => ({ tool: 'brush', elevation, size, mirror, feather });

  it('falls from the chosen height in the middle to 1 at the rim', () => {
    const doc = stroke(newLevel(32, 32), fb(8, 9, 4), [[16, 16]]);
    expect(at(doc, 16, 16)).toBe(8);
    expect(at(doc, 24, 16)).toBe(1); // r = 8, on the axis at the rim
    expect(at(doc, 16, 8)).toBe(1);
    let last = 9;
    for (let x = 16; x <= 24; x++) {
      expect(at(doc, x, 16)).toBeLessThanOrEqual(last); // never rises outwards
      last = at(doc, x, 16);
    }
    expect(at(doc, 25, 16)).toBe(0);
  });

  it('feather 0 or a missing feather keeps the hard edge', () => {
    const hard = stroke(newLevel(24, 24), brush('brush', 6, 5), [[10, 10]]);
    expect(gridOf(stroke(newLevel(24, 24), fb(6, 5, 0), [[10, 10]]))).toEqual(gridOf(hard));
    expect(at(hard, 14, 10)).toBe(6);
  });

  it('feathers liquid depth, deepest in the middle, to -1 at the rim', () => {
    const doc = stroke(newLevel(32, 32), fb(-4, 7, 4), [[16, 16]]);
    expect(at(doc, 16, 16)).toBe(-4);
    expect(at(doc, 22, 16)).toBe(-1);
  });

  it('never lowers rock that is already higher, and overlapping dabs build up', () => {
    let doc = stroke(newLevel(32, 32), brush('rect', 9), [[10, 10], [12, 12]]);
    doc = stroke(doc, fb(5, 7, 3), [[11, 11]]);
    expect(at(doc, 11, 11)).toBe(9);
    expect(at(doc, 10, 10)).toBe(9);
    const a = stroke(newLevel(32, 32), fb(6, 5, 3), [[10, 10]]);
    const b = stroke(a, fb(6, 5, 3), [[13, 10]]);
    for (let i = 0; i < gridOf(a).length; i++) expect(gridOf(b)[i]).toBeGreaterThanOrEqual(gridOf(a)[i]);
  });

  it('a drag never lowers the cells an earlier dab built', () => {
    const doc = stroke(newLevel(40, 16), fb(7, 5, 3), [[5, 8], [30, 8]]);
    expect(at(doc, 5, 8)).toBe(7);
    expect(at(doc, 30, 8)).toBe(7);
    expect(at(doc, 18, 8)).toBe(7);
  });

  it('the eraser and ground are not feathered', () => {
    const rock = stroke(newLevel(24, 24), brush('rect', 4), [[2, 2], [12, 12]]);
    const erased = stroke(rock, { tool: 'eraser', elevation: 0, size: 5, mirror: 'off', feather: 3 }, [[7, 7]]);
    expect(at(erased, 7, 7)).toBe(0);
    expect(at(erased, 9, 7)).toBe(0);
  });

  it('mirrors and undoes like any stroke', () => {
    const base = newLevel(24, 24);
    const doc = stroke(base, fb(6, 5, 3, '2way'), [[4, 3]]);
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) expect(at(doc, 23 - x, y)).toBe(at(doc, x, y));
    expect(at(doc, 4, 3)).toBe(6);
    const s = new EditorSession(base);
    s.commit(doc);
    s.undo();
    expect(sameTerrain(s.doc, base)).toBe(true);
  });

  it('the middle radius shrinks as feather grows', () => {
    expect(featherCore(8, 0)).toBe(Infinity);
    expect(featherCore(8, 3)).toBeGreaterThan(featherCore(8, 5));
    expect(featherCore(2, 20)).toBe(0);
  });
});
