import type { IncomingMessage, ServerResponse } from 'node:http';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { CAMPAIGN_ID, cleanImageName, climateOf, mergeLimits, parseCampaignMedia, parseLevel, readLimits, type Briefing, type CampaignInfo, type CampaignLevelInfo, type LevelDoc, type LevelLimits, type MapDefinition } from '@wst/engine';

/** Where the campaign folders live (see campaigns/README.md for the file formats). */
export const CAMPAIGNS_DIR = resolve(process.env.CAMPAIGNS_DIR ?? resolve(import.meta.dirname, '../../../campaigns'));

/** What the server needs to start a level; the client only ever sees the CampaignLevelInfo part. */
export interface CampaignLevel {
  /** The level document (see design-docs/level-editor/level-format.md): a campaign room builds its world from it. */
  readonly doc: LevelDoc;
  /** The level as a map definition, for the room list and for playing it as an ordinary multiplayer map (its terrain and weather only). */
  readonly map: MapDefinition;
  readonly seed: number;
  /** Only 'eliminate' exists so far: destroy every enemy. */
  readonly victory: 'eliminate';
  /** Reserved for the mission runtime (not run yet, never sent to clients). */
  readonly triggers: unknown;
  /**
   * The campaign this level is played in, for the mission's `next(...)` call and the successor the server reports on a win:
   * the usable levels' ids in order, and this level's own id. Absent for a level read on its own.
   */
  campaign?: { readonly level: string; readonly levels: readonly string[] };
}

export interface LoadedCampaigns {
  /** What players are offered, in order. */
  readonly info: CampaignInfo[];
  /** Campaigns with `"archived": true`: their levels load (for tests and the level editor) but no list shows them. */
  readonly archived: CampaignInfo[];
  /** Keyed `campaignId/levelId`. */
  readonly levels: ReadonlyMap<string, CampaignLevel>;
}

const warned = new Set<string>();
function warn(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(`[campaign] ${message}`);
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const lines = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);
const record = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const clamp = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

async function readJson(path: string): Promise<Record<string, unknown> | undefined> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch {
    warn(`${path} is missing`);
    return undefined;
  }
  try {
    const json = record(JSON.parse(raw));
    if (!json) warn(`${path} must be a JSON object; skipping it.`);
    return json;
  } catch (err) {
    warn(`${path} is not valid JSON, so it is skipped: ${(err as Error).message}`);
    return undefined;
  }
}

/** The level as a map definition: its drawn terrain and its weather (a v2 level has no generator settings; `layout` is only a label here). */
function mapOf(campaign: string, id: string, doc: LevelDoc): MapDefinition {
  const { width, height, rows } = doc.terrain;
  return {
    id: `${campaign}/${id}`,
    name: doc.meta.name,
    width,
    height,
    layout: 'open',
    description: doc.meta.briefing.title,
    terrain: rows.join(''),
    ...(doc.climate && { climate: climateOf(doc.climate) }),
  };
}

/** One level file (the parsed JSON of a `wst-level` document), or undefined (with a warning) when it cannot be used. */
export function readLevel(campaign: string, id: string, json: Record<string, unknown>, defaults?: LevelLimits): { info: CampaignLevelInfo; level: CampaignLevel } | undefined {
  const where = `${campaign}/maps/${id}.json`;
  const parsed = parseLevel(json);
  for (const w of parsed.warnings) warn(`${where}: ${w}`);
  if (!parsed.doc) {
    for (const e of parsed.errors) warn(`${where}: ${e} Skipping the level.`);
    return undefined;
  }
  const doc = parsed.doc;
  const limits = mergeLimits(defaults, doc.limits);
  if (limits) doc.limits = limits;
  if (!doc.meta.briefing.story.length) warn(`${where}: briefing.story is empty.`);
  const { title, story, objectives, tips } = doc.meta.briefing;
  const briefing: Briefing = { title, story, objectives, tips };
  const map = mapOf(campaign, id, doc);
  return {
    info: { id, name: doc.meta.name, description: doc.meta.description ?? '', briefing, width: map.width, height: map.height, layout: map.layout, ...(doc.limits && { limits: doc.limits }), ...(doc.speakers && { speakers: doc.speakers }) },
    level: { doc, map, seed: doc.seed, victory: 'eliminate', triggers: doc.triggers },
  };
}

/** Every usable campaign, ordered. A missing folder just means no campaigns. */
export async function loadCampaigns(dir = CAMPAIGNS_DIR): Promise<LoadedCampaigns> {
  const levels = new Map<string, CampaignLevel>();
  const found: { order: number; archived: boolean; info: CampaignInfo }[] = [];
  let folders: string[] = [];
  try {
    folders = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return { info: [], archived: [], levels };
  }
  for (const id of folders.sort()) {
    if (!CAMPAIGN_ID.test(id)) {
      warn(`folder "${id}" is skipped: campaign ids use letters, digits, - and _.`);
      continue;
    }
    const json = await readJson(resolve(dir, id, 'campaign.json'));
    if (!json) continue;
    const list: CampaignLevelInfo[] = [];
    const limitWarnings: string[] = [];
    const defaults = readLimits(json.limits, limitWarnings);
    for (const w of limitWarnings) warn(`${id}/campaign.json: ${w}`);
    const media = parseCampaignMedia(json);
    const ids: string[] = [];
    for (const levelId of Array.isArray(json.maps) ? json.maps.map(text) : []) {
      if (!CAMPAIGN_ID.test(levelId) || levels.has(`${id}/${levelId}`)) {
        warn(`${id}: map "${levelId}" is skipped (bad or repeated id).`);
        continue;
      }
      const file = await readJson(resolve(dir, id, 'maps', `${levelId}.json`));
      const parsed = file && readLevel(id, levelId, file, defaults);
      if (!parsed) continue;
      parsed.level.campaign = { level: levelId, levels: ids };
      ids.push(levelId);
      levels.set(`${id}/${levelId}`, parsed.level);
      list.push({ ...parsed.info, ...media.levels[levelId] });
    }
    if (!list.length) {
      warn(`${id}: no usable maps, so the campaign is skipped.`);
      continue;
    }
    found.push({
      order: clamp(json.order, -1e6, 1e6, 100),
      archived: json.archived === true,
      info: { id, name: text(json.name) || id, summary: text(json.summary), story: lines(json.story), ...(defaults && { limits: defaults }), ...(media.epilogue.length && { epilogue: media.epilogue }), ...(json.skippable === true && { skippable: true }), ...(media.music && { music: media.music }), levels: list },
    });
  }
  found.sort((a, b) => a.order - b.order || a.info.name.localeCompare(b.info.name));
  const pick = (archived: boolean) => found.filter((f) => f.archived === archived).map((f) => f.info);
  return { info: pick(false), archived: pick(true), levels };
}

let cache: LoadedCampaigns = { info: [], archived: [], levels: new Map() };

const cachedInfo = (campaign: string): CampaignInfo | undefined => [...cache.info, ...cache.archived].find((c) => c.id === campaign);

/** Re-reads the folder (so edits show without a restart) and remembers the result for starting levels. */
export async function refreshCampaigns(dir = CAMPAIGNS_DIR): Promise<LoadedCampaigns> {
  return (cache = await loadCampaigns(dir));
}

/** The usable levels' ids of a loaded campaign, in play order (a copy), or undefined for an unknown campaign. */
export const campaignLevelIds = (campaign: string): string[] | undefined => {
  const first = cache.levels.get(`${campaign}/${cachedInfo(campaign)?.levels[0]?.id}`);
  return first?.campaign ? [...first.campaign.levels] : undefined;
};

export const campaignLevel = (campaign: string, level: string): CampaignLevel | undefined => cache.levels.get(`${campaign}/${level}`);

/**
 * A campaign level used as an ordinary multiplayer map: id `campaign/level`, shown as `Campaign name/Map name`.
 * Only the level's terrain and weather are used: the room places its own bases, fields and scenery in the usual way
 * (the level's placed objects and factions belong to the campaign room alone), and the four start corners are forced open.
 */
export function campaignMap(mapId: string): { map: MapDefinition; seed: number } | undefined {
  const [campaign, id, ...rest] = mapId.split('/');
  const found = rest.length === 0 && id !== undefined ? campaignLevel(campaign, id) : undefined;
  if (!found) return undefined;
  const name = cachedInfo(campaign)?.name ?? campaign;
  return { map: { ...found.map, name: `${name}/${found.map.name}` }, seed: found.seed };
}

const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
/** Largest briefing image served. */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

/** Serves `<campaign>/images/<name>` (a briefing picture). Names are checked against the image pattern and the real path must stay inside the images folder. */
export async function sendCampaignImage(req: IncomingMessage, res: ServerResponse, campaign: string, name: string, dir = CAMPAIGNS_DIR): Promise<void> {
  const clean = cleanImageName(name);
  if (!clean || !CAMPAIGN_ID.test(campaign)) return void res.writeHead(404).end();
  try {
    const folder = await realpath(resolve(dir, campaign, 'images'));
    const path = await realpath(resolve(folder, clean));
    const size = (await stat(path)).size;
    if (!path.startsWith(folder + sep) || size > MAX_IMAGE_BYTES) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': IMAGE_TYPES[clean.slice(clean.lastIndexOf('.') + 1).toLowerCase()], 'content-length': size, 'cache-control': 'no-cache' });
    if (req.method === 'HEAD') return void res.end();
    res.end(await readFile(path));
  } catch {
    res.writeHead(404).end();
  }
}
