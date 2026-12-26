/**
 * The game server's side of the hub. Nothing here is awaited by the game: reports are queued and sent in the
 * background, and a service that is slow or down costs a bounded queue and a warning, never a tick.
 */
import { API_ROOT, type Heartbeat, type MatchReport } from './protocol';

const HEARTBEAT_MS = 10_000;
const TIMEOUT_MS = 5_000;
/** Match reports held while the service is unreachable; the oldest go first when it overflows. */
const MAX_PENDING = 500;

export interface ReporterOptions {
  /** The hub, e.g. `http://hub:8090`. */
  service: string;
  token: string;
  instance: string;
  /** What this instance looks like right now. */
  snapshot: () => Heartbeat;
  heartbeatMs?: number;
}

export interface Reporter {
  match(report: Omit<MatchReport, 'instance'>): void;
  /** Deletes a player from the hub; false when it could not be done now. */
  forget(credential: string): Promise<boolean>;
  /** Sends what is queued (one try each), takes the instance out of the index and stops. */
  close(): Promise<void>;
}

export function createReporter(options: ReporterOptions): Reporter {
  const root = `${options.service.replace(/\/+$/, '')}${API_ROOT}`;
  const pending: MatchReport[] = [];
  let sending: Promise<void> | undefined;
  /** One warning per outage, not one per heartbeat. */
  let down = false;

  async function call(method: string, path: string, body?: unknown): Promise<number> {
    try {
      const response = await fetch(`${root}${path}`, {
        method,
        headers: { authorization: `Bearer ${options.token}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel();
      if (response.ok) down = false;
      else warn(`${method} ${path} answered ${response.status}`);
      return response.status;
    } catch (err) {
      warn(`${method} ${path} failed: ${err instanceof Error ? err.message : String(err)}`);
      return 0;
    }
  }

  function warn(message: string): void {
    if (!down) console.warn(`hub: ${message}`);
    down = true;
  }

  async function drain(): Promise<void> {
    while (pending.length) {
      const next = pending[0];
      const status = await call('POST', '/matches', next);
      // Unreachable, busy, broken, or a wrong token or instance name: keep it for the next beat. Any other refusal will never succeed.
      if (status === 0 || status === 401 || status === 403 || status === 429 || status >= 500) return;
      if (pending[0] === next) pending.shift();
    }
  }

  const flush = () => (sending ??= drain().finally(() => (sending = undefined)));

  const beat = () => {
    void call('PUT', `/instances/${options.instance}`, options.snapshot());
    void flush();
  };
  const timer = setInterval(beat, options.heartbeatMs ?? HEARTBEAT_MS);
  timer.unref();
  beat();

  return {
    match(report) {
      if (pending.length >= MAX_PENDING) pending.shift();
      pending.push({ ...report, instance: options.instance });
      void flush();
    },
    async forget(credential) {
      // A result still waiting here must not bring them back.
      for (const report of pending) for (const side of report.sides) if (side.credential === credential) delete side.credential;
      const status = await call('POST', '/players/forget', { credential });
      return status === 204;
    },
    async close() {
      clearInterval(timer);
      await flush();
      await call('DELETE', `/instances/${options.instance}`);
    },
  };
}
