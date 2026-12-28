import { describe, expect, it, vi } from 'vitest';
import { maxRooms, maxUnsent, busyLoad, dropSlow } from '../src/capacity';
import { Match, type MatchOptions, type MatchResult } from '../src/match';
import type { Room } from '../src/room';
import { MAX_WORKERS, maxWorkers, WorkerPool, type PoolOptions } from '../src/workerPool';
import { loadCampaigns } from '../src/campaign';
import { encodeTick } from '@wst/engine';

const WAIT = { timeout: 15_000, interval: 20 };
const entry = new URL('./faultyWorker.mjs', import.meta.url);

class FakeSocket {
  readyState = 1;
  frames = 0;
  readonly messages: { t: string }[] = [];
  closed?: number;
  send(data: string | Uint8Array): void {
    if (typeof data === 'string') this.messages.push(JSON.parse(data));
    else this.frames++;
  }
  close(code?: number): void {
    this.readyState = 3;
    this.closed = code;
  }
}

function pooled(options: Partial<PoolOptions>, use: (pool: WorkerPool) => Promise<void>): Promise<void> {
  const pool = new WorkerPool({ max: 4, entry, ...options });
  return use(pool).finally(() => pool.stop());
}

const opened = (pool: WorkerPool, options: MatchOptions = {}): Room => {
  const room = pool.open(options, () => {});
  if (typeof room === 'string') throw new Error(room);
  return room;
};

async function joined(room: Room, token?: string): Promise<FakeSocket> {
  const socket = new FakeSocket();
  let ok = false;
  room.join(socket, token, () => (ok = true));
  await vi.waitFor(() => expect(ok).toBe(true), WAIT);
  return socket;
}

describe('settings', () => {
  it('leaves a CPU for the main thread, and never makes more than 16 threads in all', () => {
    expect([1, 2, 6, 16, 32].map((cpus) => maxWorkers(undefined, cpus))).toEqual([0, 1, 5, 15, MAX_WORKERS]);
    expect(maxWorkers('0', 32)).toBe(0);
    expect(maxWorkers('3', 1)).toBe(3);
    expect(maxWorkers('99', 32)).toBe(MAX_WORKERS);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(maxWorkers('many', 4)).toBe(3);
    expect(maxWorkers('-1', 4)).toBe(3);
    vi.restoreAllMocks();
  });

  it('refuses values that are out of range', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect([maxRooms('40'), maxRooms('0'), maxRooms('9999'), maxRooms('2.5'), maxRooms('')]).toEqual([40, 20, 20, 20, 20]);
    expect([busyLoad('0.5'), busyLoad('0'), busyLoad('2')]).toEqual([0.5, Infinity, 0.75]);
    expect([maxUnsent('100000'), maxUnsent('0'), maxUnsent('10')]).toEqual([100000, Infinity, 8 * 1024 * 1024]);
    vi.restoreAllMocks();
  });

  it('cuts off only the clients that are too far behind', () => {
    const client = (bufferedAmount: number) => ({ bufferedAmount, terminate: vi.fn() });
    const clients = [client(0), client(1000), client(1001)];
    expect(dropSlow(clients, 1000)).toBe(1);
    expect(clients.map((c) => c.terminate.mock.calls.length)).toEqual([0, 0, 1]);
  });
});

describe('options sent to a worker', () => {
  it('copy cleanly: every campaign level plays the same from a copy', async () => {
    // Bot names and seats use Math.random: the same for both.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { levels } = await loadCampaigns();
    const all: MatchOptions[] = [...levels.values()].map((level) => ({ mode: 'campaign', level, devTools: true, difficulty: 2, fog: true }));
    all.push({ mode: 'solo', mapId: 'small-basin', scenario: 'horde', bots: [{ name: 'B', level: 1 }] });
    expect(all.length).toBeGreaterThan(1);
    const snapshot = (options: MatchOptions) => {
      const match = new Match(options);
      match.join(new FakeSocket());
      for (let i = 0; i < 60; i++) (match as unknown as { tick(): void }).tick();
      return encodeTick(match.sim.world, match.sim.tick, [], true);
    };
    for (const options of all) expect(snapshot(structuredClone(options))).toEqual(snapshot(options));
    vi.restoreAllMocks();
  }, 120_000);
});

describe('the pool', { timeout: 60_000 }, () => {
  it('starts small, grows with the rooms and lets idle workers go', () =>
    pooled({ idleMs: 500 }, async (pool) => {
      expect(pool.size).toBe(2);
      const rooms = Array.from({ length: 10 }, () => opened(pool));
      expect(pool.size).toBe(4);
      for (const room of rooms) room.stop();
      await vi.waitFor(() => expect(pool.size).toBe(2), WAIT);
    }));

  it('refuses another match when its workers are too busy and it may start no more', () =>
    pooled({ max: 1, busyAt: 0.5 }, async (pool) => {
      const room = opened(pool);
      const socket = await joined(room);
      room.receive(socket, { t: 'setName', name: '__busy' }, 30);
      await vi.waitFor(() => expect(pool.open({}, () => {})).toBe('busy'), { timeout: 30_000, interval: 500 });
      expect(socket.closed).toBeUndefined();
    }));

  it.each(['__throw', '__oom', '__hang'])('a worker that fails (%s) loses its own matches only, and is replaced', (fault) =>
    pooled({ max: 2, hangMs: 3000, heapMb: 128 }, async (pool) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      let lost = 0;
      const rooms = [0, 1].map(() => pool.open({ mode: 'versus', mapId: 'small-basin' }, () => lost++) as Room);
      const [a, b] = [await joined(rooms[0]), await joined(rooms[1])];
      rooms[1].receive(b, { t: 'setName', name: fault }, 30);
      await vi.waitFor(() => expect(b.closed).toBe(1011), WAIT);
      expect(lost).toBe(1);
      expect(a.closed).toBeUndefined();
      // The survivor still answers, and there is a new worker to put matches on.
      expect(pool.size).toBe(2);
      await joined(rooms[0]);
      await joined(opened(pool));
      vi.restoreAllMocks();
    }));

  it('drops messages for a worker that is far behind', () =>
    pooled({ maxBacklogMessages: 0 }, async (pool) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const room = opened(pool, { mode: 'versus', mapId: 'small-basin' });
      const a = await joined(room);
      await joined(room);
      room.receive(a, { t: 'startGame' }, 20);
      await new Promise((resolve) => setTimeout(resolve, 600));
      expect(a.messages.some((m) => m.t === 'started')).toBe(false);
      vi.restoreAllMocks();
    }));

  it('has a result that was still on its way when it stops, without those who asked to be forgotten', async () => {
    const results: MatchResult[] = [];
    const pool = new WorkerPool({ max: 1, entry });
    const room = opened(pool, { mode: 'versus', mapId: 'small-basin', devTools: true, onOver: (r) => results.push(r) });
    const a = await joined(room);
    const b = await joined(room);
    room.receive(a, { t: 'identify', kind: 'key', value: 'a'.repeat(32) }, 60);
    room.receive(b, { t: 'identify', kind: 'key', value: 'b'.repeat(32) }, 60);
    room.receive(a, { t: 'startGame' }, 20);
    await vi.waitFor(() => expect(a.frames).toBeGreaterThan(5), WAIT);
    room.receive(a, { t: 'dev', cmd: { kind: 'end', outcome: 'win' } }, 40);
    // Hold this thread, so the worker decides the match and its result waits to be read.
    for (const until = Date.now() + 1500; Date.now() < until; );
    const { credentialOf } = await import('../src/hub');
    room.forget(credentialOf('key', 'a'.repeat(32)));
    expect(results).toEqual([]);
    await pool.stop();
    expect(results).toHaveLength(1);
    expect(results[0].sides.map((s) => !!s.credential)).toEqual([false, true]);
  });

  it('hands the tick timing of its matches back to the main thread', () =>
    pooled({ max: 1 }, async (pool) => {
      const room = opened(pool, { mode: 'solo', mapId: 'small-basin' });
      await joined(room);
      await vi.waitFor(() => expect(room.takeTicks().ticks).toBeGreaterThan(0), WAIT);
    }));

  it('gives up on workers that never start', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const pool = new WorkerPool({ max: 4, entry: new URL('./no-such-worker.mjs', import.meta.url) });
    await vi.waitFor(() => expect(pool.broken).toBe(true), WAIT);
    expect(pool.size).toBe(0);
    await pool.stop();
    vi.restoreAllMocks();
  });
});
