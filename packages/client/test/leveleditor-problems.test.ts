import { describe, expect, it } from 'vitest';
import type { LevelDoc } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import { addMarker, addPlaced, addRegion, itemBox } from '../src/leveleditor/objects';
import { levelProblems, problemHint, resolveProblem, unreachableGround, type Problem } from '../src/leveleditor/problems';
import { conditionProblems, limitProblems, ruleProblems } from '../src/leveleditor/rules';
import { stringProblems } from '../src/leveleditor/strings';
import { missionProblems, triggerEditText } from '../src/leveleditor/triggers';

const withMission = (doc: LevelDoc, script: string, names: string[], objectives: { key: string; text: string; state: 'HIDDEN' | 'SHOWN' | 'DONE' | 'FAILED' }[] = []): LevelDoc =>
  ({ ...doc, triggers: { script, triggers: names.map((name) => ({ name, enabled: true, once: false })), objectives } }) as LevelDoc;

describe('problem locators', () => {
  it('an unreachable pocket points at Terrain and its tile', () => {
    const rows = Array.from({ length: 32 }, (_, y) => (y === 20 ? '1'.repeat(32) : '0'.repeat(32)));
    const base = newLevel(32, 32);
    const doc: LevelDoc = { ...base, terrain: { ...base.terrain, rows } };
    const pockets = unreachableGround(doc);
    expect(pockets.length).toBeGreaterThan(0);
    expect(pockets[0].go).toMatchObject({ tab: 'terrain', x: pockets[0].x, y: pockets[0].y });
  });

  it('a player with no start points at the Objects tab and that faction', () => {
    const base = newLevel(32, 32);
    const doc: LevelDoc = { ...base, factions: base.factions.map((f) => ({ ...f, start: { type: 'none' } })) } as LevelDoc;
    expect(unreachableGround(doc)[0].go).toEqual({ tab: 'objects', faction: 1 });
  });

  it('a bad start points at the faction and the tile', () => {
    const base = newLevel(32, 32);
    const rows = base.terrain.rows.map(() => '1'.repeat(32));
    const doc: LevelDoc = { ...base, terrain: { ...base.terrain, rows } };
    const p = unreachableGround(doc)[0];
    expect(p.go).toMatchObject({ tab: 'objects', faction: 1, x: p.x, y: p.y });
  });

  it('placement problems point at the thing, in the tab that shows it', () => {
    const base = newLevel(32, 32);
    const rows = base.terrain.rows.map((r, y) => (y === 11 ? `${r.slice(0, 11)}1${r.slice(12)}` : r));
    let doc = addPlaced({ ...base, terrain: { ...base.terrain, rows } }, 1, 'Laser Turret', 5, 5);
    doc = { ...doc, objects: doc.objects.map((o) => ({ ...o, x: 11, y: 11 })), markers: [{ name: 'A', x: 1, y: 1 }, { name: 'a', x: 2, y: 2 }, { name: 'Off', x: 99, y: 1 }], paths: [{ name: 'B d', points: [{ x: 1, y: 2 }] }], regions: [{ name: 'Wide', x: 30, y: 30, w: 8, h: 8 }] };
    const list = levelProblems(doc, []);
    const find = (re: RegExp): Problem => list.find((p) => re.test(p.text))!;
    expect(find(/Laser Turret at 11,11 does not fit/).go).toMatchObject({ tab: 'objects', item: { kind: 'object', i: 0 } });
    expect(find(/marker "Off" is off the map/).go).toMatchObject({ tab: 'markup', item: { kind: 'marker', i: 2 } });
    expect(find(/region "Wide" reaches outside/).go).toMatchObject({ tab: 'markup', item: { kind: 'region', i: 0 } });
    expect(find(/name "a" is used by both/).go).toMatchObject({ tab: 'markup', item: { kind: 'marker', i: 1 } });
    expect(find(/path name "B d" is not valid/).go).toMatchObject({ tab: 'markup', item: { kind: 'path', i: 0 } });
  });

  it('a unit given a duplicate name points at the unit', () => {
    let doc = addPlaced(newLevel(32, 32), 1, 'Laser Turret', 5, 5);
    doc = { ...doc, markers: [{ name: 'gate', x: 1, y: 1 }], objects: doc.objects.map((o) => (o.type === 'unit' ? { ...o, name: 'Gate' } : o)) };
    const p = levelProblems(doc, []).find((q) => /used by both/.test(q.text))!;
    expect(p.go).toMatchObject({ tab: 'markup', item: { kind: 'marker', i: 0 } });
  });

  it('a faction with nothing points at the Objects tab and the faction; no player has no item', () => {
    const base = newLevel(32, 32);
    const doc: LevelDoc = { ...base, factions: [...base.factions, { slot: 2, name: 'Empty', colour: 0xff0000, kind: 'scripted', team: 1, matter: 0, start: { type: 'none' } }] } as LevelDoc;
    expect(levelProblems(doc, []).find((p) => /Empty has no units/.test(p.text))!.go).toEqual({ tab: 'objects', item: undefined, faction: 2 });
    const none = levelProblems({ ...base, factions: [] }, []).find((p) => /no player faction/.test(p.text))!;
    expect(none.go?.tab).toBe('objects');
    expect(none.go?.item).toBeUndefined();
  });

  it('build and file warnings have no place, so they are not links', () => {
    const list = levelProblems(newLevel(32, 32), ['Something was dropped.'], ['A bad field.']);
    expect(list).toHaveLength(2);
    for (const p of list) {
      expect(p.go).toBeUndefined();
      expect(problemHint(p)).toBeUndefined();
      expect(resolveProblem(newLevel(32, 32), p)).toBeUndefined();
    }
  });

  it('rule problems point at the Level rules section', () => {
    let doc: LevelDoc = { ...newLevel(32, 32), victory: { type: 'reach-region', region: 'Gone' } };
    expect(conditionProblems(doc)[0].go).toEqual({ tab: 'rules', rules: 'victory' });
    doc = { ...newLevel(32, 32), defeat: { type: 'reach-region', region: 'Gone' } };
    expect(ruleProblems(doc)[0].go).toEqual({ tab: 'rules', rules: 'defeat' });
    expect(limitProblems(newLevel(32, 32))).toEqual([]);
  });

  it('string problems point at the Strings tab and the line', () => {
    const doc: LevelDoc = { ...withMission(newLevel(32, 32), 'say(S_INTRO); say(S_GONE);', []), strings: { Intro: { speaker: 'A', text: 'hi' }, Spare: { speaker: 'A', text: 'x' } } };
    const list = stringProblems(doc);
    expect(list.find((p) => /S_GONE/.test(p.text))!.go).toEqual({ tab: 'strings' });
    expect(list.find((p) => /"Spare"/.test(p.text))!.go).toEqual({ tab: 'strings', string: 'Spare' });
  });

  it('mission problems point at the trigger, the line of its text, and the objective', () => {
    const script = 'on(Start, () => {\n  objective(O_A, DONE);\n});\non(Every, () => {\n  let a = 1;\n  say(S_NOPE);\n  win(F_NOBODY);\n});';
    const doc = withMission(newLevel(32, 32), script, ['one', 'two'], [{ key: 'A', text: 'x', state: 'SHOWN' }, { key: 'Unused', text: 'y', state: 'SHOWN' }]);
    const list = missionProblems(doc);
    const err = list.find((p) => /Unknown name 'S_NOPE'/.test(p.text));
    expect(err?.go).toMatchObject({ tab: 'triggers', trigger: 1 });
    const line = err!.go!.line!;
    expect(line).toBeGreaterThan(0);
    // the line is in the editor text of that trigger
    expect(triggerEditText(doc, 1).split('\n')[line - 1]).toContain('S_NOPE');
    expect(list.find((p) => /objective "Unused"/.test(p.text))!.go).toEqual({ tab: 'triggers', objective: 'Unused' });
    const mismatch = missionProblems(withMission(newLevel(32, 32), 'on(Start, () => {});\non(Every, () => {});', ['only']));
    expect(mismatch.find((p) => /2 on\(\.\.\.\) blocks/.test(p.text))!.go).toMatchObject({ tab: 'triggers', trigger: 0 });
    const immune = missionProblems(withMission(newLevel(32, 32), 'on(Start, () => { immune(F_YOU, ON); });', ['s']));
    expect(immune.find((p) => /immunity/.test(p.text))?.go).toEqual({ tab: 'triggers' });
  });
});

describe('resolveProblem', () => {
  it('gives the tab, the item to select and its centre', () => {
    const doc = addRegion(addMarker(newLevel(32, 32), 3, 4, 'Gate'), 10, 10, 6, 4, 'Zone');
    const region = resolveProblem(doc, { level: 'error', text: 'x', go: { tab: 'markup', item: { kind: 'region', i: 0 } } })!;
    expect(region.tab).toBe('markup');
    expect(region.items).toEqual([{ kind: 'region', i: 0 }]);
    const b = itemBox(doc, { kind: 'region', i: 0 })!;
    expect(region.centre).toEqual({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    const marker = resolveProblem(doc, { level: 'error', text: 'x', go: { tab: 'markup', item: { kind: 'marker', i: 0 } } })!;
    expect(marker.items).toEqual([{ kind: 'marker', i: 0 }]);
  });

  it('drops an item that no longer exists, keeps the tile and the other targets', () => {
    const doc = newLevel(32, 32);
    const v = resolveProblem(doc, { level: 'error', text: 'x', x: 4, y: 5, go: { tab: 'objects', item: { kind: 'object', i: 7 }, faction: 1 } })!;
    expect(v.tab).toBe('objects');
    expect(v.items).toEqual([]);
    expect(v.centre).toEqual({ x: 4.5, y: 5.5 });
    expect(v.faction).toBe(1);
    const t = resolveProblem(doc, { level: 'error', text: 'x', go: { tab: 'triggers', trigger: 2, line: 5, objective: 'K' } })!;
    expect(t).toMatchObject({ tab: 'triggers', trigger: 2, line: 5, objective: 'K', items: [] });
    expect(t.centre).toBeUndefined();
  });

  it('a plain tile keeps the old behaviour: no tab change, just centre', () => {
    const v = resolveProblem(newLevel(32, 32), { level: 'warning', text: 'x', x: 3, y: 4 })!;
    expect(v.tab).toBeUndefined();
    expect(v.centre).toEqual({ x: 3.5, y: 4.5 });
    expect(problemHint({ level: 'warning', text: 'x', x: 3, y: 4 })).toBe('Show on the map');
  });

  it('says where each kind of problem goes', () => {
    expect(problemHint({ level: 'error', text: '', go: { tab: 'triggers', trigger: 0 } })).toBe('Go to Triggers');
    expect(problemHint({ level: 'error', text: '', go: { tab: 'strings', string: 'A' } })).toBe('Go to Strings');
    expect(problemHint({ level: 'error', text: '', go: { tab: 'rules', rules: 'victory' } })).toBe('Go to Level rules');
    expect(problemHint({ level: 'error', text: '', go: { tab: 'markup', item: { kind: 'region', i: 0 } } })).toBe('Show on the map');
    expect(problemHint({ level: 'error', text: '', go: { tab: 'objects', faction: 1 } })).toBe('Go to Objects');
  });
});
