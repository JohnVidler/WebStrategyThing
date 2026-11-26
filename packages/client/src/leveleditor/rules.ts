import {
  DRONE_PRESETS,
  LEVEL_CAPS,
  LOCKS,
  PARTS,
  STARTER_CLASSES,
  withClimate,
  type LevelClass,
  type LevelClimate,
  type LevelCondition,
  type LevelDoc,
  type LevelLimits,
  type LevelLock,
} from '@wst/engine';
import { isStarterClass } from './footprint';
import type { Problem } from './problems';

/**
 * The Level rules tab's edits, as pure functions (no DOM): weather, fog, seed, victory and defeat, level classes and the player's
 * part limits. Each takes a document and returns a new one that shares what did not change, or the very same document when
 * nothing changed (the session ignores that, so a refused edit is never an undo step). Time of day, light, opening sky and unit
 * cap are the engine's own helpers in `engine/src/level/settings.ts`.
 */

// --- weather --------------------------------------------------------------------------------------

export const SKY_CHOICES: readonly { id: string; label: string }[] = [
  { id: 'dry', label: 'Dry' },
  { id: 'rain', label: 'Rain' },
  { id: 'storm', label: 'Storm' },
  { id: 'heat', label: 'Heat' },
  { id: 'dust', label: 'Dust' },
  { id: 'mist', label: 'Mist' },
];
const SKY_ALIAS: Readonly<Record<string, string>> = { clear: 'dry', heatwave: 'heat' };
/** The most times a sky may be listed (its weight); the file holds at most 64 entries in all. */
export const MAX_SKY_WEIGHT = 5;
export const SPELL_RANGE = { min: 10, max: 1800 } as const;

const clamp = (v: number, lo: number, hi: number, fallback: number): number => Math.min(hi, Math.max(lo, Math.round(Number.isFinite(v) ? v : fallback)));

/** Drops the keys set to undefined from a climate patch applied over the current one. */
function patchClimate(doc: LevelDoc, patch: { [K in keyof LevelClimate]?: LevelClimate[K] | undefined }): LevelDoc {
  const out: Record<string, unknown> = { ...doc.climate };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  const next = withClimate(doc, out as LevelClimate);
  return JSON.stringify(next.climate) === JSON.stringify(doc.climate) ? doc : next;
}

/** How many times each sky is listed (its weight); every sky is 0 when the level lets the seed decide. */
export function skyWeights(doc: LevelDoc): Record<string, number> {
  const w: Record<string, number> = Object.fromEntries(SKY_CHOICES.map((s) => [s.id, 0]));
  for (const raw of doc.climate?.skies ?? []) {
    const id = SKY_ALIAS[raw] ?? raw;
    if (id in w) w[id] = Math.min(MAX_SKY_WEIGHT, w[id] + 1);
  }
  return w;
}

/** The sky list for the given weights; a sky of weight 0 is left out and none at all means the natural sky. */
export function setSkyWeights(doc: LevelDoc, weights: Readonly<Record<string, number>>): LevelDoc {
  const skies: string[] = [];
  for (const s of SKY_CHOICES) for (let i = 0; i < clamp(weights[s.id] ?? 0, 0, MAX_SKY_WEIGHT, 0); i++) skies.push(s.id);
  return patchClimate(doc, { skies: skies.length ? skies : undefined });
}

export function setSpellSeconds(doc: LevelDoc, seconds: number | undefined): LevelDoc {
  return patchClimate(doc, { spellSeconds: seconds === undefined ? undefined : clamp(seconds, SPELL_RANGE.min, SPELL_RANGE.max, 180) });
}

/** The wind or sunlight limits (the two ends are put in order); 0 to 100 is no limit and is not stored. */
export function setRange(doc: LevelDoc, which: 'wind' | 'solar', min: number, max: number): LevelDoc {
  const a = clamp(min, 0, 100, 0);
  const b = clamp(max, 0, 100, 100);
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const full = lo === 0 && hi === 100;
  return patchClimate(doc, which === 'wind' ? { windMin: full ? undefined : lo, windMax: full ? undefined : hi } : { solarMin: full ? undefined : lo, solarMax: full ? undefined : hi });
}

export const rangeOf = (doc: LevelDoc, which: 'wind' | 'solar'): [number, number] =>
  which === 'wind' ? [doc.climate?.windMin ?? 0, doc.climate?.windMax ?? 100] : [doc.climate?.solarMin ?? 0, doc.climate?.solarMax ?? 100];

/** True when no weather limit is set at all (skies, spell length, wind and sunlight): the natural sky. The opening sky, time of day and light range are separate settings. */
export const isNaturalSky = (doc: LevelDoc): boolean => {
  const c = doc.climate;
  return !c || (c.skies === undefined && c.spellSeconds === undefined && c.windMin === undefined && c.windMax === undefined && c.solarMin === undefined && c.solarMax === undefined);
};

/** Natural: clears skies, spell length, wind and sunlight. Not natural: starts from every sky once, which the author then trims. */
export function setNaturalSky(doc: LevelDoc, natural: boolean): LevelDoc {
  if (natural) return patchClimate(doc, { skies: undefined, spellSeconds: undefined, windMin: undefined, windMax: undefined, solarMin: undefined, solarMax: undefined });
  if (!isNaturalSky(doc)) return doc;
  return patchClimate(doc, { skies: SKY_CHOICES.map((s) => s.id) });
}

// --- fog and seed ---------------------------------------------------------------------------------

export const setFog = (doc: LevelDoc, on: boolean): LevelDoc => (doc.fog === on ? doc : { ...doc, fog: on });

export function setSeed(doc: LevelDoc, seed: number): LevelDoc {
  const s = clamp(seed, 0, LEVEL_CAPS.maxSeed, doc.seed);
  return s === doc.seed ? doc : { ...doc, seed: s };
}

/** A new seed from a number in [0, 1) (the editor passes `Math.random()`; kept out of here so the function is pure). */
export const reseed = (doc: LevelDoc, r: number): LevelDoc => setSeed(doc, 1 + Math.floor(Math.min(0.999999, Math.max(0, r)) * 999_999));

// --- victory and defeat ---------------------------------------------------------------------------

export type ConditionKind = LevelCondition['type'];
export const CONDITION_KINDS: readonly { id: ConditionKind; label: string; victory: string; defeat: string }[] = [
  { id: 'eliminate', label: 'Eliminate', victory: 'The opposition (computer and scripted factions that had forces) is wiped out.', defeat: 'The player has no units or buildings left.' },
  { id: 'survive', label: 'Survive', victory: 'The player is still standing after the time is up.', defeat: 'The time runs out.' },
  { id: 'destroy-named', label: 'Destroy named objects', victory: 'Every listed object is destroyed.', defeat: 'Every listed object is destroyed (name something the player must keep).' },
  { id: 'reach-region', label: 'Reach a region', victory: 'A player unit enters the region.', defeat: 'A unit of the player enters the region.' },
  { id: 'script', label: 'Script', victory: 'Left to the triggers.', defeat: 'Left to the triggers.' },
];

/** The names a condition can point at: placed objects that have a name, and regions. */
export function conditionNames(doc: LevelDoc): { objects: string[]; regions: string[] } {
  const objects: string[] = [];
  for (const o of doc.objects) if (o.type === 'unit' && o.name) objects.push(o.name);
  return { objects, regions: doc.regions.map((r) => r.name) };
}

/** Why `cond` cannot be used in this level, or undefined. */
export function conditionError(doc: LevelDoc, cond: LevelCondition): string | undefined {
  const { objects, regions } = conditionNames(doc);
  if (cond.type === 'survive' && !(cond.seconds >= 1)) return 'Survive needs a time of at least one second.';
  if (cond.type === 'destroy-named') {
    if (!cond.names.length) return 'Pick at least one named object. Name a unit or building in the inspector first.';
    if (cond.names.length > LEVEL_CAPS.conditionNames) return `At most ${LEVEL_CAPS.conditionNames} names.`;
    const lost = cond.names.filter((n) => !objects.includes(n));
    if (lost.length) return `No object is named ${lost.join(', ')}.`;
  }
  if (cond.type === 'reach-region' && !regions.includes(cond.region)) return regions.length ? `No region is named ${cond.region}.` : 'Draw a region on the map first.';
  return undefined;
}

/** The condition of `kind` that carries over what it can from `prev` and otherwise takes the first name there is; undefined when the level has no name to point at. */
export function conditionOfKind(doc: LevelDoc, kind: ConditionKind, prev?: LevelCondition): LevelCondition | undefined {
  const { objects, regions } = conditionNames(doc);
  switch (kind) {
    case 'eliminate':
    case 'script':
      return { type: kind };
    case 'survive':
      return { type: 'survive', seconds: prev?.type === 'survive' ? prev.seconds : 600 };
    case 'destroy-named':
      return objects.length ? { type: 'destroy-named', names: prev?.type === 'destroy-named' && prev.names.length ? prev.names : [objects[0]] } : undefined;
    case 'reach-region':
      return regions.length ? { type: 'reach-region', region: prev?.type === 'reach-region' ? prev.region : regions[0] } : undefined;
  }
}

/** Sets the victory or defeat condition; refused (same document and an error) when it points at a name that does not exist. */
export function setCondition(doc: LevelDoc, which: 'victory' | 'defeat', cond: LevelCondition): { doc: LevelDoc; error?: string } {
  const error = conditionError(doc, cond);
  if (error) return { doc, error };
  if (JSON.stringify(doc[which]) === JSON.stringify(cond)) return { doc };
  return { doc: { ...doc, [which]: cond } };
}

/** Warnings for conditions that point at names which are gone (a deleted region or a renamed unit). */
export function conditionProblems(doc: LevelDoc): Problem[] {
  const out: Problem[] = [];
  for (const which of ['victory', 'defeat'] as const) {
    const error = conditionError(doc, doc[which]);
    if (error) out.push({ level: 'warning', text: `The ${which} condition: ${error}`, go: { tab: 'rules', rules: which } });
  }
  return out;
}

// --- level classes --------------------------------------------------------------------------------

export const playerSlot = (doc: LevelDoc): number | undefined => doc.factions.find((f) => f.kind === 'player')?.slot;

/** What the Designer hands back for each class of the level. */
export interface ClassEntry {
  name: string;
  parts: readonly string[];
  program: string;
}

/** Why `name` cannot be a level class name, or undefined. `except` is the class being renamed or replaced. */
export function classNameError(doc: { classes: readonly { name: string }[] }, name: string, except?: string): string | undefined {
  if (!name.trim()) return 'A class needs a name.';
  if (name.length > LEVEL_CAPS.titleLength) return `A class name is at most ${LEVEL_CAPS.titleLength} characters.`;
  if (isStarterClass(name)) return `${name} is a starter class name. Pick another.`;
  if (name !== except && doc.classes.some((c) => c.name === name)) return `The level already has a class called ${name}.`;
  return undefined;
}

/** A class with its rules made consistent: only an owner that is the player can have the player produce or require it. */
function consistent(doc: LevelDoc, c: LevelClass): LevelClass {
  const player = playerSlot(doc);
  const given = player !== undefined && c.owners.includes(player);
  return c.playerMay === (c.playerMay && given) && c.required === (c.required && given) ? c : { ...c, playerMay: c.playerMay && given, required: c.required && given };
}

/** Placed units and buildings whose class the level no longer defines for their faction are removed (the parser would drop them). */
function dropOrphans(doc: LevelDoc, classes: readonly LevelClass[]): { doc: LevelDoc; removed: number } {
  const known = (owner: number, name: string): boolean => isStarterClass(name) || classes.some((c) => c.name === name && c.owners.includes(owner));
  const objects = doc.objects.filter((o) => o.type === 'field' || known(o.owner, o.class));
  const removed = doc.objects.length - objects.length;
  return { doc: removed ? { ...doc, objects, classes: [...classes] } : { ...doc, classes: [...classes] }, removed };
}

/** Placed things of the class (or of the class for one faction). */
export const classUsage = (doc: LevelDoc, name: string, owner?: number): number => doc.objects.filter((o) => o.type === 'unit' && o.class === name && (owner === undefined || o.owner === owner)).length;

/**
 * Makes the level's classes the ones the Designer holds: a class that is new gets `defaultOwner` and no rules, one that is still
 * there keeps its owners, flags and lock and takes the new parts and program, one that is gone is removed with what was placed of it.
 */
export function syncClasses(doc: LevelDoc, entries: readonly ClassEntry[], defaultOwner: number): { doc: LevelDoc; removed: number } {
  const classes: LevelClass[] = [];
  for (const e of entries.slice(0, LEVEL_CAPS.classes)) {
    if (classNameError({ ...doc, classes: [] }, e.name) || !e.parts.length || !e.parts.every((p) => p in PARTS)) continue;
    const old = doc.classes.find((c) => c.name === e.name);
    const base: LevelClass = old ?? { name: e.name, parts: [], program: '', owners: [defaultOwner], playerMay: false, required: false, lock: 'none' };
    classes.push(consistent(doc, { ...base, parts: [...e.parts], program: e.program }));
  }
  const same = classes.length === doc.classes.length && classes.every((c, i) => JSON.stringify(c) === JSON.stringify(doc.classes[i]));
  if (same) return { doc, removed: 0 };
  return dropOrphans(doc, classes);
}

export interface ClassPatch {
  owners?: number[];
  playerMay?: boolean;
  required?: boolean;
  lock?: LevelLock;
}

/** Changes who owns a class and its rules. Taking a faction out of `owners` removes what that faction had placed of it; `removed` counts those. */
export function patchClass(doc: LevelDoc, name: string, patch: ClassPatch): { doc: LevelDoc; removed: number; error?: string } {
  const c = doc.classes.find((o) => o.name === name);
  if (!c) return { doc, removed: 0, error: `No class ${name}.` };
  let owners = c.owners;
  if (patch.owners) {
    const slots = new Set(doc.factions.map((f) => f.slot));
    owners = [...new Set(patch.owners.filter((s) => slots.has(s)))].sort((a, b) => a - b);
    if (!owners.length) return { doc, removed: 0, error: 'A class needs at least one owning faction.' };
  }
  if (patch.lock !== undefined && !LOCKS.includes(patch.lock)) return { doc, removed: 0, error: 'Unknown lock.' };
  const next = consistent(doc, {
    ...c,
    owners,
    playerMay: patch.playerMay ?? c.playerMay,
    required: patch.required ?? c.required,
    lock: patch.lock ?? c.lock,
  });
  if (JSON.stringify(next) === JSON.stringify(c)) return { doc, removed: 0 };
  const classes = doc.classes.map((o) => (o === c ? next : o));
  return { ...dropOrphans(doc, classes) };
}

/** Removes a class and what was placed of it. */
export function removeClass(doc: LevelDoc, name: string): { doc: LevelDoc; removed: number } {
  if (!doc.classes.some((c) => c.name === name)) return { doc, removed: 0 };
  return dropOrphans(doc, doc.classes.filter((c) => c.name !== name));
}

// --- part limits ----------------------------------------------------------------------------------

export type LimitKind = 'chassis' | 'modules' | 'starters';

export const partKind = (id: string): 'chassis' | 'modules' => (PARTS[id]?.slot === 'chassis' ? 'chassis' : 'modules');

/** Every part id of a kind, in catalogue order (the full set a freshly enabled limit starts with). */
export const allPartIds = (kind: 'chassis' | 'modules'): string[] => Object.keys(PARTS).filter((id) => partKind(id) === kind);

/** Names of the starter classes (and the Wasp drone) a level may start the player with. */
export const STARTER_CHOICES: readonly string[] = [...STARTER_CLASSES, ...DRONE_PRESETS].map((c) => c.name);

const fullList = (kind: LimitKind): string[] => (kind === 'starters' ? [...STARTER_CHOICES] : allPartIds(kind));

function withLimits(doc: LevelDoc, limits: LevelLimits): LevelDoc {
  const { limits: _old, ...rest } = doc;
  const empty = limits.chassis === undefined && limits.modules === undefined && limits.starters === undefined;
  if (empty) return _old === undefined ? doc : rest;
  return { ...rest, limits };
}

/** Limiting a kind on starts it with everything allowed; off removes the limit (no limit on that kind). */
export function setLimitOn(doc: LevelDoc, kind: LimitKind, on: boolean): LevelDoc {
  const cur = doc.limits ?? {};
  if ((cur[kind] !== undefined) === on) return doc;
  const next: LevelLimits = { ...cur };
  if (on) next[kind] = fullList(kind);
  else delete next[kind];
  return withLimits(doc, next);
}

/** Allows or forbids some parts (or starter classes) of a limited kind; ignored for a kind with no limit. */
export function setLimitIds(doc: LevelDoc, kind: LimitKind, ids: readonly string[], allowed: boolean): LevelDoc {
  const list = doc.limits?.[kind];
  if (!list) return doc;
  const valid = new Set(fullList(kind));
  const set = new Set(list);
  for (const id of ids) {
    if (!valid.has(id)) continue;
    if (allowed) set.add(id);
    else set.delete(id);
  }
  const order = fullList(kind);
  const next = order.filter((id) => set.has(id));
  if (next.length === list.length && next.every((id, i) => id === list[i])) return doc;
  return withLimits(doc, { ...doc.limits, [kind]: next });
}

/** The first part a class uses that the limits forbid, or undefined. */
export function forbiddenPartOf(limits: LevelLimits | undefined, parts: readonly string[]): string | undefined {
  if (!limits) return undefined;
  for (const id of parts) {
    const list = limits[partKind(id)];
    if (list && !list.includes(id)) return id;
  }
  return undefined;
}

/**
 * A class the player owns whose parts are not locked (so the player may edit it) but which already uses a part outside the limits:
 * the player could never save a change to it, since an edit that keeps that part is refused.
 */
export function limitProblems(doc: LevelDoc): Problem[] {
  const player = playerSlot(doc);
  if (player === undefined || !doc.limits) return [];
  const out: Problem[] = [];
  for (const c of doc.classes) {
    if (!c.owners.includes(player) || c.lock === 'design' || c.lock === 'both') continue;
    const bad = forbiddenPartOf(doc.limits, c.parts);
    if (bad) out.push({ level: 'warning', text: `${c.name} can be changed by the player but uses ${PARTS[bad]?.name ?? bad}, which the part limits forbid: the player could never save a change to it. Lock its design, allow the part, or change the class.`, go: { tab: 'rules', rules: 'classes' } });
  }
  return out;
}

/** Problems of the Level rules tab, for the Problems list. */
export const ruleProblems = (doc: LevelDoc): Problem[] => [...conditionProblems(doc), ...limitProblems(doc)];

/** Whole seconds into the day as a label: sunrise, midday, dusk, night. */
export function timeLabel(seconds: number): string {
  const s = Math.round(seconds);
  const part = s < 14 ? 'sunrise' : s < 70 ? 'daytime' : s < 84 ? 'dusk' : 'night';
  return `${s} s (${part})`;
}
