import { describe, expect, it } from 'vitest';
import { serialiseLevel } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import { DevServerStore, isLevelId, levelIdFromName, SaveConflict, splitRef, validateNewLevelId } from '../src/leveleditor/devStore';
import { clearDraft, draftChoice, loadDraft, loadDraftBase, saveDraft, type DraftStorage } from '../src/leveleditor/draft';

interface Call {
  method: string;
  url: string;
  body?: { text?: string; baseHash?: string; id?: string };
}

/** A fake fetch that answers from a queue and records what was sent. */
function fake(...answers: { status: number; json?: unknown }[]) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    const a = answers.shift() ?? { status: 500 };
    return { ok: a.status < 300, status: a.status, json: async () => (a.json === undefined ? Promise.reject(new Error('no body')) : a.json) };
  };
  return { calls, fetcher };
}

const memory = (): DraftStorage => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};

describe('level ids', () => {
  it('follow the campaign id rule', () => {
    for (const ok of ['a', 'first-steps', 'A_b-9', 'x'.repeat(40)]) expect(isLevelId(ok), ok).toBe(true);
    for (const bad of ['', 'a b', 'a/b', '..', '.', 'x'.repeat(41), 'ü', 'a.json', 'a\\b']) expect(isLevelId(bad), bad).toBe(false);
  });

  it('split into campaign and level, or not at all', () => {
    expect(splitRef('tutorial/01-first-steps')).toEqual({ campaign: 'tutorial', level: '01-first-steps' });
    for (const bad of ['', 'tutorial', 'a/b/c', '../x', 'a/', '/a', 'a/b c']) expect(splitRef(bad), bad).toBeUndefined();
  });

  it('are suggested from a level name', () => {
    expect(levelIdFromName('The Long Ridge!')).toBe('the-long-ridge');
    expect(levelIdFromName('  ***  ')).toBe('');
    const long = levelIdFromName(`${'word '.repeat(30)}`);
    expect(long.length).toBeLessThanOrEqual(40);
    expect(isLevelId(long)).toBe(true);
  });

  it('are checked for Save as against the campaign\'s levels', () => {
    expect(validateNewLevelId('', [])).toMatch(/id/);
    expect(validateNewLevelId('bad id', [])).toMatch(/letters/);
    expect(validateNewLevelId('one', ['one', 'two'])).toMatch(/already/);
    expect(validateNewLevelId('three', ['one', 'two'])).toBeUndefined();
  });
});

describe('DevServerStore', () => {
  const doc = newLevel(24, 24, 'Mine');

  it('lists levels that exist, as campaign/level', async () => {
    const { fetcher, calls } = fake({ status: 200, json: [{ id: 'a', name: 'A', summary: '', levels: [{ id: 'one', name: 'One', listed: true, exists: true }, { id: 'gone', name: null, listed: true, exists: false }] }, 'junk'] });
    const store = new DevServerStore('http://h/api/v1', fetcher);
    expect(await store.list()).toEqual([{ id: 'a/one', name: 'One' }]);
    expect(calls[0]).toMatchObject({ method: 'GET', url: 'http://h/api/v1/dev/levels' });
  });

  it('remembers the hash it opened and sends it as baseHash on save', async () => {
    const { fetcher, calls } = fake({ status: 200, json: { text: serialiseLevel(doc), hash: 'h1' } }, { status: 200, json: { hash: 'h2', warnings: [] } }, { status: 200, json: { hash: 'h3', warnings: [] } });
    const store = new DevServerStore('http://h/api/v1', fetcher);
    const opened = await store.open('a/one');
    expect(opened.doc.meta.name).toBe('Mine');
    expect(store.hashOf('a/one')).toBe('h1');
    await store.save('a/one', doc);
    expect(calls[1]).toMatchObject({ method: 'PUT', url: 'http://h/api/v1/dev/levels/a/one' });
    expect(calls[1].body?.baseHash).toBe('h1');
    expect(calls[1].body?.text).toBe(serialiseLevel(doc));
    expect(store.hashOf('a/one')).toBe('h2');
    await store.save('a/one', doc);
    expect(calls[2].body?.baseHash).toBe('h2');
  });

  it('turns a 409 into a SaveConflict with the current hash, and overwrites only when told to', async () => {
    const { fetcher, calls } = fake({ status: 200, json: { text: serialiseLevel(doc), hash: 'h1' } }, { status: 409, json: { error: 'x', currentHash: 'theirs' } }, { status: 200, json: { hash: 'h9' } });
    const store = new DevServerStore('http://h/api/v1', fetcher);
    await store.open('a/one');
    const err = await store.save('a/one', doc).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SaveConflict);
    expect((err as SaveConflict).currentHash).toBe('theirs');
    expect(store.hashOf('a/one')).toBe('h1'); // a conflict does not move the base
    await store.overwrite('a/one', doc, 'theirs');
    expect(calls[2].body?.baseHash).toBe('theirs');
    expect(store.hashOf('a/one')).toBe('h9');
  });

  it('saves a new level with no baseHash, reports an existing id as a conflict, and refuses ids that are not valid', async () => {
    const { fetcher, calls } = fake({ status: 200, json: { hash: 'n1' } }, { status: 409, json: { currentHash: 'x' } });
    const store = new DevServerStore('http://h/api/v1', fetcher);
    await store.saveNew('a', 'fresh', doc);
    expect(calls[0].body).not.toHaveProperty('baseHash');
    expect(store.hashOf('a/fresh')).toBe('n1');
    await expect(store.saveNew('a', 'fresh', doc)).rejects.toBeInstanceOf(SaveConflict);
    await expect(store.saveNew('a', '../x', doc)).rejects.toThrow(/valid/);
    expect(calls).toHaveLength(2);
    await expect(store.save('a/never-opened', doc)).rejects.toThrow(/Save as/);
    await expect(store.open('not a ref')).rejects.toThrow(/campaign\/level/);
    await expect(store.create()).rejects.toThrow(/Save as/);
  });

  it('says what went wrong: no dev endpoints, parser errors, unreachable server, not a level', async () => {
    const down = new DevServerStore('http://h/api/v1', async () => Promise.reject(new Error('refused')));
    await expect(down.campaigns()).rejects.toThrow(/could not be reached/);
    const off = new DevServerStore('http://h/api/v1', fake({ status: 404 }).fetcher);
    await expect(off.campaigns()).rejects.toThrow(/WST_DEV_TOOLS/);
    const bad = new DevServerStore('http://h/api/v1', fake({ status: 422, json: { error: 'The level does not pass the parser', errors: ['terrain is missing.'] } }).fetcher);
    await expect(bad.saveNew('a', 'b', doc)).rejects.toThrow(/terrain is missing/);
    const junk = new DevServerStore('http://h/api/v1', fake({ status: 200, json: { text: 'not json', hash: 'h' } }).fetcher);
    await expect(junk.open('a/b')).rejects.toThrow(/not JSON/);
    const missing = new DevServerStore('http://h/api/v1', fake({ status: 404, json: { error: 'No such level' } }).fetcher);
    await expect(missing.open('a/b')).rejects.toThrow(/no level/);
  });

  it('creates campaigns, checking the id first', async () => {
    const { fetcher, calls } = fake({ status: 201, json: { id: 'beta' } }, { status: 409, json: { error: 'exists' } });
    const store = new DevServerStore('http://h/api/v1', fetcher);
    await store.createCampaign('beta', 'Beta', 'Second');
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'http://h/api/v1/dev/campaigns', body: { id: 'beta', name: 'Beta', summary: 'Second' } });
    await expect(store.createCampaign('beta', 'Beta')).rejects.toThrow(/already exists/);
    await expect(store.createCampaign('no good', 'x')).rejects.toThrow(/letters/);
    expect(calls).toHaveLength(2);
  });
});

describe('drafts and saved files', () => {
  const doc = newLevel(24, 24, 'Draft');
  const edited = { ...doc, meta: { ...doc.meta, name: 'Edited' } };
  const loaded = { text: serialiseLevel(doc), hash: 'h1' };

  it('offers a draft started from the file as loaded, warns when the file has moved on, ignores one that matches the file', () => {
    expect(draftChoice(serialiseLevel(edited), 'h1', loaded)).toBe('offer');
    expect(draftChoice(serialiseLevel(edited), 'h0', loaded)).toBe('stale');
    expect(draftChoice(serialiseLevel(edited), '', loaded)).toBe('stale');
    expect(draftChoice(serialiseLevel(doc), 'h0', loaded)).toBe('none');
    expect(draftChoice(serialiseLevel(edited), '', undefined)).toBe('offer'); // a level with no file: always offered
  });

  it('are kept per level, with the hash they began from', () => {
    const store = memory();
    saveDraft(edited, store, 'a/one', 'h1');
    saveDraft(doc, store, '', '');
    expect(loadDraft(store, 'a/one')?.meta.name).toBe('Edited');
    expect(loadDraftBase(store, 'a/one')).toBe('h1');
    expect(loadDraft(store, 'a/two')).toBeUndefined();
    expect(loadDraft(store)?.meta.name).toBe('Draft');
    clearDraft(store, 'a/one');
    expect(loadDraft(store, 'a/one')).toBeUndefined();
    expect(loadDraftBase(store, 'a/one')).toBe('');
    expect(loadDraft(store)?.meta.name).toBe('Draft'); // the other slot is untouched
  });
});

describe('play-test', () => {
  it('posts the document text and returns the temporary id', async () => {
    const { calls, fetcher } = fake({ status: 201, json: { id: 'abc123' } });
    const doc = newLevel(24, 24, 'T');
    expect(await new DevServerStore('http://h/api/v1', fetcher).playTest(doc)).toBe('abc123');
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'http://h/api/v1/dev/test-levels' });
    expect(calls[0].body?.text).toBe(serialiseLevel(doc));
  });

  it('reports the parser errors the server sends, and a server without dev tools', async () => {
    const { fetcher } = fake({ status: 422, json: { error: 'The level does not pass the parser', errors: ['Bad.'] } }, { status: 404 });
    const store = new DevServerStore('http://h/api/v1', fetcher);
    await expect(store.playTest(newLevel(24, 24, 'T'))).rejects.toThrow('Bad.');
    await expect(store.playTest(newLevel(24, 24, 'T'))).rejects.toThrow('WST_DEV_TOOLS=1');
  });
});
