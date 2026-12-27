import { CAMPAIGN_ID, cleanImageName, cleanMusicId, mangle, mediaProblems, type LevelMedia } from '@wst/engine';

/**
 * Pure edits for the campaign pane (no DOM): campaign.json as the editor holds it, moving and unlisting levels,
 * and the checks the server also applies (`server/src/devLevels.ts`), so mistakes show before a save is tried.
 */

export interface CampaignJson {
  name: string;
  summary: string;
  order: number;
  /** Intro paragraphs shown above the level list. */
  story: string[];
  /** Level ids in play order. */
  maps: string[];
  /** Fields the editor does not know, kept as they were. */
  readonly [extra: string]: unknown;
}

export const LIMITS = { name: 60, summary: 200, storyLines: 20, storyLine: 2000, levels: 100 } as const;

/** campaign.json text as the editor's object; fields that are missing or the wrong type get their defaults. Undefined when the text is not a JSON object. */
export function parseCampaignText(text: string): CampaignJson | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return undefined;
  const o = json as Record<string, unknown>;
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);
  return {
    ...o,
    name: typeof o.name === 'string' ? o.name : '',
    summary: typeof o.summary === 'string' ? o.summary : '',
    order: typeof o.order === 'number' && Number.isFinite(o.order) ? o.order : 100,
    story: strings(o.story),
    maps: strings(o.maps).filter((m) => CAMPAIGN_ID.test(m)),
  };
}

/** The optional media part of campaign.json as typed values (`epilogue`, `music`, `levels.<id>.image/music/skip`); fields of the wrong type read as empty. */
/**
 * The campaign-wide part limits (`limits` in campaign.json) as short read-only lines for the pane: one per kind that is set. Empty when none is
 * set. Anything malformed is skipped (the server drops it with a warning), and nothing is edited here.
 */
export function limitLines(c: CampaignJson): string[] {
  const l = c.limits;
  if (!l || typeof l !== 'object' || Array.isArray(l)) return [];
  const r = l as Record<string, unknown>;
  const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);
  const out: string[] = [];
  if (Array.isArray(r.chassis)) out.push(`Chassis and frames allowed: ${names(r.chassis).join(', ') || 'none'}`);
  if (Array.isArray(r.modules)) out.push(`Modules allowed: ${names(r.modules).join(', ') || 'none'}`);
  if (Array.isArray(r.starters)) out.push(`Starter classes allowed: ${names(r.starters).join(', ') || 'none'}`);
  if (r.counts && typeof r.counts === 'object' && !Array.isArray(r.counts)) {
    const caps = Object.entries(r.counts as Record<string, unknown>).filter((e): e is [string, number] => typeof e[1] === 'number');
    if (caps.length) out.push(`At most per design: ${caps.map(([k, n]) => `${k} ${n}`).join(', ')}`);
  }
  if (typeof r.designs === 'number') out.push(`Designs the player may hold: ${r.designs}`);
  return out;
}

export const epilogueOf =(c: CampaignJson): string[] => (Array.isArray(c.epilogue) ? c.epilogue.filter((s): s is string => typeof s === 'string') : []);
export const levelMediaOf = (c: CampaignJson, id: string): LevelMedia => {
  const m = c.levels && typeof c.levels === 'object' ? (c.levels as Record<string, Record<string, unknown> | undefined>)[id] : undefined;
  return { ...(typeof m?.image === 'string' && { image: m.image }), ...(typeof m?.music === 'string' && { music: m.music }), ...(typeof m?.skip === 'string' && { skip: m.skip }) };
};

/** `c` with the epilogue, campaign music and per-level media set; empty values are removed, other fields (and other levels' entries) kept. */
export function withMedia(c: CampaignJson, media: { epilogue: string[]; music: string; levels: Record<string, LevelMedia> }): CampaignJson {
  const { epilogue: _e, music: _m, levels: _l, ...rest } = c;
  const levels: Record<string, LevelMedia> = {};
  for (const [id, m] of Object.entries(media.levels)) if (m.image || m.music || m.skip) levels[id] = { ...(m.image && { image: m.image }), ...(m.music && { music: m.music }), ...(m.skip && { skip: m.skip }) };
  return { ...rest, ...(media.epilogue.length && { epilogue: media.epilogue }), ...(media.music && { music: media.music }), ...(Object.keys(levels).length && { levels }) } as CampaignJson;
}

/** What would stop the server taking this campaign.json; empty when fine. `existing` are the level ids that have files. */
export function campaignProblems(c: CampaignJson, existing: readonly string[]): string[] {
  const out: string[] = [];
  if (!c.name.trim()) out.push('Give the campaign a name.');
  else if (c.name.length > LIMITS.name) out.push(`The name is longer than ${LIMITS.name} characters.`);
  if (c.summary.length > LIMITS.summary) out.push(`The summary is longer than ${LIMITS.summary} characters.`);
  if (c.story.length > LIMITS.storyLines || c.story.some((l) => l.length > LIMITS.storyLine)) out.push(`The intro is limited to ${LIMITS.storyLines} paragraphs of ${LIMITS.storyLine} characters.`);
  out.push(...mediaProblems(c).map((p) => `${p[0].toUpperCase()}${p.slice(1)}.`));
  if (c.maps.length > LIMITS.levels) out.push(`A campaign holds at most ${LIMITS.levels} levels.`);
  if (new Set(c.maps).size !== c.maps.length) out.push('A level is listed twice.');
  for (const m of c.maps) if (!existing.includes(m)) out.push(`"${m}" is listed but has no file.`);
  return out;
}

/** The text to send for a campaign (two-space JSON, as the files are kept). */
export const campaignText = (c: CampaignJson): string => JSON.stringify(c, null, 2);

/** `maps` with the level at `from` moved to `to` (clamped); the same array when nothing moves. */
export function moveLevel(maps: readonly string[], from: number, to: number): string[] {
  const list = [...maps];
  if (from < 0 || from >= list.length) return list;
  const target = Math.max(0, Math.min(list.length - 1, to));
  if (target === from) return list;
  const [item] = list.splice(from, 1);
  list.splice(target, 0, item);
  return list;
}

/** `maps` without `level` (unlisting it; its file stays). */
export const unlistLevel = (maps: readonly string[], level: string): string[] => maps.filter((m) => m !== level);

/** `maps` with `level` added at the end when it is not there. */
export const listLevel = (maps: readonly string[], level: string): string[] => (maps.includes(level) ? [...maps] : [...maps, level]);

/** An unused level id for a new level in a campaign: `01-name`, numbered after the levels already there. */
export function nextLevelId(baseName: string, existing: readonly string[]): string {
  const slug = baseName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '') || 'level';
  let n = existing.length + 1;
  for (;;) {
    const id = `${String(n).padStart(2, '0')}-${slug}`;
    if (!existing.includes(id)) return id;
    n++;
  }
}

// --- branching: what the levels' scripts say about where the campaign goes ----------------------------------------------

/** The first argument of each `next(...)` call in a script, as written: `L_X`, `END`, `DEFAULT` or a number. A cheap text scan, not a compile. */
export function nextCalls(script: string): string[] {
  const out: string[] = [];
  for (const m of script.matchAll(/(?<![A-Za-z0-9_.])next\s*\(\s*(-?[A-Za-z0-9_]+)\s*[,)]/g)) out.push(m[1]);
  return out;
}

/**
 * Warnings about a campaign's branches, from the trigger scripts of its listed levels (`scripts`: level id to script text;
 * a level with no entry has no script). Two kinds: a `next(L_X)` that names a level the campaign does not list (or the
 * level itself), and a level no path reaches from the first one.
 *
 * The path check is a heuristic: a level goes on to the one after it in the order unless its script calls `next(...)`, in
 * which case the script is taken to decide every ending (`next(DEFAULT)` anywhere in it keeps the order as one of its ways
 * on); a number or a name this cannot read counts as pointing nowhere.
 */
export function branchProblems(maps: readonly string[], scripts: ReadonlyMap<string, string>): string[] {
  const out: string[] = [];
  const byConstant = new Map(maps.map((id) => [`L_${mangle(id)}`, id]));
  const edges = new Map<string, Set<string>>();
  maps.forEach((id, i) => {
    const calls = nextCalls(scripts.get(id) ?? '');
    const to = new Set<string>();
    edges.set(id, to);
    for (const c of calls) {
      if (!c.startsWith('L_')) continue;
      const target = byConstant.get(c);
      if (target === undefined) out.push(`${id}: next(${c}) names a level that is not in this campaign.`);
      else if (target === id) out.push(`${id}: next(${c}) names the level itself; the game ignores it.`);
      else to.add(target);
    }
    if ((calls.length === 0 || calls.includes('DEFAULT')) && maps[i + 1] !== undefined) to.add(maps[i + 1]);
  });
  const seen = new Set<string>(maps.slice(0, 1));
  const queue = maps.slice(0, 1);
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    for (const t of edges.get(id) ?? []) if (!seen.has(t)) (seen.add(t), queue.push(t));
  }
  for (const id of maps) if (!seen.has(id)) out.push(`${id}: no level's script or the order leads to it, so it can never be reached.`);
  return out;
}
