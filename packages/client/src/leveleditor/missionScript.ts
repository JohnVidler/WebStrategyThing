import { LEVEL_NAME, MISSION_CAPS, readMissionScript, writeMissionScript, type LevelDoc, type MissionScript, type ObjectiveDef, type ObjectiveState, type TriggerMeta } from '@wst/engine';
import { renameInScript } from './rename';

/**
 * The level's mission script as the Triggers tab edits it, as pure functions on the document. The stored script is one flow program
 * (text form); the Nth `on(...)` handler is the Nth entry of `triggers` (name, enabled, once). The editor keeps the script text as the
 * truth and keeps the entries in step with the handlers: a handler typed in gets a default entry, a deleted one loses its entry.
 * No DOM.
 */

export const DEFAULT_EVENT = 'Start';
const NEW_TRIGGER = (event: string): string => `on(${event}, () => {\n  \n});`;

/** One top-level statement of the script, with whatever comments and blank lines come before it. */
export interface Chunk {
  /** Everything from the end of the previous statement to the end of this one. */
  readonly from: number;
  readonly to: number;
  /** Where the statement itself starts (after its leading comments and blank space). */
  readonly body: number;
  /** An event handler (`on(`) rather than a `let` or something else. */
  readonly handler: boolean;
}

/**
 * Cuts a script at its top-level statements (a `;` outside any bracket, string or comment). Works on text that does not parse, as long as it
 * is cut at sensible places, so a half-typed trigger does not lose the others. Text after the last `;` is one more statement.
 */
export function splitScript(script: string): Chunk[] {
  const out: Chunk[] = [];
  let start = 0;
  let depth = 0;
  let i = 0;
  const n = script.length;
  const close = (end: number): void => {
    let body = start;
    // Skip comments and blank space before the statement.
    for (;;) {
      while (body < end && /\s/.test(script[body])) body++;
      if (script.startsWith('//', body)) {
        const nl = script.indexOf('\n', body);
        body = nl < 0 || nl > end ? end : nl + 1;
      } else if (script.startsWith('/*', body)) {
        const stop = script.indexOf('*/', body + 2);
        body = stop < 0 || stop + 2 > end ? end : stop + 2;
      } else break;
    }
    if (body >= end) return; // only comments or space: stays attached to what follows
    out.push({ from: start, to: end, body, handler: /^on\s*\(/.test(script.slice(body, body + 8)) });
    start = end;
  };
  while (i < n) {
    const c = script[i];
    if (c === '/' && script[i + 1] === '/') {
      const nl = script.indexOf('\n', i);
      i = nl < 0 ? n : nl + 1;
    } else if (c === '/' && script[i + 1] === '*') {
      const stop = script.indexOf('*/', i + 2);
      i = stop < 0 ? n : stop + 2;
    } else if (c === '"' || c === "'" || c === '`') {
      i++;
      while (i < n && script[i] !== c) i += script[i] === '\\' ? 2 : 1;
      i++;
    } else {
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1);
      i++;
      if (c === ';' && depth === 0) close(i);
    }
  }
  if (start < n) close(n);
  return out;
}

/** The handler chunks, in order: the triggers. */
export const handlersOf = (script: string): Chunk[] => splitScript(script).filter((c) => c.handler);

/** The event a handler's text is for (`Start` in `on(Start, ...)`), or '' when it does not say. */
export const eventOf = (text: string): string => /^on\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)/.exec(text)?.[1] ?? '';

export interface TriggerRow {
  readonly index: number;
  readonly meta: TriggerMeta;
  readonly event: string;
  /** Where the handler's own text lies in the script. */
  readonly from: number;
  readonly to: number;
}

export const missionOf = (doc: LevelDoc): MissionScript => readMissionScript(doc.triggers).mission;

/** The level's triggers: one row per handler in the script, with its entry (a default one when the entry list is short). */
export function triggerRows(doc: LevelDoc): TriggerRow[] {
  const m = missionOf(doc);
  const script = m.script;
  return handlersOf(script).map((c, index) => ({
    index,
    meta: m.triggers[index] ?? defaultMeta(index, m.triggers),
    event: eventOf(script.slice(c.body, c.to)),
    from: c.body,
    to: c.to,
  }));
}

const lower = (s: string): string => s.toLowerCase();

/** A trigger name nothing in `taken` uses: `trigger3`, or `base` followed by the first number that makes it free. */
export function freshTriggerName(taken: readonly TriggerMeta[], base = 'trigger'): string {
  const used = new Set(taken.map((t) => lower(t.name)));
  const stem = base.replace(/[0-9]+$/, '').slice(0, MISSION_CAPS.nameLength - 3) || 'trigger';
  for (let n = 1; ; n++) if (!used.has(lower(`${stem}${n}`))) return `${stem}${n}`;
}

const defaultMeta = (index: number, metas: readonly TriggerMeta[]): TriggerMeta => ({ name: freshTriggerName(metas, 'trigger'), enabled: true, once: false });

const write = (doc: LevelDoc, mission: MissionScript): LevelDoc => ({ ...doc, triggers: writeMissionScript(mission) });

/** Entries made to match `count` handlers: extra entries go from the end, missing ones are added with fresh names. */
function fitMetas(metas: readonly TriggerMeta[], count: number): TriggerMeta[] {
  const out = metas.slice(0, count);
  while (out.length < count) out.push(defaultMeta(out.length, out));
  return out;
}

/** Replaces the script text (the editor's contents). Entries stay with their handlers by position; the list is made as long as the script. */
export function setScript(doc: LevelDoc, script: string): LevelDoc {
  const m = missionOf(doc);
  const text = script.slice(0, MISSION_CAPS.scriptLength);
  const count = handlersOf(text).length;
  const metas = fitMetas(m.triggers, count);
  if (text === m.script && metas.length === m.triggers.length) return doc;
  return write(doc, { ...m, script: text, triggers: metas });
}

/** Adds a trigger for `event` at the end of the script. Refused (same document) at the trigger limit. */
export function addTrigger(doc: LevelDoc, event = DEFAULT_EVENT): LevelDoc {
  const m = missionOf(doc);
  if (handlersOf(m.script).length >= MISSION_CAPS.triggers) return doc;
  const metas = fitMetas(m.triggers, handlersOf(m.script).length);
  const script = `${m.script.replace(/\s+$/, '')}${m.script.trim() ? '\n\n' : ''}${NEW_TRIGGER(event)}\n`;
  return write(doc, { ...m, script, triggers: [...metas, { name: freshTriggerName(metas), enabled: true, once: false }] });
}

/** Copies trigger `index` just after itself, under a new name. */
export function duplicateTrigger(doc: LevelDoc, index: number): LevelDoc {
  const m = missionOf(doc);
  const hs = handlersOf(m.script);
  const h = hs[index];
  if (!h || hs.length >= MISSION_CAPS.triggers) return doc;
  const metas = fitMetas(m.triggers, hs.length);
  const copy = m.script.slice(h.body, h.to);
  const script = `${m.script.slice(0, h.to)}\n\n${copy}${m.script.slice(h.to)}`;
  const name = freshTriggerName(metas, metas[index].name);
  return write(doc, { ...m, script, triggers: [...metas.slice(0, index + 1), { ...metas[index], name }, ...metas.slice(index + 1)] });
}

/** Removes trigger `index` and its text. (Names of it in other triggers stay; the compiler then says they are unknown.) */
export function deleteTrigger(doc: LevelDoc, index: number): LevelDoc {
  const m = missionOf(doc);
  const hs = handlersOf(m.script);
  const h = hs[index];
  if (!h) return doc;
  const metas = fitMetas(m.triggers, hs.length);
  const script = m.script.slice(0, h.from) + m.script.slice(h.to);
  return write(doc, { ...m, script: script.replace(/^\s+/, ''), triggers: metas.filter((_, i) => i !== index) });
}

/** Moves trigger `index` one place up (`-1`) or down (`1`): the handlers swap places in the script. */
export function moveTrigger(doc: LevelDoc, index: number, by: -1 | 1): LevelDoc {
  const m = missionOf(doc);
  const hs = handlersOf(m.script);
  const other = index + by;
  if (!hs[index] || !hs[other]) return doc;
  const [a, b] = index < other ? [hs[index], hs[other]] : [hs[other], hs[index]];
  const text = (c: { body: number; to: number }) => m.script.slice(c.body, c.to);
  const script = m.script.slice(0, a.body) + text(b) + m.script.slice(a.to, b.body) + text(a) + m.script.slice(b.to);
  const metas = fitMetas(m.triggers, hs.length);
  [metas[index], metas[other]] = [metas[other], metas[index]];
  return write(doc, { ...m, script, triggers: metas });
}

export interface MetaPatch {
  name?: string;
  enabled?: boolean;
  once?: boolean;
}

/** Changes a trigger's entry. A new name updates `T_` constants in the script; a bad or taken name is refused with a reason. */
export function setTriggerMeta(doc: LevelDoc, index: number, patch: MetaPatch): { doc: LevelDoc; error?: string } {
  const m = missionOf(doc);
  const hs = handlersOf(m.script);
  if (!hs[index]) return { doc };
  const metas = fitMetas(m.triggers, hs.length);
  const was = metas[index];
  let script = m.script;
  const name = patch.name?.trim();
  if (name !== undefined && name !== was.name) {
    if (!LEVEL_NAME.test(name)) return { doc, error: `A trigger name starts with a letter and then uses letters, digits and underscores (up to ${MISSION_CAPS.nameLength}).` };
    if (metas.some((t, i) => i !== index && lower(t.name) === lower(name))) return { doc, error: `Another trigger is already called "${name}" (capitals do not count).` };
    script = renameInScript(script, [['T_', was.name, name]]);
  }
  const next: TriggerMeta = { name: name ?? was.name, enabled: patch.enabled ?? was.enabled, once: patch.once ?? was.once };
  if (next.name === was.name && next.enabled === was.enabled && next.once === was.once) return { doc };
  metas[index] = next;
  return { doc: write(doc, { ...m, script, triggers: metas }) };
}

// --- objectives (the O_ constants) ----------------------------------------------------------------

export const OBJECTIVE_STATE_NAMES: readonly ObjectiveState[] = ['hidden', 'shown', 'done', 'failed'];

export function addObjective(doc: LevelDoc): LevelDoc {
  const m = missionOf(doc);
  if (m.objectives.length >= MISSION_CAPS.objectives) return doc;
  const used = new Set(m.objectives.map((o) => lower(o.key)));
  let n = 1;
  while (used.has(`objective${n}`)) n++;
  return write(doc, { ...m, objectives: [...m.objectives, { key: `objective${n}`, text: '', state: 'shown' }] });
}

export function deleteObjective(doc: LevelDoc, index: number): LevelDoc {
  const m = missionOf(doc);
  return m.objectives[index] ? write(doc, { ...m, objectives: m.objectives.filter((_, i) => i !== index) }) : doc;
}

/** Edits an objective. A new key updates `O_` constants in the script. */
export function setObjective(doc: LevelDoc, index: number, patch: { key?: string; text?: string; state?: ObjectiveState }): { doc: LevelDoc; error?: string } {
  const m = missionOf(doc);
  const was = m.objectives[index];
  if (!was) return { doc };
  const key = patch.key?.trim() ?? was.key;
  let script = m.script;
  if (key !== was.key) {
    if (!LEVEL_NAME.test(key)) return { doc, error: 'An objective key starts with a letter and then uses letters, digits and underscores.' };
    if (m.objectives.some((o, i) => i !== index && lower(o.key) === lower(key))) return { doc, error: `Another objective already uses "${key}".` };
    script = renameInScript(script, [['O_', was.key, key]]);
  }
  const next: ObjectiveDef = { key, text: (patch.text ?? was.text).slice(0, MISSION_CAPS.textLength), state: patch.state ?? was.state };
  if (next.key === was.key && next.text === was.text && next.state === was.state) return { doc };
  return { doc: write(doc, { ...m, script, objectives: m.objectives.map((o, i) => (i === index ? next : o)) }) };
}
