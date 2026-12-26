import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Heartbeat, MatchReport, SideResult } from '../src/protocol';
import { createReporter } from '../src/reporter';
import { startService, type RunningService } from '../src/service';

const TOKEN = 'test-token';
let service: RunningService;
beforeEach(async () => {
  service = await startService({ token: TOKEN, database: ':memory:', port: 0, host: '127.0.0.1' });
});
afterEach(async () => {
  await service.close();
  vi.restoreAllMocks();
});

const url = (path: string) => `http://127.0.0.1:${service.port}/api/v1${path}`;
const get = async <T>(path: string) => (await (await fetch(url(path))).json()) as T;
const send = (method: string, path: string, body: unknown, token = TOKEN) =>
  fetch(url(path), { method, headers: { authorization: `Bearer ${token}` }, body: typeof body === 'string' ? body : JSON.stringify(body) });

const side = (name: string, won: boolean, more: Partial<SideResult> = {}): SideResult => ({
  name,
  human: true,
  won,
  left: false,
  score: 100,
  createdUnits: 5,
  createdBuildings: 2,
  lostUnits: 1,
  lostBuildings: 0,
  destroyedUnits: 3,
  destroyedBuildings: 1,
  ...more,
});
const match = (id: string, sides: SideResult[], more: Partial<MatchReport> = {}): MatchReport => ({
  id,
  instance: 'one',
  endedAt: 1000,
  mode: 'versus',
  scenario: 'standard',
  mapId: 'crossroads',
  duration: 600,
  reason: 'eliminated',
  dev: false,
  sides,
  ...more,
});
const heartbeat = (room: string, at = 'http://one.example'): Heartbeat => ({
  url: at,
  dev: false,
  players: 2,
  games: [{ room, title: 'Game', mapId: 'crossroads', mapName: 'Crossroads', mode: 'versus', scenario: 'standard', players: 2, capacity: 4, lobby: false, over: false, paused: false, width: 64, height: 64, elapsed: 12 }],
});

describe('matches and players', () => {
  it('totals a named player over matches, ignoring case, bots and placeholder names', async () => {
    expect((await send('POST', '/matches', match('a', [side('Ada', true), side('anon12345', false)]))).status).toBe(201);
    expect((await send('POST', '/matches', match('b', [side('ada', false), side('Bot', true, { human: false })]))).status).toBe(201);
    expect(await get('/players')).toEqual([expect.objectContaining({ name: 'Ada', matches: 2, wins: 1, seconds: 1200, destroyedUnits: 6 })]);
    expect(await get('/players/ADA')).toMatchObject({ matches: 2 });
    expect((await fetch(url('/players/anon12345'))).status).toBe(404);
  });

  it('stores a repeated report once', async () => {
    const report = match('a', [side('Ada', true)]);
    await send('POST', '/matches', report);
    expect((await send('POST', '/matches', report)).status).toBe(200);
    expect(await get('/matches')).toEqual([report]);
    expect(await get('/players/Ada')).toMatchObject({ matches: 1, wins: 1 });
  });

  it('keeps dev matches out of totals unless asked', async () => {
    await send('POST', '/matches', match('a', [side('Ada', true)], { dev: true }));
    expect(await get('/players')).toEqual([]);
    expect(await get('/matches')).toEqual([]);
    expect(await get('/players?dev=1')).toHaveLength(1);
    expect(await get('/matches?dev=1')).toHaveLength(1);
  });

  it('refuses writes without the token and reports that are not sound', async () => {
    expect((await send('POST', '/matches', match('a', [side('Ada', true)]), 'wrong')).status).toBe(401);
    for (const bad of ['not json', {}, match('a', []), match('a', [side('Ada', true, { lostUnits: -1 })]), match('../a', [side('Ada', true)])]) {
      expect((await send('POST', '/matches', bad)).status).toBe(400);
    }
    expect((await send('POST', '/matches', 'x'.repeat(70_000)).catch(() => ({ status: 413 }))).status).toBe(413);
    expect(await get('/matches')).toEqual([]);
  });
});

describe('the game index', () => {
  it('lists games from every instance and drops one that stops reporting', async () => {
    await send('PUT', '/instances/one', heartbeat('room-a'));
    await send('PUT', '/instances/two', heartbeat('room-b', 'https://two.example'));
    const index = await get<{ instances: { id: string }[]; games: { instance: string; url: string; room: string }[] }>('/games');
    expect(index.instances.map((i) => i.id)).toEqual(['one', 'two']);
    expect(index.games.map((g) => [g.instance, g.room, g.url])).toEqual([
      ['one', 'room-a', 'http://one.example'],
      ['two', 'room-b', 'https://two.example'],
    ]);
    await send('DELETE', '/instances/one', undefined);
    expect((await get<{ games: unknown[] }>('/games')).games).toHaveLength(1);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    expect((await get<{ games: unknown[] }>('/games')).games).toEqual([]);
  });

  it('refuses a heartbeat with a link that is not http', async () => {
    expect((await send('PUT', '/instances/one', heartbeat('room-a', 'javascript:alert(1)'))).status).toBe(400);
  });
});

describe('the reporter', () => {
  it('keeps a match while the service is away and delivers it when it is back', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const port = service.port;
    await service.close();
    const reporter = createReporter({ service: `http://127.0.0.1:${port}`, token: TOKEN, instance: 'one', snapshot: () => heartbeat('room-a'), heartbeatMs: 20 });
    const { instance: _, ...report } = match('a', [side('Ada', true)]);
    reporter.match(report);
    service = await startService({ token: TOKEN, database: ':memory:', port, host: '127.0.0.1' });
    await vi.waitFor(async () => expect(await get('/matches')).toHaveLength(1));
    await reporter.close();
    expect((await get<{ games: unknown[] }>('/games')).games).toEqual([]);
  });
});
