/**
 * All that `Match` needs of a player's connection. A `ws` WebSocket fits it; in a worker thread a stand-in does,
 * which hands what is sent back to the main thread (see matchWorker.ts).
 */
export interface MatchSocket {
  readonly readyState: number;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
}

/** `readyState` of a connection that can be written to (`WebSocket.OPEN`). */
export const SOCKET_OPEN = 1;
