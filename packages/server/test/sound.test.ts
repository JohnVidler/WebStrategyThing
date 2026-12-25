import { mkdtemp, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { level, loadSounds, sendSound } from '../src/sound';

async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'wst-sound-'));
  await writeFile(join(dir, 'a.mp3'), Buffer.from('0123456789'));
  await writeFile(
    join(dir, 'sound_manifest.json'),
    JSON.stringify([
      { filename: 'sound/a.mp3', name: 'A', author: 'Au', License: 'L', tags: ['ui.click', 'Bad Tag', 'ui.confirm'], volume: 3 },
      { filename: 'sound/missing.mp3', name: 'Missing', tags: ['ui.click'] },
      { filename: 'sound/a.mp3', name: 'Untagged', tags: [] },
      { filename: 'sound/../../etc/passwd', name: 'Evil', tags: ['ui.click'] },
      { tag: 'ui.cancel', use: ['ui.click', 'Bad Tag'], only: true, cooldownMs: 50 },
      { tag: 'Not A Tag', use: [] },
      { tag: 'ui.hover', use: [] },
    ]),
  );
  return dir;
}

function fakeResponse() {
  const out = { status: 0, headers: {} as Record<string, unknown>, body: undefined as unknown };
  const res = {
    writeHead(status: number, headers: Record<string, unknown> = {}) {
      out.status = status;
      out.headers = headers;
      return res;
    },
    end(body?: unknown) {
      out.body = body;
      return res;
    },
  };
  return { res: res as unknown as ServerResponse, out };
}

describe('sound', () => {
  it('lists existing, tagged sounds and valid tag entries', async () => {
    const bank = await loadSounds(await folder());
    expect(bank.sounds.map((s) => s.file)).toEqual(['a.mp3']);
    expect(bank.sounds[0]).toMatchObject({ tags: ['ui.click', 'ui.confirm'], license: 'L', volume: 1 });
    expect(bank.tags.map((t) => t.tag)).toEqual(['ui.cancel', 'ui.hover']);
    expect(bank.tags[0]).toMatchObject({ use: ['ui.click'], only: true, cooldownMs: 50 });
  });

  it('reads volume as a number or a min/max range', () => {
    expect(level(0.5, 1)).toBe(0.5);
    expect(level({ min: 0.8, max: 0.3 }, 1)).toEqual({ min: 0.3, max: 0.8 });
    expect(level({ min: -2, max: 5 }, 1)).toEqual({ min: 0, max: 1 });
    expect(level({ min: 'x' }, 0.9)).toBe(0.9);
  });

  it('returns nothing when there is no manifest', async () => {
    expect(await loadSounds(await mkdtemp(join(tmpdir(), 'wst-empty-')))).toEqual({ sounds: [], tags: [] });
  });

  it('merges the core and licensed folders: core tag entries win, files are served from whichever folder has them', async () => {
    const core = await folder();
    const licensed = await mkdtemp(join(tmpdir(), 'wst-sound-lic-'));
    await writeFile(join(licensed, 'b.mp3'), Buffer.from('abc'));
    await writeFile(
      join(licensed, 'sound_manifest.json'),
      JSON.stringify([
        { filename: 'sound/b.mp3', name: 'B', tags: ['ui.error'] },
        { filename: 'sound/gone.mp3', name: 'Not downloaded', tags: ['ui.error'] },
        { tag: 'ui.hover', use: ['ui.click'], cooldownMs: 999 },
      ]),
    );
    const bank = await loadSounds([core, licensed]);
    expect(bank.sounds.map((s) => s.file).sort()).toEqual(['a.mp3', 'b.mp3']);
    expect(bank.tags.filter((t) => t.tag === 'ui.hover')).toEqual([expect.objectContaining({ use: [], cooldownMs: 0 })]);
    const b = fakeResponse();
    await sendSound({ method: 'GET', headers: {} } as IncomingMessage, b.res, 'b.mp3', [core, licensed]);
    expect(b.out.status).toBe(200);
    expect(b.out.headers['content-length']).toBe(3);
    const gone = fakeResponse();
    await sendSound({ method: 'GET', headers: {} } as IncomingMessage, gone.res, 'gone.mp3', [core, licensed]);
    expect(gone.out.status).toBe(404);
  });

  it('follows manifest edits although the listed names are kept between requests', async () => {
    const dir = await folder();
    const get = async (file: string) => {
      const r = fakeResponse();
      await sendSound({ method: 'GET', headers: {} } as IncomingMessage, r.res, file, dir);
      return r.out.status;
    };
    expect(await get('a.mp3')).toBe(200);
    expect(await get('a.mp3')).toBe(200); // the second answer comes from the kept names
    await writeFile(join(dir, 'b.mp3'), Buffer.from('abc'));
    expect(await get('b.mp3')).toBe(404); // not listed yet
    await writeFile(join(dir, 'sound_manifest.json'), JSON.stringify([{ filename: 'sound/b.mp3', name: 'B', tags: ['ui.click'] }]));
    expect(await get('b.mp3')).toBe(200);
    expect(await get('a.mp3')).toBe(404); // dropped from the manifest
  });

  it('serves only files named in the manifest', async () => {
    const dir = await folder();
    const bad = fakeResponse();
    await sendSound({ method: 'GET', headers: {} } as IncomingMessage, bad.res, '../sound_manifest.json', dir);
    expect(bad.out.status).toBe(404);
    const ok = fakeResponse();
    await sendSound({ method: 'GET', headers: {} } as IncomingMessage, ok.res, 'a.mp3', dir);
    expect(ok.out.status).toBe(200);
    expect(ok.out.headers['content-length']).toBe(10);
  });
});
