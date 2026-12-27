import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { MatchOptions } from './match';
import { roomInfo, type Room, type RoomSummary } from './room';
import type { MatchSocket } from './socket';
import { payloadBytes, traffic } from './traffic';
import type { FromWorker, OutEntry, ToWorker } from './workerProtocol';

/*
 * The main thread's side of the match workers: a small pool that grows with the number of rooms, and the room
 * handle for a match that runs in one. Sockets, limits and room lists stay here; nothing here ever waits on a
 * worker except `stop`, at shutdown.
 */

/** With the main thread, never more than 16 threads. */
export const MAX_WORKERS = 15;
/** A worker is added when no worker has fewer rooms than this, up to the maximum; beyond that they share. */
const ROOMS_PER_WORKER = 2;
/** Workers kept ready even with no rooms. */
const MIN_WORKERS = 2;
/** An idle worker beyond those is stopped after this long. */
const IDLE_MS = 60_000;
/** How long a stopping worker is given to hand over its results. */
const STOP_MS = 3000;

/** CPUs a container may use (cgroup quota: `docker run --cpus`), which `availableParallelism` need not count. */
function cgroupCpus(): number {
  try {
    const [quota, period] = readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(' ');
    if (quota !== 'max' && Number(quota) > 0 && Number(period) > 0) return Number(quota) / Number(period);
  } catch {
    // not Linux, or no cgroup v2
  }
  return Infinity;
}

/** The CPUs this process can count on, whole ones. */
export const usableCpus = (): number => Math.max(1, Math.floor(Math.min(availableParallelism(), cgroupCpus())));

/**
 * The most match workers to run (0: matches run on the main thread). `WST_WORKERS` sets it, up to `MAX_WORKERS`;
 * unset, one CPU is left for the main thread, and a single CPU means no workers.
 */
export function maxWorkers(env: string | undefined = process.env.WST_WORKERS, cpus: number = usableCpus()): number {
  if (env !== undefined && env.trim() !== '') {
    const n = Number(env);
    if (Number.isInteger(n) && n >= 0) return Math.min(n, MAX_WORKERS);
    console.warn(`WST_WORKERS="${env}" is not a whole number of workers: ignored.`);
  }
  return Math.min(MAX_WORKERS, Math.max(0, cpus - 1));
}

export interface PoolOptions {
  readonly max: number;
  /** The worker's entry file (tests give one that can be made to fail). */
  readonly entry?: URL;
  readonly idleMs?: number;
}

interface Thread {
  readonly worker: Worker;
  /** By room number. A room stays until the worker says it is closed, so that a late result still arrives. */
  readonly rooms: Map<number, WorkerRoom>;
  /** Rooms not yet told to close. */
  open: number;
  /** Where to send, by connection number. */
  readonly sockets: Map<number, MatchSocket>;
  idleSince: number;
  stopped?: () => void;
}

class WorkerRoom implements Room {
  readonly info;
  private reported: RoomSummary;
  /** Joins not yet answered: the room is not empty while there are any. */
  private joining = 0;
  private readonly conns = new Map<MatchSocket, number>();
  private readonly waiting = new Map<number, { joined?: () => void; left?: () => void }>();
  private closing = false;

  constructor(
    private readonly pool: WorkerPool,
    private readonly thread: Thread,
    private readonly id: number,
    options: MatchOptions,
    /** The room is gone, through no doing of the server's. */
    private readonly lost: () => void,
    private readonly onOver: MatchOptions['onOver'],
  ) {
    this.info = roomInfo(options);
    const single = this.info.mode === 'solo' || this.info.mode === 'campaign';
    // Until the worker says otherwise. `empty` is false, so a room that has only just been asked for is not swept away.
    this.reported = { empty: false, playerCount: 0, inLobby: !single, isOver: false, paused: false, capacity: 0, elapsedSeconds: 0, roster: [] };
  }

  get summary(): RoomSummary {
    return this.joining > 0 && this.reported.empty ? { ...this.reported, empty: false } : this.reported;
  }

  private post(message: ToWorker): void {
    this.thread.worker.postMessage(message);
  }

  join(socket: MatchSocket, token: string | undefined, joined: () => void): void {
    const conn = this.pool.nextId();
    this.conns.set(socket, conn);
    this.thread.sockets.set(conn, socket);
    this.waiting.set(conn, { joined });
    this.joining++;
    this.post({ t: 'join', room: this.id, conn, token });
  }

  receive(socket: MatchSocket, msg: Extract<ToWorker, { t: 'message' }>['msg'], bytes: number): void {
    const conn = this.conns.get(socket);
    if (conn !== undefined) this.post({ t: 'message', room: this.id, conn, msg, bytes });
  }

  leave(socket: MatchSocket, left: () => void): void {
    const conn = this.conns.get(socket);
    if (conn === undefined) return;
    this.conns.delete(socket);
    this.thread.sockets.delete(conn);
    const waiting = this.waiting.get(conn);
    if (waiting) waiting.left = left;
    else this.waiting.set(conn, { left });
    this.post({ t: 'leave', room: this.id, conn });
  }

  forget(credential: string): void {
    this.pool.forgotten(credential);
    this.post({ t: 'forget', room: this.id, credential });
  }

  stop(): void {
    if (this.closing) return;
    this.closing = true;
    this.thread.open--;
    if (!this.thread.open) this.thread.idleSince = Date.now();
    this.post({ t: 'close', room: this.id });
  }

  /** What the worker says about this room. */
  hear(message: FromWorker): void {
    switch (message.t) {
      case 'summary':
        this.reported = message.summary;
        return;
      case 'joined': {
        this.joining--;
        const waiting = this.waiting.get(message.conn);
        if (message.ok) waiting?.joined?.();
        if (waiting && !waiting.left) this.waiting.delete(message.conn);
        return;
      }
      case 'left':
        this.waiting.get(message.conn)?.left?.();
        this.waiting.delete(message.conn);
        return;
      case 'result':
        this.onOver?.(this.pool.scrubbed(message.result));
        return;
      case 'failed':
        this.fail();
        this.thread.open--;
        this.thread.rooms.delete(this.id);
        return;
      case 'closed':
        this.thread.rooms.delete(this.id);
        return;
    }
  }

  /** The match is gone: its players are closed and the server told to drop the room. */
  fail(): void {
    for (const socket of this.conns.keys()) socket.close(1011, 'Match crashed');
    if (!this.closing) this.lost();
    this.closing = true;
  }
}

export class WorkerPool {
  private readonly threads: Thread[] = [];
  private ids = 0;
  private readonly timer: NodeJS.Timeout;
  private stopping = false;
  /** Players who asked to be forgotten, and when: a result already on its way must not name them. */
  private readonly forget = new Map<string, number>();

  constructor(private readonly options: PoolOptions) {
    for (let i = 0; i < Math.min(MIN_WORKERS, options.max); i++) this.spawn();
    this.timer = setInterval(() => this.check(), 1000);
    this.timer.unref();
  }

  /** Threads running now. */
  get size(): number {
    return this.threads.length;
  }

  nextId(): number {
    return ++this.ids;
  }

  private spawn(): Thread {
    const worker = new Worker(this.options.entry ?? new URL('./worker.mjs', import.meta.url));
    const thread: Thread = { worker, rooms: new Map(), open: 0, sockets: new Map(), idleSince: Date.now() };
    worker.on('message', (message: FromWorker) => this.hear(thread, message));
    this.threads.push(thread);
    return thread;
  }

  /** Puts a new match on the least loaded worker. */
  open(options: MatchOptions, lost: () => void): Room {
    let thread = this.threads[0] ?? this.spawn();
    for (const t of this.threads) if (t.open < thread.open) thread = t;
    const id = this.nextId();
    const { onOver, ...plain } = options;
    const room = new WorkerRoom(this, thread, id, options, lost, onOver);
    thread.rooms.set(id, room);
    thread.open++;
    thread.worker.postMessage({ t: 'open', room: id, options: plain } satisfies ToWorker);
    // Keep a place ready for the next room.
    if (this.threads.length < this.options.max && this.threads.every((t) => t.open >= ROOMS_PER_WORKER)) this.spawn();
    return room;
  }

  private hear(thread: Thread, message: FromWorker): void {
    switch (message.t) {
      case 'ready':
      case 'alive':
        return;
      case 'out':
        for (const entry of message.entries) deliver(thread, entry);
        return;
      case 'stopped':
        thread.stopped?.();
        return;
      default:
        thread.rooms.get(message.room)?.hear(message);
    }
  }

  forgotten(credential: string): void {
    this.forget.set(credential, Date.now());
  }

  scrubbed<T extends { sides: readonly { credential?: string }[] }>(result: T): T {
    for (const side of result.sides) if (side.credential && this.forget.has(side.credential)) delete side.credential;
    return result;
  }

  /** Once a second: stop workers that have been idle too long, keeping a place ready. */
  private check(): void {
    const now = Date.now();
    for (const [credential, at] of this.forget) if (now - at > 60_000) this.forget.delete(credential);
    if (this.stopping || this.threads.length <= MIN_WORKERS) return;
    const idle = this.threads.find((t) => !t.open && !t.rooms.size && now - t.idleSince > (this.options.idleMs ?? IDLE_MS));
    if (!idle || !this.threads.some((t) => t !== idle && t.open < ROOMS_PER_WORKER)) return;
    this.threads.splice(this.threads.indexOf(idle), 1);
    void idle.worker.terminate();
  }

  /** Stops every match, waits (briefly) for the results they have posted, and ends the threads. */
  async stop(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    const threads = this.threads.splice(0);
    await Promise.all(
      threads.map(async (thread) => {
        await new Promise<void>((done) => {
          const timeout = setTimeout(done, STOP_MS);
          thread.stopped = () => {
            clearTimeout(timeout);
            done();
          };
          thread.worker.postMessage({ t: 'stop' } satisfies ToWorker);
        });
        await thread.worker.terminate();
      }),
    );
  }
}

function deliver(thread: Thread, entry: OutEntry): void {
  for (const conn of entry.to) {
    const socket = thread.sockets.get(conn);
    if (!socket || socket.readyState !== 1) continue;
    if ('data' in entry) {
      traffic.out += payloadBytes(entry.data);
      socket.send(entry.data);
    } else socket.close(entry.code, entry.reason);
  }
}
