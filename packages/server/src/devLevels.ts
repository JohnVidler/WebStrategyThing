import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { CAMPAIGN_ID, mediaProblems, parseLevel, serialiseLevel } from '@wst/engine';
import { CAMPAIGNS_DIR } from './campaign';
import { devToolsEnabled } from './devTools';

/**
 * Dev-only endpoints that let the level editor read and write the repo's `campaigns/` folder:
 *
 *   GET  <root>/dev/levels                      every campaign (its campaign.json fields) with its level ids and names
 *   GET  <root>/dev/levels/<campaign>/<level>   { text, hash }
 *   PUT  <root>/dev/levels/<campaign>/<level>   { text, baseHash? } -> { hash, warnings }   (409 + current hash when stale)
 *   POST <root>/dev/campaigns                   { id, name, summary? } -> the new campaign folder
 *   GET  <root>/dev/campaigns/<campaign>        { text, hash } (campaign.json as stored)
 *   PUT  <root>/dev/campaigns/<campaign>        { text, baseHash } -> { hash } (validated; 409 + current hash when stale)
 *   POST <root>/dev/campaigns/<campaign>/reorder { maps, baseHash } -> { hash } (maps must be the same levels, reordered)
 *   DELETE <root>/dev/levels/<campaign>/<level> { confirm: "<campaign>/<level>" } -> { removed } (refused with 409 while campaign.json lists it)
 *
 * They exist only while `devToolsEnabled()` (WST_DEV_TOOLS=1 and not NODE_ENV=production), checked on every request;
 * otherwise `handleDevLevels` returns false and the server answers 404 like for any unknown path. A removed level is only renamed to `<level>.json.removed` (never read again, still on disk).
 */

/** A 192 x 192 level with hundreds of objects is well under 1 MB of JSON; the body is `{ text, baseHash }` with the file as an escaped string, so allow some headroom. */
export const MAX_LEVEL_BODY = 1024 * 1024;
/** A new campaign is three short fields. */
export const MAX_CAMPAIGN_BODY = 4096;
/** campaign.json for editing: a title, a summary, a few story paragraphs and the level list. */
export const MAX_CAMPAIGN_JSON_BODY = 32 * 1024;
const MAX_CAMPAIGN_LEVELS = 100;
const MAX_STORY_LINES = 20;
const MAX_STORY_LINE = 2000;
/** Writes per client address: a burst that refills steadily. Listing and reading are not limited (they are cheap, dev only). */
const WRITE_BURST = 20;
const WRITES_PER_SECOND = 2;
const MAX_TRACKED = 200;
/** Per campaign: files looked at when listing. */
const MAX_LEVEL_FILES = 500;

const DEV_PREFIX = '/dev/';
const LEVELS = '/dev/levels';
const CAMPAIGNS = '/dev/campaigns';

export const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex');

type Json = Record<string, unknown>;
const record = (v: unknown): Json | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined);

function reply(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Json = {},
  ) {
    super(message);
  }
}

/** Runs writes one at a time, so a hash check and the write that follows it cannot interleave with another request. */
let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const run = chain.then(job, job);
  chain = run.catch(() => undefined);
  return run;
}

const buckets = new Map<string, { level: number; last: number }>();
function writeAllowed(address: string): boolean {
  const now = Date.now();
  let b = buckets.get(address);
  if (!b) {
    if (buckets.size >= MAX_TRACKED) buckets.clear();
    buckets.set(address, (b = { level: WRITE_BURST, last: now }));
  }
  b.level = Math.min(WRITE_BURST, b.level + ((now - b.last) * WRITES_PER_SECOND) / 1000);
  b.last = now;
  if (b.level < 1) return false;
  b.level -= 1;
  return true;
}

/** Reads a capped JSON object body; rejects with a Refusal. */
function readBody(req: IncomingMessage, cap: number): Promise<Json> {
  return new Promise((resolveBody, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return reject(new Refusal(415, 'Send JSON'));
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > cap) return reject(new Refusal(413, 'Request too large'));
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    req.on('data', (chunk: Buffer) => {
      if (failed) return;
      size += chunk.length;
      if (size > cap) {
        failed = true;
        chunks.length = 0;
        reject(new Refusal(413, 'Request too large'));
      } else chunks.push(chunk);
    });
    req.on('error', () => reject(new Refusal(400, 'Request failed')));
    req.on('end', () => {
      if (failed) return;
      try {
        const body = record(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        if (body) resolveBody(body);
        else reject(new Refusal(400, 'Expected an object'));
      } catch {
        reject(new Refusal(400, 'Not JSON'));
      }
    });
  });
}

const isId = (v: unknown): v is string => typeof v === 'string' && CAMPAIGN_ID.test(v);
const inside = (root: string, path: string): boolean => path === root || path.startsWith(root + sep);

/** The real campaigns folder; every path used is checked to stay inside it once symlinks are resolved. */
async function rootOf(dir: string): Promise<string> {
  try {
    return await realpath(dir);
  } catch {
    throw new Refusal(404, 'No campaigns folder');
  }
}

/** A campaign's real folder, which must exist, be a plain folder (not a link out of the tree) and hold a campaign.json. */
async function campaignFolder(dir: string, id: string): Promise<{ root: string; folder: string }> {
  const root = await rootOf(dir);
  const folder = resolve(root, id);
  if (!inside(root, folder) || folder === root) throw new Refusal(400, 'Bad campaign id');
  try {
    const info = await lstat(folder);
    if (!info.isDirectory()) throw new Error('not a plain folder');
    await stat(join(folder, 'campaign.json'));
  } catch {
    throw new Refusal(404, 'No such campaign');
  }
  return { root, folder };
}

/** Writes a file by writing a temporary sibling and renaming it over the target, so a crash leaves the old file or the new one. */
async function writeAtomic(path: string, text: string): Promise<void> {
  const temp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(temp, text, { encoding: 'utf8', flag: 'wx' });
    await rename(temp, path);
  } catch (err) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw err;
  }
}

async function readIfThere(path: string): Promise<string | undefined> {
  try {
    const info = await lstat(path);
    if (info.isSymbolicLink() || !info.isFile()) throw new Refusal(400, 'Not a plain file');
    return await readFile(path, 'utf8');
  } catch (err) {
    if (err instanceof Refusal) throw err;
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
}

async function listCampaigns(dir: string): Promise<unknown[]> {
  let root: string;
  try {
    root = await realpath(dir);
  } catch {
    return [];
  }
  const found: unknown[] = [];
  const folders = (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory() && CAMPAIGN_ID.test(e.name)).map((e) => e.name).sort();
  for (const id of folders) {
    const raw = await readIfThere(join(root, id, 'campaign.json')).catch(() => undefined);
    if (raw === undefined) continue;
    let json: Json = {};
    try {
      json = record(JSON.parse(raw)) ?? {};
    } catch {
      // A campaign.json that is not JSON is still listed (with no fields) so the editor can say so.
    }
    const listed = Array.isArray(json.maps) ? json.maps.filter(isId) : [];
    let files: string[] = [];
    try {
      files = (await readdir(join(root, id, 'maps'))).filter((f) => f.endsWith('.json') && CAMPAIGN_ID.test(f.slice(0, -5))).map((f) => f.slice(0, -5)).sort().slice(0, MAX_LEVEL_FILES);
    } catch {
      // No maps folder yet.
    }
    const ids = [...listed, ...files.filter((f) => !listed.includes(f))];
    const levels: unknown[] = [];
    for (const levelId of ids) {
      let name: string | null = null;
      const text = await readIfThere(join(root, id, 'maps', `${levelId}.json`)).catch(() => undefined);
      if (text !== undefined) {
        try {
          const meta = record(record(JSON.parse(text))?.meta);
          name = typeof meta?.name === 'string' ? meta.name : null;
        } catch {
          // Listed, but unreadable: name stays null.
        }
      }
      levels.push({ id: levelId, name, listed: listed.includes(levelId), exists: text !== undefined });
    }
    found.push({
      id,
      name: typeof json.name === 'string' ? json.name : id,
      summary: typeof json.summary === 'string' ? json.summary : '',
      order: typeof json.order === 'number' && Number.isFinite(json.order) ? json.order : null,
      levels,
    });
  }
  return found;
}

async function readLevelFile(dir: string, campaign: string, level: string): Promise<{ text: string; hash: string }> {
  const { folder } = await campaignFolder(dir, campaign);
  const text = await readIfThere(join(folder, 'maps', `${level}.json`));
  if (text === undefined) throw new Refusal(404, 'No such level');
  return { text, hash: hashOf(text) };
}

async function writeLevelFile(dir: string, campaign: string, level: string, body: Json): Promise<{ hash: string; warnings: string[] }> {
  if (typeof body.text !== 'string') throw new Refusal(400, 'text must be a string');
  if (body.baseHash !== undefined && (typeof body.baseHash !== 'string' || body.baseHash.length > 128)) throw new Refusal(400, 'baseHash must be a string');
  let json: unknown;
  try {
    json = JSON.parse(body.text);
  } catch {
    throw new Refusal(400, 'The level text is not JSON');
  }
  const parsed = parseLevel(json);
  if (!parsed.doc) throw new Refusal(422, 'The level does not pass the parser', { errors: parsed.errors, warnings: parsed.warnings });
  const canonical = serialiseLevel(parsed.doc);
  return exclusive(async () => {
    const { root, folder } = await campaignFolder(dir, campaign);
    const mapsDir = join(folder, 'maps');
    await mkdir(mapsDir, { recursive: true });
    if (!inside(root, await realpath(mapsDir))) throw new Refusal(400, 'Bad maps folder');
    const file = join(mapsDir, `${level}.json`);
    const current = await readIfThere(file);
    if (current === undefined && body.baseHash !== undefined) throw new Refusal(409, 'The level no longer exists', { currentHash: null });
    if (current !== undefined) {
      const now = hashOf(current);
      if (body.baseHash === undefined) throw new Refusal(409, 'A level with that id already exists', { currentHash: now });
      if (body.baseHash !== now) throw new Refusal(409, 'The file changed since it was opened', { currentHash: now });
    }
    await writeAtomic(file, canonical);
    await addToCampaign(folder, level);
    return { hash: hashOf(canonical), warnings: parsed.warnings };
  });
}

/** Appends a level id to campaign.json's `maps` when it is not there; every other field and the file's line endings are kept. */
async function addToCampaign(folder: string, level: string): Promise<void> {
  const path = join(folder, 'campaign.json');
  const raw = await readIfThere(path);
  let json: Json | undefined;
  try {
    json = raw === undefined ? undefined : record(JSON.parse(raw));
  } catch {
    json = undefined;
  }
  if (!json) throw new Refusal(409, 'campaign.json is not a JSON object, so the level was written but not listed');
  const maps = Array.isArray(json.maps) ? (json.maps as unknown[]) : [];
  if (maps.includes(level)) return;
  const text = `${JSON.stringify({ ...json, maps: [...maps, level] }, null, 2)}\n`;
  await writeAtomic(path, raw?.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text);
}

async function createCampaign(dir: string, body: Json): Promise<{ id: string }> {
  const id = body.id;
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
  const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 200) : '';
  if (!isId(id)) throw new Refusal(400, 'Campaign ids use letters, digits, - and _ (up to 40)');
  if (!name) throw new Refusal(400, 'A campaign needs a name');
  return exclusive(async () => {
    let root: string;
    try {
      root = await realpath(dir);
    } catch {
      await mkdir(dir, { recursive: true });
      root = await realpath(dir);
    }
    const folder = resolve(root, id);
    if (!inside(root, folder) || folder === root) throw new Refusal(400, 'Bad campaign id');
    try {
      await lstat(folder);
      throw new Refusal(409, 'A campaign with that id already exists');
    } catch (err) {
      if (err instanceof Refusal) throw err;
    }
    await mkdir(join(folder, 'maps'), { recursive: true });
    await writeAtomic(join(folder, 'campaign.json'), `${JSON.stringify({ name, order: 100, summary, story: [], maps: [] }, null, 2)}\n`);
    return { id };
  });
}

/** Checks campaign.json text for editing and returns the object to store (unknown fields kept); throws a 422 Refusal naming every problem. */
export function validateCampaignJson(text: unknown, existing: readonly string[]): Json {
  if (typeof text !== 'string') throw new Refusal(400, 'text must be a string');
  let json: Json | undefined;
  try {
    json = record(JSON.parse(text));
  } catch {
    throw new Refusal(400, 'The campaign text is not JSON');
  }
  if (!json) throw new Refusal(400, 'campaign.json must be an object');
  const errors: string[] = [];
  if (typeof json.name !== 'string' || !json.name.trim() || json.name.length > 60) errors.push('name must be 1 to 60 characters');
  if (json.summary !== undefined && (typeof json.summary !== 'string' || json.summary.length > 200)) errors.push('summary must be text of at most 200 characters');
  if (json.order !== undefined && (typeof json.order !== 'number' || !Number.isFinite(json.order) || Math.abs(json.order) > 1e6)) errors.push('order must be a number');
  if (json.story !== undefined) {
    if (!Array.isArray(json.story) || json.story.length > MAX_STORY_LINES || json.story.some((l) => typeof l !== 'string' || l.length > MAX_STORY_LINE)) errors.push(`story must be at most ${MAX_STORY_LINES} paragraphs of at most ${MAX_STORY_LINE} characters`);
  }
  errors.push(...mediaProblems(json));
  const maps: unknown = json.maps;
  if (!Array.isArray(maps) || maps.length > MAX_CAMPAIGN_LEVELS || !maps.every(isId)) errors.push('maps must be a list of level ids');
  else {
    if (new Set(maps).size !== maps.length) errors.push('maps lists a level twice');
    for (const m of maps as string[]) if (!existing.includes(m)) errors.push(`maps lists "${m}", which has no file`);
  }
  if (errors.length) throw new Refusal(422, 'campaign.json is not valid', { errors });
  return json;
}

const levelFiles = async (folder: string): Promise<string[]> =>
  (await readdir(join(folder, 'maps')).catch(() => [] as string[])).filter((f) => f.endsWith('.json') && CAMPAIGN_ID.test(f.slice(0, -5))).map((f) => f.slice(0, -5)).slice(0, MAX_LEVEL_FILES);

const storedCampaignText = (json: Json, crlf: boolean): string => {
  const text = `${JSON.stringify(json, null, 2)}\n`;
  return crlf ? text.replace(/\n/g, '\r\n') : text;
};

async function readCampaignFile(dir: string, campaign: string): Promise<{ text: string; hash: string }> {
  const { folder } = await campaignFolder(dir, campaign);
  const text = await readIfThere(join(folder, 'campaign.json'));
  if (text === undefined) throw new Refusal(404, 'No such campaign');
  return { text, hash: hashOf(text) };
}

/** Writes campaign.json after a hash check. `change` gets the stored object and returns the one to write (and may refuse). */
async function writeCampaignFile(dir: string, campaign: string, baseHash: unknown, change: (stored: Json, existing: string[]) => Json): Promise<{ hash: string }> {
  if (typeof baseHash !== 'string' || baseHash.length > 128) throw new Refusal(400, 'baseHash must be a string');
  return exclusive(async () => {
    const { folder } = await campaignFolder(dir, campaign);
    const path = join(folder, 'campaign.json');
    const current = await readIfThere(path);
    if (current === undefined) throw new Refusal(404, 'No such campaign');
    const now = hashOf(current);
    if (baseHash !== now) throw new Refusal(409, 'campaign.json changed since it was opened', { currentHash: now });
    let stored: Json = {};
    try {
      stored = record(JSON.parse(current)) ?? {};
    } catch {
      // An unreadable file is replaced by what the editor sends.
    }
    const next = change(stored, await levelFiles(folder));
    const text = storedCampaignText(next, current.includes('\r\n'));
    await writeAtomic(path, text);
    return { hash: hashOf(text) };
  });
}

const putCampaign = (dir: string, campaign: string, body: Json) =>
  writeCampaignFile(dir, campaign, body.baseHash, (_stored, existing) => validateCampaignJson(body.text, existing));

const reorderCampaign = (dir: string, campaign: string, body: Json) =>
  writeCampaignFile(dir, campaign, body.baseHash, (stored) => {
    const was = Array.isArray(stored.maps) ? (stored.maps as unknown[]) : [];
    const maps = body.maps;
    if (!Array.isArray(maps) || !maps.every(isId) || maps.length !== was.length || new Set(maps).size !== maps.length || !maps.every((m) => was.includes(m))) {
      throw new Refusal(422, 'The new order must list exactly the levels the campaign has now');
    }
    return { ...stored, maps };
  });

/** Removes a level file (renamed to `.json.removed`) once campaign.json no longer lists it and the caller repeated its id. */
async function removeLevel(dir: string, campaign: string, level: string, body: Json): Promise<{ removed: string }> {
  if (body.confirm !== `${campaign}/${level}`) throw new Refusal(400, `Send confirm: "${campaign}/${level}" to remove this level`);
  return exclusive(async () => {
    const { folder } = await campaignFolder(dir, campaign);
    const raw = await readIfThere(join(folder, 'campaign.json'));
    let listed: unknown[] = [];
    try {
      const maps = raw === undefined ? undefined : record(JSON.parse(raw))?.maps;
      listed = Array.isArray(maps) ? maps : [];
    } catch {
      throw new Refusal(409, 'campaign.json is not readable, so references cannot be checked');
    }
    if (listed.includes(level)) throw new Refusal(409, `The campaign still lists "${level}"; take it out of the level order first`, { referencedBy: [`${campaign}/campaign.json`] });
    const file = join(folder, 'maps', `${level}.json`);
    if ((await readIfThere(file)) === undefined) throw new Refusal(404, 'No such level');
    await rename(file, `${file}.removed`);
    return { removed: `${campaign}/${level}` };
  });
}

/**
 * Answers a request for one of the dev endpoints and returns true, or returns false (having touched nothing) when dev tools
 * are off or the path is not one of theirs, so the caller falls through to its own 404.
 * `apiRoot` is the API prefix ('/api/v1'); `path` is the request's pathname.
 */
export function handleDevLevels(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  apiRoot: string,
  address: string,
  options: { dir?: string; enabled?: () => boolean } = {},
): boolean {
  const rel = path.startsWith(`${apiRoot}/`) ? path.slice(apiRoot.length) : '';
  if (!rel.startsWith(DEV_PREFIX) || !(options.enabled ?? devToolsEnabled)()) return false;
  const dir = options.dir ?? CAMPAIGNS_DIR;
  const parts = rel.split('/');
  const method = req.method ?? '';
  let job: (() => Promise<void>) | undefined;
  let write = false;
  if (rel === LEVELS && method === 'GET') {
    job = async () => reply(res, 200, await listCampaigns(dir));
  } else if (rel.startsWith(`${LEVELS}/`) && parts.length === 5 && (method === 'GET' || method === 'PUT')) {
    const [, , , campaign, level] = parts;
    if (!isId(campaign) || !isId(level)) {
      reply(res, 400, { error: 'Bad campaign or level id' });
      return true;
    }
    if (method === 'GET') job = async () => reply(res, 200, await readLevelFile(dir, campaign, level));
    else {
      write = true;
      job = async () => reply(res, 200, await writeLevelFile(dir, campaign, level, await readBody(req, MAX_LEVEL_BODY)));
    }
  } else if (rel.startsWith(`${LEVELS}/`) && parts.length === 5 && method === 'DELETE') {
    const [, , , campaign, level] = parts;
    if (!isId(campaign) || !isId(level)) {
      reply(res, 400, { error: 'Bad campaign or level id' });
      return true;
    }
    write = true;
    job = async () => reply(res, 200, await removeLevel(dir, campaign, level, await readBody(req, MAX_CAMPAIGN_BODY)));
  } else if (rel.startsWith(`${CAMPAIGNS}/`) && (parts.length === 4 || (parts.length === 5 && parts[4] === 'reorder')) && (method === 'GET' || method === 'PUT' || method === 'POST')) {
    const campaign = parts[3];
    const reorder = parts.length === 5;
    if (!isId(campaign) || (reorder ? method !== 'POST' : method === 'POST')) {
      reply(res, isId(campaign) ? 405 : 400, { error: isId(campaign) ? 'Method not allowed' : 'Bad campaign id' });
      return true;
    }
    if (method === 'GET') job = async () => reply(res, 200, await readCampaignFile(dir, campaign));
    else {
      write = true;
      job = async () => reply(res, 200, await (reorder ? reorderCampaign : putCampaign)(dir, campaign, await readBody(req, MAX_CAMPAIGN_JSON_BODY)));
    }
  } else if (rel === CAMPAIGNS && method === 'POST') {
    write = true;
    job = async () => reply(res, 201, await createCampaign(dir, await readBody(req, MAX_CAMPAIGN_BODY)));
  } else {
    const known = rel === LEVELS || rel === CAMPAIGNS || (rel.startsWith(`${LEVELS}/`) && parts.length === 5) || (rel.startsWith(`${CAMPAIGNS}/`) && (parts.length === 4 || parts.length === 5));
    reply(res, known ? 405 : 404, { error: known ? 'Method not allowed' : 'Not found' });
    return true;
  }
  if (write && !writeAllowed(address)) {
    reply(res, 429, { error: 'Too many writes' });
    req.resume();
    return true;
  }
  job().catch((err: unknown) => {
    if (err instanceof Refusal) {
      // A too-large body is answered and the rest of it discarded (dev only), so the client sees the 413 rather than a reset.
      if (err.status === 413) res.setHeader('connection', 'close');
      reply(res, err.status, { error: err.message, ...err.extra });
      if (err.status === 413) req.resume();
    } else {
      console.error('[dev levels]', err);
      reply(res, 500, { error: 'Failed' });
    }
  });
  return true;
}
