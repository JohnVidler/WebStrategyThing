import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCampaigns, sendCampaignImage } from '../src/campaign';
import { validateCampaignJson } from '../src/devLevels';

const rows = Array.from({ length: 48 }, () => '0'.repeat(48));
const level = { format: 'wst-level', version: 2, seed: 1, meta: { name: 'One', briefing: { title: 'T', story: ['Hi.'] } }, terrain: { rows }, factions: [{ slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } }, { slot: 2, name: 'B', kind: 'bot', matter: 300, start: { type: 'base', x: 34, y: 33 }, bot: { skill: 2, pace: 1, home: { x: 38, y: 36 } } }], objects: [] };

async function dir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), 'wst-media-'));
  await mkdir(join(d, 'c/maps'), { recursive: true });
  await mkdir(join(d, 'c/images'), { recursive: true });
  await writeFile(join(d, 'c/maps/one.json'), JSON.stringify(level));
  await writeFile(join(d, 'c/images/cover.png'), 'PNG');
  await writeFile(join(d, 'secret.png'), 'SECRET');
  // Windows refuses symlinks without Developer Mode; the escape check is then only covered by the missing-file case.
  await symlink(join(d, 'secret.png'), join(d, 'c/images/link.png')).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'EPERM') throw e; });
  await writeFile(join(d, 'c/campaign.json'), JSON.stringify({ name: 'C', maps: ['one'], epilogue: ['Fin.'], music: 'a.mp3', levels: { one: { image: 'cover.png', music: '../evil' } } }));
  return d;
}

const fakeRes = () => {
  const r = { status: 0, body: undefined as unknown, writeHead(s: number) { r.status = s; return r; }, end(b?: unknown) { r.body = b; return r; } };
  return r;
};
const get = async (d: string, campaign: string, name: string) => {
  const res = fakeRes();
  await sendCampaignImage({ method: 'GET' } as never, res as never, campaign, name, d);
  return res;
};

describe('campaign media', () => {
  it('reads epilogue, music and per-level media, dropping unsafe values', async () => {
    const { info } = await loadCampaigns(await dir());
    expect(info[0]).toMatchObject({ epilogue: ['Fin.'], music: 'a.mp3' });
    expect(info[0].levels[0].image).toBe('cover.png');
    expect(info[0].levels[0].music).toBeUndefined();
  });

  it('serves only plain image names inside the images folder', async () => {
    const d = await dir();
    expect((await get(d, 'c', 'cover.png')).status).toBe(200);
    for (const name of ['../secret.png', '..%2Fsecret.png', 'link.png', 'missing.png', 'cover.svg', '..']) expect((await get(d, 'c', name)).status).toBe(404);
    expect((await get(d, '../c', 'cover.png')).status).toBe(404);
  });

  it('the editor save check refuses bad media fields and accepts good ones', () => {
    const base = { name: 'A', maps: [] as string[] };
    expect(() => validateCampaignJson(JSON.stringify({ ...base, epilogue: ['x'], music: 'm.mp3', levels: {} }), [])).not.toThrow();
    for (const bad of [{ epilogue: 'x' }, { music: '../m' }, { levels: { a: { image: '../p.png' } } }]) expect(() => validateCampaignJson(JSON.stringify({ ...base, ...bad }), [])).toThrow();
  });
});
