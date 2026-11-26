import { mangle, type LevelDoc } from '@wst/engine';

/**
 * Renaming a named thing in the level (region, marker, path, named unit or building, faction, class, objective, string, trigger) changes
 * its script constant (`R_NORTH_GATE`, `S_INTRO`, ...), so the trigger script has to follow or its uses stop meaning anything. Pure
 * functions over the script text and the document: no DOM, nothing here decides whether the new name is allowed.
 */

export type ConstKind = 'region' | 'marker' | 'path' | 'object' | 'faction' | 'class' | 'objective' | 'string' | 'trigger';

export const CONST_PREFIX: Readonly<Record<ConstKind, string>> = {
  region: 'R_',
  marker: 'MK_',
  path: 'P_',
  object: 'U_',
  faction: 'F_',
  class: 'C_',
  objective: 'O_',
  string: 'S_',
  trigger: 'T_',
};

/** The script constant for a name (the engine's own naming rule), or undefined when the name has no letters or digits. */
export function constantOf(kind: ConstKind, name: string): string | undefined {
  const m = mangle(name);
  return m ? CONST_PREFIX[kind] + m : undefined;
}

const WORD = /[A-Za-z0-9_]/;

/** `text` with every whole-token use of the constant `from` turned into `to`. `R_GATE` is not found inside `R_GATE2`, `XR_GATE` or `MK_R_GATE`. */
export function renameToken(text: string, from: string, to: string): string {
  if (!from || from === to || !text.includes(from)) return text;
  let out = '';
  let at = 0;
  for (let i = text.indexOf(from); i !== -1; i = text.indexOf(from, at)) {
    const before = i > 0 ? text[i - 1] : '';
    const after = text[i + from.length] ?? '';
    if ((before && WORD.test(before)) || (after && WORD.test(after))) {
      out += text.slice(at, i + 1);
      at = i + 1;
    } else {
      out += text.slice(at, i) + to;
      at = i + from.length;
    }
  }
  return out + text.slice(at);
}

/** The mission script text of a level (empty when it has none). */
export function scriptOf(doc: LevelDoc): string {
  const t = doc.triggers as { script?: unknown } | null | undefined;
  return t && typeof t === 'object' && !Array.isArray(t) && typeof t.script === 'string' ? t.script : '';
}

/** The document with its script text replaced; the same document when the text is the same or the level has no mission script object. Other trigger fields are kept as they are. */
export function withScript(doc: LevelDoc, script: string): LevelDoc {
  const t = doc.triggers as Record<string, unknown> | null | undefined;
  if (!t || typeof t !== 'object' || Array.isArray(t) || typeof t.script !== 'string' || t.script === script) return doc;
  return { ...doc, triggers: { ...t, script } };
}

/**
 * The document with every use of the old name's constant in the script turned into the new name's. Nothing changes when either name has
 * no constant, or both give the same one (a rename of case or punctuation only).
 */
export function renameInScript(doc: LevelDoc, kind: ConstKind, oldName: string, newName: string): LevelDoc {
  const from = constantOf(kind, oldName);
  const to = constantOf(kind, newName);
  if (!from || !to || from === to) return doc;
  return withScript(doc, renameToken(scriptOf(doc), from, to));
}
