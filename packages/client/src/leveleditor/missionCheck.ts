import {
  compileProgram,
  FlowError,
  levelNames,
  mangle,
  MISSION_CONSTANT_DOCS,
  MISSION_CONSTANTS,
  missionHostFor,
  parseText,
  portraitOf,
  serialize,
  type FlowHost,
  type LevelDoc,
  type MissionNames,
} from '@wst/engine';
import type { ConstantDocs } from '../editor';
import type { Problem } from './problems';
import { handlersOf, missionOf } from './missionScript';
import { usesConstant } from './rename';

/**
 * What is wrong with a level's mission script, as the editor's problems list shows it: compiler errors (each with the trigger it is in),
 * names that clash, strings used but missing or never used, and immunity switched on with no way off. Pure: no DOM.
 */

/** The script's host for a level, and the names behind its constants. */
export interface LevelScript {
  readonly host: FlowHost;
  readonly names: MissionNames;
  /** Every constant: the host's own, then the level's. */
  readonly docs: ConstantDocs;
}

const KIND_OF_PREFIX: readonly [string, string][] = [['R_', 'Region'], ['MK_', 'Marker'], ['P_', 'Path'], ['U_', 'Unit or building'], ['F_', 'Faction'], ['T_', 'Trigger'], ['C_', 'Class'], ['S_', 'String'], ['O_', 'Objective'], ['L_', 'Campaign level']];

/** The campaign the level in the editor belongs to (its levels' ids in order, from campaign.json), so `next(L_X)` compiles; undefined for a level outside a campaign. */
let campaignContext: { readonly level: string; readonly levels: readonly string[] } | undefined;
export function setCampaignContext(c: { readonly level: string; readonly levels: readonly string[] } | undefined): void {
  campaignContext = c;
}

export function levelScript(doc: LevelDoc): LevelScript {
  const mission = missionOf(doc);
  const names = levelNames(doc, mission, MISSION_CONSTANTS, campaignContext?.levels);
  const own: [string, number, string][] = [];
  const label = new Map<string, string>();
  const note = (prefix: string, list: readonly string[], kind: string): void => list.forEach((n) => label.set(prefix + mangle(n), `${kind} "${n}"`));
  note('R_', names.regions, 'Region');
  note('MK_', names.markers, 'Marker');
  note('P_', names.paths, 'Path');
  note('U_', names.objects, 'Unit or building');
  note('F_', doc.factions.map((f) => f.name), 'Faction');
  note('T_', mission.triggers.map((t) => t.name), 'Trigger');
  note('C_', names.classes, 'Class');
  note('S_', names.strings, 'String');
  note('O_', mission.objectives.map((o) => o.key), 'Objective');
  note('L_', campaignContext?.levels ?? [], 'Campaign level');
  for (const [name, value] of names.constants) if (!MISSION_CONSTANTS.has(name)) own.push([name, value, label.get(name) ?? KIND_OF_PREFIX.find(([p]) => name.startsWith(p))?.[1] ?? 'Name from the level']);
  return { host: missionHostFor(names.constants), names, docs: [...MISSION_CONSTANT_DOCS, ...own] };
}

/** The trigger (by position) whose handler contains the offset, or undefined for the lets between them. */
function triggerAt(script: string, offset: number): number | undefined {
  const i = handlersOf(script).findIndex((c) => offset >= c.from && offset <= c.to);
  return i < 0 ? undefined : i;
}

/** The script's words that are string constants. */
const STRING_REFS = /(?<![A-Za-z0-9_])S_[A-Za-z0-9_]+/g;

/** Strings used in the script but absent from the level, and strings in the level that no trigger uses. */
export function stringProblems(doc: LevelDoc): Problem[] {
  const { script } = missionOf(doc);
  const have = new Set(Object.keys(doc.strings).map((k) => `S_${mangle(k)}`));
  const out: Problem[] = [];
  const missing = new Set<string>();
  for (const m of script.matchAll(STRING_REFS)) if (!have.has(m[0]) && !missing.has(m[0])) missing.add(m[0]);
  for (const c of missing) out.push({ level: 'error', text: `A trigger uses ${c}, but the level has no string for it. Add it on the Strings tab.`, tab: 'strings', key: c });
  for (const key of Object.keys(doc.strings)) if (!usesConstant(script, `S_${mangle(key)}`)) out.push({ level: 'warning', text: `The string "${key}" is not used by any trigger.`, tab: 'strings', key: `S_${mangle(key)}` });
  // A comms message with no portrait (its own or its speaker's) shows a static-filled screen: a valid look, so only a note.
  const spoken = new Set<string>();
  for (const m of script.matchAll(/(?<![A-Za-z0-9_.])comms(?:Wait)?\s*\(\s*(S_[A-Za-z0-9_]+)/g)) spoken.add(m[1]);
  for (const key of Object.keys(doc.strings)) {
    const line = doc.strings[key];
    if (spoken.has(`S_${mangle(key)}`) && !portraitOf(doc, line)) out.push({ level: 'note', text: `The message "${key}" has no portrait (its own or one set for ${line.speaker ? `"${line.speaker}"` : 'its speaker'}); it shows a screen of static. Add one on the Strings tab, or leave it.`, tab: 'strings', key: `S_${mangle(key)}` });
  }
  return out;
}

/** The target of each `immune(target, ON|OFF)` call in the script text. */
function immuneCalls(script: string): { on: string[]; off: string[] } {
  const on: string[] = [];
  const off: string[] = [];
  for (const m of script.matchAll(/(?<![A-Za-z0-9_.])immune\s*\(\s*([A-Za-z0-9_]+)\s*,\s*([A-Za-z0-9_]+)\s*\)/g)) {
    if (m[2] === 'ON' || m[2] === '1') on.push(m[1]);
    else if (m[2] === 'OFF' || m[2] === '0') off.push(m[1]);
  }
  return { on, off };
}

/** Immunity switched on that nothing in the script ever switches off (it stays on for the whole mission). */
export function immunityProblems(doc: LevelDoc): Problem[] {
  const { on, off } = immuneCalls(missionOf(doc).script);
  const out: Problem[] = [];
  for (const target of new Set(on)) {
    if (off.includes(target) || off.includes('ALL')) continue;
    out.push({ level: 'warning', text: `The script switches immunity on for ${target} (immune(${target}, ON)) but never off again, so it stays on for the whole mission.`, tab: 'triggers' });
  }
  return out;
}

/** Everything wrong with the mission part of the level, in one list: names, compiler errors, strings, immunity. */
export function missionProblems(doc: LevelDoc): Problem[] {
  const mission = missionOf(doc);
  const out: Problem[] = [];
  const { host, names } = levelScript(doc);
  for (const p of names.problems) out.push({ level: 'warning', text: p, tab: 'triggers' });
  const script = mission.script;
  if (script.trim()) {
    const parsed = parseText(script, host);
    const label = (offset: number | undefined): { prefix: string; trigger?: number } => {
      const t = offset === undefined ? undefined : triggerAt(script, offset);
      const name = t === undefined ? undefined : mission.triggers[t]?.name;
      return { prefix: name ? `Trigger "${name}": ` : 'Script: ', trigger: t };
    };
    for (const e of parsed.errors.slice(0, 20)) {
      const { prefix, trigger } = label(e.from);
      out.push({ level: 'error', text: `${prefix}${e.message}`, tab: 'triggers', trigger, at: e.from });
    }
    if (parsed.errors.length === 0) {
      try {
        compileProgram(serialize(parsed.doc), host);
      } catch (err) {
        out.push({ level: 'error', text: `Script: ${err instanceof FlowError || err instanceof Error ? err.message : String(err)}`, tab: 'triggers' });
      }
    }
  }
  out.push(...stringProblems(doc), ...immunityProblems(doc));
  return out;
}
