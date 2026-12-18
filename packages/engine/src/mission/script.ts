import { DRONE_PRESETS, NEUTRAL_CLASS, STARTER_CLASSES } from '../game/content';
import type { LevelDoc } from '../level/types';

/*
 * The stored form of a level's mission script, and the names it may use. `LevelDoc.triggers` stays an opaque JSON
 * value to the level package; this file gives it a meaning:
 *
 *   { "script": "<flow text>", "triggers": [{ "name", "enabled", "once" }], "objectives": [{ "key", "text", "state" }] }
 *
 * The script is one program in the flow text form (`let` variables and `on(Event, { settings }, () => { ... })` handlers).
 * The Nth handler of the script is the Nth entry of `triggers`. Anything else (an old empty array) means no mission.
 */

export const MISSION_CAPS = {
  scriptLength: 65_536,
  triggers: 64,
  objectives: 32,
  nameLength: 32,
  textLength: 200,
} as const;

export const OBJECTIVE_STATES = ['hidden', 'shown', 'done', 'failed'] as const;
export type ObjectiveState = (typeof OBJECTIVE_STATES)[number];

export interface TriggerMeta {
  readonly name: string;
  /** Armed when the match starts. */
  readonly enabled: boolean;
  /** Disarms itself the moment it fires (`enable(T_X)` arms it again). */
  readonly once: boolean;
}

export interface ObjectiveDef {
  readonly key: string;
  readonly text: string;
  /** State at the start of the match. */
  readonly state: ObjectiveState;
}

export interface MissionScript {
  readonly script: string;
  readonly triggers: readonly TriggerMeta[];
  readonly objectives: readonly ObjectiveDef[];
}

const NAME = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const rec = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);

/** Reads `LevelDoc.triggers` tolerantly: bad parts are dropped and reported, never thrown. */
export function readMissionScript(value: unknown): { mission: MissionScript; problems: string[] } {
  const problems: string[] = [];
  const empty: MissionScript = { script: '', triggers: [], objectives: [] };
  if (Array.isArray(value) && value.length === 0) return { mission: empty, problems };
  const o = rec(value);
  if (!o) {
    if (value !== undefined) problems.push('The level has triggers in a form this version does not run; there is no mission script.');
    return { mission: empty, problems };
  }
  const script = typeof o.script === 'string' ? o.script.slice(0, MISSION_CAPS.scriptLength) : '';
  if (typeof o.script === 'string' && o.script.length > MISSION_CAPS.scriptLength) problems.push(`The script is longer than ${MISSION_CAPS.scriptLength} characters; the rest is cut off.`);
  const triggers: TriggerMeta[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(o.triggers) ? o.triggers.slice(0, MISSION_CAPS.triggers) : []) {
    const t = rec(raw);
    const name = typeof t?.name === 'string' && NAME.test(t.name) ? t.name : `trigger${triggers.length + 1}`;
    if (!t || name !== t.name) problems.push(`Trigger ${triggers.length + 1} needs a name of letters, digits and underscores; it is called ${name}.`);
    let unique = name;
    for (let n = 2; seen.has(unique.toLowerCase()); n++) unique = `${name}${n}`;
    if (unique !== name) problems.push(`Trigger name ${name} is used twice; the later one is called ${unique}.`);
    seen.add(unique.toLowerCase());
    triggers.push({ name: unique, enabled: t?.enabled !== false, once: t?.once === true });
  }
  const objectives: ObjectiveDef[] = [];
  const keys = new Set<string>();
  for (const raw of Array.isArray(o.objectives) ? o.objectives.slice(0, MISSION_CAPS.objectives) : []) {
    const d = rec(raw);
    if (!d || typeof d.key !== 'string' || !NAME.test(d.key) || keys.has(d.key.toLowerCase())) {
      problems.push('An objective needs a unique key of letters, digits and underscores; dropped.');
      continue;
    }
    keys.add(d.key.toLowerCase());
    const state = OBJECTIVE_STATES.find((s) => s === d.state) ?? 'shown';
    objectives.push({ key: d.key, text: typeof d.text === 'string' ? d.text.slice(0, MISSION_CAPS.textLength) : '', state });
  }
  return { mission: { script, triggers, objectives }, problems };
}

/** The `triggers` value for a mission (what `readMissionScript` reads back). */
export const writeMissionScript = (m: MissionScript): unknown => ({
  script: m.script,
  triggers: m.triggers.map((t) => ({ name: t.name, enabled: t.enabled, once: t.once })),
  objectives: m.objectives.map((d) => ({ key: d.key, text: d.text, state: d.state })),
});

// --- constants ------------------------------------------------------------------------------------

/**
 * The name-mangling rule: a thing's constant is its kind's prefix plus its name in capitals with every run of
 * characters other than letters and digits turned into one underscore (ends trimmed): region "North Gate" is
 * `R_NORTH_GATE`, marker `spawnA` is `MK_SPAWNA`. Names that give the same constant (differing only in case or
 * punctuation) are a clash: the first keeps the constant, the later ones are rejected with a problem.
 *
 * Prefixes: R_ region, MK_ marker, P_ path, U_ named object, F_ faction, T_ trigger, C_ class, S_ string, O_ objective,
 * L_ level of the campaign this level belongs to (its file name; only in a campaign).
 * Values: the index in the level's list (regions, markers, paths, strings and triggers in file order; named objects in
 * the order they appear in `objects`; objectives in order); a faction is its slot; a class is its place in the class
 * table (the level's own classes first, then the starter, drone and neutral classes the level has not replaced).
 */
export const mangle = (name: string): string => name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** What each kind of constant is called and counts, for the level's host. */
export interface MissionNames {
  readonly constants: Map<string, number>;
  readonly problems: string[];
  readonly regions: readonly string[];
  readonly markers: readonly string[];
  readonly paths: readonly string[];
  /** Named objects, in order. */
  readonly objects: readonly string[];
  readonly classes: readonly string[];
  readonly strings: readonly string[];
  /** The place of the player's headquarters and Builder in `objects` (-1: the level's own object took the constant). */
  readonly hq: number;
  readonly builder: number;
}

export function levelNames(doc: LevelDoc, mission: MissionScript, base: ReadonlyMap<string, number>, campaignLevels: readonly string[] = []): MissionNames {
  const constants = new Map<string, number>(base);
  const problems: string[] = [];
  const add = (prefix: string, name: string, value: number, what: string): void => {
    const m = mangle(name);
    if (!m) {
      problems.push(`The ${what} "${name}" has no letters or digits to make a constant from.`);
      return;
    }
    const key = prefix + m;
    if (constants.has(key)) problems.push(`The ${what} "${name}" would be ${key}, which is already taken; it has no constant.`);
    else constants.set(key, value);
  };
  doc.regions.forEach((r, i) => add('R_', r.name, i, 'region'));
  doc.markers.forEach((m, i) => add('MK_', m.name, i, 'marker'));
  doc.paths.forEach((p, i) => add('P_', p.name, i, 'path'));
  const objects: string[] = [];
  for (const o of doc.objects) if (o.type === 'unit' && o.name !== undefined) objects.push(o.name);
  objects.forEach((n, i) => add('U_', n, i, 'object'));
  // The player's own headquarters and Builder (from a drop pod, or the ready-made base) are named for the script as
  // U_HQ and U_BUILDER, unless the level already has an object by that constant. They have no name in the file.
  let hq = -1;
  let builder = -1;
  if (!constants.has('U_HQ')) {
    hq = objects.length;
    objects.push('');
    constants.set('U_HQ', hq);
  }
  if (!constants.has('U_BUILDER')) {
    builder = objects.length;
    objects.push('');
    constants.set('U_BUILDER', builder);
  }
  for (const f of doc.factions) add('F_', f.name, f.slot, 'faction');
  mission.triggers.forEach((t, i) => add('T_', t.name, i, 'trigger'));
  const classes: string[] = [];
  for (const c of [...doc.classes.map((x) => x.name), ...[...STARTER_CLASSES, ...DRONE_PRESETS, NEUTRAL_CLASS].map((x) => x.name)]) if (!classes.includes(c)) classes.push(c);
  classes.forEach((c, i) => add('C_', c, i, 'class'));
  const strings = Object.keys(doc.strings);
  strings.forEach((s, i) => add('S_', s, i, 'string'));
  mission.objectives.forEach((d, i) => add('O_', d.key, i, 'objective'));
  // The campaign's levels (campaign.json `maps`), for `next(L_X)`; the value is the level's place in that list.
  campaignLevels.forEach((id, i) => add('L_', id, i, 'campaign level'));
  return { constants, problems, regions: doc.regions.map((r) => r.name), markers: doc.markers.map((m) => m.name), paths: doc.paths.map((p) => p.name), objects, classes, strings, hq, builder };
}
