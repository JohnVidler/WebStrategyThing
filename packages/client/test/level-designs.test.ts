import { describe, expect, it, vi } from 'vitest';
import { loadDesignsInto, BlueprintRegistry } from '@wst/engine';
import { DesignStore, snapshotDesigns } from '../src/designs';
import { campaignStore, LIBRARY_STORE } from '../src/designStores';
import { partAllowed } from '../src/designer/shared';
import { ClientState } from '../src/state';

const LIGHT = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'];

function stateWithLevelClass(): ClientState {
  const state = new ClientState();
  state.myId = 1;
  state.blueprints.register({ id: 0, owner: 1, name: 'Scout', parts: LIGHT });
  state.blueprints.register({ id: 1, owner: 1, name: 'Hero', parts: LIGHT, origin: 'level', lock: 'both', required: true });
  state.blueprints.register({ id: 2, owner: 2, name: 'Guard', parts: LIGHT, origin: 'level' });
  return state;
}

describe('level classes and the saved designs', () => {
  it('snapshotDesigns leaves level classes out', () => {
    const names = snapshotDesigns(stateWithLevelClass()).classes.map((c) => c.name);
    expect(names).toEqual(['Scout']);
  });

  it('a saved class of the same name does not replace or retire a level class (the mirror of the server rule)', () => {
    const reg = new BlueprintRegistry();
    const hero = reg.define(1, 'Hero', LIGHT, { origin: 'level', lock: 'both' });
    const host = { blueprints: reg, setProgram: vi.fn() };
    loadDesignsInto(host, 1, [{ name: 'Hero', parts: [...LIGHT, 'battery.cell'], program: '' }], 16);
    expect(reg.ownedBy(1)).toEqual([hero]);
    expect(hero.retired).toBe(false);
  });

  it('a campaign match writes only its campaign store, never the library', () => {
    vi.useFakeTimers();
    const written: string[] = [];
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => (written.push(k), store.set(k, v)), removeItem: (k: string) => store.delete(k) });
    const state = stateWithLevelClass();
    state.programs.set(0, 'changed program');
    const designs = new DesignStore(state, { send: () => undefined, notify: () => undefined }, campaignStore('tutorial'));
    designs.onLoaded({ t: 'designsLoaded', reason: 'session', defined: 0, updated: 0, retired: 0, errors: [] });
    vi.advanceTimersByTime(2000);
    expect(written).toEqual(['wst-campaign-designs-tutorial']);
    expect(written.includes(LIBRARY_STORE.key)).toBe(false);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reports a design the mission does not allow as not available, not as a problem', () => {
    const notes: { text: string; ok: boolean }[] = [];
    const designs = new DesignStore(stateWithLevelClass(), { send: () => undefined, notify: (text, ok) => notes.push({ text, ok }) }, campaignStore('x'));
    designs.onLoaded({ t: 'designsLoaded', reason: 'session', defined: 1, updated: 0, retired: 0, errors: ['Big: Not available in this mission: Heavy chassis'] });
    expect(notes[0].ok).toBe(true);
    expect(notes[0].text).toContain('not available in this mission: Big');
    expect(notes[0].text).not.toContain('problem');
  });

  it('partAllowed follows the limits', () => {
    const state = new ClientState();
    expect(partAllowed(state, 'chassis.heavy')).toBe(true);
    state.partLimits = { chassis: new Set(['chassis.light']) };
    expect(partAllowed(state, 'chassis.heavy')).toBe(false);
    expect(partAllowed(state, 'chassis.light')).toBe(true);
    expect(partAllowed(state, 'gun.light')).toBe(true);
  });
});
