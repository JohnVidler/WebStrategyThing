import { CAMPAIGN_ID, ENDING_CAPS, isImageName, isMusicId } from '@wst/engine';

/**
 * The logic of the Campaign pane, with no DOM: what a campaign.json holds, the table that drives the pane's form, the checks the form
 * shows (the server repeats them, and is the one that refuses), and the list moves. Fields this table does not know are never touched:
 * `toSave` only changes the known ones, so a field another tool adds (music, image, an ending) survives a save.
 *
 * To add a field to the form, add one row to `CAMPAIGN_FIELDS` (text, number or paragraphs). It then shows in the pane, is checked,
 * counts as a change, and is saved; only a field that needs its own control needs code in `campaignPane.ts`.
 */

export type CampaignFields = Record<string, unknown>;

export type CampaignFieldKind = 'text' | 'number' | 'paragraphs';

export interface CampaignField {
  readonly key: string;
  readonly label: string;
  readonly kind: CampaignFieldKind;
  /** Text: longest allowed. Paragraphs: longest paragraph. */
  readonly max?: number;
  /** Paragraphs: most paragraphs. */
  readonly maxItems?: number;
  readonly min?: number;
  readonly hint?: string;
  readonly placeholder?: string;
  /** Required fields may not be empty. */
  readonly required?: boolean;
  /** The value when campaign.json has none. */
  readonly empty: string | number | string[];
  /** Text: a non-empty value must pass this (the problem says `invalid`). */
  readonly valid?: (value: string) => boolean;
  readonly invalid?: string;
}

/** Limits the server enforces too (`devLevels.ts`). */
export const LIMITS = { name: 60, summary: 200, storyItems: 40, storyLine: 2000, maps: 100, order: 1e6, music: 80, image: 64, endingTitle: ENDING_CAPS.title, endingItems: ENDING_CAPS.paragraphs, endingLine: ENDING_CAPS.paragraph } as const;

const IMAGE_HINT = 'A file name in the campaign\'s images folder: .png, .jpg or .webp, no folders.';

export const CAMPAIGN_FIELDS: readonly CampaignField[] = [
  { key: 'name', label: 'Name', kind: 'text', max: LIMITS.name, required: true, empty: '', hint: 'Shown in the campaign list.' },
  { key: 'order', label: 'Order', kind: 'number', min: -LIMITS.order, max: LIMITS.order, empty: 100, hint: 'Position in the list: lower comes first.' },
  { key: 'summary', label: 'Summary', kind: 'text', max: LIMITS.summary, empty: '', hint: 'One line under the name in the list.' },
  { key: 'story', label: 'Story', kind: 'paragraphs', max: LIMITS.storyLine, maxItems: LIMITS.storyItems, empty: [], hint: 'The introduction on the campaign page: plain paragraphs.' },
  { key: 'music', label: 'Music', kind: 'text', max: LIMITS.music, empty: '', valid: isMusicId, invalid: 'Music is a track file name from the music manifest, with no folders.', hint: 'Optional: a track (its file name) that plays on the campaign screens and levels. An unknown name plays nothing special.' },
  { key: 'image', label: 'Image', kind: 'text', max: LIMITS.image, empty: '', placeholder: 'banner.jpg', valid: isImageName, invalid: 'Image is a file name ending in .png, .jpg or .webp, with no folders.', hint: `Optional banner on the campaign page. ${IMAGE_HINT}` },
  { key: 'ending.title', label: 'Ending title', kind: 'text', max: LIMITS.endingTitle, empty: '', hint: 'Shown on the Campaign complete screen after the last level (blank: "Campaign complete").' },
  { key: 'ending.story', label: 'Ending story', kind: 'paragraphs', max: LIMITS.endingLine, maxItems: LIMITS.endingItems, empty: [], hint: 'Typed out like a briefing (the same [wait] and [play] tags work). Blank: a short default.' },
  { key: 'ending.image', label: 'Ending image', kind: 'text', max: LIMITS.image, empty: '', placeholder: 'victory.jpg', valid: isImageName, invalid: 'Ending image is a file name ending in .png, .jpg or .webp, with no folders.', hint: IMAGE_HINT },
];

/** The form holds the ending as three flat fields (`ending.title`, `ending.story`, `ending.image`); campaign.json holds one `ending` object. */
const ENDING_KEYS = ['ending.title', 'ending.story', 'ending.image'] as const;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** campaign.json as a form can hold it: every known field present and of the right type, every other field kept as it is. */
export function withDefaults(fields: CampaignFields): CampaignFields {
  const out: CampaignFields = clone(fields);
  const e = out.ending;
  if (e && typeof e === 'object' && !Array.isArray(e)) {
    const o = e as Record<string, unknown>;
    if (typeof o.title === 'string') out['ending.title'] = o.title;
    if (Array.isArray(o.story)) out['ending.story'] = o.story;
    if (typeof o.image === 'string') out['ending.image'] = o.image;
    delete out.ending;
  }
  for (const f of CAMPAIGN_FIELDS) {
    const v = out[f.key];
    const ok = f.kind === 'number' ? typeof v === 'number' && Number.isFinite(v) : f.kind === 'text' ? typeof v === 'string' : Array.isArray(v) && v.every((s) => typeof s === 'string');
    if (!ok) out[f.key] = Array.isArray(f.empty) ? [...f.empty] : f.empty;
  }
  out.maps = Array.isArray(out.maps) ? out.maps.filter((m): m is string => typeof m === 'string') : [];
  return out;
}

export const levelIds = (fields: CampaignFields): string[] => (Array.isArray(fields.maps) ? (fields.maps as string[]) : []);

/** What is wrong, by field key (`maps` for the level list); empty when the campaign can be saved. `existing` are the level ids that have a file. */
export function campaignProblems(fields: CampaignFields, existing: readonly string[]): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const f of CAMPAIGN_FIELDS) {
    const v = fields[f.key];
    if (f.kind === 'text') {
      const s = typeof v === 'string' ? v.trim() : '';
      if (f.required && !s) problems[f.key] = `${f.label} is needed.`;
      else if (f.max !== undefined && s.length > f.max) problems[f.key] = `${f.label} is at most ${f.max} characters.`;
      else if (s && f.valid && !f.valid(s)) problems[f.key] = f.invalid ?? `${f.label} is not valid.`;
    } else if (f.kind === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v)) problems[f.key] = `${f.label} is a number.`;
      else if ((f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)) problems[f.key] = `${f.label} is between ${f.min} and ${f.max}.`;
    } else {
      const list = Array.isArray(v) ? (v as string[]) : [];
      if (f.maxItems !== undefined && list.length > f.maxItems) problems[f.key] = `${f.label} has at most ${f.maxItems} paragraphs.`;
      else if (f.max !== undefined && list.some((s) => s.length > f.max!)) problems[f.key] = `A paragraph is at most ${f.max} characters.`;
    }
  }
  const maps = levelIds(fields);
  const dup = maps.find((m, i) => maps.indexOf(m) !== i);
  const missing = maps.find((m) => !existing.includes(m));
  if (maps.length > LIMITS.maps) problems.maps = `A campaign lists at most ${LIMITS.maps} levels.`;
  else if (dup) problems.maps = `"${dup}" is listed twice.`;
  else if (missing) problems.maps = `"${missing}" has no level file in this campaign. Remove it from the list.`;
  else if (!maps.length) problems.maps = 'No levels are listed yet, so the campaign will not appear for players.';
  return problems;
}

/** The problems that stop a save (an empty level list is only advice). */
export const blocking = (problems: Record<string, string>, fields: CampaignFields): Record<string, string> => {
  const out = { ...problems };
  if (levelIds(fields).length === 0) delete out.maps;
  return out;
};

/** What goes to the server: known text trimmed, blank paragraphs dropped, everything else as it was. */
export function toSave(fields: CampaignFields): CampaignFields {
  const out: CampaignFields = clone(fields);
  for (const f of CAMPAIGN_FIELDS) {
    const v = out[f.key];
    if (f.kind === 'text' && typeof v === 'string') out[f.key] = v.trim();
    else if (f.kind === 'paragraphs' && Array.isArray(v)) out[f.key] = (v as string[]).map((s) => s.trim()).filter(Boolean);
  }
  // Optional text fields that are empty are left out of the file.
  for (const k of ['music', 'image'] as const) if (out[k] === '') delete out[k];
  if (ENDING_KEYS.some((k) => k in out)) {
    const title = typeof out['ending.title'] === 'string' ? (out['ending.title'] as string) : '';
    const story = Array.isArray(out['ending.story']) ? (out['ending.story'] as string[]) : [];
    const image = typeof out['ending.image'] === 'string' ? (out['ending.image'] as string) : '';
    for (const k of ENDING_KEYS) delete out[k];
    if (title || story.length || image) out.ending = { title, story, ...(image && { image }) };
    else delete out.ending;
  }
  return out;
}

const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));

/** True when the form differs from what the server last gave or took (blank paragraphs and spaces at the ends do not count: they are not saved). */
export const isDirty = (current: CampaignFields, saved: CampaignFields): boolean => stable(toSave(withDefaults(current))) !== stable(toSave(withDefaults(saved)));

/** A copy of `list` with the item at `from` moved to `to` (both clamped); the same list when nothing moves. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const target = Math.max(0, Math.min(out.length - 1, to));
  if (target === from) return out;
  const [item] = out.splice(from, 1);
  out.splice(target, 0, item);
  return out;
}

export const removeAt = <T>(list: readonly T[], at: number): T[] => list.filter((_, i) => i !== at);

/** A copy of `list` with `item` inserted before `at` (at the end when `at` is past it). */
export function insertAt<T>(list: readonly T[], at: number, item: T): T[] {
  const out = [...list];
  out.splice(Math.max(0, Math.min(out.length, at)), 0, item);
  return out;
}

/** Level files of the campaign that its list does not name yet, in file order. */
export const addableLevels = (files: readonly string[], listed: readonly string[]): string[] => files.filter((f) => !listed.includes(f));

/** What is wrong with the id typed for a new campaign (undefined when fine). */
export function newCampaignProblem(id: string, name: string, existing: readonly string[]): string | undefined {
  if (!CAMPAIGN_ID.test(id)) return 'A campaign id uses letters, digits, - and _ (up to 40).';
  if (existing.includes(id)) return `There is already a campaign "${id}".`;
  if (!name.trim()) return 'Give the campaign a name.';
  if (name.trim().length > LIMITS.name) return `The name is at most ${LIMITS.name} characters.`;
  return undefined;
}
