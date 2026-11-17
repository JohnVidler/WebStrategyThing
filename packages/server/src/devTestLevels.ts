import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { CAMPAIGN_ID, parseLevel, serialiseLevel } from '@wst/engine';
import { campaignLevelIds, readLevel, type CampaignLevel } from './campaign';
import { devToolsEnabled } from './devTools';

/**
 * Dev-only play-test endpoint for the level editor's Test button:
 *
 *   POST <root>/dev/test-levels   { text, campaign?, level? } (the level document as JSON text; the campaign and level it is being edited as, if any) -> { id, warnings }
 *
 * The document goes through the engine parser and is kept in memory under a random id (a handful at most, each expiring
 * after TEST_TTL_MS without use). A campaign room whose campaign id is TEST_CAMPAIGN and whose level is that id plays it.
 * Only while `devToolsEnabled()` (WST_DEV_TOOLS=1, never NODE_ENV=production), checked per request: otherwise
 * `handleDevTestLevels` returns false and the caller answers 404.
 */

export const TEST_CAMPAIGN = 'test';
export const MAX_TEST_BODY = 1024 * 1024;
export const MAX_TEST_LEVELS = 6;
export const TEST_TTL_MS = 30 * 60 * 1000;
const BURST = 6;
const PER_SECOND = 0.5;
const MAX_TRACKED = 100;
const PATH = '/dev/test-levels';

interface Kept {
  level: CampaignLevel;
  expires: number;
}
const kept = new Map<string, Kept>();

function sweep(now: number): void {
  for (const [id, k] of kept) if (k.expires <= now) kept.delete(id);
}

/** The kept level for a test id, or undefined when unknown or expired. Looking one up keeps it alive. */
export function testLevel(id: string, now: number = Date.now()): CampaignLevel | undefined {
  sweep(now);
  const k = kept.get(id);
  if (!k) return undefined;
  k.expires = now + TEST_TTL_MS;
  return k.level;
}

/** What the editor's Test options ask of a test room (all dev-only): fog off, start at a marker, fast-forward. */
export interface TestOptions {
  fogOff: boolean;
  marker?: string;
  /** Game ticks to run before the player sees anything. */
  fastForwardTicks: number;
}
export const MAX_FAST_FORWARD_SECONDS = 1800;

/** Reads the test options of a room request, clamped; anything else is ignored. */
export function parseTestOptions(spec: Record<string, unknown>): TestOptions {
  const seconds = Number(spec.testSeconds);
  return {
    fogOff: spec.testFog === 'off',
    ...(typeof spec.testMarker === 'string' && spec.testMarker.length > 0 && spec.testMarker.length <= 64 ? { marker: spec.testMarker } : {}),
    fastForwardTicks: Number.isFinite(seconds) ? Math.max(0, Math.min(MAX_FAST_FORWARD_SECONDS, Math.floor(seconds))) * 10 : 0,
  };
}

/** The level with the player's pod or base moved to the named marker. A level that places only objects, or has no such marker, comes back as it was. */
export function startAtMarker(level: CampaignLevel, marker: string | undefined): CampaignLevel {
  const m = marker === undefined ? undefined : level.doc.markers.find((k) => k.name === marker);
  if (!m) return level;
  const factions = level.doc.factions.map((f) => (f.kind === 'player' && f.start.type !== 'none' ? { ...f, start: { ...f.start, x: m.x, y: m.y } } : f));
  return { ...level, doc: { ...level.doc, factions } };
}

export const clearTestLevels = (): void => kept.clear();
export const testLevelCount = (): number => kept.size;

const buckets = new Map<string, { level: number; last: number }>();
function allowed(address: string, now: number): boolean {
  let b = buckets.get(address);
  if (!b) {
    if (buckets.size >= MAX_TRACKED) buckets.clear();
    buckets.set(address, (b = { level: BURST, last: now }));
  }
  b.level = Math.min(BURST, b.level + ((now - b.last) * PER_SECOND) / 1000);
  b.last = now;
  if (b.level < 1) return false;
  b.level -= 1;
  return true;
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function refuse(req: IncomingMessage, res: ServerResponse, status: number, body: unknown): void {
  reply(res, status, body);
  req.resume();
}

/** Keeps a parsed document and returns its id; the oldest is dropped when the store is full. */
export function keepTestLevel(text: string, now: number = Date.now(), within?: { campaign?: string; level?: string }): { id: string; warnings: string[] } | { status: number; error: string; errors?: string[] } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { status: 400, error: 'The level text is not JSON' };
  }
  const parsed = parseLevel(json);
  if (!parsed.doc) return { status: 422, error: 'The level does not pass the parser', errors: parsed.errors };
  const id = randomBytes(6).toString('hex');
  const made = readLevel(TEST_CAMPAIGN, id, JSON.parse(serialiseLevel(parsed.doc)) as Record<string, unknown>);
  if (!made) return { status: 422, error: 'The level cannot be used' };
  // A level being edited inside a campaign knows its siblings, so `next(L_X)` works in the test room (a bad or unknown campaign just means none).
  const levels = within?.campaign && CAMPAIGN_ID.test(within.campaign) ? campaignLevelIds(within.campaign) : undefined;
  if (levels) made.level.campaign = { level: within?.level && CAMPAIGN_ID.test(within.level) ? within.level : id, levels };
  sweep(now);
  while (kept.size >= MAX_TEST_LEVELS) kept.delete(kept.keys().next().value as string);
  kept.set(id, { level: made.level, expires: now + TEST_TTL_MS });
  return { id, warnings: parsed.warnings };
}

export function handleDevTestLevels(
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
  if (!allowed(address, (options.now ?? Date.now)())) {
    refuse(req, res, 429, { error: 'Too many test requests' });
    return true;
  }
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
    refuse(req, res, 415, { error: 'Send JSON' });
    return true;
  }
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > MAX_TEST_BODY) {
    refuse(req, res, 413, { error: 'Request too large' });
    return true;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  let failed = false;
  req.on('data', (chunk: Buffer) => {
    if (failed) return;
    size += chunk.length;
    if (size > MAX_TEST_BODY) {
      failed = true;
      chunks.length = 0;
      refuse(req, res, 413, { error: 'Request too large' });
    } else chunks.push(chunk);
  });
  req.on('error', () => reply(res, 400, { error: 'Request failed' }));
  req.on('end', () => {
    if (failed) return;
    let text: unknown;
    let within: { campaign?: string; level?: string } = {};
    try {
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      text = body && typeof body === 'object' ? (body as Record<string, unknown>).text : undefined;
      const rec = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
      within = { campaign: typeof rec.campaign === 'string' ? rec.campaign : undefined, level: typeof rec.level === 'string' ? rec.level : undefined };
    } catch {
      return reply(res, 400, { error: 'Not JSON' });
    }
    if (typeof text !== 'string') return reply(res, 400, { error: 'text must be a string' });
    const result = keepTestLevel(text, (options.now ?? Date.now)(), within);
    if ('id' in result) reply(res, 201, result);
    else reply(res, result.status, { error: result.error, ...(result.errors && { errors: result.errors }) });
  });
  return true;
}
