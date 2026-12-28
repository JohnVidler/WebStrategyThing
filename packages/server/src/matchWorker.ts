import type { MessagePort } from 'node:worker_threads';
import { Match } from './match';
import { liveSummary } from './room';
import type { MatchSocket } from './socket';
import type { FromWorker, OutEntry, ToWorker } from './workerProtocol';

/*
 * The worker side of a match worker: it holds some of the server's matches and stands in for their players'
 * sockets, which stay on the main thread. Started by worker.mjs.
 */

/** How often a room is looked at for a change, and how often its summary is sent even without one. */
const CHECK_MS = 250;
const SUMMARY_MS = 1000;
const ALIVE_MS = 500;

interface Held {
  match: Match;
  players: Map<number, MatchSocket>;
  /** The fields of the last summary that matter at once, and when it was sent. */
  key: string;
  sentAt: number;
}

/** Returns the matches it holds, which only tests make use of. */
export function runWorker(port: MessagePort): ReadonlyMap<number, { readonly match: Match }> {
  const rooms = new Map<number, Held>();
  let messages = 0;
  let bytes = 0;

  // What the matches send is gathered until this turn of the event loop is done, so a tick is one message.
  let out: OutEntry[] = [];
  /** Where each frame is in `out`, and the last entry for each connection (a frame must not jump ahead of it). */
  const framed = new Map<Uint8Array, number>();
  const last = new Map<number, number>();
  const transfer: ArrayBuffer[] = [];

  function flush(): void {
    if (!out.length) return;
    const entries = out;
    out = [];
    framed.clear();
    last.clear();
    // Transferred, not copied: `encodeTick` makes a new buffer each time, and a match keeps none of them.
    port.postMessage({ t: 'out', entries } satisfies FromWorker, transfer.splice(0));
  }

  function post(message: FromWorker): void {
    flush();
    port.postMessage(message);
  }

  function queue(entry: OutEntry): void {
    if (!out.length) queueMicrotask(flush);
    out.push(entry);
  }

  function sendTo(conn: number, data: string | Uint8Array): void {
    if (typeof data !== 'string') {
      const at = framed.get(data);
      if (at !== undefined && (last.get(conn) ?? -1) < at) {
        out[at].to.push(conn);
        last.set(conn, at);
        return;
      }
      if (at === undefined && data.buffer instanceof ArrayBuffer && data.byteLength === data.buffer.byteLength) transfer.push(data.buffer);
    }
    queue({ to: [conn], data });
    last.set(conn, out.length - 1);
    if (typeof data !== 'string' && !framed.has(data)) framed.set(data, out.length - 1);
  }

  /** What `Match` holds in place of a player's socket. */
  function standIn(conn: number): MatchSocket {
    let readyState = 1;
    return {
      get readyState() {
        return readyState;
      },
      send(data) {
        if (readyState === 1) sendTo(conn, data);
      },
      close(code, reason) {
        if (readyState !== 1) return;
        readyState = 3;
        queue({ to: [conn], code, reason });
        last.set(conn, out.length - 1);
      },
    };
  }

  function report(room: number, held: Held, force: boolean): void {
    const summary = liveSummary(held.match);
    const key = `${summary.empty}/${summary.playerCount}/${summary.inLobby}/${summary.isOver}/${summary.paused}/${summary.capacity}`;
    const now = performance.now();
    if (!force && key === held.key && now - held.sentAt < SUMMARY_MS) return;
    held.key = key;
    held.sentAt = now;
    // Spread reads every getter, so the copy is of plain values.
    post({ t: 'summary', room, summary: { ...summary } });
  }

  function handle(message: ToWorker): void {
    switch (message.t) {
      case 'open': {
        const { room, options } = message;
        try {
          const match = new Match({ ...options, onOver: (result) => post({ t: 'result', room, result }) });
          const held: Held = { match, players: new Map(), key: '', sentAt: 0 };
          rooms.set(room, held);
          // A match that ends itself says so at once, so its room is swept as it would be on the main thread.
          match.onEnded = () => report(room, held, true);
          match.start();
          report(room, held, true);
        } catch (err) {
          console.error('opening a match failed:', err);
          rooms.delete(room);
          post({ t: 'failed', room });
        }
        return;
      }
      case 'join': {
        const { room, conn, token } = message;
        const held = rooms.get(room);
        const socket = standIn(conn);
        let ok = false;
        try {
          if (held) {
            held.players.set(conn, socket);
            ok = held.match.join(socket, token);
          } else socket.close(1013, 'No such room');
        } catch (err) {
          console.error('connection failed:', err);
          socket.close(1011, 'Server error');
        }
        // The summary goes first, so the main thread has it when it hears of the join.
        if (held) report(room, held, true);
        post({ t: 'joined', room, conn, ok });
        return;
      }
      case 'message': {
        messages++;
        bytes += message.bytes;
        const held = rooms.get(message.room);
        const socket = held?.players.get(message.conn);
        try {
          if (held && socket) held.match.receive(socket, message.msg);
        } catch (err) {
          // A bug triggered by this one message: it must not end the other matches here.
          console.error('message from a player failed:', err);
        }
        return;
      }
      case 'leave': {
        const { room, conn } = message;
        const held = rooms.get(room);
        const socket = held?.players.get(conn);
        if (held && socket) {
          try {
            held.match.leave(socket);
          } catch (err) {
            console.error('leaving a match failed:', err);
          }
          held.players.delete(conn);
          report(room, held, true);
        }
        post({ t: 'left', room, conn });
        return;
      }
      case 'forget':
        rooms.get(message.room)?.match.forget(message.credential);
        return;
      case 'close':
        rooms.get(message.room)?.match.stop();
        rooms.delete(message.room);
        post({ t: 'closed', room: message.room });
        return;
      case 'stop':
        for (const { match } of rooms.values()) match.stop();
        rooms.clear();
        post({ t: 'stopped' });
        return;
    }
  }

  port.on('message', handle);
  setInterval(() => {
    for (const [room, held] of rooms) report(room, held, false);
  }, CHECK_MS);
  setInterval(() => post({ t: 'alive', messages, bytes }), ALIVE_MS);
  setInterval(() => {
    for (const [room, { match }] of rooms) {
      const report = match.tickStats.take();
      if (report.ticks || report.dropped) post({ t: 'ticks', room, report });
    }
  }, SUMMARY_MS);
  post({ t: 'ready' });
  return rooms;
}
