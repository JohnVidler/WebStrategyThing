import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LEVEL_FORMAT, LEVEL_VERSION, parseLevel, serialiseLevel } from '@wst/engine';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashOf, handleDevLevels, MAX_CAMPAIGN_BODY, MAX_CAMPAIGN_WRITE_BODY, MAX_LEVEL_BODY } from '../src/devLevels';
import { startServer, type RunningServer } from '../src/server';

const ROOT = '/api/v1';
let dir: string;
let enabled = true;
let http: Server;
let base: string;
let address = '10.0.0.1';

beforeAll(async () => {
  http = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (!handleDevLevels(req, res, path, ROOT, address, { dir, enabled: () => enabled })) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}${ROOT}`;
});
afterAll(() => new Promise<void>((ok) => http.close(() => ok())));

beforeEach(async () => {
  enabled = true;
  address = `10.0.0.${Math.floor(Math.random() * 250) + 1}`; // each test its own write allowance
  dir = await mkdtemp(join(tmpdir(), 'wst-devlevels-'));
  await mkdir(join(dir, 'alpha', 'maps'), { recursive: true });
  await writeFile(join(dir, 'alpha', 'campaign.json'), JSON.stringify({ name: 'Alpha', order: 3, summary: 'First', maps: ['one'] }, null, 2));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const levelText = (name = 'One', size = 32): string => {
  const parsed = parseLevel({
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    meta: { name },
    terrain: { width: size, height: size, rows: Array.from({ length: size }, () => '0'.repeat(size)) },
    factions: [{ slot: 1, name: 'You', colour: 0x4ea1ff, kind: 'player', team: 0, matter: 500, start: { type: 'drop', x: 8, y: 8 } }],
  });
  return serialiseLevel(parsed.doc!);
};
const send = (method: string, path: string, body?: unknown, headers: Record<string, string> = { 'content-type': 'application/json' }) =>
  fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
const put = (path: string, text: string, baseHash?: string) => send('PUT', path, { text, ...(baseHash !== undefined && { baseHash }) });
const campaignJson = async () => JSON.parse(await readFile(join(dir, 'alpha', 'campaign.json'), 'utf8')) as { maps: string[]; name: string };

describe('dev level endpoints when dev tools are off', () => {
  it('answer 404 to every one, writing nothing', async () => {
    enabled = false;
    const calls: [string, string, unknown?][] = [
      ['GET', '/dev/levels'],
      ['GET', '/dev/levels/alpha/one'],
      ['PUT', '/dev/levels/alpha/new', { text: levelText() }],
      ['POST', '/dev/campaigns', { id: 'beta', name: 'Beta' }],
      ['DELETE', '/dev/levels/alpha/one'],
    ];
    for (const [m, p, b] of calls) expect((await send(m, p, b)).status, `${m} ${p}`).toBe(404);
    expect(await readdir(dir)).toEqual(['alpha']);
    expect(await readdir(join(dir, 'alpha', 'maps'))).toEqual([]);
  });

  it('are 404 through the real server unless WST_DEV_TOOLS=1 (and never under NODE_ENV=production)', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const server: RunningServer = await startServer(0);
    const url = `http://127.0.0.1:${server.port}/api/v1/dev/levels/x/bad%20id`;
    const was = { dev: process.env.WST_DEV_TOOLS, node: process.env.NODE_ENV };
    try {
      delete process.env.WST_DEV_TOOLS;
      expect((await fetch(url)).status).toBe(404);
      process.env.WST_DEV_TOOLS = '1';
      process.env.NODE_ENV = 'production';
      expect((await fetch(url)).status).toBe(404);
      process.env.NODE_ENV = 'test';
      expect((await fetch(url)).status).toBe(400); // reaches the handler, which refuses the bad id
    } finally {
      if (was.dev === undefined) delete process.env.WST_DEV_TOOLS;
      else process.env.WST_DEV_TOOLS = was.dev;
      if (was.node === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = was.node;
      await server.close();
      vi.restoreAllMocks();
    }
  });
});

describe('dev level endpoints', () => {
  it('list campaigns with their levels, including files campaign.json does not list', async () => {
    await writeFile(join(dir, 'alpha', 'maps', 'one.json'), levelText('One'));
    await writeFile(join(dir, 'alpha', 'maps', 'extra.json'), levelText('Extra'));
    await writeFile(join(dir, 'alpha', 'maps', 'notes.txt'), 'ignored');
    await mkdir(join(dir, 'no-campaign-json'));
    const list = (await (await send('GET', '/dev/levels')).json()) as { id: string; name: string; summary: string; order: number; levels: { id: string; name: string | null; listed: boolean; exists: boolean }[] }[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'alpha', name: 'Alpha', summary: 'First', order: 3 });
    expect(list[0].levels).toEqual([
      { id: 'one', name: 'One', listed: true, exists: true },
      { id: 'extra', name: 'Extra', listed: false, exists: true },
    ]);
  });

  it('read a level as text with a hash of exactly that text; 404 for a missing level or campaign', async () => {
    const text = levelText('One');
    await writeFile(join(dir, 'alpha', 'maps', 'one.json'), text);
    const got = (await (await send('GET', '/dev/levels/alpha/one')).json()) as { text: string; hash: string };
    expect(got).toEqual({ text, hash: hashOf(text) });
    expect((await send('GET', '/dev/levels/alpha/missing')).status).toBe(404);
    expect((await send('GET', '/dev/levels/nope/one')).status).toBe(404);
  });

  it('create a level (no baseHash), write it canonically, and list it once in campaign.json', async () => {
    const messy = JSON.stringify(JSON.parse(levelText('Fresh')));
    const res = await put('/dev/levels/alpha/fresh', messy);
    expect(res.status).toBe(200);
    const { hash, warnings } = (await res.json()) as { hash: string; warnings: string[] };
    expect(Array.isArray(warnings)).toBe(true);
    const onDisk = await readFile(join(dir, 'alpha', 'maps', 'fresh.json'), 'utf8');
    expect(onDisk).toBe(serialiseLevel(parseLevel(JSON.parse(messy)).doc!));
    expect(hash).toBe(hashOf(onDisk));
    expect(parseLevel(JSON.parse(onDisk)).doc).toEqual(parseLevel(JSON.parse(messy)).doc);
    expect((await campaignJson()).maps).toEqual(['one', 'fresh']);
    expect((await campaignJson()).name).toBe('Alpha');
    // Update with the hash it gave: written again, still listed once.
    const again = await put('/dev/levels/alpha/fresh', levelText('Fresh 2'), hash);
    expect(again.status).toBe(200);
    expect((await campaignJson()).maps).toEqual(['one', 'fresh']);
    expect(JSON.parse(await readFile(join(dir, 'alpha', 'maps', 'fresh.json'), 'utf8')).meta.name).toBe('Fresh 2');
    expect((await readdir(join(dir, 'alpha', 'maps'))).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('refuses a stale hash with 409 and the current one, and leaves the file alone', async () => {
    const first = (await (await put('/dev/levels/alpha/two', levelText('Two'))).json()) as { hash: string };
    const theirs = await put('/dev/levels/alpha/two', levelText('Theirs'), first.hash);
    const current = ((await theirs.json()) as { hash: string }).hash;
    const stale = await put('/dev/levels/alpha/two', levelText('Mine'), first.hash);
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { currentHash: string }).currentHash).toBe(current);
    expect(JSON.parse(await readFile(join(dir, 'alpha', 'maps', 'two.json'), 'utf8')).meta.name).toBe('Theirs');
    // Retrying with the current hash is how "overwrite" works.
    expect((await put('/dev/levels/alpha/two', levelText('Mine'), current)).status).toBe(200);
  });

  it('refuses to create over an existing file, and to update a file that is gone', async () => {
    await writeFile(join(dir, 'alpha', 'maps', 'one.json'), levelText('One'));
    const clash = await put('/dev/levels/alpha/one', levelText('Other'));
    expect(clash.status).toBe(409);
    expect(JSON.parse(await readFile(join(dir, 'alpha', 'maps', 'one.json'), 'utf8')).meta.name).toBe('One');
    expect((await put('/dev/levels/alpha/ghost', levelText('Ghost'), 'abc')).status).toBe(409);
  });

  it('create a campaign folder with its campaign.json, and refuse an existing id', async () => {
    const res = await send('POST', '/dev/campaigns', { id: 'beta', name: 'Beta', summary: 'Second' });
    expect(res.status).toBe(201);
    const json = JSON.parse(await readFile(join(dir, 'beta', 'campaign.json'), 'utf8'));
    expect(json).toMatchObject({ name: 'Beta', summary: 'Second', maps: [] });
    expect((await readdir(join(dir, 'beta'))).sort()).toEqual(['campaign.json', 'maps']);
    expect((await send('POST', '/dev/campaigns', { id: 'beta', name: 'Again' })).status).toBe(409);
    expect((await campaignJson()).name).toBe('Alpha');
    // A level can then be saved into it.
    expect((await put('/dev/levels/beta/first', levelText('First'))).status).toBe(200);
    expect(JSON.parse(await readFile(join(dir, 'beta', 'campaign.json'), 'utf8')).maps).toEqual(['first']);
  });
});

describe('dev level endpoint safety', () => {
  it('rejects bad ids and traversal attempts without writing anywhere', async () => {
    const paths = [
      '/dev/levels/..%2f..%2fetc/passwd',
      '/dev/levels/alpha/..%2f..%2fescape',
      '/dev/levels/alpha/a%2fb',
      '/dev/levels/alpha/one.json',
      '/dev/levels/alpha/%00',
      '/dev/levels/C:%5cwindows/one',
      '/dev/levels/alpha/a%5cb',
      `/dev/levels/${'x'.repeat(41)}/one`,
      '/dev/levels/a b/one',
    ];
    for (const p of paths) {
      expect((await put(p, levelText())).status, p).toBe(400);
      expect((await send('GET', p)).status, p).toBe(400);
    }
    for (const id of ['..', '.', 'a/b', '../x', '/abs', 'C:\\x', '', 'x'.repeat(41), 42, null]) {
      expect((await send('POST', '/dev/campaigns', { id, name: 'Bad' })).status, String(id)).toBe(400);
    }
    expect(await readdir(dir)).toEqual(['alpha']);
    expect(await readdir(join(dir, 'alpha', 'maps'))).toEqual([]);
    // Dot segments in the raw path are normalised away by the URL parser and never reach a file.
    expect((await put('/dev/levels/alpha/../one', levelText())).status).toBe(404);
  });

  it('will not write through a symlinked campaign folder or level file', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'wst-outside-'));
    try {
      await mkdir(join(outside, 'maps'));
      await writeFile(join(outside, 'campaign.json'), '{"name":"Out","maps":[]}');
      try {
        await symlink(outside, join(dir, 'linked'), 'junction');
        await symlink(join(outside, 'target.json'), join(dir, 'alpha', 'maps', 'link.json'));
      } catch {
        return; // This machine may not allow links: nothing to test.
      }
      expect((await put('/dev/levels/linked/x', levelText())).status).toBe(404);
      expect((await put('/dev/levels/alpha/link', levelText())).status).toBe(400);
      expect(await readdir(join(outside, 'maps'))).toEqual([]);
      expect(await readdir(outside)).not.toContain('target.json');
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('rejects an oversized body, a non-JSON body, a wrong content type and a body that is not an object', async () => {
    const big = JSON.stringify({ text: 'x'.repeat(MAX_LEVEL_BODY + 10) });
    expect((await send('PUT', '/dev/levels/alpha/big', big)).status).toBe(413);
    const bigCampaign = JSON.stringify({ id: 'big', name: 'x'.repeat(MAX_CAMPAIGN_BODY + 10) });
    expect((await send('POST', '/dev/campaigns', bigCampaign)).status).toBe(413);
    expect((await send('PUT', '/dev/levels/alpha/x', 'not json at all')).status).toBe(400);
    expect((await send('PUT', '/dev/levels/alpha/x', '[1,2]')).status).toBe(400);
    expect((await send('PUT', '/dev/levels/alpha/x', { text: 5 })).status).toBe(400);
    expect((await send('PUT', '/dev/levels/alpha/x', { text: levelText(), baseHash: 5 })).status).toBe(400);
    expect((await send('PUT', '/dev/levels/alpha/x', { text: levelText() }, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await send('POST', '/dev/campaigns', { id: 'x', name: 'X' }, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await send('POST', '/dev/campaigns', { id: 'nameless' })).status).toBe(400);
    expect(await readdir(join(dir, 'alpha', 'maps'))).toEqual([]);
    expect(await readdir(dir)).toEqual(['alpha']);
  });

  it('rejects level text that is not JSON or fails the parser, naming the errors', async () => {
    expect((await put('/dev/levels/alpha/x', 'this is not json')).status).toBe(400);
    const bad = await put('/dev/levels/alpha/x', JSON.stringify({ format: 'wst-level', version: 2, terrain: { width: 3 } }));
    expect(bad.status).toBe(422);
    expect(((await bad.json()) as { errors: string[] }).errors.length).toBeGreaterThan(0);
    expect((await put('/dev/levels/alpha/x', '42')).status).toBe(422);
    expect(await readdir(join(dir, 'alpha', 'maps'))).toEqual([]);
    expect((await campaignJson()).maps).toEqual(['one']);
  });

  it('limits writes per address (reads are not limited)', async () => {
    address = '10.9.9.9';
    const statuses: number[] = [];
    for (let i = 0; i < 25; i++) statuses.push((await send('POST', '/dev/campaigns', { id: 'bad id', name: 'x' })).status);
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
    expect(statuses[0]).toBe(400);
    for (let i = 0; i < 25; i++) expect((await send('GET', '/dev/levels')).status).toBe(200);
  });

  it('answers 405 for a known path with the wrong method and 404 for other dev paths', async () => {
    expect((await send('DELETE', '/dev/levels/alpha/one')).status).toBe(405);
    expect((await send('POST', '/dev/levels')).status).toBe(405);
    expect((await send('GET', '/dev/other')).status).toBe(404);
    expect((await send('GET', '/dev/levels/alpha')).status).toBe(404);
  });
});

describe('dev campaign.json endpoints', () => {
  const list = async () => (await (await send('GET', '/dev/campaigns')).json()) as { id: string; hash: string; fields: Record<string, unknown> }[];
  const putCampaign = (id: string, fields: unknown, baseHash?: string) => send('PUT', `/dev/campaigns/${id}`, { fields, ...(baseHash !== undefined && { baseHash }) });
  const rawJson = () => readFile(join(dir, 'alpha', 'campaign.json'), 'utf8');

  it('are 404 when dev tools are off', async () => {
    enabled = false;
    expect((await send('GET', '/dev/campaigns')).status).toBe(404);
    expect((await putCampaign('alpha', { name: 'X' }, 'abc')).status).toBe(404);
  });

  it('list every campaign with its whole campaign.json and a hash', async () => {
    await writeFile(join(dir, 'alpha', 'campaign.json'), JSON.stringify({ name: 'Alpha', order: 3, music: 'calm', maps: [] }));
    const [alpha] = await list();
    expect(alpha.id).toBe('alpha');
    expect(alpha.fields).toEqual({ name: 'Alpha', order: 3, music: 'calm', maps: [] });
    expect(alpha.hash).toBe(hashOf(await rawJson()));
  });

  it('write validated fields, keep unknown fields, and return the new hash', async () => {
    await put('/dev/levels/alpha/one', levelText('One'));
    await put('/dev/levels/alpha/two', levelText('Two'));
    await writeFile(join(dir, 'alpha', 'campaign.json'), JSON.stringify({ name: 'Alpha', order: 3, summary: 'First', maps: ['one'], palette: { track: 'x' } }));
    const [before] = await list();
    const res = await putCampaign('alpha', { ...before.fields, name: ' Alpha 2 ', order: -5, story: ['One', '', ' Two '], maps: ['two', 'one'] }, before.hash);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { hash: string; fields: Record<string, unknown> };
    const onDisk = JSON.parse(await rawJson());
    expect(onDisk).toEqual({ name: 'Alpha 2', order: -5, summary: 'First', story: ['One', 'Two'], maps: ['two', 'one'], palette: { track: 'x' } });
    expect(body.fields).toEqual(onDisk);
    expect(body.hash).toBe(hashOf(await rawJson()));
    // The saved file is read by the loader as the editor meant.
    const { normaliseCampaignJson } = await import('../src/campaign');
    expect(normaliseCampaignJson(onDisk, 'alpha')).toMatchObject({ name: 'Alpha 2', order: -5, maps: ['two', 'one'] });
  });

  it('save music, image and the ending, and drop them when emptied', async () => {
    const [before] = await list();
    const ending = { title: ' Done ', story: ['A', ' ', 'B'], image: 'end.png' };
    const res = await putCampaign('alpha', { ...before.fields, maps: [], music: ' calm.ogg ', image: 'b.jpg', ending }, before.hash);
    expect(res.status).toBe(200);
    expect(JSON.parse(await rawJson())).toMatchObject({ music: 'calm.ogg', image: 'b.jpg', ending: { title: 'Done', story: ['A', 'B'], image: 'end.png' } });
    const [now] = await list();
    const cleared = await putCampaign('alpha', { ...now.fields, music: '', image: '', ending: { title: '', story: [] } }, now.hash);
    expect(cleared.status).toBe(200);
    const onDisk = JSON.parse(await rawJson());
    expect(onDisk).not.toHaveProperty('music');
    expect(onDisk).not.toHaveProperty('image');
    expect(onDisk).not.toHaveProperty('ending');
  });

  it('refuse a stale hash, and a missing one', async () => {
    const [before] = await list();
    const fields = { ...before.fields, maps: [] };
    expect((await putCampaign('alpha', fields, 'stale')).status).toBe(409);
    expect((await putCampaign('alpha', fields)).status).toBe(400);
    const stale = (await (await putCampaign('alpha', fields, 'stale')).json()) as { currentHash: string };
    expect(stale.currentHash).toBe(before.hash);
    expect((await putCampaign('alpha', fields, before.hash)).status).toBe(200);
  });

  it('refuse bad fields and levels with no file, naming the problems, without writing', async () => {
    const [before] = await list();
    const text = await rawJson();
    const bad: unknown[] = [
      { ...before.fields, name: '' },
      { ...before.fields, name: 'x'.repeat(61) },
      { ...before.fields, order: 'first' },
      { ...before.fields, order: Infinity },
      { ...before.fields, summary: 5 },
      { ...before.fields, story: 'text' },
      { ...before.fields, story: Array.from({ length: 41 }, () => 'a') },
      { ...before.fields, story: ['x'.repeat(2001)] },
      { ...before.fields, maps: ['../escape'] },
      { ...before.fields, maps: ['one'] }, // no file
      { ...before.fields, music: '../x.mp3' },
      { ...before.fields, image: 'a/b.png' },
      { ...before.fields, image: 'a.gif' },
      { ...before.fields, ending: 'text' },
      { ...before.fields, ending: { title: 'x'.repeat(81) } },
      { ...before.fields, ending: { story: Array.from({ length: 13 }, () => 'a') } },
      { ...before.fields, ending: { story: ['x'.repeat(1001)] } },
      { ...before.fields, ending: { image: '../e.png' } },
    ];
    for (const fields of bad) {
      const res = await putCampaign('alpha', { story: [], summary: '', ...(fields as object) }, before.hash);
      expect(res.status, JSON.stringify(fields).slice(0, 60)).toBe(422);
      expect(((await res.json()) as { errors: string[] }).errors.length).toBeGreaterThan(0);
    }
    await put('/dev/levels/alpha/one', levelText('One'));
    const twice = await putCampaign('alpha', { name: 'A', order: 1, summary: '', story: [], maps: ['one', 'one'] }, hashOf(await rawJson()));
    expect(twice.status).toBe(422);
    expect(await readdir(dir)).toEqual(['alpha']);
    expect((await rawJson()).includes('Alpha')).toBe(true);
    expect(text.includes('Alpha')).toBe(true);
  });

  it('only write inside the campaigns folder, to a campaign that exists, within size limits', async () => {
    const [before] = await list();
    for (const id of ['a%2fb', 'a b', 'x'.repeat(41)]) expect((await putCampaign(id, before.fields, before.hash)).status, id).toBe(400);
    expect((await putCampaign('ghost', before.fields, before.hash)).status).toBe(404);
    expect(await readdir(dir)).toEqual(['alpha']);
    const big = JSON.stringify({ fields: { ...before.fields, extra: 'x'.repeat(MAX_CAMPAIGN_WRITE_BODY) }, baseHash: before.hash });
    expect((await send('PUT', '/dev/campaigns/alpha', big)).status).toBe(413);
    expect((await send('PUT', '/dev/campaigns/alpha', { fields: [1], baseHash: before.hash })).status).toBe(400);
    expect((await send('PUT', '/dev/campaigns/alpha', { fields: {}, baseHash: 5 })).status).toBe(400);
    expect((await send('DELETE', '/dev/campaigns/alpha')).status).toBe(405);
  });

  it('keep the file CRLF when it was', async () => {
    const [before] = await list();
    await writeFile(join(dir, 'alpha', 'campaign.json'), JSON.stringify({ name: 'Alpha', order: 3, summary: 'First', maps: [] }, null, 2).replace(/\n/g, '\r\n'));
    const hash = hashOf(await rawJson());
    expect((await putCampaign('alpha', { ...before.fields, maps: [], summary: 'Changed' }, hash)).status).toBe(200);
    expect((await rawJson()).includes('\r\n')).toBe(true);
  });
});
