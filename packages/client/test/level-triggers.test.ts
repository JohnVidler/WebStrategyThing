import { describe, expect, it } from 'vitest';
import { createLevelMatch, MissionDirector, parseLevel, serialiseLevel, type LevelDoc } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import { addMarker, addPlaced, addRegion, addFaction, editFaction, renameItem } from '../src/leveleditor/objects';
import { scriptOf } from '../src/leveleditor/renames';
import {
  addObjective,
  addTrigger,
  callArgs,
  duplicateObjective,
  duplicateTrigger,
  handlerEvent,
  immunityProblems,
  itemConstant,
  joinScript,
  missionApiHtml,
  missionOf,
  missionProblems,
  missionState,
  moveObjective,
  moveTrigger,
  referencedItems,
  removeObjective,
  removeTrigger,
  renameObjective,
  renameTrigger,
  setObjective,
  setTriggerMeta,
  setTriggerText,
  splitScript,
  triggerLinks,
  triggerEditText,
  triggerRows,
  triggerUses,
} from '../src/leveleditor/triggers';

const SCRIPT = `// First Steps (a test copy of the tutorial script).
let closing = 0;

on(Start, () => {
  objective(O_HARVEST, SHOWN);
  objective(O_BUILD, SHOWN);
  objective(O_DESTROY, SHOWN);
});

// Objective 1: matter in the silos passes 300.
on(Held, { faction: F_YOU, what: MATTER, atLeast: 300 }, () => {
  objective(O_HARVEST, DONE);
});

// Objective 2: the first construction site you finish.
on(Built, { faction: F_YOU }, () => {
  objective(O_BUILD, DONE);
});

// Objective 3: nothing of the opposition is left.
on(Destroyed, { faction: F_OPPOSITION }, () => {
  if (count(F_OPPOSITION, ANY, ANY) === 0 && closing === 0) {
    closing = 1;
    objective(O_DESTROY, DONE);
    win();
  }
});

on(Destroyed, { faction: F_YOU }, () => {
  if (count(F_YOU, ANY, ANY) === 0) {
    lose();
  }
});
`;

const firstSteps = (): LevelDoc => {
  let doc = editFaction(addFaction(newLevel(48, 48, 'First Steps')), 2, { name: 'Opposition' }).doc;
  doc = {
    ...doc,
    triggers: {
      script: SCRIPT,
      triggers: [
        { name: 'intro', enabled: true, once: true },
        { name: 'harvested', enabled: true, once: true },
        { name: 'built', enabled: true, once: true },
        { name: 'opposition_down', enabled: true, once: false },
        { name: 'player_down', enabled: true, once: false },
      ],
      objectives: [
        { key: 'harvest', text: 'Harvest matter', state: 'hidden' },
        { key: 'build', text: 'Build something', state: 'hidden' },
        { key: 'destroy', text: 'Destroy the drones', state: 'hidden' },
      ],
    },
  };
  return doc;
};

/** The two lists the Nth-handler rule ties together. */
const consistent = (doc: LevelDoc): void => {
  const m = missionOf(doc);
  expect(splitScript(m.script).handlers.length).toBe(m.triggers.length);
  expect(missionState(doc).mismatch).toBe(false);
};
const events = (doc: LevelDoc): string[] => triggerRows(doc).map((r) => r.event);
const names = (doc: LevelDoc): string[] => triggerRows(doc).map((r) => r.name);

describe('splitScript', () => {
  it('cuts First Steps into its header and five blocks, keeping the comments with their block', () => {
    const s = scriptOf(firstSteps());
    const p = splitScript(s);
    expect(p.header).toContain('let closing = 0;');
    expect(p.header).toContain('// First Steps');
    expect(p.handlers.length).toBe(5);
    expect(p.handlers.map(handlerEvent)).toEqual(['Start', 'Held', 'Built', 'Destroyed', 'Destroyed']);
    expect(p.handlers[1].startsWith('// Objective 1')).toBe(true);
    // Joining and splitting again changes nothing.
    expect(splitScript(joinScript(p.header, p.handlers))).toEqual(p);
  });

  it('is not fooled by on( inside strings, comments or a block', () => {
    const p = splitScript('let a = 0;\n// on(Start, () => {});\non(Start, () => {\n  say("on(Timer)"); /* on(Start */\n});\non(Every, { ticks: 5 }, () => {});');
    expect(p.handlers.map(handlerEvent)).toEqual(['Start', 'Every']);
    expect(p.header).toContain('let a = 0;');
  });

  it('moves a let between blocks into the shared header', () => {
    const p = splitScript('on(Start, () => {});\nlet late = 1;\non(Every, () => {});');
    expect(p.header).toBe('let late = 1;');
    expect(p.handlers.length).toBe(2);
  });

  it('handles an empty script and one with no blocks', () => {
    expect(splitScript('')).toEqual({ header: '', handlers: [] });
    expect(splitScript('let x = 1;')).toEqual({ header: 'let x = 1;', handlers: [] });
    expect(joinScript('', [])).toBe('');
  });
});

describe('triggers keep the Nth block as the Nth trigger', () => {
  it('through add, duplicate, move and delete', () => {
    let doc = firstSteps();
    consistent(doc);
    expect(names(doc)).toEqual(['intro', 'harvested', 'built', 'opposition_down', 'player_down']);
    const add = addTrigger(doc, 'Entered');
    doc = add.doc;
    expect(add.index).toBe(5);
    consistent(doc);
    expect(events(doc)).toEqual(['Start', 'Held', 'Built', 'Destroyed', 'Destroyed', 'Entered']);
    const dup = duplicateTrigger(doc, 1);
    doc = dup.doc;
    expect(dup.index).toBe(2);
    consistent(doc);
    expect(names(doc)[2]).toBe('harvested_2');
    expect(events(doc)).toEqual(['Start', 'Held', 'Held', 'Built', 'Destroyed', 'Destroyed', 'Entered']);
    doc = moveTrigger(doc, 6, -1);
    consistent(doc);
    expect(events(doc)).toEqual(['Start', 'Held', 'Held', 'Built', 'Destroyed', 'Entered', 'Destroyed']);
    expect(names(doc)[5]).toBe('trigger6');
    expect(moveTrigger(doc, 0, -1)).toBe(doc);
    expect(moveTrigger(doc, 6, 1)).toBe(doc);
    doc = removeTrigger(doc, 0);
    consistent(doc);
    expect(names(doc)[0]).toBe('harvested');
    expect(events(doc)[0]).toBe('Held');
    // Metadata moves with its block.
    doc = setTriggerMeta(doc, 0, { enabled: false, once: false });
    doc = moveTrigger(doc, 0, 1);
    expect(triggerRows(doc)[1]).toMatchObject({ name: 'harvested', enabled: false, once: false });
    consistent(doc);
  });

  it('works from a level with no mission at all', () => {
    let doc = newLevel(32, 32);
    expect(triggerRows(doc)).toEqual([]);
    expect(addTrigger(newLevel(32, 32), 'Nonsense').doc.triggers).toBeTruthy();
    doc = addTrigger(doc, 'Start').doc;
    consistent(doc);
    expect(events(doc)).toEqual(['Start']);
    doc = removeTrigger(doc, 0);
    expect(triggerRows(doc)).toEqual([]);
    expect(missionProblems(doc)).toEqual([]);
  });

  it('refuses past the cap and ignores no-ops', () => {
    let doc = newLevel(32, 32);
    for (let i = 0; i < 64; i++) doc = addTrigger(doc).doc;
    expect(triggerRows(doc).length).toBe(64);
    expect(addTrigger(doc).error).toMatch(/at most 64/);
    expect(addTrigger(doc).doc).toBe(doc);
    expect(setTriggerMeta(doc, 0, { enabled: true })).toBe(doc);
    expect(removeTrigger(doc, 99)).toBe(doc);
  });

  it('pads a hand-edited trigger list to the number of blocks and says so', () => {
    const doc = { ...newLevel(32, 32), triggers: { script: 'on(Start, () => {});\non(Every, () => {});', triggers: [{ name: 'only', enabled: true, once: true }], objectives: [] } } as LevelDoc;
    expect(missionState(doc).mismatch).toBe(true);
    expect(names(doc)).toEqual(['only', 'trigger2']);
    expect(missionProblems(doc).some((p) => p.level === 'warning' && /2 on\(\.\.\.\) blocks but the level lists 1 trigger/.test(p.text))).toBe(true);
    const fixed = setTriggerMeta(doc, 1, { once: true });
    consistent(fixed);
  });
});

describe('renames', () => {
  const base = (): LevelDoc => {
    let doc = newLevel(48, 48);
    doc = addRegion(doc, 4, 4, 8, 8, 'North_Gate');
    doc = addMarker(doc, 20, 20, 'Spawn_A');
    doc = addTrigger(doc, 'Entered').doc;
    doc = addTrigger(doc, 'Start').doc;
    return doc;
  };

  it('renaming a trigger rewrites its T_ uses, and refuses bad or clashing names', () => {
    let doc = base();
    doc = setTriggerText(doc, 1, 'on(Start, () => {\n  enable(T_TRIGGER1);\n});').doc;
    expect(triggerUses(doc, 1)).toBe(0);
    expect(triggerUses(doc, 0)).toBe(1);
    const r = renameTrigger(doc, 0, 'Gate Alarm');
    expect(r.error).toMatch(/letters, digits/);
    const ok = renameTrigger(doc, 0, 'gate_alarm');
    expect(ok.error).toBeUndefined();
    expect(scriptOf(ok.doc)).toContain('enable(T_GATE_ALARM)');
    expect(scriptOf(ok.doc)).not.toContain('T_TRIGGER1');
    expect(renameTrigger(ok.doc, 1, 'GATE_ALARM').error).toMatch(/too like/);
    expect(renameTrigger(ok.doc, 1, 'gate_alarm').doc).toBe(ok.doc);
    expect(renameTrigger(doc, 0, 'trigger1').doc).toBe(doc);
  });

  it('renaming an objective rewrites its O_ uses', () => {
    let doc = addObjective(base()).doc;
    expect(missionOf(doc).objectives[0].key).toBe('objective1');
    doc = setTriggerText(doc, 0, 'on(Start, () => {\n  objective(O_OBJECTIVE1, DONE);\n});').doc;
    const r = renameObjective(doc, 'objective1', 'find_gate');
    expect(scriptOf(r.doc)).toContain('objective(O_FIND_GATE, DONE)');
    expect(missionOf(r.doc).objectives[0].key).toBe('find_gate');
    expect(renameObjective(r.doc, 'find_gate', '9bad').error).toBeTruthy();
  });

  it('renaming a region, marker or faction on the map rewrites the script', () => {
    let doc = base();
    doc = setTriggerText(doc, 0, 'on(Entered, { region: R_NORTH_GATE }, () => {\n  spawn(C_SCOUT, F_YOU, MK_SPAWN_A, 1);\n});').doc;
    doc = renameItem(doc, { kind: 'region', i: 0 }, 'South_Gate').doc;
    doc = renameItem(doc, { kind: 'marker', i: 0 }, 'Landing').doc;
    doc = editFaction(doc, 1, { name: 'Allies' }).doc;
    const s = scriptOf(doc);
    expect(s).toContain('region: R_SOUTH_GATE');
    expect(s).toContain('MK_LANDING');
    expect(s).toContain('F_ALLIES');
    expect(s).not.toContain('F_YOU');
  });
});

describe('the trigger being edited', () => {
  it('shows the shared header and its own block, and writes both back', () => {
    let doc = firstSteps();
    const text = triggerEditText(doc, 2);
    expect(text).toContain('let closing = 0;');
    expect(text).toContain('on(Built');
    expect(text).not.toContain('on(Held');
    const edited = text.replace('let closing = 0;', 'let closing = 0;\nlet bonus = 5;').replace('objective(O_BUILD, DONE);', 'objective(O_BUILD, DONE);\n  give(F_YOU, bonus);');
    const r = setTriggerText(doc, 2, edited);
    expect(r.error).toBeUndefined();
    doc = r.doc;
    consistent(doc);
    expect(scriptOf(doc)).toContain('let bonus = 5;');
    expect(triggerEditText(doc, 0)).toContain('let bonus = 5;');
    expect(events(doc)).toEqual(['Start', 'Held', 'Built', 'Destroyed', 'Destroyed']);
    expect(setTriggerText(doc, 2, triggerEditText(doc, 2)).doc).toBe(doc);
    expect(missionProblems(doc).filter((p) => p.level === 'error')).toEqual([]);
  });

  it('refuses text with no block or two blocks', () => {
    const doc = firstSteps();
    expect(setTriggerText(doc, 0, 'let a = 0;').error).toMatch(/needs an on/);
    expect(setTriggerText(doc, 0, 'on(Start, () => {});\non(Every, () => {});').error).toMatch(/Add trigger/);
    expect(setTriggerText(doc, 0, 'on(Start, () => {});').error).toBeUndefined();
  });
});

describe('objectives', () => {
  it('add, edit, move, duplicate and delete', () => {
    let doc = newLevel(32, 32);
    doc = addObjective(doc).doc;
    doc = addObjective(doc).doc;
    expect(missionOf(doc).objectives.map((o) => o.key)).toEqual(['objective1', 'objective2']);
    doc = setObjective(doc, 'objective2', { text: 'Reach the gate', state: 'hidden' });
    expect(missionOf(doc).objectives[1]).toMatchObject({ text: 'Reach the gate', state: 'hidden' });
    expect(setObjective(doc, 'objective2', { text: 'Reach the gate' })).toBe(doc);
    doc = moveObjective(doc, 'objective2', -1);
    expect(missionOf(doc).objectives.map((o) => o.key)).toEqual(['objective2', 'objective1']);
    const dup = duplicateObjective(doc, 'objective2');
    expect(dup.key).toBe('objective2_2');
    doc = removeObjective(dup.doc, 'objective1');
    expect(missionOf(doc).objectives.map((o) => o.key)).toEqual(['objective2', 'objective2_2']);
    expect(removeObjective(doc, 'nope')).toBe(doc);
  });

  it('keeps the script and trigger list as they were', () => {
    const doc = firstSteps();
    const next = addObjective(doc).doc;
    expect(scriptOf(next)).toBe(scriptOf(doc));
    expect(missionOf(next).triggers).toEqual(missionOf(doc).triggers);
  });
});

describe('problems', () => {
  it('First Steps has none', () => {
    expect(missionProblems(firstSteps())).toEqual([]);
  });

  it('shows the compiler errors with their trigger and line, next to the others', () => {
    let doc = firstSteps();
    doc = setTriggerText(doc, 3, triggerEditText(doc, 3).replace('F_OPPOSITION', 'F_NOBODY')).doc;
    const errs = missionProblems(doc).filter((p) => p.level === 'error');
    expect(errs.length).toBeGreaterThan(0);
    expect(errs[0].text).toMatch(/^Trigger "opposition_down", line \d+:/);
    expect(errs[0].text).toMatch(/line \d+: \S+/);
  });

  it('a syntax error is reported', () => {
    const doc = setTriggerText(newLevel(32, 32), 0, 'x').doc;
    expect(doc).toBeTruthy();
    const broken = { ...newLevel(32, 32), triggers: { script: 'on(Start, () => {', triggers: [], objectives: [] } } as LevelDoc;
    expect(missionProblems(broken).some((p) => p.level === 'error')).toBe(true);
  });

  it('warns about an objective the script never mentions', () => {
    let doc = addObjective(firstSteps()).doc;
    const w = missionProblems(doc).filter((p) => p.level === 'warning');
    expect(w).toHaveLength(1);
    expect(w[0].text).toMatch(/objective4/);
    doc = setTriggerText(doc, 0, triggerEditText(doc, 0).replace('objective(O_HARVEST, SHOWN);', 'objective(O_HARVEST, SHOWN);\n  objective(O_OBJECTIVE4, SHOWN);')).doc;
    expect(missionProblems(doc)).toEqual([]);
  });

  it('warns when immune(..., ON) is never switched off, and not when it is or when it is commented out', () => {
    expect(immunityProblems('on(Start, () => { immune(F_YOU, ON); });')[0].text).toMatch(/never off/);
    expect(immunityProblems('on(Start, () => { immune(ALL, ON); wait(50); immune(ALL, OFF); });')).toEqual([]);
    expect(immunityProblems('// immune(F_YOU, ON);\non(Start, () => {});')).toEqual([]);
    expect(immunityProblems('on(Start, () => { immune(F_YOU, 1); immune(F_YOU, 0); });')).toEqual([]);
    expect(callArgs('immune(F_X, ON); say("immune(A, ON)");', 'immune')).toEqual([['F_X', 'ON']]);
    let doc = newLevel(32, 32);
    doc = setTriggerText(addTrigger(doc).doc, 0, 'on(Start, () => {\n  immune(ALL, ON);\n});').doc;
    expect(missionProblems(doc).some((p) => /never off/.test(p.text))).toBe(true);
  });

  it('a level with no mission has no mission problems', () => {
    expect(missionProblems(newLevel(32, 32))).toEqual([]);
  });
});

describe('picking from the map and highlighting', () => {
  it('gives each named thing its constant, and nothing for the unnamed', () => {
    let doc = newLevel(48, 48);
    doc = addRegion(doc, 4, 4, 8, 8, 'North_Gate');
    doc = addMarker(doc, 20, 20, 'Spawn_A');
    doc = addPlaced(doc, 1, 'Scout', 12, 12);
    expect(itemConstant(doc, { kind: 'region', i: 0 })).toBe('R_NORTH_GATE');
    expect(itemConstant(doc, { kind: 'marker', i: 0 })).toBe('MK_SPAWN_A');
    const unit = doc.objects.findIndex((o) => o.type === 'unit');
    expect(itemConstant(doc, { kind: 'object', i: unit })).toBeUndefined();
    doc = renameItem(doc, { kind: 'object', i: unit }, 'Guard').doc;
    expect(itemConstant(doc, { kind: 'object', i: unit })).toBe('U_GUARD');
    expect(itemConstant(doc, { kind: 'feature', i: 0 })).toBeUndefined();
    expect(referencedItems(doc, 'camera(MK_SPAWN_A); if (inRegion(U_GUARD, R_NORTH_GATE)) {}; ping(MK_NOPE);')).toEqual([
      { kind: 'region', i: 0 },
      { kind: 'marker', i: 0 },
      { kind: 'object', i: unit },
    ]);
    expect(referencedItems(doc, 'x = XR_NORTH_GATE;')).toEqual([]);
  });

  it('links each trigger to the map things its script names (the dashed lines of the Triggers tab)', () => {
    let doc = newLevel(48, 48);
    doc = addRegion(doc, 4, 4, 8, 8, 'North_Gate');
    doc = addMarker(doc, 20, 20, 'Spawn_A');
    const a = addTrigger(doc, 'Start');
    const set = setTriggerText(a.doc, a.index!, 'on(Entered, { region: R_NORTH_GATE }, () => {\n  spawn(C_SCOUT, F_YOU, MK_SPAWN_A, 1);\n});');
    expect(set.error).toBeUndefined();
    const b = addTrigger(set.doc, 'Start');
    expect(b.index).toBe(1);
    const links = triggerLinks(b.doc);
    expect(links.map((l) => l.index)).toEqual([a.index]);
    expect(links[0].items).toEqual([{ kind: 'region', i: 0 }, { kind: 'marker', i: 0 }]);
  });
});

describe('the Mission API reference', () => {
  it('lists the mission host and nothing of the unit script', () => {
    const html = missionApiHtml();
    for (const name of ['Entered', 'spawn', 'objective', 'cutscene', 'SHOWN', 'R_', 'MK_']) expect(html).toContain(name);
    for (const name of ['Detected', 'Spawned', 'moveTo', 'ENEMY']) expect(html).not.toContain(name);
  });
});

describe('a trigger saved from the editor runs', () => {
  it('round-trips through the level file and the director runs it', () => {
    let doc = newLevel(48, 48, 'Round trip');
    doc = addRegion(doc, 4, 4, 8, 8, 'Gate');
    doc = addObjective(doc).doc;
    doc = setObjective(doc, 'objective1', { text: 'Be told', state: 'hidden' });
    doc = addTrigger(doc, 'Start').doc;
    doc = addTrigger(doc, 'Timer').doc;
    doc = setTriggerText(doc, 0, 'let n = 0;\n\non(Start, () => {\n  objective(O_OBJECTIVE1, SHOWN);\n  after(20, 7);\n  n = n + 1;\n});').doc;
    doc = setTriggerText(doc, 1, 'let n = 0;\n\non(Timer, { ids: [7] }, () => {\n  objective(O_OBJECTIVE1, DONE);\n  win();\n});').doc;
    doc = setTriggerMeta(doc, 1, { once: true });
    expect(missionProblems(doc)).toEqual([]);
    const parsed = parseLevel(JSON.parse(serialiseLevel(doc)));
    expect(parsed.errors).toEqual([]);
    const back = parsed.doc!;
    expect(missionOf(back)).toEqual(missionOf(doc));
    expect(triggerRows(back).map((r) => `${r.name}:${r.event}:${r.once}`)).toEqual(['trigger1:Start:false', 'trigger2:Timer:true']);
    const build = createLevelMatch(back);
    const d = new MissionDirector(back, build);
    expect(d.problems).toEqual([]);
    const states = (): string => d.objectives.map((o) => `${o.key}:${o.state}`).join(' ');
    expect(states()).toBe('objective1:hidden');
    for (let i = 0; i < 4; i++) {
      build.sim.step();
      d.step(true);
      build.sim.commit();
    }
    expect(states()).toBe('objective1:shown');
    expect(d.outcome).toBe('none');
    for (let i = 0; i < 40; i++) {
      build.sim.step();
      d.step(true);
      build.sim.commit();
    }
    expect(states()).toBe('objective1:done');
    expect(d.outcome).toBe('won');
  });
});
