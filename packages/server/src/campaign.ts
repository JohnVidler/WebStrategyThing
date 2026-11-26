import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CAMPAIGN_ID, ENDING_CAPS, climateOf, isImageName, isMusicId, parseLevel, type Briefing, type CampaignEnding, type CampaignInfo, type CampaignLevelInfo, type LevelDoc, type MapDefinition } from '@wst/engine';

/** Where the campaign folders live (see campaigns/README.md for the file formats). */
export const CAMPAIGNS_DIR = resolve(process.env.CAMPAIGNS_DIR ?? resolve(import.meta.dirname, '../../../campaigns'));

/** What the server needs to start a level; the client only ever sees the CampaignLevelInfo part. */
export interface CampaignLevel {
  /** The level document (see docs/level-format.md): a campaign room builds its world from it. */
  readonly doc: LevelDoc;
  /** The level as a map definition, for the room list and for playing it as an ordinary multiplayer map (its terrain and weather only). */
  readonly map: MapDefinition;
  readonly seed: number;
  /** Only 'eliminate' exists so far: destroy every enemy. */
  readonly victory: 'eliminate';
  /** Reserved for the mission runtime (not run yet, never sent to clients). */
  readonly triggers: unknown;
}

export interface LoadedCampaigns {
  readonly info: CampaignInfo[];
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

/** What a campaign.json means, as the loader reads it: trimmed text, blank story lines dropped, order clamped (default 100). The editor's dev endpoints use the same reading. Map ids are trimmed but not checked here. */
export function normaliseCampaignJson(
  json: Record<string, unknown>,
  id: string,
): { name: string; order: number; summary: string; story: string[]; maps: string[]; music?: string; image?: string; ending?: CampaignEnding } {
  const music = text(json.music);
  const image = text(json.image);
  const ending = normaliseEnding(json.ending);
  if (music && !isMusicId(music)) warn(`${id}: music "${String(music).slice(0, 40)}" is not a track file name; ignoring it.`);
  if (image && !isImageName(image)) warn(`${id}: image "${String(image).slice(0, 40)}" must be a file name ending in .png, .jpg or .webp; ignoring it.`);
  return {
    name: text(json.name) || id,
    order: clamp(json.order, -1e6, 1e6, 100),
    summary: text(json.summary),
    story: lines(json.story),
    maps: Array.isArray(json.maps) ? json.maps.map(text) : [],
    ...(isMusicId(music) && { music }),
    ...(isImageName(image) && { image }),
    ...(ending && { ending }),
  };
}

/** The ending block: a title (<= 80), up to 12 paragraphs of up to 1000 characters and an optional image; undefined when there is nothing to show. */
function normaliseEnding(v: unknown): CampaignEnding | undefined {
  const e = record(v);
  if (!e) return undefined;
  const title = text(e.title).slice(0, ENDING_CAPS.title);
  const story = lines(e.story)
    .slice(0, ENDING_CAPS.paragraphs)
    .map((s) => s.slice(0, ENDING_CAPS.paragraph));
  const image = text(e.image);
  if (!title && !story.length) return undefined;
  return { title, story, ...(isImageName(image) && { image }) };
}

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
    ...(doc.unitCap !== undefined && { unitCap: doc.unitCap }),
  };
}

/** One level file (the parsed JSON of a `wst-level` document), or undefined (with a warning) when it cannot be used. */
export function readLevel(campaign: string, id: string, json: Record<string, unknown>): { info: CampaignLevelInfo; level: CampaignLevel } | undefined {
  const where = `${campaign}/maps/${id}.json`;
  const parsed = parseLevel(json);
  for (const w of parsed.warnings) warn(`${where}: ${w}`);
  if (!parsed.doc) {
    for (const e of parsed.errors) warn(`${where}: ${e} Skipping the level.`);
    return undefined;
  }
  const doc = parsed.doc;
  if (!doc.meta.briefing.story.length) warn(`${where}: briefing.story is empty.`);
  if (doc.victory.type !== 'eliminate' && doc.victory.type !== 'script') warn(`${where}: victory type "${doc.victory.type}" is not supported yet; using "eliminate".`);
  const { title, story, objectives, tips, image } = doc.meta.briefing;
  const briefing: Briefing = { title, story, objectives, tips, ...(image && { image }) };
  const map = mapOf(campaign, id, doc);
  const playerSlot = doc.factions.find((f) => f.kind === 'player')?.slot;
  const missionClasses = doc.classes.filter((c) => playerSlot !== undefined && c.owners.includes(playerSlot)).map((c) => c.name);
  const limits = doc.limits && { ...(doc.limits.chassis && { chassis: doc.limits.chassis }), ...(doc.limits.modules && { modules: doc.limits.modules }), ...(doc.limits.starters && { starters: doc.limits.starters }) };
  return {
    info: {
      id,
      name: doc.meta.name,
      description: doc.meta.description ?? '',
      briefing,
      width: map.width,
      height: map.height,
      layout: map.layout,
      ...(limits && Object.keys(limits).length > 0 && { limits }),
      ...(missionClasses.length > 0 && { missionClasses }),
    },
    level: { doc, map, seed: doc.seed, victory: 'eliminate', triggers: doc.triggers },
  };
}

/** Every usable campaign, ordered. A missing folder just means no campaigns. */
export async function loadCampaigns(dir = CAMPAIGNS_DIR): Promise<LoadedCampaigns> {
  const levels = new Map<string, CampaignLevel>();
  const found: { order: number; info: CampaignInfo }[] = [];
  let folders: string[] = [];
  try {
    folders = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return { info: [], levels };
  }
  for (const id of folders.sort()) {
    if (!CAMPAIGN_ID.test(id)) {
      warn(`folder "${id}" is skipped: campaign ids use letters, digits, - and _.`);
      continue;
    }
    const json = await readJson(resolve(dir, id, 'campaign.json'));
    if (!json) continue;
    const list: CampaignLevelInfo[] = [];
    const meta = normaliseCampaignJson(json, id);
    for (const levelId of meta.maps) {
      if (!CAMPAIGN_ID.test(levelId) || levels.has(`${id}/${levelId}`)) {
        warn(`${id}: map "${levelId}" is skipped (bad or repeated id).`);
        continue;
      }
      const file = await readJson(resolve(dir, id, 'maps', `${levelId}.json`));
      const parsed = file && readLevel(id, levelId, file);
      if (!parsed) continue;
      levels.set(`${id}/${levelId}`, parsed.level);
      list.push(parsed.info);
    }
    if (!list.length) {
      warn(`${id}: no usable maps, so the campaign is skipped.`);
      continue;
    }
    found.push({
      order: meta.order,
      info: { id, name: meta.name, summary: meta.summary, story: meta.story, ...(meta.music && { music: meta.music }), ...(meta.image && { image: meta.image }), ...(meta.ending && { ending: meta.ending }), levels: list },
    });
  }
  found.sort((a, b) => a.order - b.order || a.info.name.localeCompare(b.info.name));
  return { info: found.map((f) => f.info), levels };
}

let cache: LoadedCampaigns = { info: [], levels: new Map() };

/** Re-reads the folder (so edits show without a restart) and remembers the result for starting levels. */
export async function refreshCampaigns(dir = CAMPAIGNS_DIR): Promise<LoadedCampaigns> {
  return (cache = await loadCampaigns(dir));
}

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
  const name = cache.info.find((c) => c.id === campaign)?.name ?? campaign;
  return { map: { ...found.map, name: `${name}/${found.map.name}` }, seed: found.seed };
}
