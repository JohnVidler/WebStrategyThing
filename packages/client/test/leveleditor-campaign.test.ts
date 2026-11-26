import { describe, expect, it } from 'vitest';
import { serialiseLevel } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import { DevServerStore, SaveConflict } from '../src/leveleditor/devStore';
import {
  CAMPAIGN_FIELDS,
  addableLevels,
  blocking,
  campaignProblems,
  insertAt,
  isDirty,
  moveItem,
  newCampaignProblem,
  removeAt,
  toSave,
  withDefaults,
} from '../src/leveleditor/campaignDoc';

const base = { name: 'Alpha', order: 3, summary: 'First', story: ['One', 'Two'], maps: ['a', 'b'] };

describe('campaign.json in the form', () => {
  it('fills what is missing and keeps what it does not know', () => {
    const f = withDefaults({ palette: { track: 'x' }, name: 7 });
    expect(f).toMatchObject({ name: '', order: 100, summary: '', story: [], maps: [], palette: { track: 'x' } });
    expect(withDefaults(base)).toMatchObject(base);
  });

  it('holds music, image and the ending, the ending as flat form fields that save as one object', () => {
    const f = withDefaults({ ...base, music: 'calm.mp3', image: 'b.jpg', ending: { title: 'Done', story: ['A', 'B'], image: 'e.png' } });
    expect(f).toMatchObject({ music: 'calm.mp3', image: 'b.jpg', 'ending.title': 'Done', 'ending.story': ['A', 'B'], 'ending.image': 'e.png' });
    expect(f.ending).toBeUndefined();
    expect(toSave(f)).toEqual({ ...base, music: 'calm.mp3', image: 'b.jpg', ending: { title: 'Done', story: ['A', 'B'], image: 'e.png' } });
    // Emptied fields leave the file.
    expect(toSave(withDefaults(base))).toEqual(base);
    expect(toSave({ ...f, music: '', 'ending.title': '', 'ending.story': [' '], 'ending.image': '' })).toEqual({ ...base, image: 'b.jpg' });
    expect(isDirty(f, withDefaults({ ...base, music: 'calm.mp3', image: 'b.jpg', ending: { title: 'Done', story: ['A', 'B'], image: 'e.png' } }))).toBe(false);
    expect(isDirty({ ...f, 'ending.title': 'Other' }, f)).toBe(true);
  });

  it('refuses a bad image name, music id and long ending text', () => {
    const f = withDefaults(base);
    const p = campaignProblems({ ...f, image: '../x.png', music: 'a/b.mp3', 'ending.image': 'x.gif', 'ending.story': Array.from({ length: 13 }, () => 'p') }, ['a', 'b']);
    expect(Object.keys(p).sort()).toEqual(['ending.image', 'ending.story', 'image', 'music']);
    expect(campaignProblems({ ...f, image: 'ok_1.PNG', music: 'Track 1.ogg', 'ending.story': ['y'.repeat(1001)] }, ['a', 'b'])['ending.story']).toContain('1000');
    expect(campaignProblems({ ...f, image: 'ok_1.PNG', music: 'Track 1.ogg' }, ['a', 'b'])).toEqual({});
  });

  it('saves known fields cleaned and every other field untouched', () => {
    const f = { ...base, name: ' Alpha ', story: ['One', '  ', ' Two '], image: 'x.png', ending: { text: ['The end'] } };
    expect(toSave(f)).toEqual({ ...base, image: 'x.png', ending: { text: ['The end'] } });
  });

  it('has a table row for each form field, so a new field is one row', () => {
    expect(CAMPAIGN_FIELDS.map((f) => f.key)).toEqual(['name', 'order', 'summary', 'story', 'music', 'image', 'ending.title', 'ending.story', 'ending.image']);
    const extra = { ...base, palette: 'calm' };
    expect(Object.keys(toSave(withDefaults(extra)))).toContain('palette');
  });

  it('is dirty only when something that is saved changed', () => {
    expect(isDirty(base, base)).toBe(false);
    expect(isDirty({ ...base, story: ['One', 'Two', ''] }, base)).toBe(false);
    expect(isDirty({ ...base, name: 'Alpha ' }, base)).toBe(false);
    expect(isDirty({ ...base, maps: ['b', 'a'] }, base)).toBe(true);
    expect(isDirty({ ...base, palette: 'x' }, base)).toBe(true);
  });
});

describe('campaign problems', () => {
  const files = ['a', 'b', 'c'];
  it('accept a good campaign', () => {
    expect(campaignProblems(base, files)).toEqual({});
  });

  it('name each bad field', () => {
    const p = campaignProblems({ ...base, name: ' ', order: NaN, summary: 'x'.repeat(201), story: ['y'.repeat(2001)], maps: ['a', 'a'] }, files);
    expect(Object.keys(p).sort()).toEqual(['maps', 'name', 'order', 'story', 'summary']);
    expect(campaignProblems({ ...base, maps: ['a', 'zzz'] }, files).maps).toContain('zzz');
    expect(campaignProblems({ ...base, story: Array.from({ length: 41 }, () => 'p') }, files).story).toContain('at most');
  });

  it('only advise about an empty level list, which does not stop a save', () => {
    const f = { ...base, maps: [] };
    const p = campaignProblems(f, files);
    expect(p.maps).toBeDefined();
    expect(blocking(p, f)).toEqual({});
    expect(blocking(campaignProblems({ ...base, maps: ['zzz'] }, files), { ...base, maps: ['zzz'] }).maps).toBeDefined();
  });

  it('check a new campaign id', () => {
    expect(newCampaignProblem('beta', 'Beta', ['alpha'])).toBeUndefined();
    expect(newCampaignProblem('a b', 'Beta', [])).toContain('letters');
    expect(newCampaignProblem('alpha', 'Beta', ['alpha'])).toContain('already');
    expect(newCampaignProblem('beta', '  ', [])).toContain('name');
  });
});

describe('list moves', () => {
  it('move an item up or down and stop at the ends', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 3)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a'], 5, 0)).toEqual(['a']);
  });

  it('never change the list they are given', () => {
    const list = ['a', 'b', 'c'];
    moveItem(list, 0, 2);
    removeAt(list, 1);
    insertAt(list, 1, 'x');
    expect(list).toEqual(['a', 'b', 'c']);
    expect(removeAt(list, 1)).toEqual(['a', 'c']);
    expect(insertAt(list, 9, 'x')).toEqual(['a', 'b', 'c', 'x']);
  });

  it('offer the level files that are not on the list yet', () => {
    expect(addableLevels(['a', 'b', 'c'], ['b'])).toEqual(['a', 'c']);
  });
});

describe('the dev store for campaign.json', () => {
  const fake = (...answers: { status: number; json?: unknown }[]) => {
    const calls: { method: string; url: string; body?: unknown }[] = [];
    const fetcher = async (url: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? 'GET', url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
      const a = answers.shift() ?? { status: 500 };
      return { ok: a.status < 300, status: a.status, json: async () => a.json ?? Promise.reject(new Error('no body')) };
    };
    return { calls, store: new DevServerStore('/api/v1', fetcher) };
  };

  it('lists campaigns with their whole campaign.json and hash', async () => {
    const { store, calls } = fake({ status: 200, json: [{ id: 'alpha', hash: 'h1', fields: { name: 'Alpha', music: 'x' }, levels: [{ id: 'a', name: 'A', listed: true, exists: true }] }, { id: 'bad' }, 5] });
    const files = await store.campaignFiles();
    expect(calls[0]).toMatchObject({ method: 'GET', url: '/api/v1/dev/campaigns' });
    expect(files).toEqual([{ id: 'alpha', hash: 'h1', fields: { name: 'Alpha', music: 'x' }, levels: [{ id: 'a', name: 'A', listed: true, exists: true }] }]);
  });

  it('saves with the hash, and reports a changed file as a conflict and a refusal with its problems', async () => {
    const { store, calls } = fake({ status: 200, json: { hash: 'h2', fields: { name: 'B' } } }, { status: 409, json: { currentHash: 'h9' } }, { status: 422, json: { error: 'campaign.json was not saved', errors: ['A campaign needs a name.'] } });
    expect(await store.saveCampaign('alpha', { name: 'B' }, 'h1')).toEqual({ hash: 'h2', fields: { name: 'B' } });
    expect(calls[0]).toMatchObject({ method: 'PUT', url: '/api/v1/dev/campaigns/alpha', body: { fields: { name: 'B' }, baseHash: 'h1' } });
    await expect(store.saveCampaign('alpha', {}, 'h1')).rejects.toMatchObject({ name: 'SaveConflict', currentHash: 'h9' });
    await expect(store.saveCampaign('alpha', {}, 'h1')).rejects.toThrow('A campaign needs a name.');
    await expect(store.saveCampaign('a/b', {}, 'h1')).rejects.toThrow('letters');
    expect(new SaveConflict('x', null).currentHash).toBeNull();
  });

  it('reads a level for the preview without taking over its save hash', async () => {
    const text = serialiseLevel(newLevel(32, 32));
    const { store } = fake({ status: 200, json: { text, hash: 'hh' } });
    const doc = await store.peek('alpha/a');
    expect(doc.terrain.width).toBe(32);
    expect(store.hashOf('alpha/a')).toBeUndefined();
  });
});
