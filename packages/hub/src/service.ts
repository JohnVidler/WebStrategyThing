import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { API_ROOT, ID, MAX_BODY, parseForget, parseHeartbeat, parseMatchReport, type Heartbeat } from './protocol';
import { Store } from './store';

/** An instance not heard from for this long is dropped from the index. */
const INSTANCE_TTL_MS = 45_000;
const MAX_INSTANCES = 100;
/** Reads without the token, per client address: a burst that refills steadily. */
const READ_BURST = 30;
const READS_PER_SECOND = 5;
const MAX_TRACKED_ADDRESSES = 5000;
const PRIVATE_ADDRESS = /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/;

const MIN_TOKEN = 8;

/** A game server with a token of its own, which speaks for that instance and no other. */
export interface ServerToken {
  instance: string;
  token: string;
  /** Run by us: players' keys may be used there. Results from other servers are listed, but nobody's totals change. */
  trusted: boolean;
}

/** Reads `name=token,name=token`; throws with a message fit for the log (which never includes a token). */
export function parseServers(text: string | undefined, trusted: boolean): ServerToken[] {
  return (text ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((entry) => {
    const split = entry.indexOf('=');
    const instance = entry.slice(0, Math.max(0, split)).trim();
    const token = entry.slice(split + 1).trim();
    if (!ID.test(instance)) throw new Error('Each server needs a name (letters, digits, _ . -) and a token: name=token,name=token');
    if (token.length < MIN_TOKEN) throw new Error(`The token of server "${instance}" is shorter than ${MIN_TOKEN} characters`);
    return { instance, token, trusted };
  });
}

export interface ServiceOptions {
  /** One token shared by any number of our own game servers. */
  token?: string;
  /** Servers with their own token: one can be shut out without touching the rest. */
  servers?: readonly ServerToken[];
  /** SQLite file, or `:memory:`. */
  database: string;
  port: number;
  /** Address to listen on; all of them when absent. */
  host?: string;
}

export interface RunningService {
  readonly port: number;
  close(): Promise<void>;
}

function reply(res: ServerResponse, status: number, body?: unknown): void {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

/** Reads a JSON body of at most `MAX_BODY` bytes; answers the refusal itself and resolves undefined otherwise. */
function readJson(req: IncomingMessage, res: ServerResponse): Promise<unknown> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reply(res, 413, { error: 'Request too large' });
        req.destroy();
        resolve(undefined);
      } else chunks.push(chunk);
    });
    req.on('error', () => resolve(undefined));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reply(res, 400, { error: 'Not JSON' });
        resolve(undefined);
      }
    });
  });
}

const digest = (text: string) => createHash('sha256').update(text).digest();

export function startService(options: ServiceOptions): Promise<RunningService> {
  const servers = options.servers ?? [];
  const tokens = [...servers.map((s) => s.token), ...(options.token ? [options.token] : [])];
  if (!tokens.length || tokens.some((t) => t.length < MIN_TOKEN)) return Promise.reject(new Error(`Game servers need a token of at least ${MIN_TOKEN} characters`));
  if (new Set(tokens).size < tokens.length || new Set(servers.map((s) => s.instance)).size < servers.length) return Promise.reject(new Error('Two servers have the same name or the same token'));
  const store = new Store(options.database);
  const named = new Set(servers.map((s) => s.instance));
  const writers = [...servers, ...(options.token ? [{ instance: undefined, token: options.token, trusted: true }] : [])].map((s) => ({ ...s, expected: digest(`Bearer ${s.token}`) }));
  const writerOf = (req: IncomingMessage) => {
    const sent = digest(req.headers.authorization ?? '');
    return writers.find((w) => timingSafeEqual(sent, w.expected));
  };
  /** The live index is memory only: after a restart it fills again from the next heartbeats. */
  const instances = new Map<string, Heartbeat & { seen: number; trusted: boolean }>();
  const readers = new Map<string, { level: number; last: number }>();

  const live = () => {
    const oldest = Date.now() - INSTANCE_TTL_MS;
    for (const [name, instance] of instances) if (instance.seen < oldest) instances.delete(name);
    return instances;
  };

  function readAllowed(req: IncomingMessage): boolean {
    const direct = req.socket.remoteAddress ?? 'unknown';
    const forwarded = req.headers['x-real-ip'];
    const address = PRIVATE_ADDRESS.test(direct) && typeof forwarded === 'string' ? forwarded.slice(0, 45) : direct;
    const now = Date.now();
    let bucket = readers.get(address);
    if (!bucket) {
      if (readers.size >= MAX_TRACKED_ADDRESSES) readers.clear();
      readers.set(address, (bucket = { level: READ_BURST, last: now }));
    }
    bucket.level = Math.min(READ_BURST, bucket.level + ((now - bucket.last) * READS_PER_SECOND) / 1000);
    bucket.last = now;
    if (bucket.level < 1) return false;
    bucket.level--;
    return true;
  }

  function read(req: IncomingMessage, res: ServerResponse, url: URL): void {
    if (!readAllowed(req)) return reply(res, 429, { error: 'Too many requests' });
    const path = url.pathname.slice(API_ROOT.length);
    const limit = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get('limit'))) || 20));
    const dev = url.searchParams.get('dev') === '1';
    if (path === '/health') return reply(res, 200, { ok: true });
    if (path === '/games') {
      const list = [...live()];
      return reply(res, 200, {
        instances: list.map(([id, i]) => ({ id, url: i.url, dev: i.dev, trusted: i.trusted, players: i.players })),
        games: list.flatMap(([id, i]) => i.games.map((game) => ({ ...game, instance: id, url: i.url, dev: i.dev, trusted: i.trusted }))),
      });
    }
    if (path === '/matches') return reply(res, 200, store.recent(limit, dev));
    if (path === '/players') return reply(res, 200, store.leaderboard(limit, dev));
    if (path.startsWith('/players/')) {
      const totals = store.player(path.slice('/players/'.length), dev);
      return totals ? reply(res, 200, totals) : reply(res, 404, { error: 'No such player' });
    }
    reply(res, 404, { error: 'Not found' });
  }

  async function write(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const writer = writerOf(req);
    if (!writer) return reply(res, 401, { error: 'Not authorised' });
    // The shared token cannot speak for a server that has its own.
    const speaksFor = (id: string) => (writer.instance === undefined ? !named.has(id) : writer.instance === id);
    const instance = path.startsWith(`${API_ROOT}/instances/`) ? path.slice(`${API_ROOT}/instances/`.length) : '';
    if (instance && !speaksFor(instance)) return reply(res, 403, { error: 'Not your instance' });
    if (ID.test(instance) && req.method === 'DELETE') {
      instances.delete(instance);
      return reply(res, 204);
    }
    if (ID.test(instance) && req.method === 'PUT') {
      const body = await readJson(req, res);
      if (body === undefined) return;
      const heartbeat = parseHeartbeat(body);
      if (!heartbeat) return reply(res, 400, { error: 'Bad heartbeat' });
      if (!live().has(instance) && instances.size >= MAX_INSTANCES) return reply(res, 503, { error: 'Too many instances' });
      instances.set(instance, { ...heartbeat, seen: Date.now(), trusted: writer.trusted });
      return reply(res, 204);
    }
    if (path === `${API_ROOT}/matches` && req.method === 'POST') {
      const body = await readJson(req, res);
      if (body === undefined) return;
      const match = parseMatchReport(body);
      if (!match) return reply(res, 400, { error: 'Bad match report' });
      if (!speaksFor(match.instance)) return reply(res, 403, { error: 'Not your instance' });
      if (!writer.trusted) for (const side of match.sides) delete side.credential;
      return reply(res, store.addMatch(match) ? 201 : 200, { id: match.id });
    }
    if (path === `${API_ROOT}/players/forget` && req.method === 'POST') {
      if (!writer.trusted) return reply(res, 403, { error: 'Not for outside servers' });
      const body = await readJson(req, res);
      if (body === undefined) return;
      const credential = parseForget(body);
      if (!credential) return reply(res, 400, { error: 'Bad credential' });
      store.forget(credential);
      return reply(res, 204);
    }
    reply(res, 404, { error: 'Not found' });
  }

  const http = createServer((req, res) => {
    const failed = (err: unknown) => {
      console.error('request failed:', err);
      if (res.headersSent) res.destroy();
      else reply(res, 500, { error: 'Server error' });
    };
    try {
      const raw = req.url ?? '';
      const url = raw.startsWith('/') && !raw.startsWith('//') ? new URL(raw, 'http://localhost') : undefined;
      if (!url?.pathname.startsWith(`${API_ROOT}/`)) return reply(res, 404, { error: 'Not found' });
      if (req.method === 'GET') return read(req, res, url);
      void write(req, res, url.pathname).catch(failed);
    } catch (err) {
      failed(err);
    }
  });

  return new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(options.port, options.host, () => {
      http.off('error', reject);
      resolve({
        port: (http.address() as AddressInfo).port,
        close: () =>
          new Promise<void>((done) => {
            http.close(() => {
              store.close();
              done();
            });
            http.closeAllConnections();
          }),
      });
    });
  });
}
