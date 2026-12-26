import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultDesigns, DEFAULT_DESIGNS, makeDesignFile, parseDesignFile, programFromText, type ClientMessage, type DesignEntry } from '@wst/engine';
import v2Json from '../../engine/test/fixtures/design-files/v2.json';
import { DesignStore } from '../src/designs';
import {
  allowedByLimits,
  campaignStore,
  copyBetween,
  LIBRARY_STORE,
  readStoreFile,
  removeFromStore,
  setDeck,
  STORE_CAPS,
  storedEntries,
  writeStoreText,
} from '../src/designStores';
import { ClientState } from '../src/state';
import { GAME_VERSION } from '../src/version';

/** A valid program, different for each tag (saved programs are compiled when they are read). */
const P = (tag: number): string => programFromText('test', `on(Idle, () => {\n  config.rest(${tag});\n});`);
const LIGHT = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'];
const entry = (name: string, program = '', extra: Partial<DesignEntry> = {}): DesignEntry => ({ name, parts: LIGHT, program, ...extra });

let disk: Map<string, string>;
beforeEach(() => {
  vi.useFakeTimers();
  disk = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => void disk.set(k, v),
    removeItem: (k: string) => void disk.delete(k),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A match that holds the given classes for player 1, programs landed. */
function stateWith(classes: DesignEntry[], level: { name: string; lock?: 'script' | 'both'; program?: string }[] = []): ClientState {
  const state = new ClientState();
  state.myId = 1;
  let id = 0;
  for (const c of classes) {
    state.blueprints.register({ id, owner: 1, name: c.name, parts: c.parts as string[] });
    state.blueprints.get(id)!.retired = c.retired === true;
    state.programs.set(id++, c.program);
  }
  for (const l of level) {
    state.blueprints.register({ id, owner: 1, name: l.name, parts: LIGHT, origin: 'level', ...(l.lock && { lock: l.lock }) });
    state.programs.set(id++, l.program ?? P(10));
  }
  state.programs.set(999, ''); // programs have arrived
  return state;
}

function newStore(state: ClientState, spec = LIBRARY_STORE) {
  const sent: ClientMessage[] = [];
  const notes: { text: string; ok: boolean }[] = [];
  const store = new DesignStore(state, { send: (m) => sent.push(m), notify: (text, ok) => notes.push({ text, ok }) }, spec);
  return { store, sent, notes };
}

async function join(store: DesignStore): Promise<void> {
  store.onClassesChanged();
  await vi.advanceTimersByTimeAsync(500);
}

const loaded = (store: DesignStore) => store.onLoaded({ t: 'designsLoaded', reason: 'session', defined: 0, updated: 0, retired: 0, errors: [] });

describe('library and deck', () => {
  it('an existing saved set (version 2) joins a match whole, as before, and stays whole after the autosave', async () => {
    disk.set('wst-designs', JSON.stringify({ ...v2Json, game: GAME_VERSION }));
    const before = parseDesignFile(JSON.parse(disk.get('wst-designs')!));
    const { store, sent } = newStore(stateWith(defaultDesigns()));
    await join(store);
    const msg = sent.find((m) => m.t === 'loadDesigns');
    expect(msg && 'classes' in msg && msg.classes.map((c) => c.name)).toEqual(before.classes.map((c) => c.name));
    loaded(store);
    await vi.advanceTimersByTimeAsync(2000);
    const after = readStoreFile(LIBRARY_STORE)!;
    expect(after.version).toBe(3);
    // A starter newer than the saved set is added to the library by the save, after what was there.
    expect(after.classes.map((c) => c.name)).toEqual([...before.classes.map((c) => c.name), 'Dome Projector']);
    expect(after.classes.slice(0, before.classes.length).map((c) => [c.name, c.program, c.deck])).toEqual(before.classes.map((c) => [c.name, c.program, true]));
  });

  it('a design out of the deck is not sent, a starter out of it is sent as left out, and both survive the match', async () => {
    const lib = [...defaultDesigns().map((d) => (d.name === 'Scout' ? { ...d, deck: false } : d)), entry('Mine', P(1), { deck: false }), entry('Kept', P(2))];
    disk.set('wst-designs', JSON.stringify(makeDesignFile(lib, GAME_VERSION)));
    const state = stateWith(defaultDesigns());
    const { store, sent } = newStore(state);
    await join(store);
    const msg = sent.find((m) => m.t === 'loadDesigns') as Extract<ClientMessage, { t: 'loadDesigns' }>;
    const names = msg.classes.map((c) => c.name);
    expect(names).not.toContain('Mine');
    expect(names).toContain('Kept');
    expect(msg.classes.find((c) => c.name === 'Scout')?.retired).toBe(true);
    // The match applies it: Scout retired, Kept defined. Then the autosave runs.
    state.blueprints.find(1, 'Scout')!.retired = true;
    state.blueprints.register({ id: 500, owner: 1, name: 'Kept', parts: LIGHT });
    state.programs.set(500, P(2));
    loaded(store);
    await vi.advanceTimersByTimeAsync(2000);
    const after = new Map(readStoreFile(LIBRARY_STORE)!.classes.map((c) => [c.name, c]));
    expect(after.get('Mine')).toMatchObject({ program: P(1), deck: false }); // never dropped
    expect(after.get('Scout')).toMatchObject({ deck: false, retired: false }); // still the player's kept design, not retired
    expect(after.get('Kept')?.deck).toBe(true);
  });

  it('a design made during the match is saved and joins the deck, library designs the match did not load stay', async () => {
    disk.set('wst-designs', JSON.stringify(makeDesignFile([entry('Library only', P(3), { deck: false })], GAME_VERSION)));
    const state = stateWith(defaultDesigns());
    const { store } = newStore(state);
    await join(store);
    loaded(store);
    state.blueprints.register({ id: 700, owner: 1, name: 'Fresh', parts: LIGHT });
    state.programs.set(700, P(4));
    store.onClassesChanged();
    await vi.advanceTimersByTimeAsync(2000);
    const after = new Map(storedEntries(LIBRARY_STORE).map((c) => [c.name, c]));
    expect(after.get('Fresh')).toMatchObject({ program: P(4), deck: true });
    expect(after.get('Library only')).toMatchObject({ program: P(3), deck: false });
  });

  it('the deck can be changed without touching anything else', () => {
    disk.set('wst-designs', JSON.stringify(makeDesignFile([entry('A', P(5), { base: 'cafe1234' }), entry('B')], 'g')));
    expect(setDeck(LIBRARY_STORE, ['A'], false).ok).toBe(true);
    const f = readStoreFile(LIBRARY_STORE)!;
    expect(f.classes.map((c) => [c.name, c.deck, c.base])).toEqual([
      ['A', false, 'cafe1234'],
      ['B', true, null],
    ]);
  });

  it('refuses a save that is too big, keeps what was stored, and says so once', async () => {
    const small = JSON.stringify(makeDesignFile([entry('A')], 'g'));
    disk.set('wst-designs', small);
    expect(writeStoreText(LIBRARY_STORE, P(3).repeat(STORE_CAPS.library + 1))).toMatchObject({ ok: false, reason: 'cap' });
    expect(disk.get('wst-designs')).toBe(small);
    const state = stateWith(defaultDesigns());
    const { store, notes } = newStore(state);
    await join(store);
    loaded(store);
    await vi.advanceTimersByTimeAsync(2000);
    const saved = disk.get('wst-designs');
    // A program too big for the cap: the save is refused every time, the player hears it once.
    state.programs.set(0, 'y'.repeat(STORE_CAPS.library));
    for (let i = 0; i < 3; i++) {
      store.onClassesChanged();
      await vi.advanceTimersByTimeAsync(2000);
    }
    expect(notes.filter((n) => /too big/.test(n.text)).length).toBe(1);
    expect(disk.get('wst-designs')).toBe(saved); // the last good save is untouched
  });
});

describe('campaign stores', () => {
  const tutorial = campaignStore('tutorial');

  it('keeps the player’s own designs in the campaign store only, never plain defaults', async () => {
    disk.set('wst-designs', JSON.stringify(makeDesignFile([entry('Library design')], GAME_VERSION)));
    const state = stateWith([...defaultDesigns(), entry('Campaign made', P(5))]);
    const { store } = newStore(state, tutorial);
    await join(store);
    loaded(store);
    await vi.advanceTimersByTimeAsync(2000);
    expect(storedEntries(tutorial).map((e) => e.name)).toEqual(['Campaign made']);
    expect(storedEntries(LIBRARY_STORE).map((e) => e.name)).toEqual(['Library design']);
  });

  it('applies the player’s version of a mission class again when name and parts match, keeps it, and drops it when the class differs', async () => {
    const version: DesignEntry = { name: 'Hero', parts: LIGHT, program: P(8), levelClass: true };
    disk.set(tutorial.key, JSON.stringify(makeDesignFile([version], GAME_VERSION)));
    // Same name and parts: re-applied through setProgram.
    const state = stateWith([], [{ name: 'Hero' }]);
    const { store, sent } = newStore(state, tutorial);
    await join(store);
    expect(sent.find((m) => m.t === 'setProgram')).toMatchObject({ blueprint: 0, source: P(8) });
    loaded(store);
    state.programs.set(0, P(8));
    store.onClassesChanged();
    await vi.advanceTimersByTimeAsync(2000);
    expect(storedEntries(tutorial)).toMatchObject([{ name: 'Hero', program: P(8), levelClass: true }]);
    // The player reprograms it again here: the new version replaces the old.
    state.programs.set(0, P(9));
    store.onClassesChanged();
    await vi.advanceTimersByTimeAsync(2000);
    expect(storedEntries(tutorial)[0].program).toBe(P(9));
    // Back to the mission's own program: nothing is kept.
    state.programs.set(0, P(10));
    store.onClassesChanged();
    await vi.advanceTimersByTimeAsync(2000);
    expect(storedEntries(tutorial)).toEqual([]);

    // A level whose Hero has other parts never gets the version, and the store drops it.
    disk.set(tutorial.key, JSON.stringify(makeDesignFile([version], GAME_VERSION)));
    const other = stateWith([], []);
    other.blueprints.register({ id: 0, owner: 1, name: 'Hero', parts: ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short'], origin: 'level' });
    other.programs.set(0, P(10));
    const second = newStore(other, tutorial);
    await join(second.store);
    expect(second.sent.some((m) => m.t === 'setProgram')).toBe(false);
    loaded(second.store);
    second.store.onClassesChanged();
    await vi.advanceTimersByTimeAsync(2000);
    expect(storedEntries(tutorial)).toEqual([]);
  });

  it('does not reapply a version to a class whose script the mission locks', async () => {
    disk.set(tutorial.key, JSON.stringify(makeDesignFile([{ name: 'Hero', parts: LIGHT, program: P(8), levelClass: true }], GAME_VERSION)));
    const { store, sent } = newStore(stateWith([], [{ name: 'Hero', lock: 'script' }]), tutorial);
    await join(store);
    expect(sent.some((m) => m.t === 'setProgram')).toBe(false);
  });

  it('only sends the campaign’s own designs, never the library', async () => {
    disk.set('wst-designs', JSON.stringify(makeDesignFile([entry('Library design')], GAME_VERSION)));
    disk.set(tutorial.key, JSON.stringify(makeDesignFile([entry('For the campaign')], GAME_VERSION)));
    const { store, sent } = newStore(stateWith(defaultDesigns()), tutorial);
    await join(store);
    const msg = sent.find((m) => m.t === 'loadDesigns') as Extract<ClientMessage, { t: 'loadDesigns' }>;
    expect(msg.classes.map((c) => c.name)).toEqual(['For the campaign']);
  });

  it('copies between stores: a clash is never overwritten quietly, and a move takes the design out of the campaign', () => {
    disk.set('wst-designs', JSON.stringify(makeDesignFile([entry('Same', P(6))], 'g')));
    disk.set(tutorial.key, JSON.stringify(makeDesignFile([entry('Same', P(7)), entry('Parked', P(5))], 'g')));
    const clash = copyBetween(tutorial, LIBRARY_STORE, ['Same'], { deck: false });
    expect(clash).toMatchObject({ copied: [], clashed: ['Same'] });
    expect(storedEntries(LIBRARY_STORE)[0].program).toBe(P(6));
    const forced = copyBetween(tutorial, LIBRARY_STORE, ['Same'], { deck: false, replace: new Set(['Same']) });
    expect(forced.copied).toEqual(['Same']);
    expect(storedEntries(LIBRARY_STORE)[0].program).toBe(P(7));
    // A copy into the library is not in the deck unless asked.
    copyBetween(tutorial, LIBRARY_STORE, ['Parked'], { deck: false });
    expect(storedEntries(LIBRARY_STORE).find((e) => e.name === 'Parked')?.deck).toBe(false);
    expect(removeFromStore(tutorial, ['Parked']).removed.map((e) => e.name)).toEqual(['Parked']);
    expect(storedEntries(tutorial).map((e) => e.name)).toEqual(['Same']);
  });

  it('parks a design the mission forbids and moves it to the library on request', async () => {
    disk.set(tutorial.key, JSON.stringify(makeDesignFile([entry('Big', P(5))], GAME_VERSION)));
    const { store } = newStore(stateWith([]), tutorial);
    await join(store);
    store.onLoaded({ t: 'designsLoaded', reason: 'session', defined: 0, updated: 0, retired: 0, errors: ['Big: Not available in this mission: Heavy chassis'] });
    expect(store.parked()).toEqual(['Big']);
    await vi.advanceTimersByTimeAsync(2000);
    expect(storedEntries(tutorial).map((e) => e.name)).toEqual(['Big']); // parked, not dropped by the autosave
    expect(store.moveToLibrary('Big')).toBe('moved');
    expect(storedEntries(tutorial)).toEqual([]);
    expect(storedEntries(LIBRARY_STORE)).toMatchObject([{ name: 'Big', deck: false }]);
    expect(store.parked()).toEqual([]);
  });

  it('only the player’s own classes can be saved to the library, never an enemy’s', () => {
    const state = stateWith([entry('Mine')], [{ name: 'Gift' }]);
    state.blueprints.register({ id: 50, owner: 2, name: 'Enemy Tank', parts: LIGHT, origin: 'level' });
    state.programs.set(50, P(11));
    const { store } = newStore(state, tutorial);
    expect(store.entryOf(50)).toBeUndefined();
    expect(store.copyToLibrary(50)).toMatchObject({ problem: expect.any(String) });
    expect(storedEntries(LIBRARY_STORE)).toEqual([]);
    // A class the level gave the player is theirs to copy, whatever its lock; the copy is out of the deck.
    expect(store.copyToLibrary(1)).toBe('saved');
    expect(storedEntries(LIBRARY_STORE)).toMatchObject([{ name: 'Gift', deck: false }]);
  });

  it('marks which designs a mission allows', () => {
    const limits = { chassis: ['chassis.light'], modules: ['cpu.basic', 'motor.small', 'sensor.short', 'gun.light'], starters: ['Scout'] };
    expect(allowedByLimits(entry('Mine'), limits)).toBe(true);
    expect(allowedByLimits({ name: 'Heavy', parts: ['chassis.heavy'] }, limits)).toBe(false);
    expect(allowedByLimits({ name: 'Hawk', parts: [...DEFAULT_DESIGNS.get('Hawk')!.parts] }, limits)).toBe(false); // a starter the mission does not list
    expect(allowedByLimits(entry('Anything'), undefined)).toBe(true);
  });
});
