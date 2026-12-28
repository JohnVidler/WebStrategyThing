import type { ClientMessage, GameMode, Scenario } from '@wst/engine';
import { Match, roomShape, type MatchOptions } from './match';
import type { TickReport } from './tickStats';
import type { MatchSocket } from './socket';

/*
 * What `server.ts` holds for each room, whether its `Match` runs on this thread (below) or in a worker
 * (workerPool.ts). Nothing here waits: what needs an answer from the match takes a callback.
 */

export interface RosterEntry {
  name: string;
  score: number;
  connected: boolean;
  eliminated: boolean;
}

/** What never changes about a room, so it is known before the match has said anything. */
export interface RoomInfo {
  readonly mode: GameMode;
  readonly scenario: Scenario;
  readonly map: { readonly id: string; readonly name: string; readonly width: number; readonly height: number };
}

/** What the room lists, the menu count, the hub heartbeat and the empty-room sweep read. From a worker it may be up to a second old. */
export interface RoomSummary {
  /** Nobody connected and nobody who could still reconnect. */
  readonly empty: boolean;
  readonly playerCount: number;
  readonly inLobby: boolean;
  readonly isOver: boolean;
  readonly paused: boolean;
  readonly capacity: number;
  readonly elapsedSeconds: number;
  readonly roster: readonly RosterEntry[];
}

export interface Room {
  readonly info: RoomInfo;
  readonly summary: RoomSummary;
  /** `joined` is called only if the match takes the player; a refusal closes the socket. */
  join(socket: MatchSocket, token: string | undefined, joined: () => void): void;
  /** `bytes` is the size of the message as it arrived. */
  receive(socket: MatchSocket, msg: ClientMessage, bytes: number): void;
  /** `left` is called once the match has let the player go. */
  leave(socket: MatchSocket, left: () => void): void;
  /** The match's tick timing since this was last asked. From a worker it arrives once a second. */
  takeTicks(): TickReport;
  /** A player asked to be forgotten. */
  forget(credential: string): void;
  /** The room is being removed. */
  stop(): void;
}

/** The fixed fields of a room about to be opened. */
export function roomInfo(options: MatchOptions): RoomInfo {
  const { mode, scenario, map } = roomShape(options);
  return { mode, scenario, map: { id: map.id, name: map.name, width: map.width, height: map.height } };
}

/** A summary that is read from the match as it is asked for. */
export function liveSummary(match: Match): RoomSummary {
  return {
    get empty() {
      return match.empty;
    },
    get playerCount() {
      return match.playerCount;
    },
    get inLobby() {
      return match.inLobby;
    },
    get isOver() {
      return match.isOver;
    },
    get paused() {
      return match.pauseReasons.length > 0;
    },
    get capacity() {
      return match.capacity;
    },
    get elapsedSeconds() {
      return match.elapsedSeconds;
    },
    get roster() {
      return match.roster();
    },
  };
}

/** A room whose match runs on this thread. */
export function localRoom(options: MatchOptions): Room {
  const match = new Match(options);
  match.start();
  return {
    info: roomInfo(options),
    summary: liveSummary(match),
    join(socket, token, joined) {
      if (match.join(socket, token)) joined();
    },
    receive: (socket, msg) => match.receive(socket, msg),
    leave(socket, left) {
      try {
        match.leave(socket);
      } catch (err) {
        console.error('leaving a match failed:', err);
      }
      left();
    },
    takeTicks: () => match.tickStats.take(),
    forget: (credential) => match.forget(credential),
    stop: () => match.stop(),
  };
}
