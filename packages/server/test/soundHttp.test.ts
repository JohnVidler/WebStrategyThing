import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RunningServer } from '../src/server';
import type { SoundBank } from '../src/sound';

// Sounds over real HTTP, from a folder of our own (SOUND_DIR is read when the server module loads).
let server: RunningServer;
const nested = 'voice/a/neutral/kokoro/marine.flat.1.mp3';
const licensed = 'old flat.name.mp3';

beforeAll(async () => {
  const root = await mkdtemp(join(tmpdir(), 'wst-sound-http-'));
  const dir = join(root, 'sound');
  await mkdir(join(dir, 'voice/a/neutral/kokoro'), { recursive: true });
  await writeFile(join(dir, nested), 'nested body');
  await writeFile(join(dir, licensed), 'flat body');
  await writeFile(join(dir, 'unlisted.mp3'), 'unlisted');
  await writeFile(join(root, 'secret.mp3'), 'secret');
  const entry = (filename: string) => ({ filename, tags: ['ui.click'] });
  await writeFile(
    join(dir, 'sound_manifest.json'),
    JSON.stringify([
      entry(`sound\\${nested.replaceAll('/', '\\')}`),
      entry(`sound/${licensed}`),
      entry('sound/../secret.mp3'),
      entry('../secret.mp3'),
      entry(join(root, 'secret.mp3')),
      entry('sound/voice/a//neutral/kokoro/marine.flat.1.mp3'),
    ]),
  );
  vi.stubEnv('SOUND_DIR', dir);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const { startServer } = await import('../src/server');
  server = await startServer(0);
});
afterAll(async () => {
  await server.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const get = (path: string) => fetch(`http://127.0.0.1:${server.port}/api/v1/sound${path}`);

/** The request line exactly as written: `fetch` would tidy the path first. */
const rawStatus = (path: string): Promise<string> =>
  new Promise((resolve) => {
    const socket = connect(server.port, '127.0.0.1', () => socket.write(`GET /api/v1/sound/${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
    let text = '';
    socket.on('data', (d) => (text += d.toString()));
    socket.on('close', () => resolve(text));
  });

describe('sound over HTTP', () => {
  it('lists only paths inside the folder', async () => {
    const bank = (await (await get('')).json()) as SoundBank;
    expect(bank.sounds.map((s) => s.file)).toEqual([nested, licensed]);
  });

  it('serves a nested file, with real or encoded slashes, and a flat one', async () => {
    for (const path of [nested.split('/').map(encodeURIComponent).join('/'), encodeURIComponent(nested)]) {
      const res = await get(`/${path}?v=1`);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('content-type')).toBe('audio/mpeg');
      expect(await res.text()).toBe('nested body');
    }
    expect(await (await get(`/${encodeURIComponent(licensed)}`)).text()).toBe('flat body');
  });

  it('refuses everything else', async () => {
    const hostile = [
      'unlisted.mp3',
      '../secret.mp3',
      '..%2Fsecret.mp3',
      '%2e%2e%2fsecret.mp3',
      'voice/a/..%2F..%2Fsecret.mp3',
      'voice%5Ca%5Cneutral%5Ckokoro%5Cmarine.flat.1.mp3',
      'voice\\a\\neutral%5Ckokoro/marine.flat.1.mp3',
      '%2Fetc%2Fpasswd',
      '/etc/passwd',
      `voice/a//neutral/kokoro/marine.flat.1.mp3`,
      'voice%2Fa%2F%2Fneutral/kokoro/marine.flat.1.mp3',
      './%2E/unlisted.mp3',
      `${nested}%00`,
      `${nested}/`,
      'voice%252Fa%252Fneutral%252Fkokoro%252Fmarine.flat.1.mp3', // decoded once, not twice
      '%E0%A4%A',
      '%',
      'voice/a',
    ];
    for (const path of hostile) expect(await rawStatus(path), path).toMatch(/^HTTP\/1\.1 404/);
    expect((await get(`/${nested}`)).status).toBe(200); // still up
  });
});
