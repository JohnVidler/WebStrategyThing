import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { LEVEL_FORMAT, LEVEL_VERSION, parseLevel, serialiseLevel } from '@wst/engine';
import type { WebSocket } from 'ws';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_LEVEL_BODY } from '../src/devLevels';
import { clearPlaytests, handleDevPlaytest, MAX_PLAYTESTS, PLAYTEST_TTL_MS, playtestLevel, TEST_CAMPAIGN } from '../src/devPlaytest';
import { Match } from '../src/match';
import { startServer, type RunningServer } from '../src/server';

const ROOT = '/api/v1';
let enabled = true;
let clock = 1_000_000;
let address = '10.0.0.1';
let http: Server;
let base: string;

beforeAll(async () => {
  http = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (!handleDevPlaytest(req, res, path, ROOT, address, { enabled: () => enabled, now: () => clock })) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}${ROOT}`;
});
afterAll(() => new Promise<void>((ok) => http.close(() => ok())));
beforeEach(() => {
  enabled = true;
  clock = 1_000_000;
  address = `10.0.1.${Math.floor(Math.random() * 250) + 1}`;
  clearPlaytests();
});
afterEach(() => vi.restoreAllMocks());

const levelText = (name = 'Test me', size = 32): string => {
  const parsed = parseLevel({
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    meta: { name },
    terrain: { width: size, height: size, rows: Array.from({ length: size }, () => '0'.repeat(size)) },
    factions: [
      { slot: 1, name: 'You', colour: 0x4ea1ff, kind: 'player', team: 0, matter: 500, start: { type: 'drop', x: 8, y: 8 } },
      { slot: 2, name: 'Raiders', kind: 'bot', matter: 300, start: { type: 'base', x: 24, y: 24 }, bot: { skill: 2, pace: 1, home: { x: 22, y: 22 } } },
    ],
  });
  return serialiseLevel(parsed.doc!);
};
const peek = (id: string) => playtestLevel(id, { enabled: () => true, now: clock });
const post = (body: unknown, headers: Record<string, string> = { 'content-type': 'application/json' }) =>
  fetch(`${base}/dev/playtest`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('play-test endpoint', () => {
  it('keeps a valid level under a temporary id and hands it to a room lookup', async () => {
    const res = await post({ text: levelText('Round trip') });
    expect(res.status).toBe(201);
    const { id, campaign } = (await res.json()) as { id: string; campaign: string };
    expect(campaign).toBe(TEST_CAMPAIGN);
    expect(id).toMatch(/^test-[0-9a-f]{12}$/);
    const found = peek(id);
    expect(found?.level.doc.meta.name).toBe('Round trip');
    expect(found?.fog).toBe(true);
    expect(peek('test-000000000000')).toBeUndefined();
  });

  it('remembers the fog option', async () => {
    const { id } = (await (await post({ text: levelText(), fog: false })).json()) as { id: string };
    expect(peek(id)?.fog).toBe(false);
    expect((await post({ text: levelText(), fog: 'no' })).status).toBe(400);
  });

  it('refuses bad input: not JSON, wrong type, a level the parser rejects (422 with errors), wrong method and content type', async () => {
    expect((await post('{ nope')).status).toBe(400);
    expect((await post('[1]')).status).toBe(400);
    expect((await post({ text: 5 })).status).toBe(400);
    expect((await post({ text: 'not json' })).status).toBe(400);
    const bad = await post({ text: JSON.stringify({ format: LEVEL_FORMAT, version: LEVEL_VERSION, terrain: { rows: [] } }) });
    expect(bad.status).toBe(422);
    expect(((await bad.json()) as { errors: string[] }).errors.length).toBeGreaterThan(0);
    expect((await post({ text: levelText() }, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await fetch(`${base}/dev/playtest`)).status).toBe(405);
  });

  it('caps the body size', async () => {
    const res = await post({ text: 'x'.repeat(MAX_LEVEL_BODY + 10) }).catch(() => undefined);
    if (res) expect(res.status).toBe(413); // a reset connection is also a refusal
  });

  it('keeps only a handful, dropping the oldest', async () => {
    const ids: string[] = [];
    for (let i = 0; i < MAX_PLAYTESTS + 2; i++) {
      clock += 1000; // spaced out, so the rate limit refills
      ids.push(((await (await post({ text: levelText(`L${i}`) })).json()) as { id: string }).id);
    }
    expect(peek(ids[0])).toBeUndefined();
    expect(peek(ids[1])).toBeUndefined();
    expect(peek(ids[2])).toBeDefined();
    expect(peek(ids[ids.length - 1])).toBeDefined();
  });

  it('expires after a while, and using a level renews it', async () => {
    const { id } = (await (await post({ text: levelText() })).json()) as { id: string };
    clock += PLAYTEST_TTL_MS - 1000;
    expect(peek(id)).toBeDefined(); // renewed here
    clock += PLAYTEST_TTL_MS - 1000;
    expect(peek(id)).toBeDefined();
    clock += PLAYTEST_TTL_MS + 1;
    expect(peek(id)).toBeUndefined();
  });

  it('is rate limited per address (429)', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 14; i++) statuses.push((await post({ text: levelText() })).status);
    expect(statuses.slice(0, 10).every((s) => s === 201)).toBe(true);
    expect(statuses).toContain(429);
  });

  it('answers nothing (404) and stores nothing when dev tools are off', async () => {
    enabled = false;
    expect((await post({ text: levelText() })).status).toBe(404);
    enabled = true;
    const { id } = (await (await post({ text: levelText() })).json()) as { id: string };
    enabled = false;
    expect(playtestLevel(id, { enabled: () => false, now: clock })).toBeUndefined();
  });

  it('starts a campaign match that plays from the kept level', async () => {
    const { id } = (await (await post({ text: levelText('Playable') })).json()) as { id: string };
    const { level } = peek(id)!;
    const match = new Match({ mode: 'campaign', level, fog: false });
    const socket = { readyState: 1, send: () => undefined, close: () => undefined } as unknown as WebSocket;
    match.join(socket);
    expect(match.map.name).toBe('Playable');
    expect(match.roster()).toHaveLength(2);
    const before = match.sim.tick;
    for (let i = 0; i < 20; i++) (match as unknown as { tick(): void }).tick();
    expect(match.sim.tick).toBeGreaterThan(before);
  });
});

describe('through the real server', () => {
  it('is 404 unless WST_DEV_TOOLS=1 (never under NODE_ENV=production); a room can be opened from a kept level only while on', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const server: RunningServer = await startServer(0);
    const api = `http://127.0.0.1:${server.port}${ROOT}`;
    const was = { dev: process.env.WST_DEV_TOOLS, node: process.env.NODE_ENV };
    const send = (path: string, body: unknown) => fetch(`${api}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    try {
      delete process.env.WST_DEV_TOOLS;
      expect((await send('/dev/playtest', { text: levelText() })).status).toBe(404);
      process.env.WST_DEV_TOOLS = '1';
      process.env.NODE_ENV = 'production';
      expect((await send('/dev/playtest', { text: levelText() })).status).toBe(404);
      expect((await send('/rooms', { mode: 'campaign', campaign: TEST_CAMPAIGN, level: 'test-000000000000' })).status).toBe(404);
      process.env.NODE_ENV = 'test';
      const made = await send('/dev/playtest', { text: levelText('Via server'), fog: false });
      expect(made.status).toBe(201);
      const { id } = (await made.json()) as { id: string };
      const room = await send('/rooms', { mode: 'campaign', campaign: TEST_CAMPAIGN, level: id, index: 0 });
      expect(room.status).toBe(201);
      const { room: roomId } = (await room.json()) as { room: string };
      const about = (await (await fetch(`${api}/rooms/${roomId}`)).json()) as { mode: string; mapName: string; campaign: { id: string; level: string } };
      expect(about).toMatchObject({ mode: 'campaign', mapName: 'Via server', campaign: { id: TEST_CAMPAIGN, level: id } });
      // The room outlives the dev flag being turned off, but a new one cannot be opened from the kept level.
      delete process.env.WST_DEV_TOOLS;
      expect((await send('/rooms', { mode: 'campaign', campaign: TEST_CAMPAIGN, level: id })).status).toBe(404);
      process.env.WST_DEV_TOOLS = '1';
      expect((await send('/rooms', { mode: 'campaign', campaign: TEST_CAMPAIGN, level: 'test-nothere00000' })).status).toBe(404);
    } finally {
      if (was.dev === undefined) delete process.env.WST_DEV_TOOLS;
      else process.env.WST_DEV_TOOLS = was.dev;
      if (was.node === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = was.node;
      await server.close();
    }
  });
});
