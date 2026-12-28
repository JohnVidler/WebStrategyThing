import type { ClientMessage } from '@wst/engine';
import type { MatchOptions, MatchResult } from './match';
import type { RoomSummary } from './room';
import type { TickReport } from './tickStats';

/*
 * What passes between the main thread (workerPool.ts) and a match worker (matchWorker.ts). `room` and `conn`
 * are numbers the main thread makes up. Messages arrive in the order they were posted, in both directions.
 */

/** `MatchOptions` as it can be copied to a worker: `onOver` comes back as the `result` message. */
export type PlainMatchOptions = Omit<MatchOptions, 'onOver'>;

export type ToWorker =
  | { t: 'open'; room: number; options: PlainMatchOptions }
  | { t: 'join'; room: number; conn: number; token: string | undefined }
  | { t: 'message'; room: number; conn: number; msg: ClientMessage; bytes: number }
  | { t: 'leave'; room: number; conn: number }
  | { t: 'forget'; room: number; credential: string }
  | { t: 'close'; room: number }
  | { t: 'stop' };

/** Something to send to a player, or their connection to close. A frame several players share is listed once. */
export type OutEntry = { to: number[]; data: string | Uint8Array } | { to: number[]; code: number | undefined; reason: string | undefined };

export type FromWorker =
  | { t: 'ready' }
  /** Sent twice a second: proof of life, and how much of what was posted has been dealt with. */
  | { t: 'alive'; messages: number; bytes: number }
  | { t: 'out'; entries: OutEntry[] }
  | { t: 'joined'; room: number; conn: number; ok: boolean }
  | { t: 'left'; room: number; conn: number }
  | { t: 'summary'; room: number; summary: RoomSummary }
  | { t: 'result'; room: number; result: MatchResult }
  /** Tick timing since the last such message, once a second while the match ticks. */
  | { t: 'ticks'; room: number; report: TickReport }
  /** The match could not be made. */
  | { t: 'failed'; room: number }
  | { t: 'closed'; room: number }
  | { t: 'stopped' };
