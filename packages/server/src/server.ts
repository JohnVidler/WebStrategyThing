import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mapById, PLAYER_KEY, parseClientMessage, parseBotLevel, parseGameMode, parseScenario } from '@wst/engine';
import { WebSocketServer, type WebSocket } from 'ws';
import type { MatchOptions } from './match';
import { localRoom, type Room as MatchRoom } from './room';
import { maxWorkers, WorkerPool, type PoolOptions } from './workerPool';
import { busyLoad, dropSlow, maxRooms, maxUnsent, smoothLoad } from './capacity';
import { traffic } from './traffic';
import { addReport, describeTicks, emptyReport, loopDelayMonitor } from './tickStats';
import { campaignLevel, campaignMap, refreshCampaigns, sendCampaignImage } from './campaign';
import { devToolsEnabled } from './devTools';
import { handleDevLevels } from './devLevels';
import { handleDevTestLevels, parseTestOptions, startAtMarker, TEST_CAMPAIGN, testLevel } from './devTestLevels';
import { loadTracks, sendTrack } from './music';
import { loadSounds, sendSound } from './sound';
import { connectHub, credentialOf, NO_HUB_GAMES, NO_HUB_RECORDS, type HubLink } from './hub';
import type { Heartbeat } from '@wst/hub/protocol';

const API_ROOT = '/api/v1';
const ROOMS_PATH = `${API_ROOT}/rooms`;
const SOCKET_PATH = `${API_ROOT}/ws`;
const MUSIC_PATH = `${API_ROOT}/music`;
const SOUND_PATH = `${API_ROOT}/sound`;
const MENU_PATH = `${API_ROOT}/menu`;
const CAMPAIGNS_PATH = `${API_ROOT}/campaigns`;
const HUB_GAMES_PATH = `${API_ROOT}/hub/games`;
const HUB_RECORDS_PATH = `${API_ROOT}/hub/records`;
const HUB_FORGET_PATH = `${API_ROOT}/hub/forget`;
void refreshCampaigns();
/** Presence sockets of players who are on the menu rather than in a match. */
const menuSockets = new Set<unknown>();
/** How long an empty room is kept before it is shut down. */
const EMPTY_ROOM_MS = 60_000;
const NAME = /^[A-Za-z0-9_-]{1,24}$/;
/** A room's display title is free text: any characters, up to this many code points. The id (`NAME`) is what identifies the room. */
const TITLE_MAX = 40;
/** Trims a client-supplied title and drops control and formatting characters (newlines, bidi overrides); empty when nothing is left. */
const cleanTitle = (raw: string | null): string => {
  const kept = (raw ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(kept).slice(0, TITLE_MAX).join('');
};
const TOKEN = /^[A-Za-z0-9_-]{8,64}$/;
/** Per connection, a burst of messages that refills steadily; a client that outruns it is dropped. */
const MESSAGE_BURST = 200;
const MESSAGES_PER_SECOND = 100;
/** The same for payload bytes (a full design upload is the biggest legitimate message). */
const BYTE_BURST = 4 * 1024 * 1024;
const BYTES_PER_SECOND = 1024 * 1024;
const MAX_MENU_SOCKETS = 2000;
/** A limit from the environment (`0` turns it off), else the default. */
function limit(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return process.env[name] !== undefined && Number.isInteger(n) && n >= 0 ? n || Infinity : fallback;
}
// Per client address, which is only as good as the proxy in front: see clientAddress.
const MAX_SOCKETS_PER_ADDRESS = limit('WST_MAX_SOCKETS_PER_ADDRESS', 30);
const MAX_ROOMS_PER_ADDRESS = limit('WST_MAX_ROOMS_PER_ADDRESS', 5);
const MAX_PAYLOAD = 1024 * 1024;
/** A create-room request is a few fields and at most three bots. */
const MAX_ROOM_REQUEST = 4096;
/** Per client address, room creations and room lookups share one allowance (a burst that refills steadily). */
const ROOM_REQUEST_BURST = 20;
const ROOM_REQUESTS_PER_SECOND = 2;
const MAX_TRACKED_ADDRESSES = 2000;

/** The path and query of a request target, or undefined when it is not a plain absolute path (`//`, `*`, garbage). Never throws. */
export function parseTarget(raw: string | undefined): URL | undefined {
  if (!raw || raw[0] !== '/' || raw[1] === '/') return undefined;
  try {
    return new URL(raw, 'http://localhost');
  } catch {
    return undefined;
  }
}

const PRIVATE_ADDRESS = /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/;
const FORWARDED_ADDRESS = /^[0-9A-Fa-f:.]{1,45}$/;

/** Who is on the other end: the proxy's X-Real-IP, but only when the connection really comes from a private address (the proxy). */
export function clientAddress(request: Pick<IncomingMessage, 'socket' | 'headers'>): string {
  const direct = request.socket.remoteAddress ?? 'unknown';
  const forwarded = request.headers['x-real-ip'];
  return PRIVATE_ADDRESS.test(direct) && typeof forwarded === 'string' && FORWARDED_ADDRESS.test(forwarded) ? forwarded : direct;
}

function failed(res: ServerResponse): void {
  if (res.headersSent) res.destroy();
  else res.writeHead(500).end();
}

/** A token bucket: `take` says whether the request fits the allowance. */
class Allowance {
  private level: number;
  private last = Date.now();
  constructor(
    private readonly burst: number,
    private readonly perSecond: number,
  ) {
    this.level = burst;
  }
  take(cost: number): boolean {
    const now = Date.now();
    this.level = Math.min(this.burst, this.level + ((now - this.last) * this.perSecond) / 1000);
    this.last = now;
    if (this.level < cost) return false;
    this.level -= cost;
    return true;
  }
}

// Large enough for a full design set (up to 80 classes with programs).
// The same port serves the versioned room-list API and WebSocket endpoint.
const http = createServer((req, res) => {
  const url = parseTarget(req.url);
  if (!url) {
    res.writeHead(400).end();
    return;
  }
  const path = url.pathname;
  if ((req.method === 'GET' || req.method === 'HEAD') && path === MUSIC_PATH) {
    void loadTracks()
      .then((tracks) => {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify(tracks));
      })
      .catch(() => failed(res));
    return;
  }
  if ((req.method === 'GET' || req.method === 'HEAD') && path.startsWith(`${MUSIC_PATH}/`)) {
    let file = '';
    try {
      file = decodeURIComponent(path.slice(MUSIC_PATH.length + 1));
    } catch {
      // malformed escape: falls through to 404
    }
    void sendTrack(req, res, file).catch(() => failed(res));
    return;
  }
  if ((req.method === 'GET' || req.method === 'HEAD') && path === CAMPAIGNS_PATH) {
    // Re-read on every request, so edits to the campaigns folder show without a restart.
    void refreshCampaigns()
      .then(({ info, archived }) => {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        // A dev server lists the archived campaigns too, so they can be played.
        res.end(JSON.stringify(devToolsEnabled() ? [...info, ...archived.map((c) => ({ ...c, name: `${c.name} (archived)` }))] : info));
      })
      .catch(() => failed(res));
    return;
  }
  const image = (req.method === 'GET' || req.method === 'HEAD') && path.startsWith(`${CAMPAIGNS_PATH}/`) ? /^\/([^/]+)\/images\/([^/]+)$/.exec(path.slice(CAMPAIGNS_PATH.length)) : null;
  if (image) {
    let name = '';
    try {
      name = decodeURIComponent(image[2]);
    } catch {
      // malformed escape: falls through to 404
    }
    void sendCampaignImage(req, res, image[1], name).catch(() => failed(res));
    return;
  }
  if ((req.method === 'GET' || req.method === 'HEAD') && path === SOUND_PATH) {
    void loadSounds()
      .then((bank) => {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify(bank));
      })
      .catch(() => failed(res));
    return;
  }
  if ((req.method === 'GET' || req.method === 'HEAD') && path.startsWith(`${SOUND_PATH}/`)) {
    let file = '';
    try {
      file = decodeURIComponent(path.slice(SOUND_PATH.length + 1));
    } catch {
      // malformed escape: falls through to 404
    }
    void sendSound(req, res, file).catch(() => failed(res));
    return;
  }
  if (req.method === 'GET' && path === MENU_PATH) {
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    // `players` is who sits on a menu; `playing` humans in a started multiplayer match; `online` everyone connected.
    // `solo` is games, not people: single-player and campaign matches under way (only the number; the rooms stay private).
    let playing = 0;
    let solo = 0;
    let inRooms = 0;
    for (const { match } of rooms.values()) {
      const { playerCount, inLobby, isOver } = match.summary;
      inRooms += playerCount;
      if (inLobby || isOver) continue;
      if (!isPrivate(match)) playing += playerCount;
      else if (playerCount > 0) solo++;
    }
    res.end(JSON.stringify({ players: menuSockets.size, playing, solo, online: menuSockets.size + inRooms }));
    return;
  }
  if (req.method === 'GET' && path === ROOMS_PATH) {
    const list = publicRooms()
      .map(([name, { match: { info, summary }, title }]) => ({
      name,
      title: title || name,
      mapId: info.map.id,
      mapName: info.map.name,
      width: info.map.width,
      height: info.map.height,
      players: summary.playerCount,
      mode: info.mode,
      scenario: info.scenario,
      capacity: summary.capacity,
      over: summary.isOver,
      elapsed: summary.elapsedSeconds,
      paused: summary.paused,
      lobby: summary.inLobby,
      scores: summary.roster,
      }));
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    res.end(JSON.stringify(list));
    return;
  }
  if (path.startsWith(`${ROOMS_PATH}/`) && (req.method === 'GET' || req.method === 'HEAD')) {
    describeRoom(req, res, path.slice(ROOMS_PATH.length + 1));
    return;
  }
  if (req.method === 'POST' && path === ROOMS_PATH) {
    createRoom(req, res);
    return;
  }
  if (req.method === 'GET' && (path === HUB_GAMES_PATH || path === HUB_RECORDS_PATH)) {
    if (!hubRequestAllowed(clientAddress(req))) return reply(res, 429, { error: 'Too many requests' });
    const answer = path === HUB_GAMES_PATH ? (hub?.games() ?? Promise.resolve(NO_HUB_GAMES)) : (hub?.records() ?? Promise.resolve(NO_HUB_RECORDS));
    void answer.then((body) => reply(res, 200, body)).catch(() => failed(res));
    return;
  }
  if (req.method === 'POST' && path === HUB_FORGET_PATH) {
    if (!hubRequestAllowed(clientAddress(req))) return reply(res, 429, { error: 'Too many requests' });
    readSmallJson(req, res, (body) => void forgetPlayer(res, body).catch(() => failed(res)));
    return;
  }
  // Dev-only level editor endpoints: false (a plain 404 below) unless dev tools are on.
  if (handleDevTestLevels(req, res, path, API_ROOT, clientAddress(req))) return;
  if (handleDevLevels(req, res, path, API_ROOT, clientAddress(req))) return;
  res.writeHead(404).end();
});
const wss = new WebSocketServer({ server: http, maxPayload: MAX_PAYLOAD });
// Without a listener an 'error' on the server (or on any socket) is an uncaught exception that ends every match.
wss.on('error', (err) => console.error('websocket server error:', err));

// Each room is its own match, made by POST /api/v1/rooms; connect with ws://host:port/api/v1/ws?room=id.
// FOG=off sends everything to everyone (handy for debugging).
interface Room {
  match: MatchRoom;
  emptySince: number | undefined;
  /** Who opened it, for the per-address room limit. */
  creator: string;
  /** What the room is called on screen: whatever its creator typed (empty: show the id). */
  title: string;
  /** For a campaign room: which level it plays, so the client can offer Retry and Next mission. */
  campaign?: { id: string; level: string; index: number };
}
const rooms = new Map<string, Room>();
/** Single-player rooms: a free game against bots, or a campaign level. */
const isPrivate = ({ info }: MatchRoom) => info.mode === 'solo' || info.mode === 'campaign';
/** Rooms anyone may see: single-player rooms are private and never appear in a list. */
const publicRooms = () => [...rooms].filter(([, { match }]) => match.summary.playerCount > 0 && !isPrivate(match));
/** Set while listening, when a hub is configured. */
let hub: HubLink | undefined;
/** Set while listening, unless matches run on this thread (see workerPool.ts). */
let pool: WorkerPool | undefined;
let closing = false;
// Set as the server starts (see capacity.ts).
let roomLimit = maxRooms();
let busyAt = busyLoad();
/** How busy the main thread is, for matches that run on it. */
let mainLoad = 0;
let mainElu = performance.eventLoopUtilization();
const BUSY = { status: 503, error: 'The server is busy: try again in a few minutes' };

/** This instance as the hub's game index sees it; `listed` is false when players elsewhere have no address to reach it by. */
function heartbeat(url: string, listed: boolean): Heartbeat {
  let players = 0;
  for (const { match } of rooms.values()) players += match.summary.playerCount;
  const games = (listed ? publicRooms() : []).map(([room, { match: { info, summary }, title }]) => ({
    room,
    title: title || room,
    mapId: info.map.id,
    mapName: info.map.name,
    mode: info.mode,
    scenario: info.scenario,
    players: summary.playerCount,
    capacity: summary.capacity,
    lobby: summary.inLobby,
    over: summary.isOver,
    paused: summary.paused,
    width: info.map.width,
    height: info.map.height,
    elapsed: Math.floor(summary.elapsedSeconds),
  }));
  return { url, dev: devToolsEnabled(), players, games };
}
/** Open sockets per client address. */
const socketsByAddress = new Map<string, number>();

/** The opponents a client asked for when it opened a room: a list of { n: name, l: level }, at most three (a base each), anything else dropped. */
function parseBotList(list: unknown): { name: string; level: number }[] | undefined {
  if (!Array.isArray(list)) return undefined;
  return list.slice(0, 3).flatMap((item: { n?: unknown; l?: unknown }) =>
    item && typeof item === 'object' ? [{ name: typeof item.n === 'string' ? item.n.slice(0, 40) : '', level: parseBotLevel(item.l) }] : [],
  );
}

const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** Replies with JSON (`HEAD` gets the headers only). */
function reply(res: ServerResponse, status: number, body: unknown, head = false): void {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(head ? undefined : JSON.stringify(body));
}

/** Room creations and lookups per client address; the table is dropped when it grows too large. */
const roomRequests = new Map<string, Allowance>();
function roomRequestAllowed(address: string): boolean {
  let allowance = roomRequests.get(address);
  if (!allowance) {
    if (roomRequests.size >= MAX_TRACKED_ADDRESSES) roomRequests.clear();
    roomRequests.set(address, (allowance = new Allowance(ROOM_REQUEST_BURST, ROOM_REQUESTS_PER_SECOND)));
  }
  return allowance.take(1);
}

/** The hub pass-through has its own allowance, so polling it never uses up a player's room requests. */
const hubRequests = new Map<string, Allowance>();
function hubRequestAllowed(address: string): boolean {
  let allowance = hubRequests.get(address);
  if (!allowance) {
    if (hubRequests.size >= MAX_TRACKED_ADDRESSES) hubRequests.clear();
    hubRequests.set(address, (allowance = new Allowance(ROOM_REQUEST_BURST, ROOM_REQUESTS_PER_SECOND)));
  }
  return allowance.take(1);
}

/** Opens a room from a create request (the only way a room comes to exist); the id is chosen here, never by the client. */
function openRoom(address: string, spec: Record<string, unknown>): { id: string; room: Room } | { status: number; error: string } {
  if (closing) return { status: 503, error: 'The server is shutting down' };
  if (rooms.size >= roomLimit) return { status: 503, error: 'The server is full' };
  let opened = 0;
  for (const r of rooms.values()) if (r.creator === address) opened++;
  if (opened >= MAX_ROOMS_PER_ADDRESS) return { status: 429, error: 'Too many rooms open' };
  const mode = parseGameMode(text(spec.mode));
  const mapId = text(spec.mapId);
  const campaignId = text(spec.campaign) ?? '';
  const levelId = text(spec.level) ?? '';
  // A campaign room needs a level that exists; the client's saved progress is trusted (it is a single-player game).
  // The editor's play-test levels (campaign "test", only with dev tools on) live in memory under a temporary id.
  const level = mode === 'campaign' ? ((campaignId === TEST_CAMPAIGN && devToolsEnabled() ? testLevel(levelId) : undefined) ?? campaignLevel(campaignId, levelId)) : campaignMap(mapId ?? '');
  if (mode === 'campaign' && !level) return { status: 404, error: 'No such campaign level' };
  // The editor's Test options only apply to its own test levels, and only with dev tools.
  const testing = mode === 'campaign' && campaignId === TEST_CAMPAIGN && devToolsEnabled();
  const testOptions = testing ? parseTestOptions(spec) : undefined;
  const played = level && testOptions && 'doc' in level ? startAtMarker(level, testOptions.marker) : level;
  const prefix = mode === 'campaign' ? 'campaign' : mode === 'solo' ? 'solo' : 'room';
  let id: string;
  do id = `${prefix}-${randomBytes(6).toString('hex')}`;
  while (rooms.has(id));
  const index = Number(spec.index);
  const options: MatchOptions = { fog: process.env.FOG !== 'off' && !testOptions?.fogOff, mapId: mapById(mapId).id, mode, scenario: parseScenario(text(spec.scenario)), bots: parseBotList(spec.bots), difficulty: parseBotLevel(Number(spec.difficulty)), level: played, devTools: devToolsEnabled(), fastForwardTicks: testOptions?.fastForwardTicks, onOver: (result) => hub?.match({ ...result, id: randomUUID(), endedAt: Date.now(), ...(mode === 'campaign' && { level: `${campaignId}/${levelId}` }), dev: result.dev || testing }) };
  const lost = () => {
    if (rooms.delete(id)) events.closed++;
    console.log(`room "${id}" lost`);
  };
  // Another match would make the running ones late: better to refuse it. An idle server takes one whatever it measures.
  const inWorker = pool && !pool.broken ? pool : undefined;
  if (!inWorker && rooms.size > 0 && mainLoad > busyAt) return BUSY;
  const match = inWorker ? inWorker.open(options, lost) : localRoom(options);
  if (match === 'busy') return BUSY;
  if (match === 'restarting') return { status: 503, error: 'The server is restarting its matches. Try again in a moment.' };
  const room: Room = {
    match,
    emptySince: undefined,
    creator: address,
    title: cleanTitle(text(spec.title) ?? null),
    campaign: mode === 'campaign' ? { id: campaignId, level: levelId, index: Number.isInteger(index) && index >= 0 && index < 1000 ? index : 0 } : undefined,
  };
  rooms.set(id, room);
  events.opened++;
  console.log(`room "${id}" opened`);
  return { id, room };
}

/** `POST /api/v1/hub/forget` with `{ kind, value }`: holding the key is the right to delete what is stored under it. */
async function forgetPlayer(res: ServerResponse, body: Record<string, unknown>): Promise<void> {
  if (body.kind !== 'key' || typeof body.value !== 'string' || !PLAYER_KEY.test(body.value)) return reply(res, 400, { error: 'Not a player key' });
  const credential = credentialOf(body.kind, body.value);
  for (const { match } of rooms.values()) match.forget(credential);
  if (!(await hub?.forget(credential))) return reply(res, 503, { error: 'The stats server did not answer' });
  reply(res, 200, { forgotten: true });
}

/** `POST /api/v1/rooms` with a small JSON body of settings: answers `{ room }`, the id to connect to. */
function createRoom(req: IncomingMessage, res: ServerResponse): void {
  if (!roomRequestAllowed(clientAddress(req))) return reply(res, 429, { error: 'Too many requests' });
  readSmallJson(req, res, (spec) => {
    const opened = openRoom(clientAddress(req), spec);
    if ('error' in opened) return reply(res, opened.status, { error: opened.error });
    reply(res, 201, { room: opened.id });
  });
}

/** Reads a small JSON object and hands it on; answers the refusal itself otherwise. */
function readSmallJson(req: IncomingMessage, res: ServerResponse, use: (body: Record<string, unknown>) => void): void {
  // A JSON content type cannot be sent by a plain cross-site form, and the browser's preflight for it is never answered.
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return reply(res, 415, { error: 'Send JSON' });
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_ROOM_REQUEST) {
      reply(res, 413, { error: 'Request too large' });
      req.destroy();
    } else chunks.push(chunk);
  });
  req.on('error', () => {});
  req.on('end', () => {
    if (res.headersSent) return;
    let spec: unknown;
    try {
      spec = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return reply(res, 400, { error: 'Not JSON' });
    }
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return reply(res, 400, { error: 'Expected an object' });
    use(spec as Record<string, unknown>);
  });
}

/** `GET /api/v1/rooms/<id>`: what a joiner needs to know about one room (private rooms included, ids being unguessable). 404 when there is no such room. */
function describeRoom(req: IncomingMessage, res: ServerResponse, id: string): void {
  const head = req.method === 'HEAD';
  if (!roomRequestAllowed(clientAddress(req))) return reply(res, 429, { error: 'Too many requests' }, head);
  const room = NAME.test(id) ? rooms.get(id) : undefined;
  if (!room) return reply(res, 404, { error: 'Room not found' }, head);
  const { match: { info }, title, campaign } = room;
  reply(res, 200, { name: id, title: title || id, mapId: info.map.id, mapName: info.map.name, mode: info.mode, scenario: info.scenario, campaign }, head);
}

setInterval(() => {
  const now = Date.now();
  for (const [name, room] of rooms) {
    if (!room.match.summary.empty) {
      room.emptySince = undefined;
    } else if (room.emptySince === undefined) {
      room.emptySince = now;
    } else if (now - room.emptySince > EMPTY_ROOM_MS) {
      room.match.stop();
      rooms.delete(name);
      events.closed++;
      console.log(`room "${name}" closed`);
    }
  }
}, 5000).unref();

setInterval(() => {
  const now = performance.eventLoopUtilization();
  mainLoad = smoothLoad(mainLoad, performance.eventLoopUtilization(now, mainElu).utilization);
  mainElu = now;
}, 1000).unref();

let unsentLimit = maxUnsent();
setInterval(() => {
  const dropped = dropSlow(wss.clients, unsentLimit);
  if (dropped) console.warn(`dropped ${dropped} connection(s) with more than ${unsentLimit} bytes unsent`);
}, 1000).unref();

/** Events since the last stats line. */
const events = { opened: 0, closed: 0, joined: 0, left: 0, messages: 0 };
const STATS_MS = Math.max(1000, Number(process.env.STATS_INTERVAL_MS) || 60000);
let statsAt = Date.now();
const loopDelay = loopDelayMonitor();

/** Bytes per second as a short human figure. */
function rate(bytes: number, seconds: number): string {
  const perSecond = bytes / Math.max(seconds, 0.001);
  return perSecond >= 1024 * 1024 ? `${(perSecond / 1024 / 1024).toFixed(2)} MB/s` : `${(perSecond / 1024).toFixed(1)} kB/s`;
}

setInterval(() => {
  let players = 0;
  for (const { match } of rooms.values()) players += match.summary.playerCount;
  // Quiet while nobody is playing; the counts keep accumulating into the next line.
  if (players === 0) return;
  const { opened, closed, joined, left, messages } = events;
  events.opened = events.closed = events.joined = events.left = events.messages = 0;
  const now = Date.now();
  const seconds = (now - statsAt) / 1000;
  statsAt = now;
  const { in: bytesIn, out: bytesOut } = traffic;
  traffic.in = traffic.out = 0;
  const ticks = emptyReport();
  const perRoom: string[] = [];
  for (const [name, { match }] of rooms) {
    const report = match.takeTicks();
    if (report.ticks === 0) continue;
    addReport(ticks, report);
    perRoom.push(`stats:   room "${name}": ${describeTicks(report)}`);
  }
  console.log(`stats: ${rooms.size} games, ${players} players online, ${menuSockets.size} on menu | bandwidth: ${rate(bytesOut, seconds)} out, ${rate(bytesIn, seconds)} in (payload, avg ${(bytesOut / Math.max(players, 1) / seconds / 1024).toFixed(1)} kB/s out per player) | since last: ${opened} opened, ${closed} closed, ${joined} joins, ${left} leaves, ${messages} messages | ${describeTicks(ticks)} | event loop delay ${loopDelay()}${pool ? ` (main thread; ${pool.size} workers)` : ''}`);
  for (const line of perRoom) console.log(line);
}, STATS_MS).unref();

function byteLength(data: Buffer | ArrayBuffer | Buffer[]): number {
  if (Array.isArray(data)) return data.reduce((n, b) => n + b.length, 0);
  return data.byteLength;
}

/** Counts the socket against its address and applies the per-connection message budget; returns the guard for each message. */
function admit(socket: WebSocket, address: string): ((data: Buffer | ArrayBuffer | Buffer[]) => boolean) | undefined {
  const open = socketsByAddress.get(address) ?? 0;
  if (open >= MAX_SOCKETS_PER_ADDRESS) {
    socket.close(1013, 'Too many connections');
    return undefined;
  }
  socketsByAddress.set(address, open + 1);
  socket.once('close', () => {
    const left = (socketsByAddress.get(address) ?? 1) - 1;
    if (left > 0) socketsByAddress.set(address, left);
    else socketsByAddress.delete(address);
  });
  const messages = new Allowance(MESSAGE_BURST, MESSAGES_PER_SECOND);
  const bytes = new Allowance(BYTE_BURST, BYTES_PER_SECOND);
  return (data) => {
    const size = byteLength(data);
    traffic.in += size;
    if (messages.take(1) && bytes.take(size)) return true;
    socket.close(1008, 'Too many messages');
    return false;
  };
}

function accept(socket: WebSocket, request: IncomingMessage): void {
  const url = parseTarget(request.url);
  if (!url || url.pathname !== SOCKET_PATH) {
    socket.close(1008, 'Unknown endpoint');
    return;
  }
  const address = clientAddress(request);
  const roomName = url.searchParams.get('room');
  if (!roomName && url.searchParams.get('menu') === '1') {
    // Presence only: someone sitting on the menu, not in any match.
    if (menuSockets.size >= MAX_MENU_SOCKETS) {
      socket.close(1013, 'Too many connections');
      return;
    }
    const allowed = admit(socket, address);
    if (!allowed) return;
    menuSockets.add(socket);
    // The menu socket says nothing; anything it does send only counts against its budget.
    socket.on('message', (data) => void allowed(data));
    socket.on('close', () => menuSockets.delete(socket));
    return;
  }
  const allowed = admit(socket, address);
  if (!allowed) return;
  const token = url.searchParams.get('token') ?? undefined;
  // A socket only joins a room that exists: rooms are made by POST /api/v1/rooms.
  const room = roomName && NAME.test(roomName) ? rooms.get(roomName) : undefined;
  if (!room) {
    socket.close(1013, 'No such room');
    return;
  }
  const { match } = room;
  // The match may refuse (it is full, or has crashed), so joins and leaves are counted when it answers.
  let joined = false;
  match.join(socket, token && TOKEN.test(token) ? token : undefined, () => {
    joined = true;
    events.joined++;
    console.log(`player connected to "${roomName}" (${match.summary.playerCount} online)`);
  });

  socket.on('message', (data, isBinary) => {
    if (!allowed(data)) return;
    if (isBinary) return;
    events.messages++;
    try {
      const msg = parseClientMessage(JSON.parse(data.toString()));
      if (msg) match.receive(socket, msg, byteLength(data));
    } catch (err) {
      // Malformed JSON, or a bug triggered by this one message: it must not end the process.
      if (!(err instanceof SyntaxError)) console.error(`message from a player in "${roomName}" failed:`, err);
    }
  });

  socket.on('close', () => {
    match.leave(socket, () => {
      if (!joined) return;
      events.left++;
      console.log(`player disconnected from "${roomName}" (${match.summary.playerCount} online)`);
    });
  });
}

wss.on('connection', (socket, request) => {
  // First, so that no error on this socket (an over-size frame, a reset) can go unhandled and end the process.
  socket.on('error', () => {});
  try {
    accept(socket, request);
  } catch (err) {
    console.error('connection failed:', err);
    socket.close(1011, 'Server error');
  }
});

export interface RunningServer {
  readonly port: number;
  close(): Promise<void>;
}

export interface ServerOptions {
  /** Match workers at most; 0 runs matches on the main thread. Default: from `WST_WORKERS` and the CPUs (`maxWorkers`). */
  workers?: number;
  /** For tests: the workers' entry file, and the pool's other settings. */
  workerEntry?: URL;
  pool?: Partial<PoolOptions>;
}

/** Listens on `port` (0 picks a free one). */
export function startServer(port: number, options: ServerOptions = {}): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, () => {
      http.off('error', reject);
      const actual = (http.address() as AddressInfo).port;
      console.log(`WebStrategyThing server listening on ws://localhost:${actual}`);
      roomLimit = maxRooms();
      busyAt = busyLoad();
      unsentLimit = maxUnsent();
      mainLoad = 0;
      const workers = options.workers ?? maxWorkers();
      if (workers > 0) pool = new WorkerPool({ max: workers, entry: options.workerEntry, busyAt, ...options.pool });
      console.log(`${workers > 0 ? `matches run in up to ${workers} worker threads` : 'matches run on the main thread'}, up to ${roomLimit} rooms`);
      hub = connectHub(actual, heartbeat);
      resolve({
        port: actual,
        close: async () => {
          closing = true;
          // The matches first: what results they still hold reach the hub link before it is closed.
          if (pool) await pool.stop();
          for (const { match } of rooms.values()) match.stop();
          await hub?.close();
          hub = undefined;
          await new Promise<void>((done) => {
            for (const client of wss.clients) client.terminate();
            rooms.clear();
            menuSockets.clear();
            wss.close(() => http.close(() => done()));
            http.closeAllConnections();
          });
          pool = undefined;
          closing = false;
        },
      });
    });
  });
}
