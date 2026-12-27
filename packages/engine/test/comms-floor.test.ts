import { describe, expect, it } from 'vitest';
import { createLevelMatch, CUE_LIMITS, LEVEL_FORMAT, LEVEL_VERSION, MissionDirector, parseClientMessage, parseLevel, serialiseLevel, writeMissionScript, type CommsEntry, type Cue, type LevelDoc } from '../src';
import { setString } from '../../client/src/leveleditor/strings';

type Comms = Extract<Cue, { kind: 'comms' }>;

/** A small open level with one named unit of the player's and the given triggers, run a tick at a time as the server does. */
function start(script: string, triggers: { name: string }[] = [], _objectives: [] = [], extra: Partial<LevelDoc> = {}) {
  const doc: LevelDoc = {
    format: LEVEL_FORMAT, version: LEVEL_VERSION, seed: 9,
    meta: { name: 'Floor', briefing: { title: 'Floor', story: [], objectives: [], tips: [] } },
    terrain: { width: 40, height: 32, rows: Array.from({ length: 32 }, () => '0'.repeat(40)) },
    features: [],
    factions: [{ slot: 1, name: 'You', colour: 0x4ea1ff, kind: 'player', team: 0, matter: 0, start: { type: 'none' } }],
    objects: [{ type: 'unit', owner: 1, class: 'Scout', x: 6, y: 6, hp: 100, energy: 100, name: 'Hero' }],
    regions: [], markers: [], paths: [], classes: [], fog: false,
    victory: { type: 'script' }, defeat: { type: 'eliminate' },
    triggers: writeMissionScript({ script, triggers: triggers.map((t) => ({ name: t.name, enabled: true, once: false })), objectives: [] }),
    strings: {},
    ...extra,
  };
  const parsed = parseLevel(JSON.parse(serialiseLevel(doc)));
  expect(parsed.errors).toEqual([]);
  const build = createLevelMatch(parsed.doc!);
  const d = new MissionDirector(parsed.doc!, build);
  const sim = build.sim;
  const run = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) {
      if (!d.scenePaused) sim.step();
      d.step();
      sim.commit();
    }
  };
  const v = (name: string): number => d.fs!.mem[d.program!.varNames.indexOf(name)];
  const entity = (name: string): number => build.named.get(name)!;
  return { d, sim, run, v, entity };
}

const names = ['A1', 'A2', 'A3', 'B1', 'B2', 'C1'];
const strings = Object.fromEntries(names.map((n) => [n.toLowerCase(), { speaker: n[0], text: n }]));

/** One trigger per entry, each on its own timer id (`fire` starts them by hand too). */
const script = (...bodies: string[]): string => bodies.map((b, i) => `on(Timer, { ids: [${i + 1}] }, () => {\n${b}\n});`).join('\n');
const setup = (...bodies: string[]) => {
  const t = start(`let done = 0;\n${script(...bodies)}`, bodies.map((_, i) => ({ name: `t${i + 1}` })), [], { strings });
  t.run(1);
  const seen: Comms[] = [];
  const run = (n: number): void => {
    for (let i = 0; i < n; i++) {
      t.run(1);
      seen.push(...(t.d.cues.splice(0).filter((c) => c.kind === 'comms') as Comms[]));
    }
  };
  const fire = (i: number, n = 1): void => {
    expect(t.d.fire(`t${i}`)).toBe(true);
    run(n);
  };
  /** What was sent since the last call, silent lines in brackets. */
  const heard = (): string[] => seen.splice(0).map((c) => (c.silent ? `(${c.text})` : c.text));
  return { ...t, run, fire, heard, seen };
};
const log = (t: { d: { commsLog: CommsEntry[] } }): string[] => t.d.commsLog.map((e) => (e.cut ? `${e.text}!` : e.text));

describe('who talks when', () => {
  it('a line from another run cuts a BOTTOM line off, and the rest of that conversation goes out silent first', () => {
    const t = setup('comms(S_A1, BOTTOM, 30);\ncomms(S_A2, BOTTOM, 30);\nwait(5);\ncomms(S_A3, BOTTOM, 30);', 'comms(S_B1, BOTTOM, 30);');
    t.fire(1);
    expect(t.heard()).toEqual(['A1']);
    t.fire(2);
    expect(t.seen.map((c) => c.ticks)).toEqual([0, 30]);
    expect(t.heard()).toEqual(['(A2)', 'B1']);
    // A later BOTTOM line of the cut run is silent too, even after B has finished.
    t.run(40);
    expect(t.heard()).toEqual(['(A3)']);
    expect(log(t)).toEqual(['A1!', 'A2!', 'B1', 'A3!']);
  });

  it('lines of one run play in order; two firings of one handler are two runs', () => {
    const t = setup('comms(S_A1, BOTTOM, 10);\ncomms(S_A2, BOTTOM, 10);');
    t.fire(1, 25);
    expect(t.heard()).toEqual(['A1', 'A2']);
    t.fire(1);
    t.fire(1);
    expect(t.heard()).toEqual(['A1', '(A2)', 'A1']);
  });

  it('a later CRITICAL line of an interrupted run is still spoken', () => {
    const t = setup('comms(S_A1, BOTTOM, 30);\nwait(5);\ncomms(S_A2, CRITICAL, 30);', 'comms(S_B1, BOTTOM, 30);');
    t.fire(1);
    t.fire(2, 10);
    expect(t.heard()).toEqual(['A1', 'B1', 'A2']);
    expect(log(t)).toEqual(['A1!', 'B1!', 'A2']);
  });

  it.each(['CRITICAL', 'MODAL'])('new lines wait for a %s line; critical ones play in order and only the newest BOTTOM run is spoken', (mode) => {
    const t = setup(`comms(S_A1, ${mode}, 10);`, 'comms(S_B1, CRITICAL, 10);', 'comms(S_B2, BOTTOM, 10);', 'comms(S_C1, BOTTOM, 10);', 'comms(S_A2, CRITICAL, 10);');
    for (const i of [1, 2, 3, 4, 5]) t.fire(i);
    t.run(40);
    // B2 is silenced by the newer C1, which is silenced by the critical A2 from another run.
    expect(t.heard()).toEqual(['A1', '(B2)', '(C1)', 'B1', 'A2']);
    t.fire(1);
    t.fire(3);
    t.fire(4, 30);
    expect(t.heard()).toEqual(['A1', '(B2)', 'C1']);
  });

  it('mixed conversations: a waiting critical line survives a cut, plays after the new BOTTOM line, and order is kept', () => {
    const t = setup('comms(S_A1, BOTTOM, 20);\ncomms(S_A2, CRITICAL, 20);\ncomms(S_A3, BOTTOM, 20);', 'comms(S_B1, BOTTOM, 20);\ncomms(S_B2, BOTTOM, 20);');
    t.fire(1);
    t.fire(2);
    t.run(80);
    expect(t.heard()).toEqual(['A1', '(A3)', 'B1', 'A2', 'B2']);
  });

  it('a new critical line waits behind one already waiting, even while it cuts a BOTTOM line', () => {
    const t = setup('comms(S_A1, BOTTOM, 20);\ncomms(S_A2, CRITICAL, 20);', 'comms(S_B1, BOTTOM, 20);', 'comms(S_C1, CRITICAL, 20);');
    t.fire(1);
    t.fire(2);
    t.fire(3, 60);
    expect(t.heard()).toEqual(['A1', 'B1', 'A2', 'C1']);
  });

  it('commsWait lasts the line, and ends at once when it is cut off or never spoken', () => {
    const t = setup('commsWait(S_A1, BOTTOM, 100);\ndone = done + 1;\ncommsWait(S_A2, BOTTOM, 100);\ndone = done + 1;', 'comms(S_B1, BOTTOM, 20);', 'commsWait(S_C1, CRITICAL, 15);\ndone = done + 10;');
    t.fire(1, 5);
    expect(t.v('done')).toBe(0);
    t.fire(2, 3);
    expect(t.v('done')).toBe(2);
    expect(t.heard()).toEqual(['A1', 'B1', '(A2)']);
    t.run(30);
    t.fire(3, 14);
    expect(t.v('done')).toBe(2);
    t.run(2);
    expect(t.v('done')).toBe(12);
  });

  it('a waiting commsWait ends at once when a newer run silences it', () => {
    const t = setup('comms(S_A1, CRITICAL, 50);', 'commsWait(S_B1, BOTTOM, 50);\ndone = 1;', 'comms(S_C1, BOTTOM, 10);');
    t.fire(1);
    t.fire(2, 3);
    expect(t.v('done')).toBe(0);
    t.fire(3, 2);
    expect(t.v('done')).toBe(1);
  });

  it('the win waits only for its own critical lines, not for stale ones', () => {
    const chatter = ['A1', 'A2', 'A3', 'B1'].map((n) => `comms(S_${n}, BOTTOM, 100);`).join('\n');
    const t = setup(chatter, 'comms(S_B2, CRITICAL, 10);\ncommsWait(S_C1, CRITICAL, 10);\nwin();');
    t.fire(1);
    t.fire(2, 18);
    expect(t.d.outcome).toBe('none');
    t.run(5);
    expect(t.d.outcome).toBe('won');
  });

  it('speaking() is 1 while a line is on show or waiting', () => {
    const t = setup('comms(S_A1, BOTTOM, 10);\ncomms(S_A2, BOTTOM, 10);', 'done = speaking() + 10;');
    t.fire(2);
    expect(t.v('done')).toBe(10);
    t.fire(1, 15);
    t.fire(2);
    expect(t.v('done')).toBe(11);
    t.run(20);
    t.fire(2);
    expect(t.v('done')).toBe(10);
  });

  it('silent lines cost no cue budget, a full queue sends the overflow silent, and a flood is bounded', () => {
    const many = (n: number) => Array.from({ length: n }, () => 'comms(S_A2, BOTTOM, 10);').join('\n');
    const t = setup(`comms(S_A1, BOTTOM, 10);\n${many(11)}\nsound(SND_PING);`, many(60));
    t.fire(1);
    expect(t.heard()).toEqual(['A1', '(A2)', '(A2)', '(A2)']);
    t.run(200);
    expect(t.heard()).toHaveLength(8);
    expect(t.d.commsLog).toHaveLength(12);
    t.fire(2);
    expect(t.heard().filter((s) => s.startsWith('('))).toHaveLength(16);
  });

  it('a line that finds the tick\'s cues used up goes out on the next, and can still be cut before it does', () => {
    const sounds = Array.from({ length: CUE_LIMITS.perTick }, () => 'sound(SND_PING);').join('\n');
    const t = setup(`${sounds}\ncommsWait(S_A1, BOTTOM, 10);\ndone = 1;`, 'comms(S_B1, BOTTOM, 10);');
    t.fire(1);
    expect(t.heard()).toEqual([]);
    t.run(1);
    expect(t.heard()).toEqual(['A1']);
    t.run(30);
    expect(t.v('done')).toBe(1);
    t.d.fire('t1');
    t.d.fire('t2');
    t.run(3);
    expect(t.heard()).toEqual(['(A1)', 'B1']);
  });

  it('every dev message is a run of its own', () => {
    const t = setup();
    for (const [text, mode] of [['one', 0], ['two', 0], ['three', 2], ['four', 0]] as const) t.d.devComms('Dev', text, undefined, mode, 10);
    t.run(30);
    expect(t.heard()).toEqual(['one', 'two', 'three', 'four']);
    expect(log(t)).toEqual(['one!', 'two!', 'three', 'four']);
  });

  it('gives the same cues in two identical runs', () => {
    const play = () => {
      const t = setup('comms(S_A1, BOTTOM, 20);\ncomms(S_A2, CRITICAL, 10);\nwait(3);\ncommsWait(S_A3, BOTTOM);', 'comms(S_B1, BOTTOM);\ncomms(S_B2, BOTTOM);');
      t.fire(1, 4);
      t.fire(2, 7);
      t.fire(1, 2);
      t.fire(2, 200);
      return JSON.stringify([t.seen, t.d.commsLog]);
    };
    expect(play()).toBe(play());
  });
});

describe('comms history, voice and help', () => {
  const extra = {
    strings: {
      v: { speaker: 'Pip', text: 'Recorded.', help: 'Press [key orderAttack].', voice: { tag: 'pip.ready_1', ms: 2450 } },
      short: { speaker: 'Pip', text: 'Short.', voice: { tag: 'pip.short', ms: 100 } },
      plain: { speaker: 'Command', text: 'Said aloud.' },
    },
  };

  it('times a voiced line by its recording unless the script gives ticks, and the cue and history carry voice and help', () => {
    const t = start('on(Start, () => {\n  comms(S_V, CRITICAL);\n  comms(S_SHORT, CRITICAL);\n  comms(S_V, CRITICAL, 12);\n});', [{ name: 'one' }], [], extra);
    const seen: Cue[] = [];
    for (let i = 0; i < 60; i++) {
      t.run(1);
      seen.push(...t.d.cues.splice(0));
    }
    expect(seen).toMatchObject([{ ticks: 35, voice: 'pip.ready_1', help: 'Press [key orderAttack].', mode: 'critical' }, { ticks: 11 }, { ticks: 12 }]);
    expect(t.d.commsLog[0]).toMatchObject({ kind: 'line', speaker: 'Pip', voice: 'pip.ready_1', help: 'Press [key orderAttack].' });
  });

  it('keeps say lines and hints, and only the last commsLog messages', () => {
    const t = start('on(Start, () => {\n  hint(S_PLAIN);\n  say(S_PLAIN);\n});', [{ name: 'one' }], [], extra);
    t.run(3);
    expect(t.d.commsLog).toMatchObject([{ kind: 'hint', speaker: '', text: 'Said aloud.' }, { kind: 'line', speaker: 'Command' }]);
    expect(t.d.commsLog[0].id).toBeLessThan(t.d.commsLog[1].id);
    for (let i = 0; i < CUE_LIMITS.commsLog + 5; i++) {
      t.d.devComms('Dev', `n${i}`, undefined, 0, 10);
      t.run(1);
    }
    expect(t.d.commsLog).toHaveLength(CUE_LIMITS.commsLog);
    expect(t.d.commsLog.at(-1)!.text).toBe(`n${CUE_LIMITS.commsLog + 4}`);
  });

  it('parses help and voice, warns about bad ones, and keeps them through serialising and the editor', () => {
    const t = start('', [], [], extra);
    const doc = parseLevel(JSON.parse(serialiseLevel(t.d.doc))).doc!;
    expect(doc.strings).toEqual(extra.strings);
    expect(serialiseLevel(doc)).toBe(serialiseLevel(t.d.doc));
    const edited = setString(doc, 'v', { text: 'New words.' });
    expect(edited.strings.v).toEqual({ ...extra.strings.v, text: 'New words.' });
    expect(setString(doc, 'v', { help: '' }).strings.v.help).toBeUndefined();
    expect(setString(doc, 'v', { voice: undefined }).strings.v.voice).toBeUndefined();
    expect(setString(doc, 'v', {})).toBe(doc);

    const bad = [{ tag: 'Nope', ms: 500 }, { tag: '../x', ms: 500 }, { tag: 'a'.repeat(81), ms: 500 }, { tag: 'ok', ms: 99 }, { tag: 'ok', ms: 60_001 }, { tag: 'ok', ms: 1.5 }, { tag: 'ok' }, 'ok'];
    for (const voice of bad) {
      const raw = JSON.parse(serialiseLevel(doc)) as LevelDoc & { strings: Record<string, Record<string, unknown>> };
      raw.strings.v.voice = voice as never;
      raw.strings.v.help = 7 as never;
      const out = parseLevel(raw);
      expect(out.doc!.strings.v.voice, JSON.stringify(voice)).toBeUndefined();
      expect(out.doc!.strings.v.help).toBeUndefined();
      expect(out.warnings.filter((w) => w.startsWith('strings: "v"'))).toHaveLength(2);
    }
    const long = JSON.parse(serialiseLevel(doc));
    long.strings.v.help = 'x'.repeat(5000);
    expect(parseLevel(long).doc!.strings.v.help).toHaveLength(2000);
  });
});

describe('point', () => {
  it('adds one overlay per part of the screen, within the overlay cap, cleared like any other', () => {
    const t = start('let a = 0;\nlet b = 0;\non(Start, () => {\n  const x = point(UI_UNITS);\n  a = x;\n  const y = point(UI_UNITS);\n  b = y;\n  point(UI_DOCS);\n  point(99);\n});\non(Timer, () => {\n  clearOverlay(a);\n});', [{ name: 'one' }, { name: 'two' }]);
    t.run(2);
    expect(t.d.problems).toEqual([]);
    expect(t.v('a')).toBeGreaterThan(0);
    expect(t.v('b')).toBe(t.v('a'));
    expect(t.d.overlays).toMatchObject([{ id: t.v('a'), x: 0, y: 0, w: 0, h: 0, unit: -1, ui: 'units' }, { ui: 'docs' }]);
    t.d.fire('two');
    t.run(2);
    expect(t.d.overlays.map((o) => o.ui)).toEqual(['docs']);
    for (let part = 0; part < 16; part++) t.d.point(part);
    expect(t.d.overlays).toHaveLength(8);
  });
});

describe('Interface event', () => {
  const make = () => {
    const t = start(
      'let n = 0;\nlet last = 0;\nlet opened = 0;\nlet hero = 0;\non(Interface, (action, part, unit) => {\n  n = n + 1;\n  last = action * 10000 + (part + 1) * 100 + (unit + 1);\n});\non(Interface, { action: ACT_OPEN, part: UI_COMMS }, () => {\n  opened = opened + 1;\n});\non(Interface, { action: ACT_SELECT, unit: U_HERO }, () => {\n  hero = hero + 1;\n});',
      [{ name: 'any' }, { name: 'open' }, { name: 'hero' }],
    );
    t.run(2);
    expect(t.d.problems).toEqual([]);
    const e = t.entity('Hero');
    const owner = t.sim.unit.f.owner[e];
    return { ...t, e, owner };
  };

  it('raises with the action, part and named unit, filtered by the settings', () => {
    const t = make();
    expect(t.d.uiUsed(t.owner, 'open', 'comms')).toBe(true);
    t.run(1);
    expect([t.v('opened'), t.v('last')]).toEqual([1, 500]);
    expect(t.d.uiUsed(t.owner, 'select', undefined, t.e)).toBe(true);
    t.run(1);
    expect(t.v('hero')).toBe(1);
    expect(t.v('last') % 100).toBeGreaterThan(0);
    t.d.uiUsed(t.owner, 'rally');
    t.run(1);
    expect([t.v('n'), t.v('last'), t.v('opened'), t.v('hero')]).toEqual([3, 50000, 1, 1]);
  });

  it('ignores a unit the player does not own or that does not exist, and unknown names', () => {
    const t = make();
    for (const unit of [-1, 1.5, 1e9, t.sim.world.capacity, 4000]) expect(t.d.uiUsed(t.owner, 'select', undefined, unit)).toBe(false);
    expect(t.d.uiUsed(t.owner + 1, 'select', undefined, t.e)).toBe(false);
    expect(t.d.uiUsed(t.owner, 'nonsense' as never)).toBe(false);
    expect(t.d.uiUsed(t.owner, 'open', 'nowhere' as never)).toBe(false);
    t.run(3);
    expect(t.v('n')).toBe(0);
  });

  it('takes 4 a step from a queue of 8 and drops the rest', () => {
    const t = make();
    let taken = 0;
    for (let i = 0; i < 100; i++) if (t.d.uiUsed(t.owner, 'camera')) taken++;
    expect(taken).toBe(8);
    t.run(1);
    expect(t.v('n')).toBe(4);
    t.run(5);
    expect(t.v('n')).toBe(8);
    const none = start('');
    expect(none.d.uiUsed(t.owner, 'camera')).toBe(false);
  });

  it('parses the client message strictly', () => {
    const parse = (m: object) => parseClientMessage({ t: 'uiUsed', ...m });
    expect(parse({ action: 'open', part: 'comms', unit: 3 })).toEqual({ t: 'uiUsed', action: 'open', part: 'comms' });
    expect(parse({ action: 'select', part: 'comms', unit: 3 })).toEqual({ t: 'uiUsed', action: 'select', unit: 3 });
    expect(parse({ action: 'camera', extra: 'x' })).toEqual({ t: 'uiUsed', action: 'camera' });
    for (const m of [{}, { action: 'x' }, { action: 1 }, { action: '__proto__' }, { action: 'open', part: 'x' }, { action: 'open', part: 0 }, { action: 'select', unit: -1 }, { action: 'select', unit: 1.5 }, { action: 'select', unit: '3' }, { action: 'select', unit: null }, { action: 'select', unit: NaN }]) {
      expect(parse(m), JSON.stringify(m)).toBeNull();
    }
  });
});
