import { describe, expect, it } from 'vitest';
import { parseLevel, sayTicks, serialiseLevel, type LevelDoc } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import { addMarker, addPlaced, addRegion, renameItem, type Item } from '../src/leveleditor/objects';
import { constantOf, renameInScript, renameToken, scriptOf } from '../src/leveleditor/renames';
import {
  addString,
  duplicateString,
  filterStrings,
  freshKey,
  lengthLabel,
  moveString,
  removeString,
  renameString,
  setStringFields,
  stringKeyError,
  stringProblems,
  stringUse,
  usedStringConstants,
} from '../src/leveleditor/strings';

const withScript = (doc: LevelDoc, script: string): LevelDoc => ({ ...doc, triggers: { script, triggers: [], objectives: [] } });
const withLines = (doc: LevelDoc, keys: string[]): LevelDoc => ({ ...doc, strings: Object.fromEntries(keys.map((k) => [k, { speaker: 'A', text: `line ${k}` }])) });
const keysOf = (d: LevelDoc): string[] => Object.keys(d.strings);

describe('renameToken', () => {
  it('replaces whole tokens only', () => {
    expect(renameToken('say(S_A); say(S_AB); say(XS_A); say(S_A2);', 'S_A', 'S_Z')).toBe('say(S_Z); say(S_AB); say(XS_A); say(S_A2);');
    expect(renameToken('S_A', 'S_A', 'S_Z')).toBe('S_Z');
    expect(renameToken('f(MK_R_A, R_A)', 'R_A', 'R_B')).toBe('f(MK_R_A, R_B)');
  });
  it('handles a key that is a prefix of another, in either order', () => {
    expect(renameToken('say(S_INTRO); say(S_INTRO_2); say(S_INTRO)', 'S_INTRO', 'S_START')).toBe('say(S_START); say(S_INTRO_2); say(S_START)');
    expect(renameToken('say(S_INTRO); say(S_INTRO_2)', 'S_INTRO_2', 'S_X')).toBe('say(S_INTRO); say(S_X)');
  });
  it('leaves unrelated text and empty input alone', () => {
    expect(renameToken('', 'S_A', 'S_B')).toBe('');
    expect(renameToken('abc', 'S_A', 'S_B')).toBe('abc');
    expect(renameToken('S_A', 'S_A', 'S_A')).toBe('S_A');
  });
});

describe('renameInScript', () => {
  const base = withScript(newLevel(32, 32), 'on(Start, {}, () => { say(S_HELLO); say(S_HELLO_AGAIN); });');
  it('uses the engine naming rule', () => {
    expect(constantOf('region', 'North Gate')).toBe('R_NORTH_GATE');
    expect(constantOf('class', 'Laser Turret')).toBe('C_LASER_TURRET');
    expect(constantOf('marker', '!!!')).toBeUndefined();
  });
  it('rewrites the script and keeps the other trigger fields', () => {
    const doc = { ...base, triggers: { ...(base.triggers as object), extra: 1 } } as LevelDoc;
    const out = renameInScript(doc, 'string', 'HELLO', 'HI');
    expect(scriptOf(out)).toBe('on(Start, {}, () => { say(S_HI); say(S_HELLO_AGAIN); });');
    expect((out.triggers as { extra: number }).extra).toBe(1);
  });
  it('does nothing when the constant is unchanged or there is no script', () => {
    expect(renameInScript(base, 'string', 'Hello', 'HELLO')).toBe(base);
    const bare = newLevel(32, 32);
    expect(renameInScript(bare, 'region', 'A', 'B')).toBe(bare);
  });
  it('covers factions, classes and objectives', () => {
    const doc = withScript(newLevel(32, 32), 'give(F_YOU, 5); spawn(C_LASER_TURRET, F_YOU); objective(O_WIN, DONE);');
    expect(scriptOf(renameInScript(doc, 'faction', 'You', 'Player'))).toBe('give(F_PLAYER, 5); spawn(C_LASER_TURRET, F_PLAYER); objective(O_WIN, DONE);');
    expect(scriptOf(renameInScript(doc, 'class', 'Laser Turret', 'Beam Tower'))).toContain('C_BEAM_TOWER');
    expect(scriptOf(renameInScript(doc, 'objective', 'win', 'victory'))).toContain('O_VICTORY');
  });
});

describe('string edits', () => {
  it('adds lines with fresh keys, after a line if asked', () => {
    let d = newLevel(32, 32);
    const a = addString(d);
    expect(a.key).toBe('LINE');
    d = addString(a.doc).doc;
    expect(keysOf(d)).toEqual(['LINE', 'LINE_2']);
    d = addString(d, 'LINE').doc;
    expect(keysOf(d)).toEqual(['LINE', 'LINE_3', 'LINE_2']);
  });
  it('sets fields within the caps and ignores no-ops', () => {
    const d = withLines(newLevel(32, 32), ['A']);
    expect(setStringFields(d, 'A', { text: 'line A', speaker: 'A' })).toBe(d);
    expect(setStringFields(d, 'nope', { text: 'x' })).toBe(d);
    expect(setStringFields(d, 'A', { speaker: 'x'.repeat(100) }).strings.A.speaker).toHaveLength(40);
    expect(setStringFields(d, 'A', { text: 'new' }).strings.A.text).toBe('new');
  });
  it('validates keys, including clashes by constant', () => {
    const d = withLines(newLevel(32, 32), ['Intro', 'B']);
    expect(stringKeyError(d, '1bad')).toBeTruthy();
    expect(stringKeyError(d, 'INTRO')).toMatch(/S_INTRO/);
    expect(stringKeyError(d, 'Intro', 'Intro')).toBeUndefined();
    expect(stringKeyError(d, 'Other')).toBeUndefined();
    expect(renameString(d, 'B', 'INTRO').error).toBeTruthy();
    expect(renameString(d, 'B', 'x y').error).toBeTruthy();
  });
  it('renames in place and updates the script, one document', () => {
    const d = withScript(withLines(newLevel(32, 32), ['INTRO', 'INTRO_2', 'END']), 'say(S_INTRO); say(S_INTRO_2); say(S_END);');
    const r = renameString(d, 'INTRO', 'OPENING');
    expect(r.error).toBeUndefined();
    expect(keysOf(r.doc)).toEqual(['OPENING', 'INTRO_2', 'END']);
    expect(scriptOf(r.doc)).toBe('say(S_OPENING); say(S_INTRO_2); say(S_END);');
    expect(r.doc.strings.OPENING.text).toBe('line INTRO');
    expect(renameString(r.doc, 'OPENING', 'OPENING').doc).toBe(r.doc);
  });
  it('removes, duplicates and moves', () => {
    const d = withLines(newLevel(32, 32), ['A', 'B', 'C']);
    expect(keysOf(removeString(d, 'B'))).toEqual(['A', 'C']);
    expect(removeString(d, 'zz')).toBe(d);
    const dup = duplicateString(d, 'A');
    expect(keysOf(dup.doc)).toEqual(['A', 'A_2', 'B', 'C']);
    expect(dup.doc.strings.A_2).toEqual(d.strings.A);
    expect(dup.doc.strings.A_2).not.toBe(d.strings.A);
    expect(keysOf(moveString(d, 'A', 1))).toEqual(['B', 'A', 'C']);
    expect(keysOf(moveString(d, 'C', -1))).toEqual(['A', 'C', 'B']);
    expect(moveString(d, 'A', -1)).toBe(d);
    expect(moveString(d, 'C', 1)).toBe(d);
    expect(freshKey(dup.doc, 'A_2')).toBe('A_3');
  });
  it('refuses to go past the cap', () => {
    const base = newLevel(32, 32);
    const d = { ...base, strings: Object.fromEntries(Array.from({ length: 512 }, (_, i) => [`K${i}`, { speaker: '', text: '' }])) };
    expect(addString(d).error).toBeTruthy();
    expect(duplicateString(d, 'K0').error).toBeTruthy();
  });
  it('searches keys, speakers and text', () => {
    let d = withLines(newLevel(32, 32), ['A', 'B']);
    d = setStringFields(setStringFields(d, 'B', { speaker: 'Captain' }), 'A', { text: 'Hold the GATE' });
    expect(filterStrings(d, '')).toEqual(['A', 'B']);
    expect(filterStrings(d, 'gate')).toEqual(['A']);
    expect(filterStrings(d, 'capt')).toEqual(['B']);
    expect(filterStrings(d, 'zzz')).toEqual([]);
  });
  it('survives a round trip through the file format', () => {
    const d = withLines(newLevel(32, 32), ['A', 'B']);
    const back = parseLevel(JSON.parse(serialiseLevel(d))).doc!;
    expect(keysOf(back)).toEqual(['A', 'B']);
  });
});

describe('length and use', () => {
  it('shows the engine length', () => {
    expect(lengthLabel('hi')).toBe(`${sayTicks('hi')} ticks (4.0 s)`);
    expect(lengthLabel('x'.repeat(100))).toContain(`${sayTicks('x'.repeat(100))} ticks`);
  });
  it('finds the constants a script uses', () => {
    expect(usedStringConstants('say(S_A); say(S_B2); say(S_A); xS_C; S_d; S_E_')).toEqual(['S_A', 'S_B2', 'S_E_']);
  });
  it('reports unused and missing keys', () => {
    const d = withScript(withLines(newLevel(32, 32), ['Intro', 'Spare']), 'say(S_INTRO); say(S_GONE);');
    const u = stringUse(d);
    expect(u.unused).toEqual(['Spare']);
    expect(u.missing).toEqual(['S_GONE']);
    const text = stringProblems(d).map((p) => `${p.level}:${p.text}`);
    expect(text.some((t) => t.startsWith('warning:') && t.includes('S_GONE'))).toBe(true);
    expect(text.some((t) => t.startsWith('warning:') && t.includes('"Spare"'))).toBe(true);
    expect(text.some((t) => t.includes('"Intro"'))).toBe(false);
  });
  it('reports keys that give the same constant', () => {
    const base = withScript(newLevel(32, 32), 'say(S_A_B);');
    const d: LevelDoc = { ...base, strings: { A_B: { speaker: '', text: '' }, a__b: { speaker: '', text: '' } } };
    const u = stringUse(d);
    expect(u.clashes).toEqual(['a__b']);
    expect(u.unused).toEqual([]);
    expect(stringProblems(d).some((p) => p.level === 'error')).toBe(true);
  });
  it('every line is unused with no script', () => {
    expect(stringUse(withLines(newLevel(32, 32), ['A'])).unused).toEqual(['A']);
  });
});

describe('inspector rename updates the script', () => {
  const script = 'on(Entered, { region: R_GATE }, () => { spawn(C_GRUNT, F_YOU, MK_SPOT, 1); remove(U_BOSS); });';
  it('regions and markers', () => {
    const d = withScript(addMarker(addRegion(newLevel(32, 32), 4, 4, 8, 8, 'Gate'), 10, 10, 'Spot'), script);
    const r = renameItem(d, { kind: 'region', i: 0 }, 'North_Gate');
    expect(scriptOf(r.doc)).toContain('region: R_NORTH_GATE');
    const m = renameItem(r.doc, { kind: 'marker', i: 0 }, 'Landing');
    expect(scriptOf(m.doc)).toContain('MK_LANDING');
    expect(scriptOf(m.doc)).not.toContain('MK_SPOT');
  });
  it('a named unit, but not when the name is first given or removed', () => {
    const d = withScript(addPlaced(newLevel(32, 32), 1, 'Tank', 10, 10), script);
    const item: Item = { kind: 'object', i: d.objects.findIndex((o) => o.type === 'unit') };
    const first = renameItem(d, item, 'Boss');
    expect(scriptOf(first.doc)).toBe(script);
    const second = renameItem(first.doc, item, 'Warlord');
    expect(scriptOf(second.doc)).toContain('remove(U_WARLORD)');
    const cleared = renameItem(second.doc, item, '');
    expect(scriptOf(cleared.doc)).toContain('U_WARLORD');
  });
});
