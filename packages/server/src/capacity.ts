/*
 * How much the server takes on: the room limit, when it is too busy for another match, and how far behind a
 * player's connection may fall. See design-docs/engineering/deployment.md for the settings.
 */

const DEFAULT_MAX_ROOMS = 20;
const HIGHEST_MAX_ROOMS = 1000;
/** A thread busier than this (share of its time not idle, over the last few seconds) is given no new match. */
const DEFAULT_BUSY_LOAD = 0.75;
/** Data waiting to be sent to one client. A player this far behind is minutes behind on an ordinary match. */
const DEFAULT_MAX_UNSENT = 8 * 1024 * 1024;

function setting(name: string, env: string | undefined, fallback: number, valid: (n: number) => boolean): number {
  if (env === undefined || env.trim() === '') return fallback;
  const n = Number(env);
  if (valid(n)) return n;
  console.warn(`${name}="${env}" is not allowed: using ${fallback}.`);
  return fallback;
}

/** `WST_MAX_ROOMS`: rooms at once, 1 to 1000 (the high end is for load tests). */
export const maxRooms = (env = process.env.WST_MAX_ROOMS): number =>
  setting('WST_MAX_ROOMS', env, DEFAULT_MAX_ROOMS, (n) => Number.isInteger(n) && n >= 1 && n <= HIGHEST_MAX_ROOMS);

/** `WST_BUSY_LOAD`: 0 to 1; 0 never refuses a room for load. */
export const busyLoad = (env = process.env.WST_BUSY_LOAD): number => setting('WST_BUSY_LOAD', env, DEFAULT_BUSY_LOAD, (n) => n >= 0 && n <= 1) || Infinity;

/** `WST_MAX_UNSENT_BYTES`: at least 64 KiB; 0 turns the limit off. */
export const maxUnsent = (env = process.env.WST_MAX_UNSENT_BYTES): number =>
  setting('WST_MAX_UNSENT_BYTES', env, DEFAULT_MAX_UNSENT, (n) => n === 0 || (Number.isInteger(n) && n >= 65536)) || Infinity;

/** A running average of samples of how busy a thread is. */
export const smoothLoad = (load: number, sample: number): number => load * 0.6 + sample * 0.4;

/**
 * Cuts off clients that are not taking what is sent to them, so that it cannot pile up in memory. A close frame
 * would only queue behind the rest; a cut connection reconnects and is sent the whole state afresh.
 */
export function dropSlow(clients: Iterable<{ readonly bufferedAmount: number; terminate(): void }>, limit: number): number {
  let dropped = 0;
  for (const client of clients) {
    if (client.bufferedAmount <= limit) continue;
    client.terminate();
    dropped++;
  }
  return dropped;
}
