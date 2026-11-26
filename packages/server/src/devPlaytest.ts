import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseLevel } from '@wst/engine';
import { readLevel, type CampaignLevel } from './campaign';
import { MAX_LEVEL_BODY, readBody, Refusal, reply } from './devLevels';
import { devToolsEnabled } from './devTools';

/**
 * Dev-only play-test endpoint for the level editor: `POST <root>/dev/playtest` with `{ text, fog? }` (the unsaved level text)
 * parses it, keeps it in memory under a random id and answers `{ id, campaign, warnings }`. A campaign room opened with
 * `campaign: TEST_CAMPAIGN, level: <id>` (see `openRoom` in server.ts) plays that level, so Retry works too.
 * Nothing touches the disk. Only a handful are kept, each expires, and the endpoint is rate limited. It answers only while
 * `devToolsEnabled()` (checked on every request); otherwise `handleDevPlaytest` returns false and the server's 404 follows.
 */

/** The campaign id a play-test room carries. It starts with an underscore, which no folder in `campaigns/` can be confused with (and `campaignLevel` never finds it). */
export const TEST_CAMPAIGN = '_test';
export const MAX_PLAYTESTS = 8;
/** A test level is dropped this long after it was last used to open a room. */
export const PLAYTEST_TTL_MS = 30 * 60 * 1000;
const BURST = 10;
const PER_SECOND = 1;
const MAX_TRACKED = 200;
const PATH = '/dev/playtest';

interface Entry {
  readonly level: CampaignLevel;
  readonly fog: boolean;
  expires: number;
}
const tests = new Map<string, Entry>();

const buckets = new Map<string, { level: number; last: number }>();
function allowed(address: string, now: number): boolean {
  let b = buckets.get(address);
  if (!b) {
    if (buckets.size >= MAX_TRACKED) buckets.clear();
    buckets.set(address, (b = { level: BURST, last: now }));
  }
  b.level = Math.min(BURST, b.level + (Math.max(0, now - b.last) * PER_SECOND) / 1000);
  b.last = now;
  if (b.level < 1) return false;
  b.level -= 1;
  return true;
}

function sweep(now: number): void {
  for (const [id, e] of tests) if (e.expires <= now) tests.delete(id);
}

/** Forgets every test level and rate limit (tests). */
export function clearPlaytests(): void {
  tests.clear();
  buckets.clear();
}

/** A kept test level (and whether fog is on in it), or undefined when dev tools are off, the id is unknown or it has expired. Using it renews it. */
export function playtestLevel(id: string, options: { enabled?: () => boolean; now?: number } = {}): { level: CampaignLevel; fog: boolean } | undefined {
  if (!(options.enabled ?? devToolsEnabled)()) return undefined;
  const now = options.now ?? Date.now();
  sweep(now);
  const e = tests.get(id);
  if (!e) return undefined;
  e.expires = now + PLAYTEST_TTL_MS;
  return { level: e.level, fog: e.fog };
}

function store(body: Record<string, unknown>, now: number): { id: string; campaign: string; warnings: string[] } {
  if (typeof body.text !== 'string') throw new Refusal(400, 'text must be a string');
  if (body.fog !== undefined && typeof body.fog !== 'boolean') throw new Refusal(400, 'fog must be true or false');
  let json: unknown;
  try {
    json = JSON.parse(body.text);
  } catch {
    throw new Refusal(400, 'The level text is not JSON');
  }
  const parsed = parseLevel(json);
  if (!parsed.doc) throw new Refusal(422, 'The level does not pass the parser', { errors: parsed.errors, warnings: parsed.warnings });
  let id: string;
  do id = `test-${randomBytes(6).toString('hex')}`;
  while (tests.has(id));
  // The same reading a saved level gets, so a test plays exactly what Save would have produced.
  const read = readLevel(TEST_CAMPAIGN, id, JSON.parse(body.text) as Record<string, unknown>);
  if (!read) throw new Refusal(422, 'The level could not be used', { errors: parsed.errors, warnings: parsed.warnings });
  sweep(now);
  while (tests.size >= MAX_PLAYTESTS) tests.delete(tests.keys().next().value as string); // oldest first (insertion order)
  tests.set(id, { level: read.level, fog: body.fog !== false, expires: now + PLAYTEST_TTL_MS });
  return { id, campaign: TEST_CAMPAIGN, warnings: parsed.warnings };
}

/** Answers `POST <apiRoot>/dev/playtest` and returns true; returns false (touching nothing) when dev tools are off or the path is another. */
export function handleDevPlaytest(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  apiRoot: string,
  address: string,
  options: { enabled?: () => boolean; now?: () => number } = {},
): boolean {
  if (path !== `${apiRoot}${PATH}` || !(options.enabled ?? devToolsEnabled)()) return false;
  if (req.method !== 'POST') {
    reply(res, 405, { error: 'Method not allowed' });
    return true;
  }
  const now = (options.now ?? Date.now)();
  if (!allowed(address, now)) {
    reply(res, 429, { error: 'Too many play-tests' });
    req.resume();
    return true;
  }
  readBody(req, MAX_LEVEL_BODY)
    .then((body) => reply(res, 201, store(body, now)))
    .catch((err: unknown) => {
      if (err instanceof Refusal) {
        if (err.status === 413) res.setHeader('connection', 'close');
        reply(res, err.status, { error: err.message, ...err.extra });
        if (err.status === 413) req.resume();
      } else {
        console.error('[dev playtest]', err);
        reply(res, 500, { error: 'Failed' });
      }
    });
  return true;
}
