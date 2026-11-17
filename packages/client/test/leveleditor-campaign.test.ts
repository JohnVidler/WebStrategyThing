import { describe, expect, it } from 'vitest';
import { DevServerStore, SaveConflict } from '../src/leveleditor/devStore';
import { campaignProblems, campaignText, listLevel, moveLevel, nextLevelId, parseCampaignText, unlistLevel } from '../src/leveleditor/campaignEdit';

function fake(...answers: { status: number; json?: unknown }[]) {
  const calls: { method: string; url: string; body?: Record<string, unknown> }[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    const a = answers.shift() ?? { status: 500 };
    return { ok: a.status < 300, status: a.status, json: async () => (a.json === undefined ? Promise.reject(new Error('no body')) : a.json) };
  };
  return { calls, store: new DevServerStore('http://x/api/v1', fetcher) };
}

describe('campaign edits', () => {
  it('parse campaign.json with defaults and keep unknown fields', () => {
    expect(parseCampaignText('nope')).toBeUndefined();
    expect(parseCampaignText('[]')).toBeUndefined();
    const c = parseCampaignText('{"name":"A","maps":["one","bad id",3,"two"],"extra":{"x":1}}')!;
    expect(c).toMatchObject({ name: 'A', summary: '', order: 100, story: [], maps: ['one', 'two'], extra: { x: 1 } });
    expect(JSON.parse(campaignText(c)).extra).toEqual({ x: 1 });
  });

  it('move, unlist and list levels without touching the input', () => {
    const maps = ['a', 'b', 'c'];
    expect(moveLevel(maps, 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moveLevel(maps, 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moveLevel(maps, 1, 99)).toEqual(['a', 'c', 'b']);
    expect(moveLevel(maps, 5, 0)).toEqual(maps);
    expect(unlistLevel(maps, 'b')).toEqual(['a', 'c']);
    expect(listLevel(maps, 'd')).toEqual(['a', 'b', 'c', 'd']);
    expect(listLevel(maps, 'a')).toEqual(maps);
    expect(maps).toEqual(['a', 'b', 'c']);
  });

  it('report what the server would refuse', () => {
    const ok = parseCampaignText('{"name":"A","maps":["a"]}')!;
    expect(campaignProblems(ok, ['a'])).toEqual([]);
    expect(campaignProblems({ ...ok, name: ' ' }, ['a'])).toHaveLength(1);
    expect(campaignProblems({ ...ok, maps: ['a', 'a'] }, ['a'])).toHaveLength(1);
    expect(campaignProblems(ok, [])).toEqual(['"a" is listed but has no file.']);
    expect(campaignProblems({ ...ok, summary: 'x'.repeat(201) }, ['a'])).toHaveLength(1);
  });

  it('suggest an unused numbered level id', () => {
    expect(nextLevelId('The Ridge!', [])).toBe('01-the-ridge');
    expect(nextLevelId('Ridge', ['01-ridge', 'x'])).toBe('03-ridge');
    expect(nextLevelId('', ['01-level'])).toBe('02-level');
  });
});

describe('campaign store calls', () => {
  it('reads campaign.json and writes it with the hash it was read at', async () => {
    const { store, calls } = fake({ status: 200, json: { text: '{}', hash: 'h1' } }, { status: 200, json: { hash: 'h2' } });
    expect(await store.readCampaign('alpha')).toEqual({ text: '{}', hash: 'h1' });
    expect(await store.writeCampaign('alpha', '{"name":"A"}', 'h1')).toBe('h2');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET http://x/api/v1/dev/campaigns/alpha', 'PUT http://x/api/v1/dev/campaigns/alpha']);
    expect(calls[1].body).toEqual({ text: '{"name":"A"}', baseHash: 'h1' });
  });

  it('reorders through its own endpoint, reports a stale file as a conflict and refuses bad ids before calling', async () => {
    const { store, calls } = fake({ status: 200, json: { hash: 'h3' } }, { status: 409, json: { currentHash: 'z' } }, { status: 422, json: { error: 'campaign.json is not valid', errors: ['bad'] } });
    expect(await store.reorderLevels('alpha', ['b', 'a'], 'h2')).toBe('h3');
    expect(calls[0]).toMatchObject({ method: 'POST', url: 'http://x/api/v1/dev/campaigns/alpha/reorder', body: { maps: ['b', 'a'], baseHash: 'h2' } });
    await expect(store.writeCampaign('alpha', '{}', 'old')).rejects.toBeInstanceOf(SaveConflict);
    await expect(store.writeCampaign('alpha', '{}', 'h')).rejects.toThrow('campaign.json is not valid: bad');
    await expect(store.readCampaign('../x')).rejects.toThrow();
    expect(calls).toHaveLength(3);
  });

  it('removes a level with its confirmation and shows the server refusal', async () => {
    const { store, calls } = fake({ status: 200, json: { removed: 'a/b' } }, { status: 409, json: { error: 'The campaign still lists "b"' } });
    await store.removeLevel('a', 'b');
    expect(calls[0]).toMatchObject({ method: 'DELETE', url: 'http://x/api/v1/dev/levels/a/b', body: { confirm: 'a/b' } });
    await expect(store.removeLevel('a', 'b')).rejects.toThrow('still lists');
    await expect(store.removeLevel('a', 'b/c')).rejects.toThrow();
  });
});
