/** Rooms are made and looked up through the API; the page address carries only `?room=<id>`. */
import { log } from './consoleLog';

/** What a new room is set up with (the server validates and clamps all of it). */
export interface RoomSpec {
  title?: string;
  mapId?: string;
  mode?: string;
  scenario?: string;
  /** Single Player opponents: a name and a skill level each. */
  bots?: { n: string; l: number }[];
  /** Surrounded: the skill level of all four bots. */
  difficulty?: number;
  campaign?: string;
  level?: string;
  index?: number;
  /** The level editor's Test options (dev builds; the server ignores them elsewhere): fog off, start at a marker, fast-forward by seconds. */
  testFog?: 'off';
  testMarker?: string;
  testSeconds?: number;
}

/** What the server says about an existing room. */
export interface RoomDetails {
  name: string;
  title: string;
  mapId: string;
  mapName: string;
  mode: string;
  scenario: string;
  /** Campaign rooms only: which level this is. */
  campaign?: { id: string; level: string; index: number };
}

/** The page address that joins a room. */
export const roomUrl = (room: string): string => `${location.pathname}?room=${encodeURIComponent(room)}`;

/** Opens a room and returns its id; throws an `Error` whose message is fit to show the player. */
export async function createRoom(apiBase: string, spec: RoomSpec): Promise<string> {
  log.debug(1, () => `rooms: creating a ${spec.mode ?? 'default'} room on map ${spec.mapId ?? '(default)'}`);
  let res: Response;
  try {
    res = await fetch(`${apiBase}/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(spec) });
  } catch {
    throw new Error('The server did not answer. Try again in a moment.');
  }
  const body = (await res.json().catch(() => ({}))) as { room?: unknown; error?: unknown };
  if (res.ok && typeof body.room === 'string') {
    log.debug(1, `rooms: created ${body.room}`);
    return body.room;
  }
  log.debug(1, () => `rooms: create failed (HTTP ${res.status})`);
  throw new Error(typeof body.error === 'string' ? body.error : 'The room could not be opened.');
}

/** The room's details, `'missing'` when the server has no such room, or `undefined` when it could not be asked. */
export async function fetchRoom(apiBase: string, room: string): Promise<RoomDetails | 'missing' | undefined> {
  try {
    const res = await fetch(`${apiBase}/rooms/${encodeURIComponent(room)}`);
    log.debug(1, () => `rooms: looked up ${room}: HTTP ${res.status}`);
    if (res.status === 404) return 'missing';
    if (res.ok) return (await res.json()) as RoomDetails;
  } catch {
    // Reported by the caller.
  }
  log.debug(1, () => `rooms: could not look up ${room}`);
  return undefined;
}
