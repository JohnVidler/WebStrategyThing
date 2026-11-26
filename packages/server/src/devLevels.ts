import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { CAMPAIGN_ID, ENDING_CAPS, isImageName, isMusicId, parseLevel, serialiseLevel } from '@wst/engine';
import { CAMPAIGNS_DIR, normaliseCampaignJson } from './campaign';
import { devToolsEnabled } from './devTools';

/**
 * Dev-only endpoints that let the level editor read and write the repo's `campaigns/` folder:
 *
 *   GET  <root>/dev/levels                      every campaign (its campaign.json fields) with its level ids and names
 *   GET  <root>/dev/levels/<campaign>/<level>   { text, hash }
 *   PUT  <root>/dev/levels/<campaign>/<level>   { text, baseHash? } -> { hash, warnings }   (409 + current hash when stale)
 *   POST <root>/dev/campaigns                   { id, name, summary? } -> the new campaign folder
 *   GET  <root>/dev/campaigns                   as /dev/levels, each campaign also with `fields` (its whole campaign.json) and `hash`
 *   PUT  <root>/dev/campaigns/<campaign>        { fields, baseHash } -> { hash, fields, warnings }   (validated; 409 when stale; 422 + errors)
 *
 * They exist only while `devToolsEnabled()` (WST_DEV_TOOLS=1 and not NODE_ENV=production), checked on every request;
 * otherwise `handleDevLevels` returns false and the server answers 404 like for any unknown path. Nothing is ever deleted.
 */

/** A 192 x 192 level with hundreds of objects is well under 1 MB of JSON; the body is `{ text, baseHash }` with the file as an escaped string, so allow some headroom. */
export const MAX_LEVEL_BODY = 1024 * 1024;
/** A new campaign is three short fields. */
export const MAX_CAMPAIGN_BODY = 4096;
/** Saving campaign.json: up to 40 story paragraphs of 2000 characters, 100 level ids and a few more fields. */
export const MAX_CAMPAIGN_WRITE_BODY = 160 * 1024;
const MAX_NAME = 60;
const MAX_SUMMARY = 200;
const MAX_STORY_LINES = 40;
const MAX_STORY_LINE = 2000;
const MAX_CAMPAIGN_MAPS = 100;
const MAX_CAMPAIGN_KEYS = 40;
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

export function reply(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

export class Refusal extends Error {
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
export function readBody(req: IncomingMessage, cap: number): Promise<Json> {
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
      fields: json,
      hash: hashOf(raw),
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

/** What is wrong with a campaign.json the editor wants to write (empty when it is fine). Unknown fields are allowed and kept. */
function campaignErrors(fields: Json, hasLevel: (id: string) => boolean): string[] {
  const errors: string[] = [];
  const keys = Object.keys(fields);
  if (keys.length > MAX_CAMPAIGN_KEYS || keys.some((k) => k.length > 64)) errors.push(`Use at most ${MAX_CAMPAIGN_KEYS} fields with short names.`);
  const name = typeof fields.name === 'string' ? fields.name.trim() : '';
  if (typeof fields.name !== 'string' || !name) errors.push('A campaign needs a name.');
  else if (name.length > MAX_NAME) errors.push(`The name is at most ${MAX_NAME} characters.`);
  if (fields.order !== undefined && (typeof fields.order !== 'number' || !Number.isFinite(fields.order) || Math.abs(fields.order) > 1e6)) errors.push('The order is a number (up to a million either way).');
  if (fields.summary !== undefined && typeof fields.summary !== 'string') errors.push('The summary is text.');
  else if (typeof fields.summary === 'string' && fields.summary.trim().length > MAX_SUMMARY) errors.push(`The summary is at most ${MAX_SUMMARY} characters.`);
  if (fields.story !== undefined && (!Array.isArray(fields.story) || fields.story.some((s) => typeof s !== 'string'))) errors.push('The story is a list of paragraphs.');
  else if (Array.isArray(fields.story) && fields.story.length > MAX_STORY_LINES) errors.push(`The story has at most ${MAX_STORY_LINES} paragraphs.`);
  else if (Array.isArray(fields.story) && fields.story.some((s) => (s as string).length > MAX_STORY_LINE)) errors.push(`A story paragraph is at most ${MAX_STORY_LINE} characters.`);
  if (fields.music !== undefined && (typeof fields.music !== 'string' || (fields.music.trim() !== '' && !isMusicId(fields.music.trim())))) errors.push('The music is a track file name (up to 80 characters, no folders).');
  if (fields.image !== undefined && (typeof fields.image !== 'string' || (fields.image.trim() !== '' && !isImageName(fields.image.trim())))) errors.push('The image is a file name ending in .png, .jpg or .webp (no folders).');
  if (fields.ending !== undefined) {
    const e = record(fields.ending);
    if (!e) errors.push('The ending is an object with a title, a story and an optional image.');
    else {
      if (e.title !== undefined && (typeof e.title !== 'string' || e.title.trim().length > ENDING_CAPS.title)) errors.push(`The ending title is text of at most ${ENDING_CAPS.title} characters.`);
      if (e.story !== undefined && (!Array.isArray(e.story) || e.story.some((s) => typeof s !== 'string'))) errors.push('The ending story is a list of paragraphs.');
      else if (Array.isArray(e.story) && e.story.length > ENDING_CAPS.paragraphs) errors.push(`The ending has at most ${ENDING_CAPS.paragraphs} paragraphs.`);
      else if (Array.isArray(e.story) && e.story.some((s) => (s as string).length > ENDING_CAPS.paragraph)) errors.push(`An ending paragraph is at most ${ENDING_CAPS.paragraph} characters.`);
      if (e.image !== undefined && (typeof e.image !== 'string' || (e.image.trim() !== '' && !isImageName(e.image.trim())))) errors.push('The ending image is a file name ending in .png, .jpg or .webp (no folders).');
    }
  }
  if (fields.maps !== undefined && (!Array.isArray(fields.maps) || fields.maps.some((m) => !isId(m)))) errors.push('The levels are a list of level ids (letters, digits, - and _).');
  else if (Array.isArray(fields.maps) && fields.maps.length > MAX_CAMPAIGN_MAPS) errors.push(`A campaign lists at most ${MAX_CAMPAIGN_MAPS} levels.`);
  else if (Array.isArray(fields.maps)) {
    const maps = fields.maps as string[];
    const dup = maps.find((m, i) => maps.indexOf(m) !== i);
    if (dup) errors.push(`The level "${dup}" is listed twice.`);
    for (const m of maps) if (!hasLevel(m)) errors.push(`The level "${m}" has no file in this campaign's maps folder.`);
  }
  return errors;
}

/** Writes campaign.json: the known fields as the loader reads them, every other field as it was sent. */
async function writeCampaignFile(dir: string, campaign: string, body: Json): Promise<{ hash: string; fields: Json; warnings: string[] }> {
  const fields = record(body.fields);
  if (!fields) throw new Refusal(400, 'fields must be an object');
  if (typeof body.baseHash !== 'string' || body.baseHash.length > 128) throw new Refusal(400, 'baseHash must be a string');
  const baseHash = body.baseHash;
  return exclusive(async () => {
    const { root, folder } = await campaignFolder(dir, campaign);
    const mapsDir = join(folder, 'maps');
    let mapsOk = false;
    try {
      mapsOk = inside(root, await realpath(mapsDir));
    } catch {
      // No maps folder: no level can be listed.
    }
    const present = new Set<string>();
    if (mapsOk && Array.isArray(fields.maps)) {
      for (const m of fields.maps.slice(0, MAX_CAMPAIGN_MAPS + 1)) if (isId(m) && (await readIfThere(join(mapsDir, `${m}.json`)).catch(() => undefined)) !== undefined) present.add(m);
    }
    const errors = campaignErrors(fields, (id) => present.has(id));
    if (errors.length) throw new Refusal(422, 'campaign.json was not saved', { errors });
    const path = join(folder, 'campaign.json');
    const current = await readIfThere(path);
    if (current === undefined) throw new Refusal(409, 'campaign.json no longer exists', { currentHash: null });
    const now = hashOf(current);
    if (baseHash !== now) throw new Refusal(409, 'campaign.json changed since it was opened', { currentHash: now });
    const normal = normaliseCampaignJson(fields, campaign);
    const merged: Json = { ...fields, ...normal };
    // An emptied optional field is dropped from the file rather than kept as "".
    for (const k of ['music', 'image', 'ending'] as const) if (!(k in normal)) delete merged[k];
    const text = `${JSON.stringify(merged, null, 2)}\n`;
    const out = current.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;
    await writeAtomic(path, out);
    return { hash: hashOf(out), fields: merged, warnings: [] };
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
  } else if (rel === CAMPAIGNS && method === 'POST') {
    write = true;
    job = async () => reply(res, 201, await createCampaign(dir, await readBody(req, MAX_CAMPAIGN_BODY)));
  } else if (rel === CAMPAIGNS && method === 'GET') {
    job = async () => reply(res, 200, await listCampaigns(dir));
  } else if (rel.startsWith(`${CAMPAIGNS}/`) && parts.length === 4 && method === 'PUT') {
    const campaign = parts[3];
    if (!isId(campaign)) {
      reply(res, 400, { error: 'Bad campaign id' });
      return true;
    }
    write = true;
    job = async () => reply(res, 200, await writeCampaignFile(dir, campaign, await readBody(req, MAX_CAMPAIGN_WRITE_BODY)));
  } else {
    const known = rel === LEVELS || rel === CAMPAIGNS || (rel.startsWith(`${LEVELS}/`) && parts.length === 5) || (rel.startsWith(`${CAMPAIGNS}/`) && parts.length === 4);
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
