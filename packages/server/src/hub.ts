import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { API_ROOT, type Heartbeat, type HubGames, type HubRecords, type MatchReport, type PlayerTotals, type RemoteGame } from '@wst/hub/protocol';
import { createReporter, type Reporter } from '@wst/hub/reporter';
import { devToolsEnabled } from './devTools';

/** However many players are looking, the hub is asked at most this often. */
const GAMES_MS = 3_000;
const RECORDS_MS = 15_000;
const TIMEOUT_MS = 3_000;

export const NO_HUB_GAMES: HubGames = { configured: false, reachable: false, playerKeys: false, games: [] };
export const NO_HUB_RECORDS: HubRecords = { configured: false, reachable: false, players: [], matches: [], servers: [] };

/** What stands for a player at the hub: their key itself is never kept or passed on. */
export const credentialOf = (kind: 'key', value: string): string => `${kind}:${createHash('sha256').update(value).digest('hex')}`;

export interface HubLink extends Reporter {
  /** Public rooms on every other instance. */
  games(): Promise<HubGames>;
  records(): Promise<HubRecords>;
}

/** Keeps one answer for `ms`; callers in that time share it, including while it is still on its way. */
function cached<T>(ms: number, load: () => Promise<T>): () => Promise<T> {
  let at = 0;
  let value: Promise<T> | undefined;
  return () => {
    if (!value || Date.now() - at >= ms) {
      at = Date.now();
      value = load();
    }
    return value;
  };
}

/**
 * The link to the hub, off unless `WST_HUB_URL` and `WST_HUB_TOKEN` are both set. `WST_PUBLIC_URL` is where players
 * reach this instance (without it, only a dev server lists its games); `WST_INSTANCE_ID` names it (default: host name
 * and port, so a restarted server takes its old place).
 */
export function connectHub(port: number, snapshot: (url: string, listed: boolean) => Heartbeat): HubLink | undefined {
  const { WST_HUB_URL, WST_HUB_TOKEN: token, WST_PUBLIC_URL, WST_INSTANCE_ID } = process.env;
  if (!WST_HUB_URL || !token) return undefined;
  const service = WST_HUB_URL.replace(/\/+$/, '');
  const dev = devToolsEnabled();
  const listed = !!WST_PUBLIC_URL || dev;
  const url = WST_PUBLIC_URL || `http://localhost:${port}`;
  const instance = (WST_INSTANCE_ID || `${hostname()}-${port}`).replace(/[^A-Za-z0-9_.-]/g, '-').slice(0, 64);
  console.log(`reporting to the hub at ${service} as "${instance}" (${url})`);
  if (!listed) console.warn('WST_PUBLIC_URL is not set: this server’s games are not listed on other servers.');
  const reporter = createReporter({ service, token, instance, snapshot: () => snapshot(url, listed) });

  async function get<T>(path: string): Promise<T> {
    const response = await fetch(`${service}${API_ROOT}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`hub answered ${response.status}`);
    return (await response.json()) as T;
  }

  interface Index {
    instances: { id: string; url: string; dev: boolean; trusted: boolean; players: number }[];
    games: RemoteGame[];
  }
  // Developer matches are only of interest on a developer's own server.
  const devQuery = dev ? '&dev=1' : '';
  const games = cached(GAMES_MS, async (): Promise<HubGames> => {
    try {
      const index = await get<Index>('/games');
      return { configured: true, reachable: true, playerKeys: index.instances.some((i) => i.id === instance && i.trusted), games: index.games.filter((g) => g.instance !== instance) };
    } catch {
      return { configured: true, reachable: false, playerKeys: false, games: [] };
    }
  });
  const records = cached(RECORDS_MS, async (): Promise<HubRecords> => {
    try {
      const [index, players, matches] = await Promise.all([get<Index>('/games'), get<PlayerTotals[]>(`/players?limit=20${devQuery}`), get<MatchReport[]>(`/matches?limit=20${devQuery}`)]);
      return {
        configured: true,
        reachable: true,
        players,
        // Instance names stay between the servers and the hub: players see addresses and results.
        matches: matches.map((m) => ({
          endedAt: m.endedAt,
          mode: m.mode,
          scenario: m.scenario,
          mapId: m.mapId,
          ...(m.level !== undefined && { level: m.level }),
          duration: m.duration,
          winners: m.sides.filter((s) => s.won).map((s) => s.name),
          players: m.sides.map((s) => s.name),
        })),
        servers: index.instances.map((i) => ({ url: i.url, players: i.players, dev: i.dev, current: i.id === instance })),
      };
    } catch {
      return { configured: true, reachable: false, players: [], matches: [], servers: [] };
    }
  });

  return { match: (report) => reporter.match(report), forget: (credential) => reporter.forget(credential), close: () => reporter.close(), games, records };
}
