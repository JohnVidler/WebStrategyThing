import { describe, expect, it, vi } from 'vitest';
import {
  callSyntax,
  FLOW_HOST,
  hostBlocks,
  hostEvents,
  MISSION_CONSTANT_DOCS,
  MISSION_HOST,
  SCRIPT_CONSTANT_DOCS,
  STARTER_CLASSES,
  UNIT_API,
  type FlowHost,
} from '@wst/engine';
import { completionOptions, type ConstantDocs } from '../src/editor';
import { paletteItems } from '../src/flow/graphView';
import { apiGroupHtml, apiGroups, apiIndexHtml, blockRowsHtml, constantsTableHtml, eventRowsHtml } from '../src/hostDocs';
import { FlowDocument } from '../src/flow/FlowDocument';
import { addBlock, addHandler, newEventName, ownEvents, OpError, renameEvent, setEmitEvent } from '../src/flow/graphOps';
import { emptyScratch, type Program } from '../src/flow/graphOps';

/*
 * The flow editor code takes its host as a parameter. The unit Designer must behave exactly as before (a golden captured before the
 * refactor), and what the editor, the graph palette and the docs offer for a host must name only that host's own things.
 */

import goldenJson from './fixtures/unit-editor-golden.json';

const golden = goldenJson as { pages: Record<string, string>; palette: unknown };
const sha16 = async (text: string): Promise<string> => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);

const labels = (host: FlowHost, constants: ConstantDocs, text = '', word = ''): string[] => completionOptions(host, constants, text, text, word).map((o) => o.label);
const unitNames = new Set(UNIT_API.map((b) => b.name));
const missionOnly = MISSION_HOST.api.filter((b) => !unitNames.has(b.name)).map((b) => b.name);
const unitOnly = FLOW_HOST.api.filter((b) => !MISSION_HOST.api.some((m) => m.name === b.name)).map((b) => b.name);
const unitEventNames = hostEvents(FLOW_HOST).defs.map((e) => e.name).filter((n) => !hostEvents(MISSION_HOST).byName.has(n));
const missionEventNames = hostEvents(MISSION_HOST).defs.map((e) => e.name).filter((n) => !hostEvents(FLOW_HOST).byName.has(n));

describe('unit editor is unchanged', () => {
  it('the graph palette for the unit host matches the pre-refactor output', () => {
    const items = paletteItems(FLOW_HOST, ['a'], new Set(['Idle']), ['Mine'], new Set());
    expect(JSON.parse(JSON.stringify(items))).toEqual(golden.palette);
  });

  it('every pre-existing manual page renders byte for byte the same', async () => {
    const els = new Map<string, { innerHTML: string; scrollIntoView(): void }>();
    const get = (id: string) => (els.has(id) ? els.get(id)! : (els.set(id, { innerHTML: '', scrollIntoView() {} }), els.get(id)!));
    const search = { value: '', oninput: null, focus() {}, setSelectionRange() {} };
    const handlers: Record<string, () => void> = {};
    vi.stubGlobal('location', { hash: '' });
    vi.stubGlobal('window', { addEventListener: (n: string, f: () => void) => (handlers[n] = f), scrollTo() {} });
    vi.stubGlobal('document', { title: '', getElementById: (id: string) => (id === 'nav' ? Object.assign(get('nav'), { querySelector: () => search }) : get(id)), querySelector: () => search });
    await import('../src/docs');
    for (const [href, hash] of Object.entries(golden.pages)) {
      (globalThis.location as { hash: string }).hash = href;
      handlers.hashchange();
      expect(await sha16(get('page').innerHTML), href).toBe(hash);
    }
    vi.unstubAllGlobals();
  });

  it('the unit text editor offers exactly the unit calls, events, blocks and constants', () => {
    const l = labels(FLOW_HOST, SCRIPT_CONSTANT_DOCS);
    for (const b of UNIT_API) expect(l, b.name).toContain(callSyntax(b));
    for (const e of hostEvents(FLOW_HOST).defs) expect(l).toContain(`on(${e.name}`);
    for (const b of hostBlocks(FLOW_HOST).defs) expect(l).toContain(`use ${b.name}`);
    for (const [name] of SCRIPT_CONSTANT_DOCS) expect(l).toContain(name);
  });

  it('a starter program still reads and lints clean through the unit host', () => {
    const doc = new FlowDocument(FLOW_HOST);
    for (const c of STARTER_CLASSES) {
      if (!c.program) continue;
      doc.loadSource(c.program);
      expect(doc.valid, c.name).toBe(true);
    }
  });
});

describe('each host offers only its own names', () => {
  it('has names of its own to tell the hosts apart', () => {
    expect(missionOnly.length).toBeGreaterThan(5);
    expect(unitOnly.length).toBeGreaterThan(5);
    expect(unitEventNames).toContain('Detected');
    expect(missionEventNames).toContain('Start');
  });

  it('autocomplete (code, events and settings places)', () => {
    const unit = labels(FLOW_HOST, SCRIPT_CONSTANT_DOCS).join('\n');
    const mission = labels(MISSION_HOST, MISSION_CONSTANT_DOCS).join('\n');
    const has = (all: string, n: string) => new RegExp(`(^|\\.)${n}(\\(|$)`, 'm').test(all);
    for (const n of missionOnly) expect(has(unit, n), `unit offers ${n}`).toBe(false);
    for (const n of unitOnly) expect(has(mission, n), `mission offers ${n}`).toBe(false);
    for (const e of unitEventNames) expect(mission).not.toContain(`on(${e}`);
    for (const e of missionEventNames) expect(unit).not.toContain(`on(${e}`);
    // After `on(`: only that host's events.
    expect(labels(MISSION_HOST, MISSION_CONSTANT_DOCS, 'on(', 'on(')).toEqual(hostEvents(MISSION_HOST).defs.map((e) => e.name));
    expect(labels(FLOW_HOST, SCRIPT_CONSTANT_DOCS, 'on(', 'on(')).toEqual(hostEvents(FLOW_HOST).defs.map((e) => e.name));
    // Inside a mission event's settings: its settings and the mission constants.
    const cfg = labels(MISSION_HOST, MISSION_CONSTANT_DOCS, 'on(Entered, { ', '');
    expect(cfg).toContain('region');
    expect(cfg).toContain('SHOWN');
    expect(cfg).not.toContain('watch');
    // The mission host has no blocks.
    expect(unit).toContain('use HarvestLoop');
    expect(mission).not.toContain('use ');
  });

  it('the level adds its own constants to the mission host and nothing else', () => {
    const l = labels(MISSION_HOST, [...MISSION_CONSTANT_DOCS, ['R_GATE', 0, 'Region "Gate"']]);
    expect(l).toContain('R_GATE');
    expect(labels(FLOW_HOST, SCRIPT_CONSTANT_DOCS)).not.toContain('R_GATE');
  });

  it('graph palette', () => {
    const items = (host: FlowHost) => paletteItems(host, [], new Set(), [], new Set()).map((i) => i.id);
    const unit = items(FLOW_HOST);
    const mission = items(MISSION_HOST);
    for (const n of missionOnly) {
      expect(mission.some((i) => i.endsWith(`:${n}`)), `mission lacks ${n}`).toBe(true);
      expect(unit.some((i) => i.endsWith(`:${n}`)), `unit has ${n}`).toBe(false);
    }
    for (const n of unitOnly) {
      expect(unit.some((i) => i.endsWith(`:${n}`))).toBe(true);
      expect(mission.some((i) => i.endsWith(`:${n}`)), `mission has ${n}`).toBe(false);
    }
    for (const e of unitEventNames) expect(mission).not.toContain(`ev:${e}`);
    for (const e of missionEventNames) expect(unit).not.toContain(`ev:${e}`);
    // Triggers make up no events of their own and have no blocks.
    expect(mission.filter((i) => i.startsWith('bl:'))).toEqual([]);
    expect(mission).not.toContain('ev:new');
    expect(mission).not.toContain('st:emit:new');
    expect(unit).toContain('ev:new');
  });

  it('graph operations check against the host they are given', () => {
    const empty: Program = { doc: { handlers: [], vars: [], blocks: [] } as never, scratch: emptyScratch };
    expect(addHandler(empty, 'Start', MISSION_HOST).program.doc.handlers).toHaveLength(1);
    expect(() => addHandler(empty, 'Detected', MISSION_HOST)).toThrow(OpError);
    expect(() => addHandler(empty, 'MyEvent', MISSION_HOST)).toThrow(/Unknown event/);
    // A unit program may make up capitalised events of its own; a trigger script may not.
    expect(addHandler(empty, 'MyEvent', FLOW_HOST).program.doc.handlers).toHaveLength(1);
    expect(() => addBlock(empty, 'HarvestLoop', MISSION_HOST)).toThrow(/Unknown block/);
    expect(addBlock(empty, 'HarvestLoop', FLOW_HOST).program.doc.blocks).toHaveLength(1);
    expect(() => setEmitEvent(empty, 'x', 'Start', MISSION_HOST)).toThrow(OpError);
    expect(() => renameEvent(empty, 'A', 'Start', MISSION_HOST)).toThrow(/built-in/);
    expect(ownEvents(empty, MISSION_HOST)).toEqual([]);
    expect(newEventName(empty, FLOW_HOST)).toBe('MyEvent');
  });

  it('docs pages', () => {
    const unitPages = apiGroups(UNIT_API).map((g) => apiGroupHtml(UNIT_API, g)).join('') + apiIndexHtml(UNIT_API, 'api', 'All') + eventRowsHtml(hostEvents(FLOW_HOST)) + blockRowsHtml(hostBlocks(FLOW_HOST), FLOW_HOST) + constantsTableHtml(SCRIPT_CONSTANT_DOCS);
    const missionPages = apiGroups(MISSION_HOST.api).map((g) => apiGroupHtml(MISSION_HOST.api, g)).join('') + apiIndexHtml(MISSION_HOST.api, 'mission/api', 'All') + eventRowsHtml(hostEvents(MISSION_HOST)) + blockRowsHtml(hostBlocks(MISSION_HOST), MISSION_HOST) + constantsTableHtml(MISSION_CONSTANT_DOCS);
    for (const n of missionOnly) {
      expect(missionPages).toContain(`id="${n}"`);
      expect(unitPages).not.toContain(`id="${n}"`);
    }
    for (const n of unitOnly) {
      expect(unitPages).toContain(`id="${n}"`);
      expect(missionPages).not.toContain(`id="${n}"`);
    }
    for (const e of unitEventNames) expect(missionPages).not.toContain(`<code>${e}</code>`);
    for (const e of missionEventNames) expect(unitPages).not.toContain(`<tr id="${e}">`);
    // The calls built recently are documented for scripts.
    for (const n of ['poi', 'say', 'cutscene', 'camera', 'fade']) expect(missionPages).toContain(`id="${n}"`);
  });
});
