import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDesignsInto, type BlueprintInfo } from '@wst/engine';
import { DesignStore, snapshotDesigns } from '../src/designs';
import { ClientState } from '../src/state';

/** M3b: a level's own classes stay out of the player's saved designs, and a campaign match does not autosave them. */

const PARTS = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];
const info = (id: number, name: string, extra: Partial<BlueprintInfo> = {}): BlueprintInfo => ({ id, owner: 1, name, parts: PARTS, retired: false, ...extra });

function stateWith(): ClientState {
  const state = new ClientState();
  state.myId = 1;
  state.blueprints.register(info(0, 'Mine'));
  state.blueprints.register(info(1, 'Gift', { origin: 'level', lock: 'both', required: true, playerMay: true }));
  state.programs.set(0, '');
  return state;
}

describe('a level class and the saved designs', () => {
  it('is left out of the design file a client would save', () => {
    const file = snapshotDesigns(stateWith());
    expect(file.classes.map((c) => c.name)).toEqual(['Mine']);
  });

  it('is never matched or retired by loading a saved set, which lists a same-name class as unavailable', () => {
    const state = stateWith();
    const report = loadDesignsInto({ blueprints: state.blueprints, setProgram: () => undefined }, 1, [{ name: 'Gift', parts: [...PARTS, 'gun.light'], program: '', retired: false }], 24);
    expect(report.unavailable).toEqual(['Gift']);
    expect(state.blueprints.get(1)!.retired).toBe(false);
    expect(state.blueprints.ownedBy(1)).toHaveLength(2);
  });

  it('keeps the part limits the welcome sent, and only for the player', () => {
    const state = stateWith();
    state.blueprints.restrict(1, { chassis: ['chassis.light'], modules: ['cpu.basic'] });
    expect(state.blueprints.forbiddenPart(1, PARTS)).toBe('motor.small');
    expect(state.blueprints.forbiddenPart(2, PARTS)).toBeUndefined();
    state.blueprints.restrict(1, undefined);
    expect(state.blueprints.isRestricted(1)).toBe(false);
  });
});

describe('autosaving designs', () => {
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

  const saved = (campaign: boolean): string[] => {
    const state = stateWith();
    state.campaign = campaign;
    const designs = new DesignStore(state, { send: () => undefined, notify: () => undefined });
    designs.onLoaded({ t: 'designsLoaded', reason: 'session', defined: 0, updated: 0, retired: 0, errors: [] }); // marks the store ready and schedules a save
    vi.advanceTimersByTime(10_000);
    return Object.keys(store);
  };

  it('writes the saved set in an ordinary match', () => {
    expect(saved(false).length).toBeGreaterThan(0);
  });

  it('writes nothing in a campaign match, so a limited level cannot shrink the saved designs', () => {
    expect(saved(true)).toEqual([]);
  });
});
