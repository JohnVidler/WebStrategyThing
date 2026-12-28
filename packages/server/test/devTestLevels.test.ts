import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { LEVEL_FORMAT, LEVEL_VERSION, parseLevel, serialiseLevel } from '@wst/engine';
import type { WebSocket } from 'ws';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTestLevels, handleDevTestLevels, keepTestLevel, MAX_FAST_FORWARD_SECONDS, MAX_TEST_BODY, MAX_TEST_LEVELS, parseTestOptions, startAtMarker, TEST_CAMPAIGN, TEST_TTL_MS, testLevel, testLevelCount } from '../src/devTestLevels';
import { Match } from '../src/match';
import { startServer, type RunningServer } from '../src/server';

// Matches on this thread; devTestLevels.workers.test.ts runs these again with workers.
process.env.WST_WORKERS ??= '0';

const ROOT = '/api/v1';
let enabled = true;
let clock = 1_000_000;
let address = '10.1.0.1';
let http: Server;
let base: string;

beforeAll(async () => {
  http = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (!handleDevTestLevels(req, res, path, ROOT, address, { enabled: () => enabled, now: () => clock })) res.writeHead(404).end();
  });
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}${ROOT}`;
});
afterAll(() => new Promise<void>((ok) => http.close(() => ok())));
beforeEach(() => {
  enabled = true;
  clock += 10_000_000;
  address = `10.1.0.${Math.floor(Math.random() * 250) + 1}`;
  clearTestLevels();
});
afterEach(() => clearTestLevels());

const levelText = (name = 'T'): string =>
  serialiseLevel(
    parseLevel({
      format: LEVEL_FORMAT,
      version: LEVEL_VERSION,
      meta: { name },
      terrain: { width: 32, height: 32, rows: Array.from({ length: 32 }, () => '0'.repeat(32)) },
      factions: [{ slot: 1, name: 'You', colour: 0x4ea1ff, kind: 'player', team: 0, matter: 500, start: { type: 'drop', x: 8, y: 8 } }],
    }).doc!,
  );
const post = (body: unknown, headers: Record<string, string> = { 'content-type': 'application/json' }) =>
  fetch(`${base}/dev/test-levels`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('test level endpoint', () => {
  it('is a 404 when dev tools are off', async () => {
    enabled = false;
    expect((await post({ text: levelText() })).status).toBe(404);
    expect(testLevelCount()).toBe(0);
  });

  it('keeps a valid document under a random id', async () => {
    const res = await post({ text: levelText('Mine') });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    expect(testLevel(id, clock)?.doc.meta.name).toBe('Mine');
  });

  it('refuses bad documents, bad bodies and other methods', async () => {
    expect((await post({ text: '{ nope' })).status).toBe(400);
    expect((await post({ text: JSON.stringify({ format: 'x' }) })).status).toBe(422);
    expect((await post({ nope: 1 })).status).toBe(400);
    expect((await post('not json')).status).toBe(400);
    expect((await post({ text: 'x' }, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await fetch(`${base}/dev/test-levels`)).status).toBe(405);
    expect(testLevelCount()).toBe(0);
  });

  it('caps the body size', async () => {
    const res = await post({ text: 'x'.repeat(MAX_TEST_BODY + 10) });
    expect(res.status).toBe(413);
    expect(testLevelCount()).toBe(0);
  });

  it('is rate limited per address', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await post({ text: '{}' })).status);
    expect(codes).toContain(429);
  });

  it('keeps only a handful, dropping the oldest', async () => {
    address = '10.9.9.9';
    const ids: string[] = [];
    for (let i = 0; i < MAX_TEST_LEVELS + 1; i++) {
      clock += 5000; // refill the rate allowance
      ids.push(((await (await post({ text: levelText() })).json()) as { id: string }).id);
    }
    expect(testLevelCount()).toBe(MAX_TEST_LEVELS);
    expect(testLevel(ids[0], clock)).toBeUndefined();
    expect(testLevel(ids[MAX_TEST_LEVELS], clock)).toBeDefined();
  });

  it('expires levels that are not used, and lookups keep one alive', async () => {
    const { id } = (await (await post({ text: levelText() })).json()) as { id: string };
    const { id: other } = (await (await post({ text: levelText() })).json()) as { id: string };
    expect(testLevel(id, clock + TEST_TTL_MS - 1)).toBeDefined();
    expect(testLevel(id, clock + TEST_TTL_MS + 100)).toBeDefined();
    expect(testLevel(other, clock + TEST_TTL_MS + 100)).toBeUndefined();
  });
});

describe('test level rooms', () => {
  it('starts a campaign room from a test id, only with dev tools on', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server: RunningServer = await startServer(0);
    const was = { dev: process.env.WST_DEV_TOOLS, node: process.env.NODE_ENV };
    try {
      process.env.WST_DEV_TOOLS = '1';
      process.env.NODE_ENV = 'test';
      const url = `http://127.0.0.1:${server.port}/api/v1`;
      const kept = await fetch(`${url}/dev/test-levels`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: levelText('Play') }) });
      expect(kept.status).toBe(201);
      const made = (await kept.json()) as { id: string };
      const open = (level: string) => fetch(`${url}/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'campaign', campaign: TEST_CAMPAIGN, level }) });
      const res = await open(made.id);
      expect(res.status).toBe(201);
      const { room } = (await res.json()) as { room: string };
      const info = (await (await fetch(`${url}/rooms/${room}`)).json()) as { mode: string; mapName: string; campaign: { id: string; level: string } };
      expect(info.mode).toBe('campaign');
      expect(info.mapName).toBe('Play');
      expect(info.campaign).toMatchObject({ id: TEST_CAMPAIGN, level: made.id });
      expect((await open('ffffffffffff')).status).toBe(404);
      process.env.WST_DEV_TOOLS = '0';
      expect((await open(made.id)).status).toBe(404);
    } finally {
      if (was.dev === undefined) delete process.env.WST_DEV_TOOLS;
      else process.env.WST_DEV_TOOLS = was.dev;
      if (was.node === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = was.node;
      await server.close();
      vi.restoreAllMocks();
    }
  });

  it('builds a match from the kept level', () => {
    const kept = keepTestLevel(levelText('M'), clock);
    if (!('id' in kept)) throw new Error('not kept');
    const level = testLevel(kept.id, clock)!;
    const match = new Match({ fog: false, mapId: 'x', mode: 'campaign', level, devTools: true });
    expect(match.mode).toBe('campaign');
    expect(match.map.name).toBe('M');
    match.stop();
  });
});

describe('test options', () => {
  const withMarker = (): string => {
    const doc = JSON.parse(levelText('Opts')) as Record<string, unknown>;
    doc.markers = [{ name: 'Far', x: 20, y: 22 }];
    return JSON.stringify(doc);
  };
  const keptLevel = () => {
    const kept = keepTestLevel(withMarker(), clock);
    if (!('id' in kept)) throw new Error('not kept');
    return testLevel(kept.id, clock)!;
  };

  it('parses and clamps what a room request asks for', () => {
    expect(parseTestOptions({})).toEqual({ fogOff: false, fastForwardTicks: 0 });
    expect(parseTestOptions({ testFog: 'off', testMarker: 'Far', testSeconds: 30 })).toEqual({ fogOff: true, marker: 'Far', fastForwardTicks: 300 });
    expect(parseTestOptions({ testSeconds: 1e9, testMarker: 5 }).fastForwardTicks).toBe(MAX_FAST_FORWARD_SECONDS * 10);
    expect(parseTestOptions({ testSeconds: -5, testMarker: 'x'.repeat(65) })).toEqual({ fogOff: false, fastForwardTicks: 0 });
  });

  it('moves the player start to a marker and leaves the level alone for an unknown one', () => {
    const level = keptLevel();
    const moved = startAtMarker(level, 'Far');
    expect(moved.doc.factions[0].start).toMatchObject({ type: 'drop', x: 20, y: 22 });
    expect(level.doc.factions[0].start).toMatchObject({ x: 8, y: 8 });
    expect(startAtMarker(level, 'Nope')).toBe(level);
    expect(startAtMarker(level, undefined)).toBe(level);
  });

  it('fast-forwards deterministically before the player sees anything, then sends the world whole', () => {
    const run = () => {
      const match = new Match({ mode: 'campaign', level: keptLevel(), devTools: true, fog: false, fastForwardTicks: 250 });
      const sent: (string | Uint8Array)[] = [];
      const socket = { readyState: 1, send: (d: string | Uint8Array) => sent.push(d), close() {} } as unknown as WebSocket;
      match.join(socket);
      const tick = () => (match as unknown as { tick(): void }).tick();
      tick();
      const before = sent.length;
      tick();
      expect(match.sim.tick).toBeLessThan(250);
      while (match.sim.tick < 250) tick();
      expect(match.sim.tick).toBe(250);
      // While running forward nothing is sent; the end sends one whole snapshot, then ordinary deltas follow.
      const snapshots = sent.filter((d) => typeof d !== 'string' && d[0] === 1);
      expect(snapshots.length).toBeGreaterThanOrEqual(1);
      expect(sent.length - before).toBeLessThan(8);
      tick();
      expect(match.sim.tick).toBe(251);
      return match.sim.world.dense?.length ?? match.sim.tick;
    };
    expect(run()).toBe(run());
  });

  it('does not fast-forward without dev tools', () => {
    const match = new Match({ mode: 'campaign', level: keptLevel(), devTools: false, fastForwardTicks: 250 });
    const socket = { readyState: 1, send() {}, close() {} } as unknown as WebSocket;
    match.join(socket);
    (match as unknown as { tick(): void }).tick();
    (match as unknown as { tick(): void }).tick();
    expect(match.sim.tick).toBeLessThan(5);
  });
});
