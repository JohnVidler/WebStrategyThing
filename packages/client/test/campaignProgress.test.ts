import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completedCount, completeLevel, continueLevel, readProgress, resetCampaign, skipLevel, successorLevel } from '../src/campaignProgress';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
});
afterEach(() => vi.unstubAllGlobals());

const ORDER = ['one', 'two', 'three'];
const FORK = ['start', 'assault', 'rescue', 'finale'];

describe('campaign progress', () => {
  it('starts with only the first level open', () => {
    const p = readProgress('a', ORDER);
    expect(completedCount(p)).toBe(0);
    expect(p.open).toEqual(['one']);
    expect(p.ended).toBe(false);
    expect(continueLevel(p, ORDER)).toBe('one');
  });

  it('a linear campaign: winning a level opens the next, and the last one ends the campaign', () => {
    expect(completeLevel('a', ORDER, 'one')).toBe('two');
    expect(readProgress('a', ORDER).open).toEqual(['one', 'two']);
    completeLevel('a', ORDER, 'two');
    expect(completeLevel('a', ORDER, 'three')).toBe('');
    const p = readProgress('a', ORDER);
    expect(p.done).toEqual(ORDER);
    expect(p.ended).toBe(true);
    expect(continueLevel(p, ORDER)).toBe('three');
  });

  it('a branch opens only the chosen level, and the other stays unreached', () => {
    completeLevel('f', FORK, 'start', 'rescue');
    let p = readProgress('f', FORK);
    expect(p.open).toEqual(['start', 'rescue']);
    expect(continueLevel(p, FORK)).toBe('rescue');
    completeLevel('f', FORK, 'rescue', 'finale');
    p = readProgress('f', FORK);
    expect(p.done).toEqual(['start', 'rescue']);
    expect(p.open).toEqual(['start', 'rescue', 'finale']);
    expect(p.open).not.toContain('assault');
    expect(completeLevel('f', FORK, 'finale', '')).toBe('');
    expect(readProgress('f', FORK).ended).toBe(true);
  });

  it('replaying a level and taking the other branch keeps everything already earned', () => {
    completeLevel('f', FORK, 'start', 'rescue');
    completeLevel('f', FORK, 'rescue', '');
    completeLevel('f', FORK, 'start', 'assault');
    const p = readProgress('f', FORK);
    expect(p.done).toEqual(['start', 'rescue']);
    expect(p.open).toEqual(['start', 'assault', 'rescue']);
    expect(p.ended).toBe(true);
  });

  it('a chosen successor the campaign does not have, or the level itself, falls back to the order', () => {
    expect(successorLevel(ORDER, 'one', 'nowhere')).toBe('two');
    expect(successorLevel(ORDER, 'one', 'one')).toBe('two');
    expect(successorLevel(ORDER, 'one', undefined)).toBe('two');
    expect(successorLevel(ORDER, 'three', undefined)).toBe('');
    expect(successorLevel(ORDER, 'one', '')).toBe('');
    expect(successorLevel(ORDER, 'one', 'three')).toBe('three');
  });

  it('campaigns are separate, a level the campaign does not have changes nothing, and reset forgets', () => {
    completeLevel('a', ORDER, 'one');
    expect(completedCount(readProgress('b', ORDER))).toBe(0);
    completeLevel('a', ORDER, 'ghost');
    expect(readProgress('a', ORDER).done).toEqual(['one']);
    resetCampaign('a');
    expect(readProgress('a', ORDER).open).toEqual(['one']);
  });

  it('skipping opens the next level without winning this one, and Continue goes past it', () => {
    expect(skipLevel('a', ORDER, 'one')).toBe('two');
    let p = readProgress('a', ORDER);
    expect(p).toMatchObject({ done: [], open: ['one', 'two'], skipped: ['one'], ended: false });
    expect(completedCount(p)).toBe(0);
    expect(continueLevel(p, ORDER)).toBe('two');
    skipLevel('a', ORDER, 'two');
    skipLevel('a', ORDER, 'two');
    p = readProgress('a', ORDER);
    expect(p.skipped).toEqual(['one', 'two']);
    expect(continueLevel(p, ORDER)).toBe('three');
    // The last level cannot be skipped; winning it ends the campaign with one level won.
    expect(skipLevel('a', ORDER, 'three')).toBe('');
    expect(readProgress('a', ORDER)).toEqual(p);
    completeLevel('a', ORDER, 'three');
    p = readProgress('a', ORDER);
    expect(p).toMatchObject({ done: ['three'], ended: true, skipped: ['one', 'two'] });
  });

  it('winning a skipped level clears its mark, and skipping a won one never sets it', () => {
    skipLevel('a', ORDER, 'one');
    completeLevel('a', ORDER, 'one');
    expect(readProgress('a', ORDER)).toEqual({ done: ['one'], open: ['one', 'two'], ended: false, last: 'one' });
    skipLevel('a', ORDER, 'one');
    expect(readProgress('a', ORDER).skipped).toBeUndefined();
    expect(skipLevel('a', ORDER, 'ghost')).toBe('');
  });

  it('survives unreadable storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(completedCount(readProgress('a', ORDER))).toBe(0);
    expect(() => completeLevel('a', ORDER, 'one')).not.toThrow();
  });
});

describe('saved progress from before branching (a count of levels won)', () => {
  const legacy = (value: unknown) => store.set('wst-campaigns', JSON.stringify(value));

  it('reads as the first N levels won with the next one open, losslessly', () => {
    legacy({ a: 2, b: 0, c: 'junk' });
    const p = readProgress('a', ORDER);
    expect(p.done).toEqual(['one', 'two']);
    expect(p.open).toEqual(['one', 'two', 'three']);
    expect(p.ended).toBe(false);
    expect(continueLevel(p, ORDER)).toBe('three');
    expect(readProgress('c', ORDER).open).toEqual(['one']);
  });

  it('a finished legacy campaign stays finished and continues from its last level', () => {
    legacy({ a: 3 });
    const p = readProgress('a', ORDER);
    expect(p.ended).toBe(true);
    expect(p.done).toEqual(ORDER);
    expect(continueLevel(p, ORDER)).toBe('three');
    legacy({ a: 99 });
    expect(readProgress('a', ORDER).done).toEqual(ORDER);
  });

  it('is written back in the new form when a level is won, keeping what was there and other campaigns', () => {
    legacy({ a: 1, other: 2 });
    completeLevel('a', ORDER, 'two');
    const raw = JSON.parse(store.get('wst-campaigns')!);
    expect(raw.a).toEqual({ done: ['one', 'two'], open: ['one', 'two', 'three'], ended: false, last: 'two' });
    expect(raw.other).toBe(2);
    expect(readProgress('other', ORDER).done).toEqual(['one', 'two']);
  });

  it('new-form entries ignore ids a campaign no longer has and always open the first level', () => {
    legacy({ a: { done: ['one', 'gone'], open: ['gone'], ended: false, last: 'gone' } });
    const p = readProgress('a', ORDER);
    expect(p.done).toEqual(['one']);
    expect(p.open).toEqual(['one']);
    expect(p.last).toBeUndefined();
  });
});
