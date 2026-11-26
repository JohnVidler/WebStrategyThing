import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeDesignFile, parseDesignFile, SCOUT_CLASS, type BlueprintInfo, type ClientMessage, type DesignEntry } from '@wst/engine';
import { DesignStore, readLibrary } from '../src/designs';
import { campaignStore, Library, LIBRARY_STORE } from '../src/designStores';
import { ClientState } from '../src/state';
import { GAME_VERSION } from '../src/version';

/** M3c phase 1: the library and deck model, the store keys, and what a DesignStore sends and saves. */

const PARTS = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];
const entry = (name: string, extra: Partial<DesignEntry> = {}): DesignEntry => ({ name, parts: PARTS, program: '', retired: false, ...extra });
const scout = (extra: Partial<DesignEntry> = {}): DesignEntry => ({ name: 'Scout', parts: [...SCOUT_CLASS.parts], program: SCOUT_CLASS.program, retired: false, ...extra });

describe('Library', () => {
  it('starts every design of an old file (no deck flags) in the deck', () => {
    const old = { format: 'wst-designs', version: 2, build: '', savedAt: '', classes: [{ name: 'A', parts: PARTS, program: '' }, { name: 'B', parts: PARTS, program: '' }] };
    const lib = Library.fromFile(parseDesignFile(old));
    expect(lib.inDeck().map((d) => d.name)).toEqual(['A', 'B']);
    expect(lib.outOfDeck()).toEqual([]);
  });

  it('moves designs in and out of the deck and removes them', () => {
    const lib = Library.fromEntries([entry('A'), entry('B')]);
    expect(lib.setDeck('A', false)).toBe(true);
    expect(lib.setDeck('Nope', false)).toBe(false);
    expect(lib.inDeck().map((d) => d.name)).toEqual(['B']);
    expect(lib.size).toBe(2);
    expect(lib.remove('A')).toBe(true);
    expect(lib.remove('A')).toBe(false);
    expect(lib.list().map((d) => d.name)).toEqual(['B']);
  });

  it('merges by name: adds and updates, never drops designs the match did not load, and a changed design joins the deck', () => {
    const lib = Library.fromEntries([entry('Kept', { deck: false }), entry('Edited', { deck: false }), entry('Plain')]);
    const r = lib.mergeByName([entry('Plain', { program: 'x' }), entry('Edited', { parts: [...PARTS, 'gun.light'] }), entry('Made')]);
    expect(r.added).toEqual(['Made']);
    expect(r.updated).toEqual(['Plain', 'Edited']);
    expect(lib.get('Kept')).toMatchObject({ deck: false }); // not loaded in the match: untouched, still out of the deck
    expect(lib.get('Edited')).toMatchObject({ deck: true });
    expect(lib.get('Made')).toMatchObject({ deck: true });
    expect(lib.get('Plain')!.program).toBe('x');
    expect(lib.size).toBe(4);
  });

  it('ignores the retired copy of an out-of-deck design that a match holds only because it was left out on purpose', () => {
    const lib = Library.fromEntries([scout({ deck: false })]);
    lib.mergeByName([scout({ retired: true })]);
    expect(lib.get('Scout')).toMatchObject({ deck: false, retired: false });
    lib.mergeByName([scout()]); // the player brought it back in the match
    expect(lib.get('Scout')).toMatchObject({ deck: true });
  });

  it('sends the deck to a match; a starter left out is sent retired, any other left-out design is not sent', () => {
    const lib = Library.fromEntries([entry('Mine'), entry('Shelved', { deck: false }), scout({ deck: false })]);
    const sent = lib.matchEntries();
    expect(sent.map((e) => [e.name, e.retired])).toEqual([['Mine', false], ['Scout', true]]);
    expect(sent.every((e) => !('deck' in e))).toBe(true);
    expect(lib.get('Scout')).toMatchObject({ deck: false, retired: false }); // the library itself is unchanged
    expect(lib.get('Shelved')).toBeDefined();
  });

  it('keeps flags through a download and upload', () => {
    const lib = Library.fromEntries([entry('A'), entry('B', { deck: false })]);
    const back = Library.fromFile(parseDesignFile(JSON.parse(JSON.stringify(lib.toFile('g')))));
    expect(back.list().map((d) => [d.name, d.deck])).toEqual([['A', true], ['B', false]]);
  });

  it('syncFrom keeps flags by name and puts new names in the deck', () => {
    const lib = Library.fromEntries([entry('A', { deck: false })]);
    lib.syncFrom([entry('A', { program: 'p' }), entry('New')]);
    expect(lib.list().map((d) => [d.name, d.deck])).toEqual([['A', false], ['New', true]]);
  });
});

describe('store keys', () => {
  it('keeps the library key and gives each campaign its own', () => {
    expect(LIBRARY_STORE.key).toBe('wst-designs');
    expect(campaignStore('first-steps_2')).toMatchObject({ kind: 'campaign', key: 'wst-campaign-designs-first-steps_2', campaign: 'first-steps_2' });
  });

  it('refuses a campaign id that is not a plain id', () => {
    for (const bad of ['', 'a b', '../x', 'a/b', 'x'.repeat(41), 'é', '__proto__ ', undefined as unknown as string]) expect(() => campaignStore(bad)).toThrow();
  });
});

describe('DesignStore with the deck', () => {
  const storage: Record<string, string> = {};
  const noMessage = { t: 'designsLoaded' as const, reason: 'session' as const, defined: 0, updated: 0, retired: 0, errors: [] as string[] };
  beforeEach(() => {
    vi.useFakeTimers();
    for (const k of Object.keys(storage)) delete storage[k];
    vi.stubGlobal('localStorage', { getItem: (k: string) => storage[k] ?? null, setItem: (k: string, v: string) => void (storage[k] = v), removeItem: (k: string) => void delete storage[k] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const info = (id: number, name: string, parts: readonly string[], extra: Partial<BlueprintInfo> = {}): BlueprintInfo => ({ id, owner: 1, name, parts, retired: false, ...extra });
  const matchState = (campaign = false, mineParts: readonly string[] = PARTS): ClientState => {
    const state = new ClientState();
    state.myId = 1;
    state.campaign = campaign;
    state.blueprints.register(info(0, 'Scout', SCOUT_CLASS.parts));
    state.blueprints.register(info(1, 'Mine', mineParts));
    state.programs.set(0, SCOUT_CLASS.program);
    state.programs.set(1, '');
    return state;
  };
  const save = (entries: DesignEntry[], key = 'wst-designs') => void (storage[key] = JSON.stringify(makeDesignFile(entries, GAME_VERSION)));
  const stored = (key = 'wst-designs') => parseDesignFile(JSON.parse(storage[key]!));

  it('loads an old saved set into a match as before, with every design in the deck', async () => {
    const old = makeDesignFile([entry('Mine'), scout()], GAME_VERSION);
    storage['wst-designs'] = JSON.stringify({ ...old, version: 2, classes: old.classes.map(({ deck: _deck, ...rest }) => rest) });
    expect(readLibrary()!.inDeck().map((d) => d.name)).toEqual(['Mine', 'Scout']);
    const sent: ClientMessage[] = [];
    const state = matchState(false, [...PARTS, 'gun.light']); // differs from the saved set, so a load is needed
    const designs = new DesignStore(state, { send: (m) => sent.push(m), notify: () => undefined });
    designs.onClassesChanged();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveLength(1);
    const msg = sent[0] as Extract<ClientMessage, { t: 'loadDesigns' }>;
    expect(msg.classes.map((c) => [c.name, c.retired])).toEqual([['Mine', false], ['Scout', false]]);
  });

  it('does not send a design out of the deck, keeps it in the library after the match autosaves, and does not retire it there', async () => {
    save([entry('Mine'), entry('Shelved', { deck: false, program: '' }), scout({ deck: false })]);
    const sent: ClientMessage[] = [];
    const state = matchState();
    const designs = new DesignStore(state, { send: (m) => sent.push(m), notify: () => undefined });
    designs.onClassesChanged();
    await vi.advanceTimersByTimeAsync(1000);
    const msg = sent[0] as Extract<ClientMessage, { t: 'loadDesigns' }>;
    expect(msg.classes.map((c) => [c.name, c.retired])).toEqual([['Mine', false], ['Scout', true]]); // the starter is left out on purpose
    // The server retires Scout; the player then makes a new class, which autosaves.
    state.blueprints.get(0)!.retired = true;
    designs.onLoaded(noMessage);
    state.blueprints.register(info(2, 'Fresh', PARTS));
    state.programs.set(2, '');
    designs.onClassesChanged();
    await vi.advanceTimersByTimeAsync(10_000);
    const lib = Library.fromFile(stored());
    expect(lib.list().map((d) => [d.name, d.deck, d.retired])).toEqual([['Mine', true, false], ['Shelved', false, false], ['Scout', false, false], ['Fresh', true, false]]);
  });

  it('downloads the whole library, including designs the match did not load', () => {
    save([entry('Mine'), entry('Shelved', { deck: false })]);
    const designs = new DesignStore(matchState(), { send: () => undefined, notify: () => undefined });
    expect(designs.merged().classes.map((c) => [c.name, c.deck])).toEqual([['Mine', true], ['Shelved', false], ['Scout', true]]);
  });

  it('saves a campaign match to its own store and leaves the library alone', () => {
    save([entry('Shelved', { deck: false })]);
    const before = storage['wst-designs'];
    const designs = new DesignStore(matchState(true), { send: () => undefined, notify: () => undefined }, campaignStore('first-steps'));
    designs.onLoaded(noMessage);
    vi.advanceTimersByTime(10_000);
    expect(storage['wst-designs']).toBe(before);
    expect(stored('wst-campaign-designs-first-steps').classes.map((c) => c.name)).toEqual(['Scout', 'Mine']);
  });

  it('does not write the library from a campaign match that uses the library store', () => {
    const designs = new DesignStore(matchState(true), { send: () => undefined, notify: () => undefined });
    designs.onLoaded(noMessage);
    vi.advanceTimersByTime(10_000);
    expect(Object.keys(storage)).toEqual([]);
  });

  it('falls back when the store is corrupt or storage throws', () => {
    storage['wst-designs'] = '{not json';
    expect(readLibrary()).toBeUndefined();
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(readLibrary()).toBeUndefined();
    const designs = new DesignStore(matchState(), { send: () => undefined, notify: () => undefined });
    expect(() => designs.merged()).not.toThrow();
  });
});
