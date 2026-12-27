import { DRONE_PRESETS, NEUTRAL_CLASS, STARTER_CLASSES } from '../game/content';
import { cleanPortrait } from '../game/campaignMedia';
import { DEFAULT_BOT_LEVEL, parseBotLevel } from '../game/difficulty';
import { FEATURES, FeatureKind } from '../game/features';
import { PARTS } from '../game/parts';
import { Sky } from '../game/power';
import { DAY_LENGTH, MAX_LIQUID_DEPTH, MAX_UNITS_PER_PLAYER, MAX_TERRAIN_HEIGHT, RESOURCE_PATCH_AMOUNT } from '../game/rules';
import { LIMITS, TICK_RATE } from '../net/protocol';
import {
  FACTION_KINDS,
  FEATURE_NAMES,
  LEVEL_FORMAT,
  LEVEL_VERSION,
  LOCKS,
  type FactionKind,
  type FactionStart,
  type FeatureName,
  type LevelBot,
  type LevelClass,
  type LevelClimate,
  type LevelCondition,
  type LevelDoc,
  type LevelFaction,
  type LevelFeature,
  type LevelLimits,
  type LevelMarker,
  type LevelObject,
  type LevelPath,
  type LevelPoint,
  type LevelRegion,
  type LevelString,
  type LevelTerrain,
  type ParsedLevel,
} from './types';

/**
 * Hard caps on a level document. A level file is untrusted input (one day it will be shared between players):
 * anything over a cap is trimmed with a warning, or (map size, no player) refused.
 */
export const LEVEL_CAPS = {
  /** Map size, tiles each way. */
  minSize: 24,
  maxSize: 192,
  /** A faction slot is 0 (neutral) to this. */
  maxSlot: 8,
  features: 2048,
  /** Resource fields, units and buildings together. */
  objects: 4096,
  regions: 128,
  markers: 256,
  paths: 64,
  pathPoints: 256,
  classes: 64,
  strings: 512,
  /** Entries in each of the part limit lists. */
  limitEntries: 256,
  /** Names in a `destroy-named` condition. */
  conditionNames: 64,
  /** Characters of a name (region, marker, path, object, string key use `keyLength`). */
  nameLength: 32,
  keyLength: 40,
  /** A faction, class or level name. */
  titleLength: 24,
  levelNameLength: 60,
  /** Lines of briefing text and the characters of each. */
  briefingLines: 40,
  lineLength: 1000,
  speakerLength: 40,
  /** Entries of the speaker portrait table. */
  speakers: 64,
  textLength: 2000,
  /** A class's flow program, characters (the same cap as a program sent over the wire). */
  programLength: LIMITS.sourceLength,
  partsPerClass: LIMITS.partsPerClass,
  /** The size of the `triggers` value, counted roughly in characters of JSON, and its nesting depth. */
  triggerSize: 262_144,
  triggerDepth: 32,
  /** The most matter a faction starts with, and the most a field or cargo holds. */
  matter: 1_000_000,
  amount: 0xffff,
  maxSeed: 0x7fffffff,
} as const;

/** Names of things scripts refer to: letters, digits and underscores, starting with a letter. */
export const LEVEL_NAME = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const STRING_KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const TERRAIN_ROW = /^[0-9a-i]+$/;
const DEFAULT_COLOURS = [0x8a8f98, 0x4ea1ff, 0xff6b5b, 0x5bd68a, 0xf5c542, 0xc77dff, 0x4fd1c5, 0xff9f43];
const SKY_NAMES: Readonly<Record<string, true>> = { dry: true, clear: true, rain: true, storm: true, heat: true, heatwave: true, dust: true, mist: true };

/** The names a class cannot take: the starter, drone and neutral classes every faction may use. */
const BUILT_IN_CLASS_NAMES: ReadonlySet<string> = new Set([...STARTER_CLASSES, ...DRONE_PRESETS, NEUTRAL_CLASS].map((c) => c.name));

/** The vocabulary of `Sky` is needed by `build.ts`; this keeps the names in one place. */
export const SKY_BY_NAME: Readonly<Record<string, Sky>> = { dry: Sky.Dry, clear: Sky.Dry, rain: Sky.Rain, storm: Sky.Storm, heat: Sky.Heat, heatwave: Sky.Heat, dust: Sky.Dust, mist: Sky.Mist };

/** Names of the five feature kinds in `FeatureKind` order, and back. */
export const FEATURE_KIND_OF: Readonly<Record<FeatureName, number>> = {
  vent: FeatureKind.Vent,
  shack: FeatureKind.Shack,
  tank: FeatureKind.Tank,
  hall: FeatureKind.Hall,
  ruin: FeatureKind.Ruin,
};

const rec = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const whole = (v: unknown, lo: number, hi: number, fallback: number): number => (isNum(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback);
const lines = (v: unknown, max: number, each: number): string[] => (Array.isArray(v) ? v.slice(0, max).map((s) => text(s, each)).filter(Boolean) : []);

/**
 * Reads a level document from untrusted JSON. Bad parts are dropped with a warning (the document is still
 * returned); only a level that cannot be played (not a level file, bad terrain, no player faction) comes back
 * with `errors` and no `doc`. Never throws.
 */
export function parseLevel(json: unknown): ParsedLevel {
  const warnings: string[] = [];
  const errors: string[] = [];
  try {
    const doc = read(json, warnings, errors);
    return errors.length || !doc ? { warnings, errors } : { doc, warnings, errors };
  } catch (err) {
    // Every access below is guarded, so this is a last net, not a way of working.
    errors.push(`The level could not be read: ${err instanceof Error ? err.message : String(err)}`);
    return { warnings, errors };
  }
}

function read(json: unknown, warnings: string[], errors: string[]): LevelDoc | undefined {
  const root = rec(json);
  if (!root) {
    errors.push('A level must be a JSON object.');
    return undefined;
  }
  if (root.format !== LEVEL_FORMAT) {
    errors.push(`Not a ${LEVEL_FORMAT} file (the older campaign map format has to be migrated first).`);
    return undefined;
  }
  if (!isNum(root.version) || root.version > LEVEL_VERSION || root.version < 1) {
    errors.push(`Unsupported level version ${String(root.version)} (this build reads version ${LEVEL_VERSION}).`);
    return undefined;
  }
  const terrain = readTerrain(root.terrain, errors);
  if (!terrain) return undefined;
  const { width, height } = terrain;
  const inMap = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height;
  const point = (v: unknown): LevelPoint | undefined => {
    const p = rec(v);
    return p && isNum(p.x) && isNum(p.y) && inMap(Math.round(p.x), Math.round(p.y)) ? { x: Math.round(p.x), y: Math.round(p.y) } : undefined;
  };

  const meta = rec(root.meta) ?? {};
  const brief = rec(meta.briefing) ?? {};
  const levelName = text(meta.name, LEVEL_CAPS.levelNameLength) || 'Untitled level';

  const factions = readFactions(root.factions, point, warnings);
  if (!factions.some((f) => f.kind === 'player')) {
    errors.push('A level needs one player faction.');
    return undefined;
  }
  const slots = new Set(factions.map((f) => f.slot));
  slots.add(0); // the neutral owner always exists

  const features: LevelFeature[] = [];
  if (Array.isArray(root.features)) {
    if (root.features.length > LEVEL_CAPS.features) warnings.push(`features: only the first ${LEVEL_CAPS.features} are kept.`);
    for (const raw of root.features.slice(0, LEVEL_CAPS.features)) {
      const f = rec(raw);
      const kind = f?.kind as FeatureName;
      const size = FEATURE_NAMES.includes(kind) ? FEATURES[FEATURE_KIND_OF[kind]].size : 0;
      if (!f || !size || !isNum(f.x) || !isNum(f.y)) {
        warnings.push('features: an entry without a known kind (vent, shack, tank, hall, ruin) and a tile is dropped.');
        continue;
      }
      const x = Math.round(f.x);
      const y = Math.round(f.y);
      if (!inMap(x, y) || !inMap(x + size - 1, y + size - 1)) {
        warnings.push(`features: a ${kind} at ${x},${y} is off the map; dropped.`);
        continue;
      }
      features.push({ kind, x, y });
    }
  }

  const names = new Set<string>();
  const regions = readNamed<LevelRegion>(root.regions, 'regions', LEVEL_CAPS.regions, warnings, (r, name) => {
    if (!isNum(r.x) || !isNum(r.y) || !isNum(r.w) || !isNum(r.h)) return undefined;
    const x = Math.round(r.x);
    const y = Math.round(r.y);
    if (!inMap(x, y)) return undefined;
    return { name, x, y, w: Math.max(1, Math.min(width - x, Math.round(r.w))), h: Math.max(1, Math.min(height - y, Math.round(r.h))) };
  });
  const markers = readNamed<LevelMarker>(root.markers, 'markers', LEVEL_CAPS.markers, warnings, (m, name) => {
    const p = point(m);
    return p ? { name, x: p.x, y: p.y } : undefined;
  });
  const paths = readNamed<LevelPath>(root.paths, 'paths', LEVEL_CAPS.paths, warnings, (p, name) => {
    const pts = Array.isArray(p.points) ? p.points.slice(0, LEVEL_CAPS.pathPoints).map(point).filter((q): q is LevelPoint => q !== undefined) : [];
    return pts.length ? { name, points: pts } : undefined;
  });

  const classes = readClasses(root.classes, slots, factions, warnings);
  const objects = readObjects(root.objects, slots, classes, point, names, warnings);

  const limits = readLimits(root.limits, warnings);
  const climate = readClimate(root.climate, warnings);
  let unitCap: number | undefined;
  if (root.unitCap !== undefined) {
    if (isNum(root.unitCap)) {
      unitCap = whole(root.unitCap, 1, MAX_UNITS_PER_PLAYER, MAX_UNITS_PER_PLAYER);
      if (unitCap !== root.unitCap) warnings.push(`unitCap must be 1 to ${MAX_UNITS_PER_PLAYER}; using ${unitCap}.`);
      if (unitCap === MAX_UNITS_PER_PLAYER) unitCap = undefined;
    } else warnings.push('unitCap must be a number; ignoring it.');
  }
  const objectNames = new Map<string, string>();
  for (const o of objects) if (o.type === 'unit' && o.name) objectNames.set(o.name.toLowerCase(), o.name);
  const victory = readCondition('victory', root.victory, objectNames, regions, warnings);
  const defeat = readCondition('defeat', root.defeat, objectNames, regions, warnings);

  const doc: LevelDoc = {
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    seed: whole(root.seed, 0, LEVEL_CAPS.maxSeed, 0x5eed),
    meta: {
      name: levelName,
      ...(text(meta.description, 300) && { description: text(meta.description, 300) }),
      briefing: {
        title: text(brief.title, 80) || levelName,
        story: lines(brief.story, LEVEL_CAPS.briefingLines, LEVEL_CAPS.lineLength),
        objectives: lines(brief.objectives, LEVEL_CAPS.briefingLines, LEVEL_CAPS.lineLength),
        tips: lines(brief.tips, LEVEL_CAPS.briefingLines, LEVEL_CAPS.lineLength),
      },
    },
    terrain,
    features,
    factions,
    objects,
    regions,
    markers,
    paths,
    classes,
    ...(limits && { limits }),
    ...(unitCap !== undefined && { unitCap }),
    ...(climate && { climate }),
    fog: root.fog === undefined ? true : root.fog === true,
    victory,
    defeat,
    triggers: readTriggers(root.triggers, warnings),
    strings: readStrings(root.strings, warnings),
    ...speakers(root.speakers, warnings),
  };
  return doc;
}

function readTerrain(v: unknown, errors: string[]): LevelTerrain | undefined {
  const t = rec(v);
  const rows = Array.isArray(t?.rows) ? t.rows : undefined;
  const { minSize, maxSize } = LEVEL_CAPS;
  const width = typeof rows?.[0] === 'string' ? rows[0].length : 0;
  if (!rows || rows.length < minSize || rows.length > maxSize || width < minSize || width > maxSize) {
    errors.push(`terrain.rows must be ${minSize}-${maxSize} rows of ${minSize}-${maxSize} characters.`);
    return undefined;
  }
  for (const row of rows) {
    if (typeof row !== 'string' || row.length !== width || !TERRAIN_ROW.test(row)) {
      errors.push(`terrain.rows must all be ${width} characters long, using 0-9 (open ground and rock up to ${MAX_TERRAIN_HEIGHT}) and a-i (liquid depth 1-${MAX_LIQUID_DEPTH}).`);
      return undefined;
    }
  }
  return { width, height: rows.length, rows: rows as string[] };
}

function readColour(v: unknown, fallback: number): number {
  if (isNum(v)) return Math.min(0xffffff, Math.max(0, Math.round(v)));
  if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) return parseInt(v.slice(1), 16);
  return fallback;
}

function readFactions(v: unknown, point: (v: unknown) => LevelPoint | undefined, warnings: string[]): LevelFaction[] {
  const out: LevelFaction[] = [];
  const raw = Array.isArray(v) ? v.slice(0, LEVEL_CAPS.maxSlot + 1) : [];
  if (Array.isArray(v) && v.length > raw.length) warnings.push(`factions: only the first ${raw.length} are kept.`);
  let hasPlayer = false;
  for (const item of raw) {
    const f = rec(item);
    if (!f || !isNum(f.slot) || !Number.isInteger(f.slot) || f.slot < 0 || f.slot > LEVEL_CAPS.maxSlot) {
      warnings.push(`factions: an entry needs a whole "slot" from 0 to ${LEVEL_CAPS.maxSlot}; dropped.`);
      continue;
    }
    const slot = f.slot;
    if (out.some((o) => o.slot === slot)) {
      warnings.push(`factions: slot ${slot} is used twice; the second is dropped.`);
      continue;
    }
    let kind: FactionKind = FACTION_KINDS.includes(f.kind as FactionKind) ? (f.kind as FactionKind) : 'scripted';
    if (slot === 0 && kind !== 'neutral') {
      warnings.push('factions: slot 0 is the neutral faction; its kind is set to neutral.');
      kind = 'neutral';
    }
    if (kind === 'player') {
      if (hasPlayer) {
        warnings.push(`factions: a level has exactly one player; slot ${slot} is dropped.`);
        continue;
      }
      hasPlayer = true;
    }
    let start: FactionStart = { type: 'none' };
    const s = rec(f.start);
    if (s && (s.type === 'drop' || s.type === 'base')) {
      const p = point(s);
      if (p && kind !== 'neutral') start = { type: s.type, x: p.x, y: p.y };
      else if (kind === 'neutral') warnings.push(`factions: a neutral faction has no start (slot ${slot}); using none.`);
      else warnings.push(`factions: the "${s.type}" start of slot ${slot} needs a tile on the map; using none.`);
    } else if (s && s.type !== 'none') warnings.push(`factions: the start of slot ${slot} must be drop, base or none; using none.`);
    const faction: LevelFaction = {
      slot,
      name: text(f.name, LEVEL_CAPS.titleLength) || (kind === 'neutral' ? 'Neutral' : `Faction ${slot}`),
      colour: readColour(f.colour, DEFAULT_COLOURS[slot === 0 ? 0 : 1 + ((slot - 1) % (DEFAULT_COLOURS.length - 1))]),
      kind,
      team: whole(f.team, 0, LEVEL_CAPS.maxSlot, 0),
      matter: whole(f.matter, 0, LEVEL_CAPS.matter, 0),
      start,
    };
    if (kind === 'bot') {
      const b = rec(f.bot) ?? {};
      const home = b.home === undefined ? undefined : point(b.home);
      if (b.home !== undefined && !home) warnings.push(`factions: the home tile of slot ${slot} is off the map; ignored.`);
      const bot: LevelBot = {
        skill: parseBotLevel(b.skill, DEFAULT_BOT_LEVEL),
        pace: isNum(b.pace) ? Math.min(8, Math.max(0.25, b.pace)) : 1,
        ...(home && { home }),
      };
      faction.bot = bot;
    }
    out.push(faction);
  }
  return out;
}

/** Regions, markers and paths: a list of named things, names unique (ignoring case) within the list. */
function readNamed<T extends { name: string }>(v: unknown, what: string, cap: number, warnings: string[], make: (r: Record<string, unknown>, name: string) => T | undefined): T[] {
  const out: T[] = [];
  if (!Array.isArray(v)) return out;
  if (v.length > cap) warnings.push(`${what}: only the first ${cap} are kept.`);
  const seen = new Set<string>();
  for (const item of v.slice(0, cap)) {
    const r = rec(item);
    const name = typeof r?.name === 'string' ? r.name.trim() : '';
    if (!r || !LEVEL_NAME.test(name)) {
      warnings.push(`${what}: a name is letters, digits and underscores starting with a letter (up to ${LEVEL_CAPS.nameLength}); an entry without one is dropped.`);
      continue;
    }
    if (seen.has(name.toLowerCase())) {
      warnings.push(`${what}: "${name}" is used twice; the second is dropped.`);
      continue;
    }
    const made = make(r, name);
    if (!made) {
      warnings.push(`${what}: "${name}" has no valid position on the map; dropped.`);
      continue;
    }
    seen.add(name.toLowerCase());
    out.push(made);
  }
  return out;
}

function readClasses(v: unknown, slots: ReadonlySet<number>, factions: readonly LevelFaction[], warnings: string[]): LevelClass[] {
  const out: LevelClass[] = [];
  if (!Array.isArray(v)) return out;
  if (v.length > LEVEL_CAPS.classes) warnings.push(`classes: only the first ${LEVEL_CAPS.classes} are kept.`);
  const player = factions.find((f) => f.kind === 'player')?.slot;
  for (const item of v.slice(0, LEVEL_CAPS.classes)) {
    const c = rec(item);
    const name = text(c?.name, LEVEL_CAPS.titleLength + 1);
    if (!c || !name || name.length > LEVEL_CAPS.titleLength) {
      warnings.push(`classes: a class needs a name of 1-${LEVEL_CAPS.titleLength} characters; dropped.`);
      continue;
    }
    if (BUILT_IN_CLASS_NAMES.has(name) || out.some((o) => o.name === name)) {
      warnings.push(`classes: "${name}" is a starter class name or is used twice; dropped.`);
      continue;
    }
    const parts = Array.isArray(c.parts) ? c.parts : [];
    if (!parts.length || parts.length > LEVEL_CAPS.partsPerClass || !parts.every((p) => typeof p === 'string' && p in PARTS)) {
      warnings.push(`classes: "${name}" needs 1-${LEVEL_CAPS.partsPerClass} known part ids; dropped.`);
      continue;
    }
    let program = '';
    if (typeof c.program === 'string') {
      if (c.program.length <= LEVEL_CAPS.programLength) program = c.program;
      else warnings.push(`classes: the program of "${name}" is over ${LEVEL_CAPS.programLength} characters; dropped.`);
    }
    const owners = Array.isArray(c.owners) ? [...new Set(c.owners.filter((o): o is number => isNum(o) && Number.isInteger(o) && slots.has(o)))] : [];
    if (!owners.length) warnings.push(`classes: "${name}" has no owner faction that exists in this level.`);
    out.push({
      name,
      parts: parts as string[],
      program,
      owners,
      playerMay: c.playerMay === true && player !== undefined && owners.includes(player),
      required: c.required === true && player !== undefined && owners.includes(player),
      lock: LOCKS.includes(c.lock as (typeof LOCKS)[number]) ? (c.lock as (typeof LOCKS)[number]) : 'none',
    });
  }
  return out;
}

function readObjects(
  v: unknown,
  slots: ReadonlySet<number>,
  classes: readonly LevelClass[],
  point: (v: unknown) => LevelPoint | undefined,
  names: Set<string>,
  warnings: string[],
): LevelObject[] {
  const out: LevelObject[] = [];
  if (!Array.isArray(v)) return out;
  if (v.length > LEVEL_CAPS.objects) warnings.push(`objects: only the first ${LEVEL_CAPS.objects} are kept.`);
  for (const item of v.slice(0, LEVEL_CAPS.objects)) {
    const o = rec(item);
    const p = point(o);
    if (!o || !p) {
      warnings.push('objects: an entry without a tile on the map is dropped.');
      continue;
    }
    if (o.type === 'field' || (o.type === undefined && o.amount !== undefined)) {
      out.push({ type: 'field', x: p.x, y: p.y, amount: whole(o.amount, 1, LEVEL_CAPS.amount, RESOURCE_PATCH_AMOUNT) });
      continue;
    }
    const owner = o.owner;
    const cls = text(o.class, LEVEL_CAPS.titleLength + 1);
    if (typeof owner !== 'number' || !slots.has(owner)) {
      warnings.push(`objects: a "${cls}" belongs to faction ${String(owner)}, which does not exist; dropped.`);
      continue;
    }
    const known = BUILT_IN_CLASS_NAMES.has(cls) || classes.some((c) => c.name === cls && c.owners.includes(owner));
    if (!known) {
      warnings.push(`objects: "${cls}" is neither a starter class nor a class of faction ${owner}; dropped.`);
      continue;
    }
    const placed: LevelObject = { type: 'unit', owner, class: cls, x: p.x, y: p.y, hp: whole(o.hp, 1, 100, 100), energy: whole(o.energy, 0, 100, 100) };
    if (o.site === true) placed.site = true;
    if (o.cargo !== undefined) placed.cargo = whole(o.cargo, 0, LEVEL_CAPS.amount, 0);
    if (typeof o.name === 'string' && o.name.trim()) {
      const name = o.name.trim();
      if (!LEVEL_NAME.test(name)) warnings.push(`objects: the name "${name.slice(0, 40)}" is not valid (letters, digits, underscores); the object is kept without it.`);
      else if (names.has(name.toLowerCase())) warnings.push(`objects: the name "${name}" is used twice; the second object is kept without it.`);
      else {
        names.add(name.toLowerCase());
        placed.name = name;
        if (o.showName === true) placed.showName = true;
      }
    }
    out.push(placed);
  }
  return out;
}

/** Campaign defaults under a level's own limits: a key the level sets replaces the default's; the rest is kept. */
export function mergeLimits(base: LevelLimits | undefined, own: LevelLimits | undefined): LevelLimits | undefined {
  if (!base) return own;
  if (!own) return base;
  return { ...base, ...own };
}

/** Reads a `limits` object (a level's, or a campaign's defaults); problems become warnings. */
export function readLimits(v: unknown, warnings: string[]): LevelLimits | undefined {
  if (v === undefined) return undefined;
  const l = rec(v);
  if (!l) {
    warnings.push('limits must be an object; ignoring it.');
    return undefined;
  }
  const out: LevelLimits = {};
  const list = (key: 'chassis' | 'modules', known: (id: string) => boolean): void => {
    if (l[key] === undefined) return;
    if (!Array.isArray(l[key])) return void warnings.push(`limits.${key} must be a list; ignoring it.`);
    const ids = [...new Set((l[key] as unknown[]).slice(0, LEVEL_CAPS.limitEntries).filter((id): id is string => typeof id === 'string'))];
    const good = ids.filter(known);
    if (good.length !== ids.length) warnings.push(`limits.${key}: unknown names are dropped.`);
    out[key] = good;
  };
  list('chassis', (id) => id in PARTS);
  list('modules', (id) => id in PARTS);
  if (l.starters !== undefined) {
    if (Array.isArray(l.starters)) {
      const names = [...new Set(l.starters.slice(0, LEVEL_CAPS.limitEntries).filter((n): n is string => typeof n === 'string'))];
      const good = names.filter((n) => BUILT_IN_CLASS_NAMES.has(n));
      if (good.length !== names.length) warnings.push('limits.starters: unknown class names are dropped.');
      out.starters = good;
    } else warnings.push('limits.starters must be a list; ignoring it.');
  }
  if (l.counts !== undefined) {
    const c = rec(l.counts);
    if (!c) warnings.push('limits.counts must be an object; ignoring it.');
    else {
      const counts: Record<string, number> = {};
      let dropped = false;
      for (const [id, n] of Object.entries(c).slice(0, LEVEL_CAPS.limitEntries)) {
        if (id in PARTS && typeof n === 'number' && Number.isFinite(n) && n >= 0) counts[id] = Math.min(64, Math.floor(n));
        else dropped = true;
      }
      if (dropped || Object.keys(c).length > LEVEL_CAPS.limitEntries) warnings.push('limits.counts: unknown parts and bad numbers are dropped.');
      if (Object.keys(counts).length) out.counts = counts;
    }
  }
  if (l.designs !== undefined) {
    if (typeof l.designs === 'number' && Number.isFinite(l.designs) && l.designs >= 0) out.designs = Math.min(64, Math.floor(l.designs));
    else warnings.push('limits.designs must be a number; ignoring it.');
  }
  return Object.keys(out).length ? out : undefined;
}

function readClimate(v: unknown, warnings: string[]): LevelClimate | undefined {
  if (v === undefined) return undefined;
  const c = rec(v);
  if (!c) {
    warnings.push('climate must be an object; ignoring it.');
    return undefined;
  }
  const out: LevelClimate = {};
  if (c.skies !== undefined) {
    const names = Array.isArray(c.skies) ? c.skies.slice(0, 64).map((s) => text(s, 20).toLowerCase()) : [];
    const good = names.filter((n) => n in SKY_NAMES);
    if (good.length !== names.length || !names.length) warnings.push(`climate.skies must list weather names (${Object.keys(SKY_NAMES).join(', ')}); unknown ones are dropped.`);
    if (good.length) out.skies = good;
  }
  if (c.spellSeconds !== undefined) {
    if (isNum(c.spellSeconds)) out.spellSeconds = whole(c.spellSeconds, 10, 1800, 180);
    else warnings.push('climate.spellSeconds must be a number; ignoring it.');
  }
  for (const key of ['windMin', 'windMax', 'solarMin', 'solarMax'] as const) {
    if (c[key] === undefined) continue;
    if (isNum(c[key])) out[key] = whole(c[key], 0, 100, 0);
    else warnings.push(`climate.${key} must be a number; ignoring it.`);
  }
  for (const key of ['lightMin', 'lightMax'] as const) {
    if (c[key] === undefined) continue;
    if (isNum(c[key])) out[key] = whole(c[key], 0, 100, 0);
    else warnings.push(`climate.${key} must be a number; ignoring it.`);
  }
  if (c.startTime !== undefined) {
    if (isNum(c.startTime)) out.startTime = whole(c.startTime, 0, DAY_LENGTH / TICK_RATE - 1, 0);
    else warnings.push('climate.startTime must be a number of seconds; ignoring it.');
  }
  if (c.dayCycle !== undefined) {
    if (typeof c.dayCycle === 'boolean') {
      if (!c.dayCycle) out.dayCycle = false;
    } else warnings.push('climate.dayCycle must be true or false; ignoring it.');
  }
  if (c.startSky !== undefined) {
    const name = typeof c.startSky === 'string' ? c.startSky.toLowerCase() : '';
    if (name in SKY_NAMES) out.startSky = name;
    else warnings.push(`climate.startSky must be one of ${Object.keys(SKY_NAMES).join(', ')}; ignoring it.`);
  }
  for (const [lo, hi] of [['windMin', 'windMax'], ['solarMin', 'solarMax'], ['lightMin', 'lightMax']] as const) {
    if (out[lo] !== undefined && out[hi] !== undefined && out[lo]! > out[hi]!) {
      warnings.push(`climate.${lo} is above ${hi}; swapping them.`);
      [out[lo], out[hi]] = [out[hi], out[lo]];
    }
  }
  return Object.keys(out).length ? out : undefined;
}

function readCondition(what: 'victory' | 'defeat', v: unknown, objectNames: ReadonlyMap<string, string>, regions: readonly LevelRegion[], warnings: string[]): LevelCondition {
  const fallback: LevelCondition = { type: 'eliminate' };
  if (v === undefined) return fallback;
  const c = rec(v);
  switch (c?.type) {
    case 'eliminate':
    case 'script':
      return { type: c.type };
    case 'survive': {
      if (isNum(c.seconds) && c.seconds >= 1) return { type: 'survive', seconds: whole(c.seconds, 1, 86_400, 600) };
      break;
    }
    case 'destroy-named': {
      const wanted = Array.isArray(c.names) ? c.names.slice(0, LEVEL_CAPS.conditionNames).filter((n): n is string => typeof n === 'string') : [];
      // Names match ignoring case; the document's own spelling of the object is kept.
      const names = wanted.flatMap((n) => objectNames.get(n.toLowerCase()) ?? []);
      if (names.length !== wanted.length) warnings.push(`${what}: destroy-named lists objects that do not exist; they are dropped.`);
      if (names.length) return { type: 'destroy-named', names };
      break;
    }
    case 'reach-region': {
      const wanted = typeof c.region === 'string' ? c.region.toLowerCase() : '';
      const region = regions.find((r) => r.name.toLowerCase() === wanted);
      if (region) return isNum(c.hold) && c.hold >= 1 ? { type: 'reach-region', region: region.name, hold: whole(c.hold, 1, 3600, 1) } : { type: 'reach-region', region: region.name };
      warnings.push(`${what}: reach-region names a region that does not exist.`);
      return fallback;
    }
    default:
      warnings.push(`${what}: type must be eliminate, survive, destroy-named, reach-region or script; using eliminate.`);
      return fallback;
  }
  warnings.push(`${what}: the "${String(c?.type)}" condition is incomplete; using eliminate.`);
  return fallback;
}

/** Copies a JSON value, refusing anything that is not plain JSON, too deep or too big. Returns undefined when refused. */
function cloneJson(v: unknown, budget: { left: number }, depth: number): { value: unknown } | undefined {
  if (depth > LEVEL_CAPS.triggerDepth) return undefined;
  if (v === null || typeof v === 'boolean') return (budget.left -= 5) >= 0 ? { value: v } : undefined;
  if (typeof v === 'number') return Number.isFinite(v) && (budget.left -= 8) >= 0 ? { value: v } : undefined;
  if (typeof v === 'string') return (budget.left -= v.length + 2) >= 0 ? { value: v } : undefined;
  if (Array.isArray(v)) {
    const out: unknown[] = [];
    budget.left -= 2;
    for (const item of v) {
      const c = cloneJson(item, budget, depth + 1);
      if (!c) return undefined;
      out.push(c.value);
      if ((budget.left -= 1) < 0) return undefined;
    }
    return { value: out };
  }
  const o = rec(v);
  if (!o) return undefined;
  const out: Record<string, unknown> = {};
  budget.left -= 2;
  for (const key of Object.keys(o)) {
    if (key === '__proto__') continue;
    const c = cloneJson(o[key], budget, depth + 1);
    if (!c) return undefined;
    out[key] = c.value;
    if ((budget.left -= key.length + 4) < 0) return undefined;
  }
  return { value: out };
}

function readTriggers(v: unknown, warnings: string[]): unknown {
  if (v === undefined) return [];
  const cloned = cloneJson(v, { left: LEVEL_CAPS.triggerSize }, 0);
  if (!cloned) {
    warnings.push(`triggers must be plain JSON of at most about ${LEVEL_CAPS.triggerSize} characters and ${LEVEL_CAPS.triggerDepth} levels deep; they are dropped.`);
    return [];
  }
  return cloned.value;
}

const portraitWarning = (what: string): string =>
  `${what} has a portrait that is not an image file name in the campaign's images folder (png, jpg or webp; no addresses or folders) or a shipped portrait; dropped.`;

/** The speaker portrait table as `{ speakers }`, or nothing when it is empty. */
function speakers(v: unknown, warnings: string[]): { speakers?: Record<string, string> } {
  if (v === undefined) return {};
  const s = rec(v);
  if (!s) {
    warnings.push('speakers must be an object of speaker name to portrait; ignoring it.');
    return {};
  }
  const out: Record<string, string> = {};
  let n = 0;
  for (const name of Object.keys(s)) {
    if (!name.trim() || name.length > LEVEL_CAPS.speakerLength) {
      warnings.push(`speakers: "${name.slice(0, 40)}" is not a speaker name of 1 to ${LEVEL_CAPS.speakerLength} characters; dropped.`);
      continue;
    }
    if (++n > LEVEL_CAPS.speakers) {
      warnings.push(`speakers: only the first ${LEVEL_CAPS.speakers} are kept.`);
      break;
    }
    const p = cleanPortrait(s[name]);
    if (p) out[name] = p;
    else warnings.push(portraitWarning(`speakers: "${name.slice(0, 40)}"`));
  }
  return Object.keys(out).length ? { speakers: out } : {};
}

/** A string's recording, if it is well formed. */
export function cleanVoice(v: unknown): LevelString['voice'] {
  const e = rec(v);
  if (!e || typeof e.tag !== 'string' || !VOICE_TAG.test(e.tag) || typeof e.ms !== 'number' || !Number.isInteger(e.ms) || e.ms < 100 || e.ms > 60_000) return undefined;
  return { tag: e.tag, ms: e.ms };
}

const VOICE_TAG = /^[a-z0-9][a-z0-9._-]{0,79}$/;

function readStrings(v: unknown, warnings: string[]): Record<string, LevelString> {
  const out: Record<string, LevelString> = {};
  const s = rec(v);
  if (v !== undefined && !s) warnings.push('strings must be an object; ignoring it.');
  if (!s) return out;
  let n = 0;
  for (const key of Object.keys(s)) {
    const e = rec(s[key]);
    if (!STRING_KEY.test(key) || !e || typeof e.text !== 'string') {
      warnings.push(`strings: "${key.slice(0, 40)}" needs a key of letters, digits and underscores and a "text"; dropped.`);
      continue;
    }
    if (++n > LEVEL_CAPS.strings) {
      warnings.push(`strings: only the first ${LEVEL_CAPS.strings} are kept.`);
      break;
    }
    const line: LevelString = { speaker: text(e.speaker, LEVEL_CAPS.speakerLength), text: e.text.slice(0, LEVEL_CAPS.textLength) };
    if (e.portrait !== undefined) {
      const p = cleanPortrait(e.portrait);
      if (p) line.portrait = p;
      else warnings.push(portraitWarning(`strings: "${key.slice(0, 40)}"`));
    }
    if (e.help !== undefined) {
      const help = text(e.help, LEVEL_CAPS.textLength);
      if (help) line.help = help;
      else warnings.push(`strings: "${key.slice(0, 40)}": "help" must be text; dropped.`);
    }
    if (e.voice !== undefined) {
      const voice = cleanVoice(e.voice);
      if (voice) line.voice = voice;
      else warnings.push(`strings: "${key.slice(0, 40)}": "voice" needs a "tag" (a sound tag of small letters, digits, dots, hyphens and underscores) and "ms" (a whole number from 100 to 60000); dropped.`);
    }
    out[key] = line;
  }
  return out;
}
