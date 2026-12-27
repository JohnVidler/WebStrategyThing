import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { smoothLoad } from './capacity';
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
/** A worker that says nothing for this long is hung (it reports twice a second), and is ended. */
const HANG_MS = 10_000;
/** A new worker has this long to load the game. */
const START_MS = 60_000;
/** Replacements after repeated failures wait 1 s, 2 s, 4 s and so on, up to this; a failure is forgotten after it twice over. */
const MAX_BACKOFF_MS = 30_000;
/** If no worker has ever started by this many failures, workers are given up on and matches run on the main thread. */
const NEVER_STARTED = 3;
/** Player messages a worker may have waiting, in number and in bytes; more are dropped. */
const MAX_BACKLOG_MESSAGES = 20_000;
const MAX_BACKLOG_BYTES = 32 * 1024 * 1024;
/** A worker's JavaScript heap, in MB (`WST_WORKER_MEMORY_MB`). Typed arrays and buffers are not counted in it. */
const HEAP_MB = 512;
const heapMb = (): number => {
  const n = Number(process.env.WST_WORKER_MEMORY_MB);
  return Number.isInteger(n) && n >= 64 ? n : HEAP_MB;
};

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
  readonly hangMs?: number;
  readonly heapMb?: number;
  readonly maxBacklogMessages?: number;
  /** No new match on a worker busier than this (`WST_BUSY_LOAD`). */
  readonly busyAt?: number;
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
  readonly startedAt: number;
  ready: boolean;
  /** When it was last heard from. */
  heard: number;
  /** Player messages posted, and how many the worker says it has dealt with. */
  sent: number;
  sentBytes: number;
  handled: number;
  handledBytes: number;
  /** How busy it has been of late, 0 to 1, and the sample that is measured from. */
  load: number;
  elu?: ReturnType<Worker['performance']['eventLoopUtilization']>;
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
    if (conn === undefined || !this.pool.takes(this.thread, bytes)) return;
    this.post({ t: 'message', room: this.id, conn, msg, bytes });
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
  /** Recent failures, for the pause before a replacement. */
  private failures: number[] = [];
  private notBefore = 0;
  private everReady = false;
  private checkedAt = Date.now();
  private warnedAt = 0;
  /** No worker could be started: new matches should run on the main thread. */
  broken = false;
  private ids = 0;
  private readonly timer: NodeJS.Timeout;
  private stopping = false;
  /** Players who asked to be forgotten, and when: a result already on its way must not name them. */
  private readonly forget = new Map<string, number>();

  constructor(private readonly options: PoolOptions) {
    this.fill();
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
    const worker = new Worker(this.options.entry ?? new URL('./worker.mjs', import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: this.options.heapMb ?? heapMb() } });
    const now = Date.now();
    const thread: Thread = { worker, rooms: new Map(), open: 0, sockets: new Map(), idleSince: now, startedAt: now, ready: false, heard: now, sent: 0, sentBytes: 0, handled: 0, handledBytes: 0, load: 0 };
    worker.on('message', (message: FromWorker) => this.hear(thread, message));
    // An uncaught error or running out of memory ('error' then 'exit'), or any other end that nobody asked for.
    worker.on('error', (err) => this.fail(thread, err));
    worker.on('exit', (code) => this.fail(thread, `it exited with code ${code}`));
    this.threads.push(thread);
    return thread;
  }

  /** Brings the pool up to its minimum, with a place ready for the next room, unless replacements are on hold. */
  private fill(): void {
    if (this.stopping || this.broken || Date.now() < this.notBefore) return;
    while (this.threads.length < Math.min(MIN_WORKERS, this.options.max)) this.spawn();
    if (this.threads.length < this.options.max && this.threads.every((t) => t.open >= ROOMS_PER_WORKER)) this.spawn();
  }

  /** A worker has died or hung: its matches are lost, and it is replaced. */
  private fail(thread: Thread, why: unknown): void {
    const at = this.threads.indexOf(thread);
    if (at < 0) return; // ended on purpose, or dealt with already
    this.threads.splice(at, 1);
    console.error(`a match worker failed, ending its ${thread.open} rooms:`, why);
    for (const room of thread.rooms.values()) room.fail();
    thread.rooms.clear();
    thread.stopped?.();
    void thread.worker.terminate();

    const now = Date.now();
    this.failures = this.failures.filter((t) => now - t < 2 * MAX_BACKOFF_MS);
    this.failures.push(now);
    const n = this.failures.length;
    this.notBefore = n > 1 ? now + Math.min(MAX_BACKOFF_MS, 1000 * 2 ** (n - 2)) : now;
    if (!this.everReady && n >= NEVER_STARTED) {
      this.broken = true;
      console.error('no match worker could be started: new matches will run on the main thread.');
      for (const t of [...this.threads]) this.fail(t, 'given up');
    }
    this.fill();
  }

  /** Whether another player message may be posted to a worker; one that is far behind has the rest dropped. */
  takes(thread: Thread, bytes: number): boolean {
    if (thread.sent - thread.handled >= (this.options.maxBacklogMessages ?? MAX_BACKLOG_MESSAGES) || thread.sentBytes - thread.handledBytes >= MAX_BACKLOG_BYTES) {
      if (Date.now() - this.warnedAt > 10_000) {
        this.warnedAt = Date.now();
        console.warn('a match worker is far behind: dropping player messages');
      }
      return false;
    }
    thread.sent++;
    thread.sentBytes += bytes;
    return true;
  }

  /**
   * Puts a new match on the worker with the fewest, passing over any that are too busy. 'busy' when they all are and
   * no more may be started; 'restarting' while failed workers are waiting to be replaced.
   */
  open(options: MatchOptions, lost: () => void): Room | 'busy' | 'restarting' {
    this.fill();
    if (!this.threads.length) return 'restarting';
    let thread: Thread | undefined;
    // A worker with no matches is never too busy, whatever starting up looked like.
    for (const t of this.threads) if ((!t.open || t.load <= (this.options.busyAt ?? Infinity)) && (!thread || t.open < thread.open)) thread = t;
    if (!thread) {
      if (this.threads.length >= this.options.max || Date.now() < this.notBefore) return 'busy';
      thread = this.spawn();
    }
    const id = this.nextId();
    const { onOver, ...plain } = options;
    const room = new WorkerRoom(this, thread, id, options, lost, onOver);
    thread.rooms.set(id, room);
    thread.open++;
    thread.worker.postMessage({ t: 'open', room: id, options: plain } satisfies ToWorker);
    this.fill(); // a place ready for the next one
    return room;
  }

  private hear(thread: Thread, message: FromWorker): void {
    thread.heard = Date.now();
    switch (message.t) {
      case 'ready':
        thread.ready = this.everReady = true;
        return;
      case 'alive':
        thread.handled = message.messages;
        thread.handledBytes = message.bytes;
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

  /** Once a second: end hung workers, make up the numbers, and stop workers that have been idle too long. */
  private check(): void {
    const now = Date.now();
    // If this thread was itself held up (or the machine slept), silence says nothing about the workers.
    const stalled = now - this.checkedAt > 3000;
    this.checkedAt = now;
    for (const thread of [...this.threads]) {
      if (thread.ready) {
        const elu = thread.worker.performance.eventLoopUtilization();
        if (thread.elu) thread.load = smoothLoad(thread.load, thread.worker.performance.eventLoopUtilization(elu, thread.elu).utilization);
        thread.elu = elu;
      }
      if (stalled) thread.heard = now;
      else if (thread.ready ? now - thread.heard > (this.options.hangMs ?? HANG_MS) : now - thread.startedAt > START_MS) this.fail(thread, 'it stopped answering');
    }
    this.fill();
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
          thread.worker.once('exit', () => {
            clearTimeout(timeout);
            done();
          });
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
