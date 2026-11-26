import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  FLOW_HOST,
  makeBlockTable,
  makeEventTable,
  MISSION_CONSTANT_DOCS,
  MISSION_HOST,
  missionHostFor,
  type EventDef,
  type FlowHost,
  type HostApi,
} from '@wst/engine';
import { completionsFor, editorNames, placeAt, problemsOf } from '../src/editor';
import { FlowDocument } from '../src/flow/FlowDocument';
import { addBlock, addHandler, newEventName, ownEvents, setEmitEvent } from '../src/flow/graphOps';
import { buildGraph } from '../src/flow/graphModel';
import { paletteItems } from '../src/flow/palette';
import { apiGroups, apiIndexRows, blockRows, constantRows, eventRows } from '../src/hostDocs';
import { graphOf } from '../src/docsGraph';

/** A toy host with one event, two calls, one constant and no blocks: nothing of the unit or mission scripts. */
const TOY_EVENT: EventDef = { id: 20, name: 'Ring', params: ['who'], config: [], multi: true, doc: 'The bell rang.' };
const toyApi: HostApi<unknown> = [
  { name: 'greet', argc: 1, kind: 'action', cost: 1, group: 'Toy', args: ['who'], doc: 'Says hello.', fn: () => 0 },
  { name: 'bell', argc: 0, kind: 'query', cost: 1, group: 'Toy', args: [], doc: 'Is the bell ringing.', fn: () => 0 },
];
const toy: FlowHost = { api: toyApi, constants: new Map([['GO', 3]]), events: makeEventTable([TOY_EVENT], false), blocks: makeBlockTable([]) };

const labels = (host: FlowHost, text = 'on(', docs?: Parameters<typeof editorNames>[1]): string[] => {
  const state = EditorState.create({ doc: text });
  const result = completionsFor(editorNames(host, docs))(new CompletionContext(state, text.length, true));
  return (result && 'options' in result ? result.options : []).map((o) => o.label);
};

const UNIT_ONLY = ['fire', 'Detected', 'Spawned', 'ENEMY', 'moveTo'];
const MISSION_ONLY = ['spawn', 'Entered', 'Start', 'objective', 'SHOWN'];

describe('text editor per host: autocomplete', () => {
  it('a toy host lists only its own names', () => {
    const all = labels(toy, 'let a = 0;\nb');
    expect(all).toContain('greet');
    expect(all).toContain('GO');
    expect(all).toContain('on(Ring');
    for (const name of [...UNIT_ONLY, ...MISSION_ONLY.filter((n) => n !== 'spawn' && n !== 'Start')]) expect(all.some((l) => l === name || l === `${name}(` || l === `on(${name}`)).toBe(false);
    expect(all.some((l) => l.startsWith('use '))).toBe(false);
    expect(labels(toy, 'on(R')).toEqual(['Ring']);
  });

  it('the mission host lists its own events, calls and constants, and none of the unit script', () => {
    const all = labels(MISSION_HOST, 'x', MISSION_CONSTANT_DOCS);
    expect(all).toEqual(expect.arrayContaining(['spawn', 'objective', 'SHOWN', 'on(Entered', 'on(Start']));
    for (const name of ['fire', 'moveTo', 'Detected', 'Spawned', 'ENEMY', 'use HarvestLoop']) expect(all.some((l) => l.startsWith(name) || l === `on(${name}`)).toBe(false);
    expect(labels(MISSION_HOST, 'on(E')).toEqual(MISSION_HOST.events!.defs.map((e) => e.name));
    expect(labels(MISSION_HOST, 'on(Entered, { r')).toEqual(expect.arrayContaining(['region', 'faction']));
  });

  it('the unit host is unchanged and has no mission name', () => {
    const all = labels(FLOW_HOST, 'x');
    expect(all).toEqual(expect.arrayContaining(['ENEMY', 'on(Detected', 'use HarvestLoop']));
    for (const name of ['objective', 'SHOWN', 'on(Entered', 'on(Start', 'spawn']) expect(all).not.toContain(name);
    expect(labels(FLOW_HOST, 'on(D')).toContain('Detected');
  });

  it("a level's own names are offered with the host that has them", () => {
    const host = missionHostFor(new Map([...MISSION_HOST.constants, ['R_NORTH_GATE', 0], ['MK_SPAWN_A', 1]]));
    expect(labels(host, 'x', MISSION_CONSTANT_DOCS)).toEqual(expect.arrayContaining(['R_NORTH_GATE', 'MK_SPAWN_A', 'SHOWN']));
    expect(labels(MISSION_HOST, 'x', MISSION_CONSTANT_DOCS)).not.toContain('R_NORTH_GATE');
    expect(editorNames(host, MISSION_CONSTANT_DOCS).constantDocs.get('R_NORTH_GATE')?.value).toBe(0);
  });

  it('where the cursor is depends on the host', () => {
    expect(placeAt('on(Entered, { re', MISSION_HOST).kind).toBe('config');
    expect(placeAt('on(Entered, { re').kind).toBe('code');
    expect(placeAt('on(Detected, { ra', MISSION_HOST).kind).toBe('code');
    expect(placeAt('on(Detected, { ra').kind).toBe('config');
  });
});

describe('text editor per host: lint', () => {
  const docFor = (host: FlowHost, text: string) => {
    const d = new FlowDocument(host);
    d.loadText(text);
    return d;
  };

  it('a name of another host is a problem, a name of its own is not', () => {
    expect(problemsOf(docFor(toy, 'on(Ring, (who) => {\n  greet(who);\n});\n'), undefined)).toEqual([]);
    expect(problemsOf(docFor(toy, 'on(Idle, () => {\n  greet(1);\n});\n'), undefined).length).toBeGreaterThan(0);
    expect(problemsOf(docFor(MISSION_HOST, 'on(Start, () => {\n  win();\n});\n'), undefined)).toEqual([]);
    expect(problemsOf(docFor(MISSION_HOST, 'on(Start, () => {\n  fire(0);\n});\n'), undefined).length).toBeGreaterThan(0);
    expect(problemsOf(docFor(FLOW_HOST, 'on(Idle, () => {\n  win();\n});\n'), undefined).length).toBeGreaterThan(0);
  });

  it('a level constant passes the check only on the host that has it', () => {
    const text = 'on(Start, () => {\n  ping(MK_GATE);\n});\n';
    expect(problemsOf(docFor(MISSION_HOST, text), undefined).length).toBeGreaterThan(0);
    expect(problemsOf(docFor(missionHostFor(new Map([...MISSION_HOST.constants, ['MK_GATE', 2]])), text), undefined)).toEqual([]);
  });
});

describe('graph per host', () => {
  const names = (items: { label: string }[]) => items.map((i) => i.label);
  const empty = new Set<string>();

  it('the palette of a toy host has only its events and calls and no blocks or own events', () => {
    const items = paletteItems(toy, [], empty);
    expect(items.filter((i) => i.group === 'Events').map((i) => i.label)).toEqual(['Ring']);
    expect(items.some((i) => i.group === 'Blocks')).toBe(false);
    expect(items.some((i) => i.group === 'Your events')).toBe(false);
    expect(names(items)).toEqual(expect.arrayContaining(['greet(who)', 'bell()']));
    expect(names(items).some((l) => /^(fire|moveTo)\(/.test(l) || l === 'Detected')).toBe(false);
  });

  it('the palette of the mission host has the mission events and calls only', () => {
    const items = paletteItems(MISSION_HOST, [], empty);
    expect(items.filter((i) => i.group === 'Events').map((i) => i.label)).toEqual(MISSION_HOST.events!.defs.map((e) => e.name));
    expect(items.some((i) => i.group === 'Blocks' || i.group === 'Your events')).toBe(false);
    expect(names(items)).toEqual(expect.arrayContaining(['win()', 'objective(objective, state)']));
    expect(names(items).some((l) => /^(fire|moveTo)\(/.test(l) || l === 'Detected')).toBe(false);
  });

  it('the unit palette has no mission name', () => {
    const items = paletteItems(FLOW_HOST, [], empty);
    expect(items.filter((i) => i.group === 'Events').map((i) => i.label)).toContain('Detected');
    expect(items.some((i) => i.group === 'Blocks')).toBe(true);
    expect(items.some((i) => i.group === 'Your events')).toBe(true);
    expect(names(items).some((l) => l === 'Entered' || /^(win|objective)\(/.test(l))).toBe(false);
  });

  it('operations only know the events and blocks of their host', () => {
    const p = { doc: { handlers: [], vars: [] }, scratch: { chains: [], exprs: [] } } as never;
    expect(() => addHandler(p, 'Detected', MISSION_HOST)).toThrow(/Unknown event/);
    expect(() => addHandler(p, 'entered')).toThrow(/Unknown event/);
    expect(addHandler(p, 'Entered', MISSION_HOST).program.doc.handlers[0].event).toBe('Entered');
    expect(() => addHandler(p, 'MyEvent', MISSION_HOST)).toThrow(/Unknown event/);
    expect(() => addBlock(p, 'HarvestLoop', MISSION_HOST)).toThrow(/Unknown block/);
    expect(() => addBlock(p, 'HarvestLoop', toy)).toThrow(/Unknown block/);
    expect(ownEvents(p, MISSION_HOST)).toEqual([]);
    expect(newEventName(p, MISSION_HOST)).toBe('MyEvent');
    expect(() => setEmitEvent(p, 'x', 'MyEvent', MISSION_HOST)).toThrow(/not a valid event name/);
  });

  it('buildGraph shows an own event only for a host whose table allows them', () => {
    const doc = new FlowDocument(toy);
    doc.loadText('on(Ring, (who) => {\n  greet(who);\n});\n');
    const model = buildGraph({ doc: doc.doc, scratch: { chains: [], exprs: [] } }, toy);
    const ring = model.nodes.find((n) => n.title === 'Ring')!;
    expect(ring.subtitle).toBe('event');
    expect(ring.doc).toBe('The bell rang.');
  });

  it('the static graph of a program renders on its own host', () => {
    const r = graphOf('on(Start, () => {\n  win();\n});\n', undefined, MISSION_HOST);
    expect(r.errors).toEqual([]);
    expect(r.html).toContain('Start');
    expect(graphOf('on(Start, () => {\n  win();\n});\n').errors.length).toBeGreaterThan(0);
  });
});

describe('docs per host', () => {
  it('the toy host documents only itself', () => {
    expect(eventRows(toy)).toContain('Ring');
    expect(eventRows(toy)).not.toContain('Detected');
    expect(blockRows(toy)).toBe('');
    expect(apiGroups(toy)).toEqual(['Toy']);
    expect(apiIndexRows(toy)).toContain('greet');
    expect(apiIndexRows(toy)).not.toContain('moveTo');
    expect(constantRows(toy)).toContain('GO');
    expect(constantRows(toy)).not.toContain('ENEMY');
  });

  it('the mission host documents the mission script and nothing of the unit script', () => {
    expect(eventRows(MISSION_HOST)).toContain('Entered');
    expect(eventRows(MISSION_HOST)).not.toContain('Detected');
    expect(blockRows(MISSION_HOST)).toBe('');
    expect(apiGroups(MISSION_HOST)).toEqual(expect.arrayContaining(['World', 'Mission', 'Scene']));
    expect(apiIndexRows(MISSION_HOST)).toContain('objective');
    expect(apiIndexRows(MISSION_HOST)).not.toContain('moveTo');
    expect(constantRows(MISSION_HOST, MISSION_CONSTANT_DOCS)).toContain('SHOWN');
    expect(constantRows(MISSION_HOST, MISSION_CONSTANT_DOCS)).not.toContain('ENEMY');
  });

  it('the unit host documents no mission name', () => {
    expect(eventRows(FLOW_HOST)).toContain('Detected');
    expect(eventRows(FLOW_HOST)).not.toContain('Entered');
    expect(blockRows(FLOW_HOST)).toContain('HarvestLoop');
    expect(apiIndexRows(FLOW_HOST)).not.toContain('objective');
    expect(constantRows(FLOW_HOST)).toContain('ENEMY');
    expect(constantRows(FLOW_HOST)).not.toContain('SHOWN');
  });
});
