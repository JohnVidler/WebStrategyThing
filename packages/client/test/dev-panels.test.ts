import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignInfo, CampaignLevelInfo } from '@wst/engine';
import { markLevel, sampleBriefing, sampleEnd, SAMPLE_IMAGE, withEnded } from '../src/campaignDevLogic';
import { completeLevel, readProgress, setProgress, storedProgress } from '../src/campaignProgress';
import { campaignStore, LIBRARY_STORE, STORE_CAPS, storedEntries } from '../src/designStores';
import { describeUsage, fillStore, knownStores, MIGRATION_SAMPLES, migrationReport, overflowMessage, sampleDesigns, storeUsage } from '../src/devStoresLogic';
import { missionProblems } from '../src/leveleditor/missionCheck';
import { rawView, sampleLevel, withSampleScript } from '../src/leveleditor/devPanel';
import { newLevel } from '../src/leveleditor/doc';

let disk: Map<string, string>;
beforeEach(() => {
  disk = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => disk.get(k) ?? null,
    setItem: (k: string, v: string) => void disk.set(k, v),
    removeItem: (k: string) => void disk.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

const level = (id: string, extra: Partial<CampaignLevelInfo> = {}): CampaignLevelInfo =>
  ({ id, name: id, description: '', width: 40, height: 40, briefing: { title: id, story: ['A story.'], objectives: [], tips: [] }, ...extra }) as CampaignLevelInfo;
const camp = (extra: Partial<CampaignInfo> = {}): CampaignInfo => ({ id: 'c', name: 'C', summary: '', story: [], levels: [level('a'), level('b'), level('c')], ...extra });
const ORDER = ['a', 'b', 'c'];

describe('campaign progress dev edits', () => {
  it('marks a level done, open or locked', () => {
    const start = readProgress('c', ORDER);
    const done = markLevel(start, ORDER, 'b', 'done');
    expect(done.done).toEqual(['b']);
    expect(done.open).toEqual(['a', 'b']);
    expect(done.last).toBe('b');
    const locked = markLevel(done, ORDER, 'b', 'locked');
    expect(locked.done).toEqual([]);
    expect(locked.open).toEqual(['a']);
    expect(locked.last).toBeUndefined();
    expect(markLevel(start, ORDER, 'c', 'open').open).toEqual(['a', 'c']);
    expect(markLevel(start, ORDER, 'zzz', 'done')).toBe(start);
    const passed = markLevel(done, ORDER, 'b', 'skipped');
    expect(passed.skipped).toEqual(['b']);
    expect(passed.done).not.toContain('b');
    expect(markLevel(passed, ORDER, 'b', 'done').skipped).toBeUndefined();
    expect(withEnded(start, true).ended).toBe(true);
  });

  it('writes progress that reads back, and shows the stored text', () => {
    expect(storedProgress()).toBeNull();
    setProgress('c', ORDER, { done: ['a', 'nope'], open: ['a', 'b'], ended: true, last: 'a' });
    expect(readProgress('c', ORDER)).toEqual({ done: ['a'], open: ['a', 'b'], ended: true, last: 'a' });
    expect(JSON.parse(storedProgress()!).c.done).toEqual(['a']);
    completeLevel('c', ORDER, 'b');
    expect(readProgress('c', ORDER).done).toEqual(['a', 'b']);
  });
});

describe('sample campaigns and briefings', () => {
  it('builds an end screen with and without an epilogue and music', () => {
    const base = camp({ epilogue: ['The end.'], music: 'real' });
    const bare = sampleEnd(base, { epilogue: false, music: false }, 'first');
    expect(bare.epilogue).toBeUndefined();
    expect(bare.music).toBeUndefined();
    const full = sampleEnd(base, { epilogue: true, music: true }, 'first');
    expect(full.epilogue).toEqual(['The end.']);
    expect(full.music).toBe('real');
    const made = sampleEnd(camp(), { epilogue: true, music: true }, 'first');
    expect(made.epilogue!.length).toBeGreaterThan(1);
    expect(made.music).toBe('first');
    expect(sampleEnd(camp(), { epilogue: true, music: true }, undefined).music).toBeUndefined();
  });

  it('builds a briefing with and without an image, music and an NPC block', () => {
    const l = level('a', { image: 'real.png', music: 'lvl' });
    const plain = sampleBriefing(l, { image: false, music: false, npc: false }, 'first');
    expect(plain.image).toBeUndefined();
    expect(plain.level.music).toBeUndefined();
    expect(plain.story).toEqual(['A story.']);
    const rich = sampleBriefing(l, { image: true, music: true, npc: true }, 'first');
    expect(rich.image).toBe(SAMPLE_IMAGE);
    expect(rich.level.music).toBe('lvl');
    expect(rich.story.some((s) => s.includes('[say'))).toBe(true);
    expect(sampleBriefing(level('a'), { image: false, music: true, npc: false }, 'first').level.music).toBe('first');
  });
});

describe('design store dev tools', () => {
  it('fills a store with sample designs, never past the file limit, and reports the size', () => {
    expect(sampleDesigns(3, new Set(['Sample 1'])).map((e) => e.name)).toEqual(['Sample 2', 'Sample 3', 'Sample 4']);
    const r = fillStore(LIBRARY_STORE, 5);
    expect(r.added).toBe(5);
    expect(r.result.ok).toBe(true);
    expect(storedEntries(LIBRARY_STORE)).toHaveLength(5);
    expect(fillStore(LIBRARY_STORE, 5).added).toBe(5); // new names, not duplicates
    expect(new Set(storedEntries(LIBRARY_STORE).map((e) => e.name)).size).toBe(10);
    expect(fillStore(LIBRARY_STORE, 100_000).added).toBe(230); // up to the 240-design file limit
    expect(fillStore(LIBRARY_STORE, 5).added).toBe(0);
    const u = storeUsage(LIBRARY_STORE);
    expect(u.designs).toBe(240);
    expect(u.cap).toBe(STORE_CAPS.library);
    expect(describeUsage(u)).toMatch(/240 design\(s\), .* KB of 1500 KB/);
  });

  it('shows the does-not-fit message without touching what is stored', () => {
    fillStore(LIBRARY_STORE, 2);
    const before = disk.get(LIBRARY_STORE.key);
    expect(overflowMessage(LIBRARY_STORE)).toMatch(/too big to save/);
    expect(overflowMessage(campaignStore('x'))).toMatch(/limit is 600 KB/);
    expect(disk.get(LIBRARY_STORE.key)).toBe(before);
  });

  it('finds campaign stores by key and reports the migration of old sample files', () => {
    fillStore(campaignStore('tutorial'), 1);
    expect(knownStores([...disk.keys()]).map((s) => s.key)).toEqual([LIBRARY_STORE.key, campaignStore('tutorial').key]);
    const v1 = migrationReport(MIGRATION_SAMPLES.v1).join('\n');
    expect(v1).toContain('version 1');
    expect(v1).toContain('Scout (in deck)');
    expect(v1).toContain('Old-language programs replaced: Scout');
    expect(migrationReport(MIGRATION_SAMPLES.v2).join('\n')).toContain('No programs needed replacing');
    expect(migrationReport('{').join()).toBe('Not JSON.');
    expect(migrationReport('{"format":"x"}')[0]).toMatch(/^Refused/);
  });
});

describe('level editor dev sample', () => {
  it('has a sample level and script that compile with no problems', () => {
    const doc = sampleLevel();
    expect(doc.meta.name).toBe('Dev sample level');
    expect(missionProblems(doc).filter((p) => p.level === 'error')).toEqual([]);
    const loaded = withSampleScript(newLevel(40, 40));
    expect(JSON.stringify(loaded.triggers)).toContain('S_HELLO');
    expect(Object.keys(loaded.strings)).toContain('hello');
    expect(loaded.markers.map((m) => m.name)).toContain('Rally');
  });

  it('shows the raw JSON and the parser warnings', () => {
    const v = rawView(sampleLevel(), ['old warning']);
    expect(JSON.parse(v.json).format).toBe('wst-level');
    expect(v.parser).toContain('when opened: old warning');
    const big = rawView(newLevel(256, 256), []);
    expect(big.json).toMatch(/more characters\)$/);
  });
});
