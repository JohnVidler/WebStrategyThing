import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isImageName, isMusicId } from '@wst/engine';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadCampaigns, normaliseCampaignJson } from '../src/campaign';
import { MAX_IMAGE_BYTES, sendCampaignImage } from '../src/campaignImages';

/** M8: campaign music, images and the ending (campaign.json), and the read-only image route. */

let dir: string;
let http: Server;
let base: string;

beforeAll(async () => {
  http = createServer((req, res) => {
    const parts = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).split('/').slice(1);
    // /<campaign>/images/<file>, as server.ts maps it.
    if (parts.length === 3 && parts[1] === 'images') void sendCampaignImage(req, res, parts[0], parts[2], dir);
    else res.writeHead(404).end();
  });
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((ok) => http.close(() => ok())));
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wst-images-'));
  await mkdir(join(dir, 'alpha', 'images'), { recursive: true });
  await mkdir(join(dir, 'secret'), { recursive: true });
  await writeFile(join(dir, 'secret', 'x.png'), 'secret');
  await writeFile(join(dir, 'alpha', 'images', 'a.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await writeFile(join(dir, 'alpha', 'images', 'b.JPG'), 'jpg');
  await writeFile(join(dir, 'alpha', 'images', 'c.webp'), 'webp');
  await writeFile(join(dir, 'alpha', 'images', 'd.gif'), 'gif');
  await writeFile(join(dir, 'alpha', 'images', 'big.png'), Buffer.alloc(MAX_IMAGE_BYTES + 1));
  await writeFile(join(dir, 'alpha', 'images', 'exact.png'), Buffer.alloc(MAX_IMAGE_BYTES));
  await mkdir(join(dir, 'alpha', 'images', 'folder.png'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('the image route', () => {
  it('serves png, jpg and webp with the right type, validators and no sniffing', async () => {
    for (const [name, type] of [['a.png', 'image/png'], ['b.JPG', 'image/jpeg'], ['c.webp', 'image/webp']] as const) {
      const res = await fetch(`${base}/alpha/images/${name}`);
      expect(res.status, name).toBe(200);
      expect(res.headers.get('content-type')).toBe(type);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('cache-control')).toContain('no-cache');
      expect(res.headers.get('etag')).toBeTruthy();
      expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(0);
    }
    const first = await fetch(`${base}/alpha/images/a.png`);
    const again = await fetch(`${base}/alpha/images/a.png`, { headers: { 'if-none-match': first.headers.get('etag')! } });
    expect(again.status).toBe(304);
    await first.arrayBuffer();
    expect((await fetch(`${base}/alpha/images/a.png`, { method: 'HEAD' })).status).toBe(200);
  });

  it('refuses other types, folders, paths, missing files and bad campaign ids', async () => {
    for (const path of ['alpha/images/d.gif', 'alpha/images/nope.png', 'alpha/images/folder.png', 'alpha/images/..%2F..%2Fsecret%2Fx.png', 'alpha/images/../x.png', '..%2Fsecret/images/x.png', 'nobody/images/a.png', 'alpha/images/a.png.exe', 'alpha/images/.png']) {
      expect((await fetch(`${base}/${path}`)).status, path).toBe(404);
    }
  });

  it('refuses a link that leaves the images folder', async () => {
    try {
      await symlink(join(dir, 'secret', 'x.png'), join(dir, 'alpha', 'images', 'link.png'));
    } catch {
      return; // symbolic links need a privilege on some systems
    }
    expect((await fetch(`${base}/alpha/images/link.png`)).status).toBe(404);
  });

  it('serves up to 1 MB and refuses more', async () => {
    expect((await fetch(`${base}/alpha/images/exact.png`)).status).toBe(200);
    expect((await fetch(`${base}/alpha/images/big.png`)).status).toBe(413);
  });
});

describe('image names and music ids', () => {
  it('accept plain names only', () => {
    for (const ok of ['a.png', 'A-b_1.jpg', 'x.JPEG', 'y.webp']) expect(isImageName(ok), ok).toBe(true);
    for (const bad of ['', '../a.png', 'a/b.png', 'a\\b.png', 'a.gif', 'a.png.js', 'a..png', '.png', 'a b.png', `${'x'.repeat(61)}.png`, 5, undefined]) expect(isImageName(bad), String(bad)).toBe(false);
    expect(isMusicId('Track 1.ogg')).toBe(true);
    for (const bad of ['', 'a/b.mp3', 'a\\b.mp3', '.hidden', 'x'.repeat(81), 'a\nb', 5]) expect(isMusicId(bad), String(bad)).toBe(false);
  });
});

describe('campaign.json music, image and ending', () => {
  it('are read, trimmed and capped', () => {
    const n = normaliseCampaignJson(
      {
        name: 'A',
        music: ' calm.ogg ',
        image: 'banner.jpg',
        ending: { title: ` ${'T'.repeat(100)} `, story: Array.from({ length: 15 }, (_, i) => (i === 0 ? 'x'.repeat(1200) : `p${i}`)).concat(['  ']), image: 'end.png', extra: 1 },
      },
      'a',
    );
    expect(n.music).toBe('calm.ogg');
    expect(n.image).toBe('banner.jpg');
    expect(n.ending?.title).toHaveLength(80);
    expect(n.ending?.story).toHaveLength(12);
    expect(n.ending?.story[0]).toHaveLength(1000);
    expect(n.ending?.image).toBe('end.png');
    expect(n.ending).not.toHaveProperty('extra');
  });

  it('drop bad values instead of passing them on', () => {
    const n = normaliseCampaignJson({ name: 'A', music: '../x', image: '../a.png', ending: { title: 'T', story: [], image: 'a.gif' } }, 'a');
    expect(n).not.toHaveProperty('music');
    expect(n).not.toHaveProperty('image');
    expect(n.ending).toEqual({ title: 'T', story: [] });
    expect(normaliseCampaignJson({ name: 'A', ending: { title: '', story: [] } }, 'a')).not.toHaveProperty('ending');
    expect(normaliseCampaignJson({ name: 'A', ending: 'x', music: 5, image: [] }, 'a')).toEqual({ name: 'A', order: 100, summary: '', story: [], maps: [] });
  });

  it('reach the client list, with the level briefing image', async () => {
    const level = {
      format: 'wst-level',
      version: 2,
      meta: { name: 'One', briefing: { title: 'One', story: ['Hi.'], image: 'gate.jpg' } },
      terrain: { rows: Array.from({ length: 32 }, () => '0'.repeat(32)) },
      factions: [{ slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } }],
    };
    await mkdir(join(dir, 'beta', 'maps'), { recursive: true });
    await writeFile(join(dir, 'beta', 'maps', 'one.json'), JSON.stringify(level));
    await writeFile(join(dir, 'beta', 'campaign.json'), JSON.stringify({ name: 'Beta', music: 'calm.ogg', image: 'b.png', ending: { title: 'Done', story: ['Bye.'] }, maps: ['one'] }));
    const [beta] = (await loadCampaigns(dir)).info;
    expect(beta).toMatchObject({ id: 'beta', music: 'calm.ogg', image: 'b.png', ending: { title: 'Done', story: ['Bye.'] } });
    expect(beta.levels[0].briefing.image).toBe('gate.jpg');
    // A campaign without them carries none of the keys.
    await writeFile(join(dir, 'beta', 'campaign.json'), JSON.stringify({ name: 'Beta', maps: ['one'] }));
    const [plain] = (await loadCampaigns(dir)).info;
    expect(plain).not.toHaveProperty('music');
    expect(plain).not.toHaveProperty('ending');
  });
});
