import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { startServer, type RunningServer } from '../src/server';

/*
 * The server with matches in worker threads: play through real sockets, and what happens when a worker fails.
 */

const WAIT = { timeout: 15_000, interval: 20 };
let server: RunningServer;

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubEnv('WST_MAX_ROOMS', '12');
  vi.stubEnv('WST_MAX_ROOMS_PER_ADDRESS', '0');
  server = await startServer(0, { workers: 2, workerEntry: new URL('./faultyWorker.mjs', import.meta.url) });
});
afterAll(async () => {
  await server.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const api = (path: string) => `http://127.0.0.1:${server.port}/api/v1${path}`;
/** Each request comes from a new address (the server believes X-Real-IP from this machine), so no rate limit is met. */
let caller = 0;
const from = () => ({ 'x-real-ip': `203.0.113.${++caller % 250}` });
const post = (spec: object) => fetch(api('/rooms'), { method: 'POST', headers: { 'content-type': 'application/json', ...from() }, body: JSON.stringify(spec) });
const open = async (spec: object = { mode: 'versus' }) => ((await (await post(spec)).json()) as { room: string }).room;
const listed = async () => (await (await fetch(api('/rooms'))).json()) as { name: string; players: number; lobby: boolean; elapsed: number; paused: boolean; over: boolean }[];

interface Client {
  ws: WebSocket;
  messages: { t: string; [k: string]: unknown }[];
  frames: number;
  closed?: { code: number; reason: string };
  send(msg: object): void;
  last(t: string): { [k: string]: unknown } | undefined;
}

function join(room: string, token?: string): Client {
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/api/v1/ws?room=${room}${token ? `&token=${token}` : ''}`);
  const client: Client = {
    ws,
    messages: [],
    frames: 0,
    send: (msg) => ws.send(JSON.stringify(msg)),
    last: (t) => client.messages.findLast((m) => m.t === t),
  };
  ws.on('message', (data, binary) => (binary ? client.frames++ : client.messages.push(JSON.parse(data.toString()))));
  ws.on('close', (code, reason) => (client.closed = { code, reason: reason.toString() }));
  ws.on('error', () => {});
  return client;
}

const welcomed = (c: Client) => vi.waitFor(() => expect(c.last('welcome')).toBeDefined(), WAIT);

/** A versus match of two, under way. */
async function playing(): Promise<{ room: string; a: Client; b: Client }> {
  const room = await open();
  const a = join(room, `host-${room}`);
  await welcomed(a);
  const b = join(room, `guest-${room}`);
  await welcomed(b);
  a.send({ t: 'startGame' });
  await vi.waitFor(() => expect(b.frames).toBeGreaterThan(3), WAIT);
  return { room, a, b };
}

/** The match is still sending ticks. */
async function running(c: Client): Promise<void> {
  const from = c.frames;
  await vi.waitFor(() => expect(c.frames).toBeGreaterThan(from + 5), WAIT);
  expect(c.closed).toBeUndefined();
}

const gone = (room: string) => vi.waitFor(async () => expect((await fetch(api(`/rooms/${room}`), { headers: from() })).status).toBe(404), WAIT);

describe('matches in worker threads', { timeout: 60_000 }, () => {
  // First, while the two workers are empty, so that the two matches are known to be on one each.
  it('a worker that fails ends its own rooms only, and is replaced', async () => {
    const first = await playing();
    const second = await playing();
    second.a.send({ t: 'setName', name: '__throw' });
    await vi.waitFor(() => expect([second.a.closed?.code, second.b.closed?.code]).toEqual([1011, 1011]), WAIT);
    await gone(second.room);
    await running(first.a);
    await running(first.b);
    const third = await playing();
    await running(third.a);
    for (const c of [first.a, first.b, third.a, third.b]) c.ws.close();
  });

  it('join, play, leave and reconnect', async () => {
    const { room, a, b } = await playing();
    await vi.waitFor(async () => expect((await listed()).find((r) => r.name === room)).toMatchObject({ players: 2, lobby: false, paused: false }), WAIT);
    const id = b.last('welcome')!.playerId;
    b.ws.close();
    await vi.waitFor(async () => expect((await listed()).find((r) => r.name === room)).toMatchObject({ players: 1, paused: true }), WAIT);
    await vi.waitFor(() => expect((a.last('pause')!.reasons as string[]).length).toBeGreaterThan(0), WAIT);
    const back = join(room, `guest-${room}`);
    await welcomed(back);
    expect(back.last('welcome')!.playerId).toBe(id);
    await running(back);
    a.ws.close();
    back.ws.close();
  });

  it('refuses a second player in a single-player room, and pauses it', async () => {
    const room = await open({ mode: 'solo' });
    const a = join(room, 'solo-player-1');
    await welcomed(a);
    const b = join(room, 'solo-player-2');
    await vi.waitFor(() => expect(b.closed).toEqual({ code: 1013, reason: 'Match full' }), WAIT);
    a.send({ t: 'designing', on: true });
    await vi.waitFor(() => expect(a.last('pause')?.designing).toBe(true), WAIT);
    a.ws.close();
  });

  it('lets a defeated player watch', async () => {
    const room = await open();
    const players = [join(room, 'watch-1'), join(room, 'watch-2'), join(room, 'watch-3')];
    for (const p of players) await welcomed(p);
    players[0].send({ t: 'startGame' });
    await vi.waitFor(() => expect(players[2].frames).toBeGreaterThan(3), WAIT);
    players[2].send({ t: 'forfeit' });
    await vi.waitFor(() => expect(players[2].last('spectateOffer')?.allowed).toBe(true), WAIT);
    players[2].send({ t: 'spectate' });
    await vi.waitFor(() => expect(players[2].last('welcome')?.spectating).toBe(true), WAIT);
    await running(players[2]);
    for (const p of players) p.ws.close();
  });

  it('keeps the room of a match that closed itself, empty, for the sweep', async () => {
    const room = await open({ mode: 'solo' });
    const a = join(room, 'closing-player');
    await welcomed(a);
    a.send({ t: 'setName', name: '__end' });
    await vi.waitFor(() => expect(a.closed).toEqual({ code: 1013, reason: 'Match closed' }), WAIT);
    expect(a.last('closed')).toBeDefined();
    const again = join(room, 'closing-player');
    await vi.waitFor(() => expect(again.closed).toEqual({ code: 1013, reason: 'Match closed' }), WAIT);
  });

  it('keeps the room limit', async () => {
    const rooms = [];
    let refused;
    for (let i = 0; i < 15 && !refused; i++) {
      const res = await post({ mode: 'versus' });
      if (res.status === 201) rooms.push(res);
      else refused = res;
    }
    expect(refused?.status).toBe(503);
    expect(await refused?.json()).toEqual({ error: 'The server is full' });
  });
});
