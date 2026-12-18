import { DAY_LENGTH, LEVEL_CAPS, MAX_UNITS_PER_PLAYER, TICK_RATE, type LevelClimate, type LevelCondition, type LevelDoc } from '@wst/engine';

/**
 * The Level settings of the Level rules tab (EDITOR_PLAN.md, M3e), as pure edits of a document (no DOM): the weather (which skies,
 * how long a spell lasts, the wind and sunlight ranges), the time of day and the daylight range, fog, the seed, the player's unit cap
 * and the victory and defeat presets. Each returns a new document, or the very same one when nothing changes (the session ignores
 * that). A value outside what the file allows is clamped, as the parser would.
 */

/** The skies a level may allow, by the name the file uses, in the order they are listed. */
export const SKIES: readonly { id: string; label: string; title: string }[] = [
  { id: 'dry', label: 'Clear', title: 'Dry weather: full sunlight, no rain' },
  { id: 'rain', label: 'Rain', title: 'Rain: less sunlight, a steadier wind, slightly shorter sight' },
  { id: 'storm', label: 'Storm', title: 'A storm: heavy rain and lightning, much less sunlight, a stronger wind' },
  { id: 'heat', label: 'Heatwave', title: 'A heatwave: solar panels make more, the wind drops away' },
  { id: 'dust', label: 'Dust storm', title: 'A dust storm: much shorter sight, less sunlight, a strong wind' },
  { id: 'mist', label: 'Mist', title: 'Mist: much shorter sight, a little less sunlight' },
];

/** The most one sky can be weighted. */
export const MAX_SKY_WEIGHT = 10;

/** What a level that turns the natural sky off starts from: clear most of the time, the rest rare (roughly the natural mix). */
const STARTING_WEIGHTS: Readonly<Record<string, number>> = { dry: 8, rain: 2, storm: 1, heat: 1, dust: 1, mist: 1 };

const ALIASES: Readonly<Record<string, string>> = { clear: 'dry', heatwave: 'heat' };
const canonicalSky = (name: string): string => ALIASES[name] ?? name;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(v) ? v : lo)));

/** The climate with these fields changed (`undefined` removes one); no climate at all when nothing is left. */
function withClimate(doc: LevelDoc, patch: { [K in keyof LevelClimate]?: LevelClimate[K] | undefined }): LevelDoc {
  const next: Record<string, unknown> = { ...doc.climate };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  const same = JSON.stringify(next) === JSON.stringify(doc.climate ?? {});
  if (same) return doc;
  const { climate: _old, ...rest } = doc;
  return Object.keys(next).length ? { ...rest, climate: next as LevelClimate } : (rest as LevelDoc);
}

// --- weather --------------------------------------------------------------------------------

/** The fields of the climate that are the weather (what the "natural sky" switch clears). */
const WEATHER_FIELDS = ['skies', 'spellSeconds', 'windMin', 'windMax', 'solarMin', 'solarMax', 'startSky'] as const;

/** True when the level sets none of the weather (the natural sky): the day and light settings do not count. */
export const isNaturalSky = (doc: LevelDoc): boolean => WEATHER_FIELDS.every((k) => doc.climate?.[k] === undefined);

/** How often each sky is listed (its weight). Empty when the level does not list skies. */
export function skyWeights(doc: LevelDoc): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of SKIES) out[s.id] = 0;
  for (const n of doc.climate?.skies ?? []) {
    const id = canonicalSky(n);
    if (id in out) out[id]++;
  }
  return out;
}

/** Turns the natural sky on (every weather setting cleared) or off (a mix close to the natural one to adjust). */
export function setNaturalSky(doc: LevelDoc, natural: boolean): LevelDoc {
  if (natural === isNaturalSky(doc)) return doc;
  if (natural) return withClimate(doc, { skies: undefined, spellSeconds: undefined, windMin: undefined, windMax: undefined, solarMin: undefined, solarMax: undefined, startSky: undefined });
  return withClimate(doc, { skies: listOf(STARTING_WEIGHTS) });
}

function listOf(weights: Readonly<Record<string, number>>): string[] {
  const out: string[] = [];
  for (const s of SKIES) for (let i = 0; i < Math.min(MAX_SKY_WEIGHT, weights[s.id] ?? 0); i++) out.push(s.id);
  return out;
}

/** Sets how likely one sky is (0 forbids it). Every sky at 0 clears the list, which is the natural mix of skies. */
export function setSkyWeight(doc: LevelDoc, sky: string, weight: number): LevelDoc {
  const id = canonicalSky(sky);
  if (!SKIES.some((s) => s.id === id)) return doc;
  const weights = { ...skyWeights(doc), [id]: clamp(weight, 0, MAX_SKY_WEIGHT) };
  const skies = listOf(weights);
  return withClimate(doc, { skies: skies.length ? skies : undefined });
}

/** How long a spell of weather lasts, in seconds (10 to 1800); `undefined` for the natural three minutes. */
export function setSpellSeconds(doc: LevelDoc, seconds: number | undefined): LevelDoc {
  return withClimate(doc, { spellSeconds: seconds === undefined ? undefined : clamp(seconds, 10, 1800) });
}

/** The weather the level opens with (a name from `SKIES`), or `undefined` to let the seed decide. */
export function setStartSky(doc: LevelDoc, sky: string | undefined): LevelDoc {
  return withClimate(doc, { startSky: sky === undefined || !SKIES.some((s) => s.id === canonicalSky(sky)) ? undefined : canonicalSky(sky) });
}

export type RangeKey = 'wind' | 'solar' | 'light';

/** The current range of wind, solar or light, 0 to 100 (the whole scale when the level sets none). */
export function rangeOf(doc: LevelDoc, key: RangeKey): [number, number] {
  const c = doc.climate;
  return [c?.[`${key}Min`] ?? 0, c?.[`${key}Max`] ?? 100];
}

/** Holds wind, sunlight for solar panels, or the daylight itself to a range. The two ends are put in order; the whole scale is stored as no limit. */
export function setRange(doc: LevelDoc, key: RangeKey, a: number, b: number): LevelDoc {
  const lo = clamp(Math.min(a, b), 0, 100);
  const hi = clamp(Math.max(a, b), 0, 100);
  return withClimate(doc, { [`${key}Min`]: lo === 0 ? undefined : lo, [`${key}Max`]: hi === 100 ? undefined : hi });
}

// --- time of day ----------------------------------------------------------------------------

/** Seconds in one day and night cycle. */
export const DAY_SECONDS = DAY_LENGTH / TICK_RATE;

/** Named times of day (seconds into the cycle): the sun rises at 0, is highest at 42, sets at 84 and it is night until the cycle starts again. */
export const TIMES: readonly { at: number; label: string }[] = [
  { at: 0, label: 'Sunrise' },
  { at: 21, label: 'Morning' },
  { at: 42, label: 'Midday' },
  { at: 63, label: 'Afternoon' },
  { at: 84, label: 'Dusk' },
  { at: 100, label: 'Night' },
];

/** The word for a time of day: the latest named time at or before it. */
export const timeWord = (seconds: number): string => [...TIMES].reverse().find((t) => t.at <= seconds)?.label ?? 'Sunrise';

export const startTimeOf = (doc: LevelDoc): number => doc.climate?.startTime ?? 0;
export const dayRuns = (doc: LevelDoc): boolean => doc.climate?.dayCycle !== false;

/** The time of day the level opens at, in seconds into the cycle (0 to 119). */
export function setStartTime(doc: LevelDoc, seconds: number): LevelDoc {
  const s = clamp(seconds, 0, DAY_SECONDS - 1);
  return withClimate(doc, { startTime: s === 0 ? undefined : s });
}

/** Whether the day and night cycle runs, or stands still at the start time. */
export function setDayCycle(doc: LevelDoc, runs: boolean): LevelDoc {
  return withClimate(doc, { dayCycle: runs ? undefined : false });
}

// --- other settings -------------------------------------------------------------------------

export function setFog(doc: LevelDoc, on: boolean): LevelDoc {
  return doc.fog === on ? doc : { ...doc, fog: on };
}

export function setSeed(doc: LevelDoc, seed: number): LevelDoc {
  const s = clamp(seed, 0, LEVEL_CAPS.maxSeed);
  return doc.seed === s ? doc : { ...doc, seed: s };
}

/** The player's unit cap, or the game's own limit when `undefined` (or at the limit). */
export function setUnitCap(doc: LevelDoc, cap: number | undefined): LevelDoc {
  const c = cap === undefined ? undefined : clamp(cap, 1, MAX_UNITS_PER_PLAYER);
  const next = c === undefined || c === MAX_UNITS_PER_PLAYER ? undefined : c;
  if (doc.unitCap === next) return doc;
  const { unitCap: _old, ...rest } = doc;
  return next === undefined ? (rest as LevelDoc) : { ...rest, unitCap: next };
}

// --- victory and defeat ---------------------------------------------------------------------

export type ConditionKey = 'victory' | 'defeat';
export type ConditionType = LevelCondition['type'];

export const CONDITION_TYPES: readonly { id: ConditionType; label: string; victory: string; defeat: string }[] = [
  { id: 'eliminate', label: 'Eliminate', victory: 'The player wins when every opposing faction has lost all its units and buildings.', defeat: 'The player loses when they have lost all their units and buildings.' },
  { id: 'survive', label: 'Survive', victory: 'The player wins by lasting this long.', defeat: 'A time limit: the player loses when this much time has passed.' },
  { id: 'destroy-named', label: 'Destroy named objects', victory: 'The player wins when every ticked object is destroyed.', defeat: 'The player loses when every ticked object is destroyed (something to protect).' },
  { id: 'reach-region', label: 'Reach a region', victory: 'The player wins when one of their units gets into the region.', defeat: 'The player loses when an enemy unit gets into the region.' },
  { id: 'script', label: 'Script only', victory: 'Only the Triggers page decides: win() ends the level.', defeat: 'Only the Triggers page decides: lose() ends the level.' },
];

/** The named units and buildings of the level, in file order. */
export const namedObjects = (doc: LevelDoc): string[] => doc.objects.flatMap((o) => (o.type === 'unit' && o.name ? [o.name] : []));

/**
 * Chooses a preset for the victory or the defeat. The parameter starts from the level's own names (the first named object or region);
 * a preset that needs one is refused, with the reason, while the level has none.
 */
export function setCondition(doc: LevelDoc, key: ConditionKey, type: ConditionType): { doc: LevelDoc; error?: string } {
  if (doc[key].type === type) return { doc };
  let c: LevelCondition;
  switch (type) {
    case 'survive':
      c = { type, seconds: 600 };
      break;
    case 'destroy-named': {
      const first = namedObjects(doc)[0];
      if (!first) return { doc, error: 'Name a unit or building first (select it and give it a name in the inspector); this preset needs one.' };
      c = { type, names: [first] };
      break;
    }
    case 'reach-region': {
      const first = doc.regions[0];
      if (!first) return { doc, error: 'Draw a region on the map first (the Regions tool); this preset needs one.' };
      c = { type, region: first.name };
      break;
    }
    default:
      c = { type };
  }
  return { doc: { ...doc, [key]: c } };
}

/** Survive: how many seconds (1 to 86400). */
export function setConditionSeconds(doc: LevelDoc, key: ConditionKey, seconds: number): LevelDoc {
  const c = doc[key];
  if (c.type !== 'survive') return doc;
  const s = clamp(seconds, 1, 86_400);
  return c.seconds === s ? doc : { ...doc, [key]: { type: 'survive', seconds: s } };
}

/** Destroy named objects: tick or untick one. At least one stays ticked (the file would refuse an empty list). */
export function setConditionName(doc: LevelDoc, key: ConditionKey, name: string, on: boolean): LevelDoc {
  const c = doc[key];
  if (c.type !== 'destroy-named' || c.names.includes(name) === on) return doc;
  const names = on ? [...c.names, name] : c.names.filter((n) => n !== name);
  return names.length ? { ...doc, [key]: { type: 'destroy-named', names } } : doc;
}

/** Reach a region: which one. */
export function setConditionRegion(doc: LevelDoc, key: ConditionKey, region: string): LevelDoc {
  const c = doc[key];
  if (c.type !== 'reach-region' || c.region === region || !doc.regions.some((r) => r.name === region)) return doc;
  return { ...doc, [key]: { ...c, region } };
}

/** Reach a region: seconds it must be held without a break (0: getting in is enough; at most 3600). */
export function setConditionHold(doc: LevelDoc, key: ConditionKey, seconds: number): LevelDoc {
  const c = doc[key];
  if (c.type !== 'reach-region') return doc;
  const hold = clamp(seconds, 0, 3600);
  if ((c.hold ?? 0) === hold) return doc;
  const { hold: _old, ...rest } = c;
  return { ...doc, [key]: hold ? { ...rest, hold } : rest };
}

/** Renamed regions and objects (`[prefix, from, to]` as in `rename.ts`) carried into the victory and defeat presets. */
export function renameInConditions(doc: LevelDoc, changes: readonly (readonly [string, string, string])[]): LevelDoc {
  let out = doc;
  for (const key of ['victory', 'defeat'] as const) {
    const c = out[key];
    if (c.type === 'destroy-named') {
      const names = c.names.map((n) => changes.find(([p, from]) => p === 'U_' && from === n)?.[2] ?? n);
      if (names.some((n, i) => n !== c.names[i])) out = { ...out, [key]: { type: 'destroy-named', names } };
    } else if (c.type === 'reach-region') {
      const to = changes.find(([p, from]) => p === 'R_' && from === c.region)?.[2];
      if (to !== undefined) out = { ...out, [key]: { ...c, region: to } };
    }
  }
  return out;
}

/** Warnings for the tab: presets that point at things that are gone, and settings that cancel each other. */
export function settingsWarnings(doc: LevelDoc): string[] {
  const out: string[] = [];
  const named = new Set(namedObjects(doc).map((n) => n.toLowerCase()));
  for (const key of ['victory', 'defeat'] as const) {
    const c = doc[key];
    if (c.type === 'destroy-named') {
      const gone = c.names.filter((n) => !named.has(n.toLowerCase()));
      if (gone.length) out.push(`The ${key} rule names ${gone.join(', ')}, which no longer exist${gone.length === c.names.length ? '; the file will fall back to Eliminate' : ''}.`);
    }
    if (c.type === 'reach-region' && !doc.regions.some((r) => r.name === c.region)) out.push(`The ${key} rule uses the region ${c.region}, which no longer exists; the file will fall back to Eliminate.`);
  }
  const [lmin, lmax] = rangeOf(doc, 'light');
  if (lmin === lmax) out.push(`The daylight is held at ${lmin} and never changes.`);
  if (doc.victory.type === 'script' && doc.defeat.type === 'eliminate') out.push('With Script only as the victory, losing every unit does not end the level; use a defeat rule or lose().');
  if (doc.victory.type === 'survive' && doc.defeat.type === 'survive' && doc.victory.seconds >= doc.defeat.seconds) out.push('The time limit comes before (or with) the time to survive, so the level can never be won.');
  return out;
}
