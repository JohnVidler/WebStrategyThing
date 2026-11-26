import { LEVEL_CAPS, mangle, sayTicks, type LevelDoc, type LevelString } from '@wst/engine';
import type { Problem } from './problems';
import { renameInScript, scriptOf } from './renames';

/**
 * The Strings tab's edits and checks as pure functions (no DOM): dialogue lines keyed by name, each with a speaker and text. Each edit
 * takes a document and returns a new one, or the very same document when nothing changed (the session ignores that, so a refused edit
 * is never an undo step). A line `INTRO` is the script constant `S_INTRO`; renaming a key rewrites its uses in the trigger script.
 */

/** The same rule as the level reader (`parse.ts`). */
export const STRING_KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
export const STRING_CAPS = { count: LEVEL_CAPS.strings, speaker: LEVEL_CAPS.speakerLength, text: LEVEL_CAPS.textLength } as const;
/** Server ticks in a second (the server runs at 10 Hz), to show a line's length in seconds. */
export const TICKS_PER_SECOND = 10;

export interface StringEntry {
  key: string;
  speaker: string;
  text: string;
}

export const stringEntries = (doc: LevelDoc): StringEntry[] => Object.entries(doc.strings).map(([key, s]) => ({ key, speaker: s.speaker, text: s.text }));

const withStrings = (doc: LevelDoc, entries: readonly [string, LevelString][]): LevelDoc => ({ ...doc, strings: Object.fromEntries(entries) });
const entriesOf = (doc: LevelDoc): [string, LevelString][] => Object.entries(doc.strings);

/** Why `key` cannot be a string key, or undefined. `except` is the key being renamed. Keys that differ only in case or punctuation give the same constant, so they clash. */
export function stringKeyError(doc: LevelDoc, key: string, except?: string): string | undefined {
  if (!STRING_KEY.test(key)) return 'A key is letters, digits and underscores, starting with a letter, up to 40 characters.';
  const m = mangle(key);
  for (const k of Object.keys(doc.strings)) if (k !== except && (k === key || mangle(k) === m)) return `The key "${key}" is too like "${k}": both would be S_${m}.`;
  return undefined;
}

/** A key not yet used, built from `base` (`LINE`, then `LINE_2`, `LINE_3`, ...). */
export function freshKey(doc: LevelDoc, base = 'LINE'): string {
  const stem = STRING_KEY.test(base) ? base.replace(/_\d+$/, '') || base : 'LINE';
  const room = (k: string): boolean => !stringKeyError(doc, k);
  if (room(stem)) return stem;
  for (let n = 2; n < 100_000; n++) {
    const k = `${stem.slice(0, 39 - String(n).length)}_${n}`;
    if (room(k)) return k;
  }
  return stem;
}

/** Adds an empty line at the end (or after `after`). Refused at the cap. */
export function addString(doc: LevelDoc, after?: string): { doc: LevelDoc; key?: string; error?: string } {
  const list = entriesOf(doc);
  if (list.length >= STRING_CAPS.count) return { doc, error: `A level may have at most ${STRING_CAPS.count} lines.` };
  const key = freshKey(doc);
  const at = after === undefined ? -1 : list.findIndex(([k]) => k === after);
  list.splice(at < 0 ? list.length : at + 1, 0, [key, { speaker: '', text: '' }]);
  return { doc: withStrings(doc, list), key };
}

/** Sets a line's speaker and/or text (cut to the length caps). */
export function setStringFields(doc: LevelDoc, key: string, patch: { speaker?: string; text?: string }): LevelDoc {
  const cur = doc.strings[key];
  if (!cur) return doc;
  const speaker = patch.speaker === undefined ? cur.speaker : patch.speaker.slice(0, STRING_CAPS.speaker);
  const text = patch.text === undefined ? cur.text : patch.text.slice(0, STRING_CAPS.text);
  if (speaker === cur.speaker && text === cur.text) return doc;
  return { ...doc, strings: { ...doc.strings, [key]: { speaker, text } } };
}

/** Renames a key, keeping its place in the list, and rewrites its uses in the trigger script. Refused (same document and an error) for a bad or clashing key. */
export function renameString(doc: LevelDoc, from: string, raw: string): { doc: LevelDoc; error?: string } {
  const to = raw.trim();
  if (!(from in doc.strings) || to === from) return { doc };
  const error = stringKeyError(doc, to, from);
  if (error) return { doc, error };
  const renamed = withStrings(doc, entriesOf(doc).map(([k, s]) => [k === from ? to : k, s]));
  return { doc: renameInScript(renamed, 'string', from, to) };
}

export function removeString(doc: LevelDoc, key: string): LevelDoc {
  if (!(key in doc.strings)) return doc;
  return withStrings(doc, entriesOf(doc).filter(([k]) => k !== key));
}

/** A copy of a line right after it, with a new key (`INTRO_2`). */
export function duplicateString(doc: LevelDoc, key: string): { doc: LevelDoc; key?: string; error?: string } {
  const list = entriesOf(doc);
  const at = list.findIndex(([k]) => k === key);
  if (at < 0) return { doc };
  if (list.length >= STRING_CAPS.count) return { doc, error: `A level may have at most ${STRING_CAPS.count} lines.` };
  const copy = freshKey(doc, key);
  list.splice(at + 1, 0, [copy, { ...list[at][1] }]);
  return { doc: withStrings(doc, list), key: copy };
}

/** Moves a line up (-1) or down (+1) in the list; the same document at either end. The order sets each line's constant value, but scripts name lines, so nothing else changes. */
export function moveString(doc: LevelDoc, key: string, delta: -1 | 1): LevelDoc {
  const list = entriesOf(doc);
  const at = list.findIndex(([k]) => k === key);
  const to = at + delta;
  if (at < 0 || to < 0 || to >= list.length) return doc;
  [list[at], list[to]] = [list[to], list[at]];
  return withStrings(doc, list);
}

/** The keys whose key, speaker or text contains the query (ignoring case); every key for an empty query. */
export function filterStrings(doc: LevelDoc, query: string): string[] {
  const q = query.trim().toLowerCase();
  return stringEntries(doc)
    .filter((e) => !q || e.key.toLowerCase().includes(q) || e.speaker.toLowerCase().includes(q) || e.text.toLowerCase().includes(q))
    .map((e) => e.key);
}

// --- length and use -------------------------------------------------------------------------------

/** How long a line plays when the script says it: the engine's own rule, in ticks and in seconds. */
export function lineLength(text: string): { ticks: number; seconds: number } {
  const ticks = sayTicks(text);
  return { ticks, seconds: ticks / TICKS_PER_SECOND };
}

export const lengthLabel = (text: string): string => {
  const { ticks, seconds } = lineLength(text);
  return `${ticks} ticks (${seconds.toFixed(1)} s)`;
};

const STRING_TOKEN = /(?<![A-Za-z0-9_])S_[A-Z0-9_]+(?![A-Za-z0-9_])/g;

/** Every `S_...` constant the script text mentions, once each, in order of first use. */
export function usedStringConstants(script: string): string[] {
  return [...new Set(script.match(STRING_TOKEN) ?? [])];
}

export interface StringUse {
  /** Keys no `S_` constant of the script refers to. */
  unused: string[];
  /** Constants the script uses that no key gives. */
  missing: string[];
  /** Keys that give the same constant as an earlier one (that constant belongs to the first only). */
  clashes: string[];
}

export function stringUse(doc: LevelDoc): StringUse {
  const used = new Set(usedStringConstants(scriptOf(doc)));
  const own = new Set<string>();
  const unused: string[] = [];
  const clashes: string[] = [];
  for (const k of Object.keys(doc.strings)) {
    const m = mangle(k);
    const c = `S_${m}`;
    if (!m || own.has(c)) {
      clashes.push(k);
      continue;
    }
    own.add(c);
    if (!used.has(c)) unused.push(k);
  }
  return { unused, missing: [...used].filter((c) => !own.has(c)), clashes };
}

/** Warnings for the Problems list and the Strings tab. */
export function stringProblems(doc: LevelDoc): Problem[] {
  const u = stringUse(doc);
  return [
    ...u.clashes.map((k): Problem => ({ level: 'error', text: `The line "${k}" gives the same constant as an earlier line, so the script cannot use it.`, go: { tab: 'strings', string: k } })),
    ...u.missing.map((c): Problem => ({ level: 'warning', text: `The script uses ${c}, but no dialogue line has that key.`, go: { tab: 'strings' } })),
    ...u.unused.map((k): Problem => ({ level: 'warning', text: `The line "${k}" is never used: the script does not mention S_${mangle(k)}.`, go: { tab: 'strings', string: k } })),
  ];
}
