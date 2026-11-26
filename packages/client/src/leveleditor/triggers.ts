import {
  levelNames,
  mangle,
  MISSION_CAPS,
  MISSION_CONSTANT_DOCS,
  MISSION_HOST,
  MISSION_EVENTS,
  missionHostFor,
  OBJECTIVE_STATES,
  readMissionScript,
  writeMissionScript,
  type LevelDoc,
  type MissionScript,
  type ObjectiveDef,
  type ObjectiveState,
  type TriggerMeta,
} from '@wst/engine';
import { FlowDocument } from '../flow/FlowDocument';
import { apiGroupHtml, apiGroups, constantRows, eventRows } from '../hostDocs';
import type { Item } from './objects';
import type { Problem } from './problems';
import { constantOf, renameInScript } from './renames';

/**
 * The Triggers tab's edits and checks as pure functions (no DOM). The level's mission script is one program; its Nth `on(...)` block is
 * the Nth entry of `triggers`. Every operation here keeps those two lists the same length and in the same order, and returns a new
 * document (or the very same one when nothing changed, which the session ignores, so a refused edit is never an undo step).
 *
 * The editor shows one trigger at a time: the script's shared header (its `let` variables and opening comments) followed by that
 * trigger's block, so the compiler can see the variables. `splitScript` and `joinScript` turn that text back into the whole script.
 */

export const TRIGGER_NAME = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
export const TRIGGER_CAPS = { triggers: MISSION_CAPS.triggers, objectives: MISSION_CAPS.objectives, text: MISSION_CAPS.textLength, script: MISSION_CAPS.scriptLength } as const;

// --- splitting the script ---------------------------------------------------------------------

export interface ScriptParts {
  /** Everything that is not a trigger: shared `let` variables and the comments before the first trigger. */
  header: string;
  /** One entry per `on(...)` block, with the comments written above it. */
  handlers: string[];
}

/** The end of a comment or string that starts at `i`, or `i` when none does. */
function skipTrivia(t: string, i: number): number {
  const c = t[i];
  if (c === '/' && t[i + 1] === '/') {
    const e = t.indexOf('\n', i);
    return e < 0 ? t.length : e;
  }
  if (c === '/' && t[i + 1] === '*') {
    const e = t.indexOf('*/', i + 2);
    return e < 0 ? t.length : e + 2;
  }
  if (c === '"' || c === "'" || c === '`') {
    let j = i + 1;
    while (j < t.length && t[j] !== c) {
      if (t[j] === '\\') j++;
      else if (t[j] === '\n' && c !== '`') break;
      j++;
    }
    return Math.min(t.length, j + 1);
  }
  return i;
}

/** The index just past the bracket that closes the one at `open` (the end of the text when it never closes). */
function closeOf(t: string, open: number): number {
  let depth = 0;
  let i = open;
  while (i < t.length) {
    const s = skipTrivia(t, i);
    if (s !== i) {
      i = s;
      continue;
    }
    const c = t[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if ((c === ')' || c === ']' || c === '}') && --depth <= 0) return i + 1;
    i++;
  }
  return t.length;
}

const WORD = /[A-Za-z0-9_$]/;

/** Cuts a script into its shared header and its trigger blocks. Tolerant: text that does not parse still splits at the `on(` it can see. */
export function splitScript(text: string): ScriptParts {
  const segs: [number, number][] = [];
  let depth = 0;
  let i = 0;
  while (i < text.length) {
    const s = skipTrivia(text, i);
    if (s !== i) {
      i = s;
      continue;
    }
    const c = text[i];
    if (depth === 0 && c === 'o' && text[i + 1] === 'n' && (i === 0 || !WORD.test(text[i - 1]))) {
      let j = i + 2;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === '(') {
        let end = closeOf(text, j);
        let k = end;
        while (text[k] === ' ' || text[k] === '\t') k++;
        if (text[k] === ';') end = k + 1;
        segs.push([i, end]);
        i = end;
        continue;
      }
    }
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') depth = Math.max(0, depth - 1);
    i++;
  }
  const header: string[] = [text.slice(0, segs.length ? segs[0][0] : text.length)];
  const handlers: string[] = [];
  segs.forEach(([start, end], k) => {
    let lead = '';
    if (k > 0) {
      // Text between two blocks belongs to the block after it, except `let` lines, which are shared variables.
      const keep: string[] = [];
      for (const line of text.slice(segs[k - 1][1], start).split('\n')) (/^\s*let\s/.test(line) ? header : keep).push(line);
      lead = keep.join('\n');
    }
    const tail = k === segs.length - 1 ? text.slice(end) : '';
    handlers.push((lead + text.slice(start, end) + tail).trim());
  });
  return { header: header.map((h) => h.trim()).filter(Boolean).join('\n'), handlers };
}

/** The script text for a header and its blocks: blocks separated by a blank line, ending in a newline. */
export function joinScript(header: string, handlers: readonly string[]): string {
  const parts = [header.trim(), ...handlers.map((h) => h.trim())].filter(Boolean);
  return parts.length ? `${parts.join('\n\n')}\n` : '';
}

/** The event a block listens to (`Entered` for `on(Entered, ...)`), or '' when it cannot be read. */
export const handlerEvent = (handler: string): string => /(?<![A-Za-z0-9_$])on\s*\(\s*([A-Za-z_]\w*)/.exec(stripped(handler))?.[1] ?? '';

// --- reading the level's mission --------------------------------------------------------------

export const missionOf = (doc: LevelDoc): MissionScript => readMissionScript(doc.triggers).mission;

export interface MissionState {
  readonly script: string;
  readonly header: string;
  readonly handlers: readonly string[];
  /** Always as many entries as `handlers`: a missing one is a default trigger, an extra one is dropped. */
  readonly triggers: readonly TriggerMeta[];
  readonly objectives: readonly ObjectiveDef[];
  /** True when the script and the trigger list had different lengths (a hand-edited file). */
  readonly mismatch: boolean;
}

const uniqueName = (taken: Iterable<string>, base: string): string => {
  const mangled = new Set([...taken].map((n) => mangle(n)));
  const stem = base.replace(/_\d+$/, '').slice(0, MISSION_CAPS.nameLength - 4) || 'trigger';
  if (!mangled.has(mangle(base))) return base;
  for (let n = 2; n < 10_000; n++) if (!mangled.has(mangle(`${stem}_${n}`))) return `${stem}_${n}`;
  return base;
};

export function missionState(doc: LevelDoc): MissionState {
  const m = missionOf(doc);
  const { header, handlers } = splitScript(m.script);
  const triggers = m.triggers.slice(0, handlers.length);
  while (triggers.length < handlers.length) triggers.push({ name: uniqueName(triggers.map((t) => t.name), `trigger${triggers.length + 1}`), enabled: true, once: false });
  return { script: m.script, header, handlers, triggers, objectives: m.objectives, mismatch: m.triggers.length !== handlers.length };
}

/** The document with its mission replaced; the same document when the stored form would not change. */
function write(doc: LevelDoc, script: string, triggers: readonly TriggerMeta[], objectives: readonly ObjectiveDef[]): LevelDoc {
  if (script.length > TRIGGER_CAPS.script) return doc;
  const stored = writeMissionScript({ script, triggers, objectives });
  if (JSON.stringify(stored) === JSON.stringify(doc.triggers)) return doc;
  if (!script && !triggers.length && !objectives.length && Array.isArray(doc.triggers) && doc.triggers.length === 0) return doc;
  return { ...doc, triggers: stored };
}

// --- triggers ---------------------------------------------------------------------------------

export interface TriggerRow {
  readonly index: number;
  readonly name: string;
  readonly event: string;
  readonly enabled: boolean;
  readonly once: boolean;
  /** The script constant (`T_INTRO`). */
  readonly constant: string;
}

export function triggerRows(doc: LevelDoc): TriggerRow[] {
  const st = missionState(doc);
  return st.triggers.map((t, index) => ({ index, name: t.name, event: handlerEvent(st.handlers[index]), enabled: t.enabled, once: t.once, constant: constantOf('trigger', t.name) ?? '' }));
}

/** The events a new trigger can start from, in the host's order. */
export const TRIGGER_EVENTS: readonly { name: string; doc: string }[] = MISSION_EVENTS.map((e) => ({ name: e.name, doc: e.doc }));

/** A new, empty block for an event. Events that hand over values (`Entered` gives `unit` and `faction`) name them in the arrow. */
export function handlerTemplate(event: string): string {
  const def = MISSION_EVENTS.find((e) => e.name === event) ?? MISSION_EVENTS.find((e) => e.name === 'Start')!;
  return `on(${def.name}, () => {\n  \n});`;
}

export function triggerNameError(doc: LevelDoc, name: string, except?: number): string | undefined {
  if (!TRIGGER_NAME.test(name)) return 'A trigger name is letters, digits and underscores, starting with a letter, up to 32 characters.';
  const m = mangle(name);
  const rows = triggerRows(doc);
  for (const r of rows) if (r.index !== except && mangle(r.name) === m) return `The name "${name}" is too like the trigger "${r.name}": both would be T_${m}.`;
  return undefined;
}

export function addTrigger(doc: LevelDoc, event = 'Start'): { doc: LevelDoc; index?: number; error?: string } {
  const st = missionState(doc);
  if (st.handlers.length >= TRIGGER_CAPS.triggers) return { doc, error: `A level may have at most ${TRIGGER_CAPS.triggers} triggers.` };
  const name = uniqueName(st.triggers.map((t) => t.name), `trigger${st.handlers.length + 1}`);
  const handlers = [...st.handlers, handlerTemplate(event)];
  const next = write(doc, joinScript(st.header, handlers), [...st.triggers, { name, enabled: true, once: false }], st.objectives);
  return next === doc ? { doc, error: 'The script is too long to add a trigger.' } : { doc: next, index: handlers.length - 1 };
}

export function duplicateTrigger(doc: LevelDoc, index: number): { doc: LevelDoc; index?: number; error?: string } {
  const st = missionState(doc);
  if (index < 0 || index >= st.handlers.length) return { doc };
  if (st.handlers.length >= TRIGGER_CAPS.triggers) return { doc, error: `A level may have at most ${TRIGGER_CAPS.triggers} triggers.` };
  const name = uniqueName(st.triggers.map((t) => t.name), st.triggers[index].name);
  const handlers = [...st.handlers];
  const triggers = [...st.triggers];
  handlers.splice(index + 1, 0, st.handlers[index]);
  triggers.splice(index + 1, 0, { ...st.triggers[index], name });
  const next = write(doc, joinScript(st.header, handlers), triggers, st.objectives);
  return next === doc ? { doc, error: 'The script is too long to copy a trigger.' } : { doc: next, index: index + 1 };
}

export function moveTrigger(doc: LevelDoc, index: number, delta: -1 | 1): LevelDoc {
  const st = missionState(doc);
  const to = index + delta;
  if (index < 0 || index >= st.handlers.length || to < 0 || to >= st.handlers.length) return doc;
  const handlers = [...st.handlers];
  const triggers = [...st.triggers];
  [handlers[index], handlers[to]] = [handlers[to], handlers[index]];
  [triggers[index], triggers[to]] = [triggers[to], triggers[index]];
  return write(doc, joinScript(st.header, handlers), triggers, st.objectives);
}

/** How many times the script refers to a trigger by name (`enable(T_X)`), outside its own block. */
export function triggerUses(doc: LevelDoc, index: number): number {
  const st = missionState(doc);
  const c = constantOf('trigger', st.triggers[index]?.name ?? '');
  if (!c) return 0;
  const others = [st.header, ...st.handlers.filter((_, i) => i !== index)].join('\n');
  return countToken(others, c);
}

export function removeTrigger(doc: LevelDoc, index: number): LevelDoc {
  const st = missionState(doc);
  if (index < 0 || index >= st.handlers.length) return doc;
  return write(doc, joinScript(st.header, st.handlers.filter((_, i) => i !== index)), st.triggers.filter((_, i) => i !== index), st.objectives);
}

export function setTriggerMeta(doc: LevelDoc, index: number, patch: { enabled?: boolean; once?: boolean }): LevelDoc {
  const st = missionState(doc);
  const cur = st.triggers[index];
  if (!cur) return doc;
  const next = { ...cur, enabled: patch.enabled ?? cur.enabled, once: patch.once ?? cur.once };
  if (next.enabled === cur.enabled && next.once === cur.once && !st.mismatch) return doc;
  return write(doc, st.mismatch ? joinScript(st.header, st.handlers) : st.script, st.triggers.map((t, i) => (i === index ? next : t)), st.objectives);
}

/** Renames a trigger and every `T_` use of it in the script. Refused (same document and a message) for a bad or clashing name. */
export function renameTrigger(doc: LevelDoc, index: number, raw: string): { doc: LevelDoc; error?: string } {
  const st = missionState(doc);
  const cur = st.triggers[index];
  const name = raw.trim();
  if (!cur || name === cur.name) return { doc };
  const error = triggerNameError(doc, name, index);
  if (error) return { doc, error };
  const renamed = write(doc, st.script, st.triggers.map((t, i) => (i === index ? { ...t, name } : t)), st.objectives);
  return { doc: renameInScript(renamed, 'trigger', cur.name, name) };
}

/** The text the editor shows for a trigger: the shared header, then its block. */
export function triggerEditText(doc: LevelDoc, index: number): string {
  const st = missionState(doc);
  return st.handlers[index] === undefined ? '' : joinScript(st.header, [st.handlers[index]]);
}

/**
 * Takes the editor's text for trigger `index` back into the script: its header becomes the shared header and its one block replaces
 * the trigger's. Refused (same document and a message) when the text holds no block or more than one.
 */
export function setTriggerText(doc: LevelDoc, index: number, text: string): { doc: LevelDoc; error?: string } {
  const st = missionState(doc);
  if (index < 0 || index >= st.handlers.length) return { doc };
  const parts = splitScript(text);
  if (parts.handlers.length === 0) return { doc, error: 'A trigger needs an on(...) block.' };
  if (parts.handlers.length > 1) return { doc, error: 'One trigger holds one on(...) block. Use "Add trigger" for another one.' };
  const handlers = st.handlers.map((h, i) => (i === index ? parts.handlers[0] : h));
  const script = joinScript(parts.header, handlers);
  if (script.length > TRIGGER_CAPS.script) return { doc, error: `The script is longer than ${TRIGGER_CAPS.script} characters.` };
  return { doc: write(doc, script, st.triggers, st.objectives) };
}

// --- objectives -------------------------------------------------------------------------------

export function objectiveKeyError(doc: LevelDoc, key: string, except?: string): string | undefined {
  if (!TRIGGER_NAME.test(key)) return 'A key is letters, digits and underscores, starting with a letter, up to 32 characters.';
  const m = mangle(key);
  for (const o of missionOf(doc).objectives) if (o.key !== except && mangle(o.key) === m) return `The key "${key}" is too like "${o.key}": both would be O_${m}.`;
  return undefined;
}

const withObjectives = (doc: LevelDoc, objectives: readonly ObjectiveDef[]): LevelDoc => {
  const st = missionState(doc);
  return write(doc, st.mismatch ? joinScript(st.header, st.handlers) : st.script, st.triggers, objectives);
};

export function addObjective(doc: LevelDoc): { doc: LevelDoc; key?: string; error?: string } {
  const list = missionOf(doc).objectives;
  if (list.length >= TRIGGER_CAPS.objectives) return { doc, error: `A level may have at most ${TRIGGER_CAPS.objectives} objectives.` };
  const key = uniqueName(list.map((o) => o.key), `objective${list.length + 1}`);
  return { doc: withObjectives(doc, [...list, { key, text: '', state: 'shown' }]), key };
}

export function setObjective(doc: LevelDoc, key: string, patch: { text?: string; state?: ObjectiveState }): LevelDoc {
  const list = missionOf(doc).objectives;
  const cur = list.find((o) => o.key === key);
  if (!cur) return doc;
  const text = patch.text === undefined ? cur.text : patch.text.slice(0, TRIGGER_CAPS.text);
  const state = patch.state !== undefined && OBJECTIVE_STATES.includes(patch.state) ? patch.state : cur.state;
  if (text === cur.text && state === cur.state) return doc;
  return withObjectives(doc, list.map((o) => (o === cur ? { ...o, text, state } : o)));
}

/** Renames an objective's key and its `O_` uses in the script. */
export function renameObjective(doc: LevelDoc, from: string, raw: string): { doc: LevelDoc; error?: string } {
  const list = missionOf(doc).objectives;
  const to = raw.trim();
  if (!list.some((o) => o.key === from) || to === from) return { doc };
  const error = objectiveKeyError(doc, to, from);
  if (error) return { doc, error };
  return { doc: renameInScript(withObjectives(doc, list.map((o) => (o.key === from ? { ...o, key: to } : o))), 'objective', from, to) };
}

export function removeObjective(doc: LevelDoc, key: string): LevelDoc {
  const list = missionOf(doc).objectives;
  return list.some((o) => o.key === key) ? withObjectives(doc, list.filter((o) => o.key !== key)) : doc;
}

export function duplicateObjective(doc: LevelDoc, key: string): { doc: LevelDoc; key?: string; error?: string } {
  const list = missionOf(doc).objectives;
  const at = list.findIndex((o) => o.key === key);
  if (at < 0) return { doc };
  if (list.length >= TRIGGER_CAPS.objectives) return { doc, error: `A level may have at most ${TRIGGER_CAPS.objectives} objectives.` };
  const copy = uniqueName(list.map((o) => o.key), key);
  const next = [...list];
  next.splice(at + 1, 0, { ...list[at], key: copy });
  return { doc: withObjectives(doc, next), key: copy };
}

export function moveObjective(doc: LevelDoc, key: string, delta: -1 | 1): LevelDoc {
  const list = [...missionOf(doc).objectives];
  const at = list.findIndex((o) => o.key === key);
  const to = at + delta;
  if (at < 0 || to < 0 || to >= list.length) return doc;
  [list[at], list[to]] = [list[to], list[at]];
  return withObjectives(doc, list);
}

// --- constants, picking and highlighting ------------------------------------------------------

const TOKEN = /(?<![A-Za-z0-9_])[A-Z]{1,2}_[A-Z0-9_]+(?![A-Za-z0-9_])/g;

export function countToken(text: string, token: string): number {
  let n = 0;
  for (let i = text.indexOf(token); i !== -1; i = text.indexOf(token, i + token.length)) {
    const before = i > 0 ? text[i - 1] : '';
    const after = text[i + token.length] ?? '';
    if (!(before && WORD.test(before)) && !(after && WORD.test(after))) n++;
  }
  return n;
}

/** The script constant of a thing on the map, or undefined when it has none (a field, a scenery feature or a unit with no name). */
export function itemConstant(doc: LevelDoc, item: Item): string | undefined {
  if (item.kind === 'region') return doc.regions[item.i] && constantOf('region', doc.regions[item.i].name);
  if (item.kind === 'marker') return doc.markers[item.i] && constantOf('marker', doc.markers[item.i].name);
  if (item.kind === 'path') return doc.paths[item.i] && constantOf('path', doc.paths[item.i].name);
  if (item.kind === 'object') {
    const o = doc.objects[item.i];
    return o && o.type === 'unit' && o.name !== undefined ? constantOf('object', o.name) : undefined;
  }
  return undefined;
}

/** The things on the map that a piece of script text refers to by constant (regions, markers, paths and named units). */
export function referencedItems(doc: LevelDoc, text: string): Item[] {
  const used = new Set(text.match(TOKEN) ?? []);
  if (!used.size) return [];
  const out: Item[] = [];
  const check = (kind: Item['kind'], i: number): void => {
    const c = itemConstant(doc, { kind, i });
    if (c && used.has(c)) out.push({ kind, i });
  };
  doc.regions.forEach((_, i) => check('region', i));
  doc.markers.forEach((_, i) => check('marker', i));
  doc.paths.forEach((_, i) => check('path', i));
  doc.objects.forEach((o, i) => o.type === 'unit' && o.name !== undefined && check('object', i));
  return out;
}

export interface TriggerLink {
  readonly index: number;
  readonly name: string;
  /** The map things the trigger's script names. */
  readonly items: Item[];
}

/** Every trigger that names something on the map, with what it names: the map draws a dashed line from each trigger to those things. */
export function triggerLinks(doc: LevelDoc): TriggerLink[] {
  const st = missionState(doc);
  const out: TriggerLink[] = [];
  st.handlers.forEach((h, index) => {
    const items = referencedItems(doc, h);
    if (items.length) out.push({ index, name: st.triggers[index].name, items });
  });
  return out;
}

/** The host a level's script is written against: the mission host plus the level's own names. */
export function hostOf(doc: LevelDoc) {
  const names = levelNames(doc, missionOf(doc), MISSION_HOST.constants);
  return { host: missionHostFor(names.constants), names };
}

/** A string that changes when the level's constants (names and values) do, so the editor knows when to rebuild its host. */
export function constantsSignature(doc: LevelDoc): string {
  return [...hostOf(doc).names.constants].map(([k, v]) => `${k}=${v}`).join(',');
}

// --- problems ---------------------------------------------------------------------------------

/** Script text without comments and string contents, so a search does not find a call that is commented out. */
function stripped(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const s = skipTrivia(text, i);
    if (s !== i) {
      out += text[i] === '/' ? ' ' : '""';
      i = s;
      continue;
    }
    out += text[i++];
  }
  return out;
}

const CALL = (name: string) => new RegExp(`(?<![A-Za-z0-9_])${name}\\s*\\(`, 'g');

/** The arguments of every call `name(...)` in the text (top-level commas only). */
export function callArgs(text: string, name: string): string[][] {
  const code = stripped(text);
  const out: string[][] = [];
  for (const m of code.matchAll(CALL(name))) {
    const open = m.index! + m[0].length - 1;
    const end = closeOf(code, open);
    const inner = code.slice(open + 1, end - 1);
    const args: string[] = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i < inner.length; i++) {
      const c = inner[i];
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth--;
      else if (c === ',' && depth === 0) {
        args.push(inner.slice(from, i).trim());
        from = i + 1;
      }
    }
    if (inner.trim()) args.push(inner.slice(from).trim());
    out.push(args);
  }
  return out;
}

/** A warning for `immune(..., ON)` when nothing in the script ever switches immunity OFF (it would last the whole level). */
export function immunityProblems(script: string): Problem[] {
  const calls = callArgs(script, 'immune');
  const on = calls.filter((a) => a[1] === 'ON' || a[1] === '1').length;
  const off = calls.filter((a) => a[1] !== 'ON' && a[1] !== '1').length;
  return on > 0 && off === 0 ? [{ level: 'warning', text: `The script switches immunity on with immune(..., ON) ${on === 1 ? 'once' : `${on} times`} but never off again, so it lasts the whole level.`, go: { tab: 'triggers' } }] : [];
}

/** Where (which trigger) a character position of the whole script falls, and the 1-based line in that trigger's editor text (the shared header, then its block). */
function triggerAt(st: MissionState, pos: number): { label: string; index?: number; line?: number } {
  let at = 0;
  for (let i = 0; i < st.handlers.length; i++) {
    const found = st.script.indexOf(st.handlers[i], at);
    if (found < 0) continue;
    if (pos >= found && pos <= found + st.handlers[i].length) {
      const edit = joinScript(st.header, [st.handlers[i]]);
      const line = edit.slice(0, Math.max(0, edit.length - st.handlers[i].length) + (pos - found)).split('\n').length;
      return { label: `Trigger "${st.triggers[i]?.name ?? i + 1}"`, index: i, line };
    }
    at = found + st.handlers[i].length;
  }
  return { label: 'Script' };
}

let cache: { key: string; problems: Problem[] } | undefined;

/**
 * Everything wrong with the level's mission, for the one Problems list: names that cannot be constants, a script and trigger list of
 * different lengths, the mission host's compiler errors (each with the trigger and line it is in), objectives the script never sets,
 * and immunity left on. Compiled once per script and set of names (the result is cached), so a map edit does not recompile.
 */
export function missionProblems(doc: LevelDoc): Problem[] {
  const m = readMissionScript(doc.triggers);
  if (!m.mission.script.trim() && !m.mission.triggers.length && !m.mission.objectives.length && !m.problems.length) return [];
  const { host, names } = hostOf(doc);
  const key = `${JSON.stringify(doc.triggers)}\n${constantsSignature(doc)}`;
  if (cache?.key === key) return cache.problems;
  const st = missionState(doc);
  const out: Problem[] = [];
  for (const p of m.problems) out.push({ level: 'warning', text: p, go: { tab: 'triggers' } });
  for (const p of names.problems) out.push({ level: 'warning', text: p, go: { tab: 'triggers' } });
  if (st.mismatch) out.push({ level: 'warning', text: `The script has ${st.handlers.length} on(...) block${st.handlers.length === 1 ? '' : 's'} but the level lists ${m.mission.triggers.length} trigger${m.mission.triggers.length === 1 ? '' : 's'}: the Nth block is the Nth trigger, so the extra ones are ignored or given default names.`, go: { tab: 'triggers', trigger: 0 } });
  if (st.script.trim()) {
    const flow = new FlowDocument(host);
    flow.loadText(st.script);
    for (const e of flow.errors) {
      const line = e.from === undefined ? 0 : st.script.slice(0, e.from).split('\n').length;
      const at = e.from === undefined ? undefined : triggerAt(st, e.from);
      out.push({ level: 'error', text: `${at?.label ?? 'Script'}${line ? `, line ${line}` : ''}: ${e.message}`, go: { tab: 'triggers', trigger: at?.index, line: at?.line } });
    }
  }
  const code = stripped(st.script);
  for (const o of st.objectives) if (countToken(code, `O_${mangle(o.key)}`) === 0) out.push({ level: 'warning', text: `The objective "${o.key}" is never mentioned by the script, so it stays ${o.state}.`, go: { tab: 'triggers', objective: o.key } });
  out.push(...immunityProblems(st.script));
  cache = { key, problems: out };
  return out;
}

// --- the Mission API reference ----------------------------------------------------------------

/** The reference for the mission script, generated from the mission host's own tables: events, calls by group, constants. Nothing of the unit script is in it. */
export function missionApiHtml(): string {
  const groups = apiGroups(MISSION_HOST);
  return `<h4>Events</h4>
    <table class="le-api"><thead><tr><th>Event</th><th>Gives</th><th>Settings</th><th>When</th></tr></thead><tbody>${eventRows(MISSION_HOST)}</tbody></table>
    <h4>Calls</h4>
    ${groups.map((g) => `<div class="le-api-group">${apiGroupHtml(MISSION_HOST, g)}</div>`).join('')}
    <h4>Constants</h4>
    <p class="muted">Every named thing in the level is also a constant: regions <code>R_</code>, markers <code>MK_</code>, paths <code>P_</code>, named units and buildings <code>U_</code>, factions <code>F_</code>, triggers <code>T_</code>, classes <code>C_</code>, strings <code>S_</code>, objectives <code>O_</code>. The name is written in capitals with other characters turned into an underscore: the region "North Gate" is <code>R_NORTH_GATE</code>.</p>
    <table class="le-api"><thead><tr><th>Name</th><th>Value</th><th>Meaning</th></tr></thead><tbody>${constantRows(MISSION_HOST, MISSION_CONSTANT_DOCS)}</tbody></table>`;
}
