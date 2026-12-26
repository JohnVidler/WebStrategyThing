/**
 * What game servers send to the hub, and the checks the service runs on it. No Node imports, so anything
 * may use these types. Everything is validated on arrival: a bad report is refused whole, never stored in part.
 */

export const API_ROOT = '/api/v1';
/** Largest request body the service reads. */
export const MAX_BODY = 64 * 1024;
export const MAX_GAMES = 100;
export const MAX_SIDES = 16;

/** One public room on one instance. */
export interface GameListing {
  room: string;
  title: string;
  mapId: string;
  mapName: string;
  mode: string;
  scenario: string;
  players: number;
  capacity: number;
  lobby: boolean;
  over: boolean;
  paused: boolean;
  /** Map size in tiles. */
  width: number;
  height: number;
  /** Game seconds. */
  elapsed: number;
}

/** Sent by each game server every few seconds; an instance that stops sending drops out of the index. */
export interface Heartbeat {
  /** Where players reach this instance, e.g. `https://eu.example.com`. */
  url: string;
  /** Running with developer tools: listed, but it may not be there for long or be reachable at all. */
  dev: boolean;
  /** Everyone in a room, private rooms included. */
  players: number;
  games: GameListing[];
}

/** How a player proved who they are, already hashed by the game server: the kind, then a SHA-256. Never sent back out. */
export const CREDENTIAL = /^key:[0-9a-f]{64}$/;
/** What a person who has not asked for their stats to be kept is stored as. */
export const GUEST = 'Guest';

/** One side of a finished match: a person or a computer player. */
export interface SideResult {
  name: string;
  /** Only on the way in, and only for a person who asked for their stats to be kept (see `CREDENTIAL`). */
  credential?: string;
  human: boolean;
  won: boolean;
  /** Left before the match ended. */
  left: boolean;
  score: number;
  createdUnits: number;
  createdBuildings: number;
  lostUnits: number;
  lostBuildings: number;
  destroyedUnits: number;
  destroyedBuildings: number;
}

export interface MatchReport {
  /** Chosen by the game server; a report sent twice is stored once. */
  id: string;
  instance: string;
  /** Unix time, milliseconds. */
  endedAt: number;
  mode: string;
  scenario: string;
  mapId: string;
  /** Campaign matches: `campaign/level`. */
  level?: string;
  /** Game seconds. */
  duration: number;
  reason: string;
  /** Developer commands or a play-test were involved: kept, but left out of totals unless asked for. */
  dev: boolean;
  sides: SideResult[];
}

export const ID = /^[A-Za-z0-9_.-]{1,64}$/;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : undefined);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const id = (v: unknown): v is string => typeof v === 'string' && ID.test(v);
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const bool = (v: unknown): v is boolean => typeof v === 'boolean';

function httpUrl(v: unknown): v is string {
  if (!str(v, 200)) return false;
  try {
    const { protocol } = new URL(v);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function parseGame(v: unknown): GameListing | undefined {
  const g = obj(v);
  if (!g || !id(g.room) || !str(g.title, 80) || !id(g.mapId) || !str(g.mapName, 80) || !id(g.mode) || !id(g.scenario)) return undefined;
  if (!count(g.players) || !count(g.capacity) || !count(g.elapsed) || !bool(g.lobby) || !bool(g.over) || !bool(g.paused) || !count(g.width) || !count(g.height)) return undefined;
  const { room, title, mapId, mapName, mode, scenario, players, capacity, lobby, over, paused, width, height, elapsed } = g as unknown as GameListing;
  return { room, title, mapId, mapName, mode, scenario, players, capacity, lobby, over, paused, width, height, elapsed };
}

export function parseHeartbeat(v: unknown): Heartbeat | undefined {
  const h = obj(v);
  if (!h || !httpUrl(h.url) || !bool(h.dev) || !count(h.players) || !Array.isArray(h.games) || h.games.length > MAX_GAMES) return undefined;
  const games = h.games.map(parseGame);
  if (games.includes(undefined)) return undefined;
  return { url: h.url, dev: h.dev, players: h.players, games: games as GameListing[] };
}

const COUNTS = ['createdUnits', 'createdBuildings', 'lostUnits', 'lostBuildings', 'destroyedUnits', 'destroyedBuildings'] as const;

function parseSide(v: unknown): SideResult | undefined {
  const s = obj(v);
  if (!s || !str(s.name, 40) || !bool(s.human) || !bool(s.won) || !bool(s.left)) return undefined;
  if (s.credential !== undefined && (!s.human || typeof s.credential !== 'string' || !CREDENTIAL.test(s.credential))) return undefined;
  if (typeof s.score !== 'number' || !Number.isFinite(s.score) || COUNTS.some((key) => !count(s[key]))) return undefined;
  const side = { name: s.name, ...(s.credential !== undefined && { credential: s.credential }), human: s.human, won: s.won, left: s.left, score: s.score } as SideResult;
  for (const key of COUNTS) side[key] = s[key] as number;
  return side;
}

export function parseMatchReport(v: unknown): MatchReport | undefined {
  const m = obj(v);
  if (!m || !id(m.id) || !id(m.instance) || !count(m.endedAt) || !id(m.mode) || !id(m.scenario) || !id(m.mapId) || !id(m.reason)) return undefined;
  if (!count(m.duration) || !bool(m.dev) || (m.level !== undefined && !str(m.level, 140))) return undefined;
  if (!Array.isArray(m.sides) || m.sides.length === 0 || m.sides.length > MAX_SIDES) return undefined;
  const sides = m.sides.map(parseSide);
  if (sides.includes(undefined)) return undefined;
  const { id: matchId, instance, endedAt, mode, scenario, mapId, level, duration, reason, dev } = m as unknown as MatchReport;
  return { id: matchId, instance, endedAt, mode, scenario, mapId, ...(level !== undefined && { level }), duration, reason, dev, sides: sides as SideResult[] };
}

/** The body of a request to forget a player. */
export function parseForget(v: unknown): string | undefined {
  const credential = obj(v)?.credential;
  return typeof credential === 'string' && CREDENTIAL.test(credential) ? credential : undefined;
}

/** A player's totals over every recorded match. The name is only a label (the last one they played under); `id` is who they are. */
export interface PlayerTotals {
  /** Random, chosen by the hub: says nothing about the player's key. */
  id: string;
  name: string;
  matches: number;
  wins: number;
  seconds: number;
  destroyedUnits: number;
  destroyedBuildings: number;
  lostUnits: number;
  lostBuildings: number;
  lastPlayed: number;
}

// What a game server passes on to its own players (`/api/v1/hub/...`). `configured`: the server has a hub at all;
// `reachable`: the hub answered.

/** A public room on another instance. */
export type RemoteGame = GameListing & { instance: string; url: string; dev: boolean; trusted: boolean };

export interface HubGames {
  configured: boolean;
  reachable: boolean;
  /** The hub keeps stats for players of this server who ask for it (it does not take keys from outside servers). */
  playerKeys: boolean;
  games: RemoteGame[];
}

export interface RecentMatch {
  endedAt: number;
  mode: string;
  scenario: string;
  mapId: string;
  level?: string;
  duration: number;
  winners: string[];
  players: string[];
}

export interface HubRecords {
  configured: boolean;
  reachable: boolean;
  players: PlayerTotals[];
  matches: RecentMatch[];
  servers: { url: string; players: number; dev: boolean; current: boolean }[];
}
