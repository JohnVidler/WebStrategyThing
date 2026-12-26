import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { API_ROOT, ID, MAX_BODY, parseHeartbeat, parseMatchReport, type Heartbeat } from './protocol';
import { Store } from './store';

/** An instance not heard from for this long is dropped from the index. */
const INSTANCE_TTL_MS = 45_000;
const MAX_INSTANCES = 100;
/** Reads without the token, per client address: a burst that refills steadily. */
const READ_BURST = 30;
const READS_PER_SECOND = 5;
const MAX_TRACKED_ADDRESSES = 5000;
const PRIVATE_ADDRESS = /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$/;

export interface ServiceOptions {
  /** Game servers must send this to write. */
  token: string;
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
  const store = new Store(options.database);
  const expected = digest(`Bearer ${options.token}`);
  const authorised = (req: IncomingMessage) => timingSafeEqual(digest(req.headers.authorization ?? ''), expected);
  /** The live index is memory only: after a restart it fills again from the next heartbeats. */
  const instances = new Map<string, Heartbeat & { seen: number }>();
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
        instances: list.map(([id, i]) => ({ id, url: i.url, dev: i.dev, players: i.players })),
        games: list.flatMap(([id, i]) => i.games.map((game) => ({ ...game, instance: id, url: i.url, dev: i.dev }))),
      });
    }
    if (path === '/matches') return reply(res, 200, store.recent(limit, dev));
    if (path === '/players') return reply(res, 200, store.leaderboard(limit, dev));
    if (path.startsWith('/players/')) {
      let name = '';
      try {
        name = decodeURIComponent(path.slice('/players/'.length));
      } catch {
        // malformed escape: no such player
      }
      const totals = store.player(name, dev);
      return totals ? reply(res, 200, totals) : reply(res, 404, { error: 'No such player' });
    }
    reply(res, 404, { error: 'Not found' });
  }

  async function write(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    if (!authorised(req)) return reply(res, 401, { error: 'Not authorised' });
    const instance = path.startsWith(`${API_ROOT}/instances/`) ? path.slice(`${API_ROOT}/instances/`.length) : '';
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
      instances.set(instance, { ...heartbeat, seen: Date.now() });
      return reply(res, 204);
    }
    if (path === `${API_ROOT}/matches` && req.method === 'POST') {
      const body = await readJson(req, res);
      if (body === undefined) return;
      const match = parseMatchReport(body);
      if (!match) return reply(res, 400, { error: 'Bad match report' });
      return reply(res, store.addMatch(match) ? 201 : 200, { id: match.id });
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
