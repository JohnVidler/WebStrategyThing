import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { DevCommand } from '@wst/engine';
import type { HubRecords, MatchReport } from '@wst/hub/protocol';
import { startService, type RunningService } from '@wst/hub/service';
import { Match, type MatchResult } from '../src/match';
import { startServer, type RunningServer } from '../src/server';

class FakeSocket {
  readyState = 1;
  send(): void {}
  close(): void {
    this.readyState = 3;
  }
}
const asSocket = () => new FakeSocket() as unknown as WebSocket;
const ticks = (match: Match, n: number) => {
  for (let i = 0; i < n; i++) (match as unknown as { tick(): void }).tick();
};

describe('match results', () => {
  it('counts a player who leaves part way as a loser, once', () => {
    const results: MatchResult[] = [];
    const match = new Match({ mode: 'versus', mapId: 'small-basin', onOver: (r) => results.push(r) });
    const host = asSocket();
    const other = asSocket();
    match.join(host);
    match.join(other);
    match.receive(host, { t: 'startGame' });
    ticks(match, 400);
    match.receive(other, { t: 'leave' });
    ticks(match, 20);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ mode: 'versus', mapId: 'small-basin', dev: false });
    expect(results[0].sides).toEqual([
      expect.objectContaining({ name: 'Player 1', human: true, won: true, left: false }),
      expect.objectContaining({ name: 'Player 2', human: true, won: false, left: true }),
    ]);
  });
});

describe('a server with a hub', () => {
  const TOKEN = 'test-token';
  let service: RunningService;
  let server: RunningServer;

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    service = await startService({ token: TOKEN, database: ':memory:', port: 0, host: '127.0.0.1' });
    vi.stubEnv('WST_HUB_URL', `http://127.0.0.1:${service.port}`);
    vi.stubEnv('WST_HUB_TOKEN', TOKEN);
    vi.stubEnv('WST_INSTANCE_ID', 'under-test');
    vi.stubEnv('WST_DEV_TOOLS', '1');
    server = await startServer(0);
  });
  afterAll(async () => {
    await server.close();
    await service.close();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const stats = async <T>(path: string) => (await (await fetch(`http://127.0.0.1:${service.port}/api/v1${path}`)).json()) as T;

  it('appears in the index and reports a finished match, marked as a dev one', async () => {
    await vi.waitFor(async () => expect((await stats<{ instances: unknown[] }>('/games')).instances).toEqual([{ id: 'under-test', url: `http://localhost:${server.port}`, dev: true, players: 0 }]));

    const base = `127.0.0.1:${server.port}/api/v1`;
    const opened = await fetch(`http://${base}/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'solo' }) });
    const { room } = (await opened.json()) as { room: string };
    const socket = new WebSocket(`ws://${base}/ws?room=${room}`);
    await new Promise((resolve) => socket.once('open', resolve));
    socket.send(JSON.stringify({ t: 'dev', cmd: { kind: 'end', outcome: 'win' } satisfies DevCommand }));

    await vi.waitFor(async () => expect(await stats('/matches?dev=1')).toHaveLength(1), { timeout: 4000, interval: 300 });
    const [match] = await stats<MatchReport[]>('/matches?dev=1');
    expect(match).toMatchObject({ instance: 'under-test', mode: 'solo', dev: true });
    expect(match.sides.filter((s) => s.human && s.won)).toHaveLength(1);
    socket.close();
  });

  const own = async <T>(path: string) => (await (await fetch(`http://127.0.0.1:${server.port}/api/v1${path}`)).json()) as T;

  it('passes on other servers’ games, not its own', async () => {
    const game = { room: 'room-x', title: 'Far away', mapId: 'crossroads', mapName: 'Crossroads', mode: 'versus', scenario: 'standard', players: 1, capacity: 4, lobby: true, over: false, paused: false, width: 64, height: 64, elapsed: 0 };
    for (const id of ['under-test', 'elsewhere']) {
      await fetch(`http://127.0.0.1:${service.port}/api/v1/instances/${id}`, { method: 'PUT', headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ url: 'http://far.example', dev: false, players: 1, games: [game] }) });
    }
    expect(await own('/hub/games')).toEqual({ configured: true, reachable: true, games: [{ ...game, instance: 'elsewhere', url: 'http://far.example', dev: false }] });
  });

  it('passes on the records, without instance names', async () => {
    const records = await own<HubRecords>('/hub/records');
    expect(records.matches[0].winners).toHaveLength(1);
    expect(records.servers.filter((s) => s.current)).toHaveLength(1);
    expect(JSON.stringify(records)).not.toContain('elsewhere');
  });
});
