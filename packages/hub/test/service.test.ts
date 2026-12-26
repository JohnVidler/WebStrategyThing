import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Heartbeat, MatchReport, PlayerTotals, SideResult } from '../src/protocol';
import { createReporter } from '../src/reporter';
import { parseServers, startService, type RunningService } from '../src/service';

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
const ADA = `key:${'a'.repeat(64)}`;
const BO = `key:${'b'.repeat(64)}`;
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
  it('totals a player by key, whatever name they use, and shows the last one', async () => {
    expect((await send('POST', '/matches', match('a', [side('Ada', true, { credential: ADA }), side('Ada', false, { credential: BO })]))).status).toBe(201);
    expect((await send('POST', '/matches', match('b', [side('Countess', false, { credential: ADA }), side('Bot', true, { human: false })]))).status).toBe(201);
    const players = await get<PlayerTotals[]>('/players');
    expect(players).toEqual([
      expect.objectContaining({ name: 'Countess', matches: 2, wins: 1, seconds: 1200, destroyedUnits: 6 }),
      expect.objectContaining({ name: 'Ada', matches: 1, wins: 0 }),
    ]);
    expect(await get(`/players/${players[0].id}`)).toEqual(players[0]);
    expect((await fetch(url('/players/Countess'))).status).toBe(404);
  });

  it('keeps no name or totals for people who did not ask, and never gives a credential out', async () => {
    await send('POST', '/matches', match('a', [side('Shy', true), side('Ada', false, { credential: ADA }), side('Bot', false, { human: false })]));
    const [stored] = await get<MatchReport[]>('/matches');
    expect(stored.sides.map((s) => s.name)).toEqual(['Guest', 'Ada', 'Bot']);
    expect(await get('/players')).toHaveLength(1);
    expect(JSON.stringify([stored, await get('/players')])).not.toContain('aaaaaaaa');
  });

  it('gives nothing for playing yourself, without spoiling it for the others', async () => {
    await send('POST', '/matches', match('a', [side('Ada', true, { credential: ADA }), side('Ada 2', false, { credential: ADA }), side('Bo', false, { credential: BO })]));
    expect((await get<PlayerTotals[]>('/players')).map((p) => p.name)).toEqual(['Bo']);
  });

  it('forgets a player for good', async () => {
    await send('POST', '/matches', match('a', [side('Ada', true, { credential: ADA }), side('Bo', false, { credential: BO })]));
    expect((await send('POST', '/players/forget', { credential: ADA }, 'wrong')).status).toBe(401);
    expect((await send('POST', '/players/forget', { credential: 'Ada' })).status).toBe(400);
    expect((await send('POST', '/players/forget', { credential: ADA })).status).toBe(204);
    // Another device still holding the key, or a late report, must not bring them back.
    await send('POST', '/matches', match('b', [side('Ada', true, { credential: ADA })]));
    expect((await get<PlayerTotals[]>('/players')).map((p) => p.name)).toEqual(['Bo']);
    expect(JSON.stringify(await get('/matches'))).not.toContain('Ada');
  });

  it('stores a repeated report once', async () => {
    const report = match('a', [side('Ada', true, { credential: ADA })]);
    await send('POST', '/matches', report);
    expect((await send('POST', '/matches', report)).status).toBe(200);
    expect(await get('/matches')).toEqual([match('a', [side('Ada', true)])]);
    expect(await get('/players')).toEqual([expect.objectContaining({ matches: 1, wins: 1 })]);
  });

  it('keeps dev matches out of totals unless asked', async () => {
    await send('POST', '/matches', match('a', [side('Ada', true, { credential: ADA })], { dev: true }));
    expect(await get('/players')).toEqual([]);
    expect(await get('/matches')).toEqual([]);
    expect(await get('/players?dev=1')).toHaveLength(1);
    expect(await get('/matches?dev=1')).toHaveLength(1);
  });

  it('refuses writes without the token and reports that are not sound', async () => {
    expect((await send('POST', '/matches', match('a', [side('Ada', true)]), 'wrong')).status).toBe(401);
    for (const bad of ['not json', {}, match('a', []), match('a', [side('Ada', true, { lostUnits: -1 })]), match('../a', [side('Ada', true)]), match('a', [side('Ada', true, { credential: 'raw' })]), match('a', [side('Bot', true, { human: false, credential: ADA })])]) {
      expect((await send('POST', '/matches', bad)).status).toBe(400);
    }
    expect((await send('POST', '/matches', 'x'.repeat(70_000)).catch(() => ({ status: 413 }))).status).toBe(413);
    expect(await get('/matches')).toEqual([]);
  });
});

describe('servers with their own token', () => {
  beforeEach(async () => {
    await service.close();
    const servers = [...parseServers('one=token-of-one, two=token-of-two', true), ...parseServers('guest=token-of-guest', false)];
    service = await startService({ token: TOKEN, servers, database: ':memory:', port: 0, host: '127.0.0.1' });
  });

  it('speak only for themselves', async () => {
    const report = match('a', [side('Ada', true)]);
    expect((await send('POST', '/matches', report, 'token-of-two')).status).toBe(403);
    expect((await send('POST', '/matches', report, TOKEN)).status).toBe(403);
    expect((await send('POST', '/matches', report, 'token-of-one')).status).toBe(201);
    expect((await send('PUT', '/instances/one', heartbeat('r'), 'token-of-two')).status).toBe(403);
    expect((await send('DELETE', '/instances/one', undefined, 'token-of-two')).status).toBe(403);
    expect((await send('PUT', '/instances/one', heartbeat('r'), 'token-of-one')).status).toBe(204);
    expect((await send('PUT', '/instances/three', heartbeat('r'), TOKEN)).status).toBe(204);
  });

  it('from outside are marked, and cannot touch anyone’s stats', async () => {
    await send('PUT', '/instances/guest', heartbeat('r'), 'token-of-guest');
    await send('PUT', '/instances/one', heartbeat('r'), 'token-of-one');
    const index = await get<{ instances: { id: string; trusted: boolean }[]; games: { trusted: boolean }[] }>('/games');
    expect(index.instances.map((i) => [i.id, i.trusted])).toEqual([['guest', false], ['one', true]]);
    expect(index.games.map((g) => g.trusted)).toEqual([false, true]);
    expect((await send('POST', '/matches', match('a', [side('Ada', true, { credential: ADA })], { instance: 'guest' }), 'token-of-guest')).status).toBe(201);
    expect(await get('/players')).toEqual([]);
    expect((await send('POST', '/players/forget', { credential: ADA }, 'token-of-guest')).status).toBe(403);
  });

  it('are refused when the settings make no sense', async () => {
    expect(parseServers(undefined, true)).toEqual([]);
    expect(() => parseServers('one', true)).toThrow('name=token');
    expect(() => parseServers('one=short', true)).toThrow('shorter');
    const start = (options: Partial<Parameters<typeof startService>[0]>) => startService({ database: ':memory:', port: 0, ...options });
    await expect(start({})).rejects.toThrow('token');
    await expect(start({ token: 'short' })).rejects.toThrow('token');
    await expect(start({ servers: parseServers('one=same-token,two=same-token', true) })).rejects.toThrow('same');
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
