import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DESIGNS, type BlueprintInfo, type DesignEntry } from '@wst/engine';
import { completeLevel, completedLevels } from '../src/campaignProgress';
import { bringFromLibrary, campaignDeck, clearCampaignDesigns, LevelClassKeeper, libraryClash, libraryNow, missionRefusal, moveToLibrary, readOverrides, resetCampaign, saveToLibrary } from '../src/campaignDesigns';
import { campaignActions, matchRefusal, matchStore } from '../src/campaignActions';
import { pickerRows } from '../src/designer/libraryPicker';
import { campaignStore, LIBRARY_STORE } from '../src/designStores';
import { DesignStore, readLibrary, readStorage, writeLibrary } from '../src/designs';
import { Library } from '../src/designStores';
import { ClientState } from '../src/state';

/** M3c, campaign half: a campaign match and its own store, bringing, parking, saving to the library, kept level classes and reset. */

const PARTS = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];
const WITH_GUN = [...PARTS, 'gun.light'];
const entry = (name: string, parts: readonly string[] = PARTS, program = ''): DesignEntry => ({ name, parts, program, retired: false });
const info = (id: number, name: string, extra: Partial<BlueprintInfo> = {}): BlueprintInfo => ({ id, owner: 1, name, parts: PARTS, retired: false, ...extra });

const store: Record<string, string> = {};
beforeEach(() => {
  vi.useFakeTimers();
  for (const k of Object.keys(store)) delete store[k];
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const seedLibrary = (...designs: [DesignEntry, boolean?][]) => {
  const lib = new Library();
  for (const [d, deck] of designs) lib.put(d, deck ?? true);
  writeLibrary(lib);
};
const names = (lib: Library) => lib.list().map((d) => d.name);

describe('a campaign match and the stores', () => {
  const play = () => {
    const state = new ClientState();
    state.myId = 1;
    state.campaign = true;
    state.blueprints.register(info(0, 'Mine'));
    state.programs.set(0, '');
    const designs = new DesignStore(state, { send: () => undefined, notify: () => undefined }, campaignStore('c1'));
    designs.onLoaded({ t: 'designsLoaded', reason: 'session', defined: 0, updated: 0, retired: 0, errors: [] });
    return { state, designs };
  };

  it('uses its campaign store for a campaign level and the library otherwise', () => {
    expect(matchStore('campaign', 'c1')).toEqual(campaignStore('c1'));
    expect(matchStore('skirmish', 'c1')).toBe(LIBRARY_STORE);
    expect(matchStore('campaign', '../evil')).toBe(LIBRARY_STORE);
  });

  it('autosaves only into the campaign store, and leaves the library alone', () => {
    seedLibrary([entry('Kept')]);
    const before = readStorage();
    play();
    vi.advanceTimersByTime(2000);
    expect(names(readLibrary(campaignStore('c1'), true)!)).toEqual(['Mine']);
    expect(readStorage()).toBe(before);
  });

  it('save for this campaign writes at once; the library is still untouched', () => {
    const { designs } = play();
    expect(designs.flush()).toBe(true);
    expect(readStorage()).toBeNull();
    expect(readStorage(campaignStore('c1').key)).toContain('Mine');
  });

  it('does not let a design the mission holds back be overwritten by the match copy', () => {
    const deck = new Library();
    deck.put(entry('Heavy', WITH_GUN), true);
    writeLibrary(deck, campaignStore('c1'));
    const { state, designs } = play();
    state.blueprints.register(info(1, 'Heavy', { parts: WITH_GUN, retired: true })); // held back: the mission retired it
    state.blueprints.restrict(1, { modules: ['cpu.basic', 'motor.small', 'battery.cell'] });
    state.programs.set(1, '');
    designs.flush();
    expect(readLibrary(campaignStore('c1'), true)!.get('Heavy')!.retired).toBe(false);
  });
});

describe('bringing designs in and the library picker', () => {
  it('copies into the campaign and leaves the library as it was', () => {
    seedLibrary([entry('A')], [entry('B', PARTS, 'x')]);
    const { brought, refused } = bringFromLibrary('c1', ['B', 'Missing']);
    expect(brought.map((d) => d.name)).toEqual(['B']);
    expect(refused).toEqual(['Missing']);
    expect(names(campaignDeck('c1'))).toEqual(['B']);
    expect(names(libraryNow())).toEqual(['A', 'B']);
  });

  it('marks each design as allowed or not by the mission limits', () => {
    const level = { limits: { modules: ['cpu.basic', 'motor.small', 'battery.cell'], starters: [] as string[] }, missionClasses: ['Gift'] };
    expect(missionRefusal(entry('Plain'), level)).toBeUndefined();
    expect(missionRefusal(entry('Armed', WITH_GUN), level)).toMatch(/not available/i);
    expect(missionRefusal(entry('Gift'), level)).toMatch(/class with this name/i);
    const starter = [...DEFAULT_DESIGNS.keys()][0];
    expect(missionRefusal(entry(starter), level)).toMatch(/holds this starter/i);
    expect(missionRefusal(entry(starter), { limits: { starters: [starter] } })).toBeUndefined();
    expect(missionRefusal(entry('Anything', WITH_GUN), undefined)).toBeUndefined();
    const rows = pickerRows([entry('Armed', WITH_GUN), entry('Plain')], (d) => missionRefusal(d, level), new Set(['Plain']));
    expect(rows.map((r) => [r.design.name, !!r.refusal, r.inCampaign])).toEqual([['Plain', false, true], ['Armed', true, false]]);
  });

  it('judges a design against what the running match holds', () => {
    const state = new ClientState();
    state.myId = 1;
    state.blueprints.register(info(0, 'Gift', { origin: 'level', lock: 'none', required: true, playerMay: true }));
    state.blueprints.restrict(1, { modules: ['cpu.basic', 'motor.small', 'battery.cell'] });
    expect(matchRefusal(state, entry('Gift'))).toMatch(/class with this name/i);
    expect(matchRefusal(state, entry('Armed', WITH_GUN))).toMatch(/not available/i);
    expect(matchRefusal(state, entry('Plain'))).toBeUndefined();
  });
});

describe('parking and saving to the library', () => {
  it('moves a campaign design to the library: out of the campaign, in the library, not in the multiplayer deck', () => {
    seedLibrary([entry('A')]);
    const deck = new Library();
    deck.put(entry('Armed', WITH_GUN));
    writeLibrary(deck, campaignStore('c1'));
    expect(moveToLibrary('c1', 'Armed')).toBe('Armed');
    expect(campaignDeck('c1').has('Armed')).toBe(false);
    expect(libraryNow().get('Armed')).toMatchObject({ deck: false });
    expect(names(libraryNow())).toEqual(['A', 'Armed']);
    expect(moveToLibrary('c1', 'Armed')).toBeUndefined();
  });

  it('never overwrites a different library design of the same name: keeps both, the copy renamed', () => {
    seedLibrary([entry('Armed', PARTS, 'library version')]);
    const deck = new Library();
    deck.put(entry('Armed', WITH_GUN, 'campaign version'));
    writeLibrary(deck, campaignStore('c1'));
    expect(moveToLibrary('c1', 'Armed')).toBe('Armed (campaign)');
    expect(libraryNow().get('Armed')!.program).toBe('library version');
    expect(libraryNow().get('Armed (campaign)')!.program).toBe('campaign version');
    // A second one gets the next free name, and a name at the length limit still fits.
    deck.put(entry('Armed', WITH_GUN, 'third'));
    deck.put(entry('N'.repeat(24), WITH_GUN, 'long'));
    seedLibrary(...libraryNow().list().map((d): [DesignEntry, boolean] => [d, d.deck]), [entry('N'.repeat(24)), true]);
    writeLibrary(deck, campaignStore('c1'));
    expect(moveToLibrary('c1', 'Armed')).toBe('Armed (campaign 2)');
    expect(moveToLibrary('c1', 'N'.repeat(24))!.length).toBeLessThanOrEqual(24);
  });

  it('keeps one copy when the library already has the same design', () => {
    seedLibrary([entry('Same', PARTS, 'p')]);
    const deck = new Library();
    deck.put(entry('Same', PARTS, 'p'));
    writeLibrary(deck, campaignStore('c1'));
    expect(moveToLibrary('c1', 'Same')).toBe('Same');
    expect(names(libraryNow())).toEqual(['Same']);
  });

  it('saving to the library copies a design, keeps its deck flag when it exists, and flags a clash', () => {
    seedLibrary([entry('Old', PARTS, 'v1'), false]);
    expect(libraryClash(entry('Old', PARTS, 'v2'))).toBe(true);
    expect(libraryClash(entry('New'))).toBe(false);
    expect(saveToLibrary(entry('Old', PARTS, 'v2'))).toBe(true);
    expect(saveToLibrary(entry('New'))).toBe(true);
    expect(libraryNow().get('Old')).toMatchObject({ program: 'v2', deck: false });
    expect(libraryNow().get('New')).toMatchObject({ deck: false });
  });

  it('copies a mission class the player was given, but never another faction class', async () => {
    const state = new ClientState();
    state.myId = 1;
    state.blueprints.register(info(0, 'Gift', { origin: 'level', lock: 'both', required: true, playerMay: true }));
    state.blueprints.register(info(1, 'Grunt', { owner: 2, origin: 'level', lock: 'both' }));
    state.programs.set(0, 'gift program');
    const designs = new DesignStore(state, { send: () => undefined, notify: () => undefined }, campaignStore('c1'));
    const actions = campaignActions({ state, designs, campaign: 'c1', notify: () => undefined, changed: () => undefined });
    await actions.saveToLibrary(1);
    expect(libraryNow().has('Grunt')).toBe(false);
    await actions.saveToLibrary(0);
    expect(libraryNow().get('Gift')).toMatchObject({ program: 'gift program', deck: false });
    // Nothing of the other faction is listed as a campaign design either.
    expect(actions.parked()).toEqual([]);
  });

  it('lists as parked the campaign designs the last load said were unavailable', () => {
    const deck = new Library();
    deck.put(entry('Armed', WITH_GUN));
    deck.put(entry('Plain'));
    writeLibrary(deck, campaignStore('c1'));
    const state = new ClientState();
    state.myId = 1;
    const designs = new DesignStore(state, { send: () => undefined, notify: () => undefined }, campaignStore('c1'));
    designs.onLoaded({ t: 'designsLoaded', reason: 'session', defined: 1, updated: 0, retired: 0, errors: [], unavailable: ['Armed'] });
    const actions = campaignActions({ state, designs, campaign: 'c1', notify: () => undefined, changed: () => undefined });
    expect(actions.parked().map((p) => p.name)).toEqual(['Armed']);
    actions.moveToLibrary('Armed');
    expect(actions.parked()).toEqual([]);
    expect(libraryNow().has('Armed')).toBe(true);
  });
});

describe('a level class the player reprogrammed', () => {
  const lvl = (program: string, parts: readonly string[] = PARTS, extra: Partial<BlueprintInfo> = {}) => {
    const state = new ClientState();
    state.myId = 1;
    state.blueprints.register(info(0, 'Gift', { parts, origin: 'level', lock: 'none', required: true, playerMay: true, ...extra }));
    state.programs.set(0, program);
    return state;
  };
  const clock = { t: 0 };
  const keeper = (state: ClientState) => {
    const uploads: string[] = [];
    clock.t = 0;
    const k = new LevelClassKeeper(state, 'c1', (_id, source) => uploads.push(source), () => clock.t);
    return { k, uploads };
  };
  const settle = (k: LevelClassKeeper) => {
    k.sync();
    clock.t += 1000;
    k.sync();
  };

  it('is kept for the rest of the campaign and applied again on a retry or in the next level', () => {
    const first = lvl('original');
    const a = keeper(first);
    settle(a.k);
    first.programs.set(0, 'mine');
    clock.t += 10;
    a.k.sync();
    expect(readOverrides('c1')).toEqual({ Gift: { parts: PARTS, program: 'mine' } });
    expect(a.uploads).toEqual([]);

    // Retry: a fresh match with the level's own program.
    const retry = lvl('original');
    const b = keeper(retry);
    settle(b.k);
    expect(b.uploads).toEqual(['mine']);
    // The server's answer arrives; nothing more is uploaded or changed.
    retry.programs.set(0, 'mine');
    clock.t += 10;
    b.k.sync();
    expect(b.uploads).toEqual(['mine']);
    expect(readOverrides('c1').Gift.program).toBe('mine');

    // A later level that has a class of the same name and parts gets it too; one with other parts does not.
    const next = keeper(lvl('other original'));
    settle(next.k);
    expect(next.uploads).toEqual(['mine']);
    const different = keeper(lvl('x', WITH_GUN));
    settle(different.k);
    expect(different.uploads).toEqual([]);
  });

  it('does not touch a class whose script the level locks', () => {
    const locked = lvl('original', PARTS, { lock: 'script' });
    const { k, uploads } = keeper(locked);
    settle(k);
    locked.programs.set(0, 'changed');
    k.sync();
    expect(readOverrides('c1')).toEqual({});
    expect(uploads).toEqual([]);
  });

  it('is forgotten by clearing the campaign designs, and only for that campaign', () => {
    const state = lvl('original');
    const { k } = keeper(state);
    settle(k);
    state.programs.set(0, 'mine');
    k.sync();
    store['wst-campaign-levelclasses-c2'] = JSON.stringify({ Gift: { parts: PARTS, program: 'theirs' } });
    clearCampaignDesigns('c1');
    expect(readOverrides('c1')).toEqual({});
    expect(readOverrides('c2').Gift.program).toBe('theirs');
  });
});

describe('required classes and the start choice', () => {
  it('a library start cannot bring a design with the name of a mission class', () => {
    const state = new ClientState();
    state.myId = 1;
    state.blueprints.register(info(0, 'Gift', { origin: 'level', lock: 'none', required: true, playerMay: true }));
    seedLibrary([entry('Gift', WITH_GUN)]);
    const rows = pickerRows(libraryNow().list(), (d) => matchRefusal(state, d), new Set());
    expect(rows[0].refusal).toMatch(/class with this name/i);
    // The class itself is in the match whichever start was chosen: it comes from the level, not from any store.
    expect(state.blueprints.ownedBy(1).map((b) => b.name)).toContain('Gift');
  });
});

describe('resetting a campaign', () => {
  const setUp = () => {
    completeLevel('c1', 1);
    completeLevel('c2', 0);
    seedLibrary([entry('Lib')]);
    const deck = new Library();
    deck.put(entry('Camp'));
    writeLibrary(deck, campaignStore('c1'));
    writeLibrary(deck, campaignStore('c2'));
    store['wst-campaign-levelclasses-c1'] = JSON.stringify({ Gift: { parts: PARTS, program: 'mine' } });
  };

  it('clears only the progress when the player does not tick the box', () => {
    setUp();
    resetCampaign('c1', false);
    expect(completedLevels('c1')).toBe(0);
    expect(completedLevels('c2')).toBe(1);
    expect(campaignDeck('c1').has('Camp')).toBe(true);
    expect(readOverrides('c1').Gift).toBeDefined();
  });

  it('also clears that campaign\'s designs when chosen, never the library or another campaign', () => {
    setUp();
    resetCampaign('c1', true);
    expect(completedLevels('c1')).toBe(0);
    expect(campaignDeck('c1').size).toBe(0);
    expect(readOverrides('c1')).toEqual({});
    expect(campaignDeck('c2').has('Camp')).toBe(true);
    expect(names(libraryNow())).toEqual(['Lib']);
    expect(completedLevels('c2')).toBe(1);
  });
});
