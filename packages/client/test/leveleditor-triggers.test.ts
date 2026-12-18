import { describe, expect, it } from 'vitest';
import { parseLevel, serialiseLevel, type LevelDoc } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import { immunityProblems, levelScript, missionProblems, stringProblems } from '../src/leveleditor/missionCheck';
import {
  addObjective,
  addTrigger,
  deleteTrigger,
  duplicateTrigger,
  eventOf,
  missionOf,
  moveTrigger,
  setObjective,
  setScript,
  setTriggerMeta,
  splitScript,
  triggerRows,
} from '../src/leveleditor/missionScript';
import { addMarker, addPlaced, addRegion, renameItem } from '../src/leveleditor/objects';
import { constantOfItem, referencedItems } from '../src/leveleditor/pick';
import { levelProblems } from '../src/leveleditor/problems';
import { followRenames, renameInScript, renameString } from '../src/leveleditor/rename';
import { addString, deleteString, keyError, missingKeys, renameKey, setString, stringRows } from '../src/leveleditor/strings';

const SCRIPT = `let seen = 0;

// the first one
on(Start, () => {
  objective(O_FIND, SHOWN);
  say(S_HELLO, 40);
});

on(Entered, { region: R_NORTH_GATE, faction: F_YOU }, () => {
  seen = seen + 1;
  poi(MK_RELAY);
  objective(O_FIND, DONE);
});
`;

/** A level with a region, a marker, a named unit, a string and an objective, and the script above. */
function level(): LevelDoc {
  let d = newLevel(40, 40);
  d = addRegion(d, 10, 10, 14, 14, 'North_Gate');
  d = addMarker(d, 20, 20, 'Relay');
  d = addString(d, 'Hello', 'You', 'Hi there');
  d = addObjective(d);
  d = setObjective(d, 0, { key: 'Find', text: 'Find the relay' }).doc;
  return setScript(d, SCRIPT);
}

describe('splitting a script', () => {
  it('cuts at top-level statements and keeps comments with what follows', () => {
    const chunks = splitScript(SCRIPT);
    expect(chunks.map((c) => c.handler)).toEqual([false, true, true]);
    expect(SCRIPT.slice(chunks[1].body, chunks[1].to)).toMatch(/^on\(Start[\s\S]*\}\);$/);
    expect(SCRIPT.slice(chunks[1].from, chunks[1].body)).toContain('// the first one');
    expect(chunks.map((c) => SCRIPT.slice(c.from, c.to)).join('')).toBe(SCRIPT.trimEnd());
  });

  it('is not fooled by semicolons in strings, comments or brackets, and copes with half-typed text', () => {
    const s = `on(Start, () => { say("a;b"); /* ; */ }); // x;\non(Every, () => {`;
    const c = splitScript(s);
    expect(c).toHaveLength(2);
    expect(eventOf(s.slice(c[1].body))).toBe('Every');
  });
});

describe('trigger operations', () => {
  it('a script gives one row per handler with its entry', () => {
    const d = level();
    const rows = triggerRows(d);
    expect(rows.map((r) => r.event)).toEqual(['Start', 'Entered']);
    expect(rows.map((r) => r.meta.name)).toEqual(['trigger1', 'trigger2']);
    expect(missionOf(d).triggers).toHaveLength(2);
  });

  it('add, duplicate, move and delete keep text and entries together', () => {
    let d = level();
    d = setTriggerMeta(d, 0, { name: 'Intro', once: true }).doc;
    d = setTriggerMeta(d, 1, { name: 'Gate', enabled: false }).doc;
    d = addTrigger(d, 'Every');
    expect(triggerRows(d).map((r) => [r.meta.name, r.event])).toEqual([['Intro', 'Start'], ['Gate', 'Entered'], ['trigger1', 'Every']]);
    d = duplicateTrigger(d, 0);
    expect(triggerRows(d).map((r) => r.meta.name)).toEqual(['Intro', 'Intro1', 'Gate', 'trigger1']);
    expect(triggerRows(d)[1].meta.once).toBe(true);
    d = moveTrigger(d, 3, -1);
    expect(triggerRows(d).map((r) => [r.meta.name, r.event])).toEqual([['Intro', 'Start'], ['Intro1', 'Start'], ['trigger1', 'Every'], ['Gate', 'Entered']]);
    expect(triggerRows(d)[3].meta.enabled).toBe(false);
    expect(moveTrigger(d, 0, -1)).toBe(d);
    d = deleteTrigger(d, 1);
    expect(triggerRows(d).map((r) => r.meta.name)).toEqual(['Intro', 'trigger1', 'Gate']);
    expect(missionOf(d).script).toContain('let seen = 0;');
    expect(missionOf(d).script).toContain('// the first one');
  });

  it('typing a handler in (or deleting one) keeps the entry list as long as the script', () => {
    let d = level();
    d = setScript(d, `${missionOf(d).script}\non(Every, { ticks: 50 }, () => {});\n`);
    expect(missionOf(d).triggers).toHaveLength(3);
    d = setScript(d, 'let x = 0;');
    expect(missionOf(d).triggers).toHaveLength(0);
  });

  it('refuses a bad or taken trigger name with a reason, and renames T_ uses', () => {
    let d = level();
    d = setScript(d, `${missionOf(d).script}\non(Every, () => { disable(T_TRIGGER1); });\n`);
    expect(setTriggerMeta(d, 1, { name: 'has space' }).error).toMatch(/letters/);
    expect(setTriggerMeta(d, 1, { name: 'TRIGGER1' }).error).toMatch(/already/);
    // trigger 0 is called trigger1 (T_TRIGGER1): renaming it rewrites the call that disables it
    const r = setTriggerMeta(d, 0, { name: 'Welcome' });
    expect(r.error).toBeUndefined();
    expect(missionOf(r.doc).script).toContain('disable(T_WELCOME)');
    expect(missionOf(r.doc).script).not.toContain('T_TRIGGER1');
    // a case-only rename leaves the constant alone
    expect(missionOf(setTriggerMeta(d, 0, { name: 'Trigger1' }).doc).script).toContain('disable(T_TRIGGER1)');
  });

  it('survives a save and a load', () => {
    const d = level();
    const parsed = parseLevel(JSON.parse(serialiseLevel(d)));
    expect(parsed.errors).toEqual([]);
    expect(missionOf(parsed.doc!).script).toBe(missionOf(d).script);
    expect(triggerRows(parsed.doc!)).toHaveLength(2);
  });
});

describe('renames follow into the script', () => {
  it('renaming a region, marker or named unit rewrites its constant', () => {
    let d = level();
    const r = renameItem(d, { kind: 'region', i: 0 }, 'South_Gate');
    d = followRenames(level(), r.doc);
    expect(missionOf(d).script).toContain('R_SOUTH_GATE');
    expect(missionOf(d).script).not.toContain('R_NORTH_GATE');
    d = followRenames(d, renameItem(d, { kind: 'marker', i: 0 }, 'Beacon').doc);
    expect(missionOf(d).script).toContain('poi(MK_BEACON)');
    expect(missionProblems(d)).toEqual([]);
  });

  it('does not touch longer names that start the same, and swaps work', () => {
    expect(renameInScript('R_GATE R_GATE2 R_GATE_B', [['R_', 'Gate', 'Door']])).toBe('R_DOOR R_GATE2 R_GATE_B');
    expect(renameInScript('R_A R_B', [['R_', 'A', 'B'], ['R_', 'B', 'A']])).toBe('R_B R_A');
    expect(renameInScript('R_A', [['R_', 'A', 'a']])).toBe('R_A');
  });

  it('a unit rename and a faction rename follow too', () => {
    let d = level();
    d = addPlaced(d, 1, 'Scout', 5, 5);
    const i = d.objects.length - 1;
    d = { ...d, objects: d.objects.map((o, k) => (k === i && o.type === 'unit' ? { ...o, name: 'Boss' } : o)) };
    d = setScript(d, `${missionOf(d).script}\non(Destroyed, { unit: U_BOSS }, () => { win(); });\n`);
    const renamed = followRenames(d, renameItem(d, { kind: 'object', i }, 'Chief').doc);
    expect(missionOf(renamed).script).toContain('unit: U_CHIEF');
    const f = followRenames(d, { ...d, factions: d.factions.map((x) => (x.slot === 1 ? { ...x, name: 'Hero' } : x)) });
    expect(missionOf(f).script).toContain('faction: F_HERO');
  });

  it('adding or deleting something is not a rename', () => {
    const d = level();
    expect(followRenames(d, addRegion(d, 1, 1, 2, 2, 'Other'))).toBeDefined();
    expect(missionOf(followRenames(d, addRegion(d, 1, 1, 2, 2, 'Other'))).script).toBe(SCRIPT);
  });

  it('renaming a string updates say(S_...) and keeps its place', () => {
    let d = addString(level(), 'Second', 'You', 'two');
    d = renameString(d, 'Hello', 'Greeting');
    expect(Object.keys(d.strings)).toEqual(['Greeting', 'Second']);
    expect(missionOf(d).script).toContain('say(S_GREETING, 40)');
    expect(renameString(d, 'Greeting', 'Second')).toBe(d);
  });

  it('renaming an objective key updates O_ uses', () => {
    const d = setObjective(level(), 0, { key: 'Locate' }).doc;
    expect(missionOf(d).script).toContain('objective(O_LOCATE, SHOWN)');
    expect(missionOf(d).script).not.toContain('O_FIND');
  });
});

describe('problems', () => {
  it('a good script has none', () => {
    expect(missionProblems(level())).toEqual([]);
  });

  it('a compiler error names its trigger and says where', () => {
    let d = level();
    d = setScript(d, missionOf(d).script.replace('poi(MK_RELAY)', 'poi(MK_NOWHERE)'));
    const list = missionProblems(d);
    const err = list.find((p) => p.level === 'error')!;
    expect(err.text).toMatch(/^Trigger "trigger2": /);
    expect(err.tab).toBe('triggers');
    expect(err.trigger).toBe(1);
    expect(err.at).toBeGreaterThan(0);
    // and it shows in the editor's one list
    expect(levelProblems(d, []).some((p) => p.text === err.text)).toBe(true);
  });

  it('a unit call is not a mission call', () => {
    const d = setScript(level(), 'on(Start, () => { moveTo(1, 2); });');
    expect(missionProblems(d).some((p) => p.level === 'error')).toBe(true);
    const e = setScript(level(), 'on(Detected, () => {});');
    expect(missionProblems(e).some((p) => p.level === 'error')).toBe(true);
  });

  it('strings: missing keys are errors, unused ones warnings', () => {
    let d = level();
    d = addString(d, 'Spare', '', 'never said');
    d = setScript(d, `${missionOf(d).script}\non(Every, () => { say(S_GHOST); });\n`);
    const list = stringProblems(d);
    expect(list.find((p) => p.level === 'error')?.text).toMatch(/S_GHOST/);
    expect(list.find((p) => p.level === 'warning')?.text).toMatch(/"Spare"/);
    expect(missingKeys(d)).toEqual(['GHOST']);
    expect(stringRows(d).find((r) => r.key === 'Spare')?.used).toBe(false);
    expect(stringProblems(addString(d, 'GHOST'))).toHaveLength(1);
  });

  it('immunity switched on and never off is a warning, matched or switched off by ALL is not', () => {
    const base = level();
    const on = setScript(base, 'on(Start, () => { immune(F_YOU, ON); });');
    expect(immunityProblems(on)).toHaveLength(1);
    expect(missionProblems(on).some((p) => /never off/.test(p.text))).toBe(true);
    expect(immunityProblems(setScript(base, 'on(Start, () => { immune(F_YOU, ON); });\non(Every, () => { immune(F_YOU, OFF); });'))).toEqual([]);
    expect(immunityProblems(setScript(base, 'on(Start, () => { immune(F_YOU, ON); });\non(Every, () => { immune(ALL, OFF); });'))).toEqual([]);
    expect(immunityProblems(setScript(base, 'on(Start, () => { immune(ALL, ON); });\non(Every, () => { immune(F_YOU, OFF); });'))).toHaveLength(1);
  });

  it('level constants reach autocomplete docs', () => {
    const l = levelScript(level());
    const names = l.docs.map((d) => d[0]);
    expect(names).toEqual(expect.arrayContaining(['SHOWN', 'R_NORTH_GATE', 'MK_RELAY', 'F_YOU', 'S_HELLO', 'O_FIND', 'T_TRIGGER1']));
    expect(l.docs.find((d) => d[0] === 'R_NORTH_GATE')![2]).toBe('Region "North_Gate"');
  });
});

describe('strings', () => {
  it('add, edit, rename and delete', () => {
    let d = newLevel(30, 30);
    d = addString(d);
    expect(Object.keys(d.strings)).toEqual(['line1']);
    d = setString(d, 'line1', { speaker: 'Ada', text: 'Hello' });
    expect(d.strings.line1).toEqual({ speaker: 'Ada', text: 'Hello' });
    expect(setString(d, 'line1', { text: 'Hello' })).toBe(d);
    expect(keyError(d, '1bad')).toMatch(/letter/);
    expect(renameKey(d, 'line1', 'Line_1').doc.strings.Line_1).toBeDefined();
    d = addString(d, 'Other');
    expect(renameKey(d, 'Other', 'LINE1').error).toMatch(/S_LINE1/);
    expect(Object.keys(deleteString(d, 'line1').strings)).toEqual(['Other']);
    expect(addString(d, 'line1')).toBe(d);
  });
});

describe('picking from the map', () => {
  it('constants of things, and the things a trigger refers to', () => {
    const d = level();
    expect(constantOfItem(d, { kind: 'region', i: 0 })).toBe('R_NORTH_GATE');
    expect(constantOfItem(d, { kind: 'marker', i: 0 })).toBe('MK_RELAY');
    expect(constantOfItem(d, { kind: 'feature', i: 0 })).toBeUndefined();
    const rows = triggerRows(d);
    const text = missionOf(d).script.slice(rows[1].from, rows[1].to);
    expect(referencedItems(d, text)).toEqual([{ kind: 'region', i: 0 }, { kind: 'marker', i: 0 }]);
    expect(referencedItems(d, 'let x = 1;')).toEqual([]);
  });
});

describe('one trigger at a time', () => {
  it('shows the variables as a read-only prelude and merges the handler back in place', async () => {
    const { triggerView, mergeHandler } = await import('../src/leveleditor/triggerEdit');
    const v = triggerView(SCRIPT, 1)!;
    expect(v.prelude).toBe('let seen = 0;\n\n');
    expect(v.handler.startsWith('on(Entered')).toBe(true);
    expect(v.text).toBe(v.prelude + v.handler);
    expect(triggerView(SCRIPT, 2)).toBeUndefined();
    // An unchanged view gives the same script back; an edited handler changes only that trigger.
    expect(mergeHandler(SCRIPT, 1, v, v.text)).toEqual({ script: SCRIPT });
    const edited = v.text.replace('seen + 1', 'seen + 2');
    const r = mergeHandler(SCRIPT, 1, v, edited) as { script: string };
    expect(r.script).toBe(SCRIPT.replace('seen + 1', 'seen + 2'));
    // Editing the prelude, deleting the handler's start, or typing a second trigger is refused.
    expect('error' in mergeHandler(SCRIPT, 1, v, edited.replace('let seen = 0', 'let seen = 5'))).toBe(true);
    expect('error' in mergeHandler(SCRIPT, 1, v, v.prelude + 'poi(MK_RELAY);')).toBe(true);
    expect('error' in mergeHandler(SCRIPT, 1, v, v.text + '\non(Start, () => {});')).toBe(true);
    // A half-typed trigger (no closing yet) is still one trigger, so typing is not interrupted.
    expect('script' in mergeHandler(SCRIPT, 0, triggerView(SCRIPT, 0)!, triggerView(SCRIPT, 0)!.prelude + 'on(Start, () => {\n  say(')).toBe(true);
    // No variables: no prelude.
    expect(triggerView('on(Start, () => {\n});', 0)!.prelude).toBe('');
  });
});

describe('string portraits', () => {
  it('sets, keeps and clears a portrait id; a bad id is not stored', () => {
    let doc = addString(newLevel(40, 40), 'hello', 'Ana', 'Hi');
    doc = setString(doc, 'hello', { portrait: 'ana.png' });
    expect(doc.strings.hello.portrait).toBe('ana.png');
    expect(stringRows(doc)[0].portrait).toBe('ana.png');
    expect(setString(doc, 'hello', { text: 'Hello' }).strings.hello.portrait).toBe('ana.png'); // other edits keep it
    expect(setString(doc, 'hello', { portrait: 'https://x.example/a.png' }).strings.hello.portrait).toBeUndefined(); // the page refuses it first; the rule never stores one
    expect(setString(doc, 'hello', { portrait: '' }).strings.hello.portrait).toBeUndefined();
    const back = parseLevel(JSON.parse(serialiseLevel(doc))).doc!;
    expect(back.strings.hello.portrait).toBe('ana.png');
  });
});
