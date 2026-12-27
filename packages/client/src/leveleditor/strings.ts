import { cleanPortrait, LEVEL_CAPS, mangle, type LevelDoc, type LevelString } from '@wst/engine';
import { missionOf } from './missionScript';
import { renameString, usesConstant } from './rename';

/** The level's dialogue lines (`LevelDoc.strings`): key, speaker and text. Pure functions on the document; no DOM. */

export const STRING_KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
export const MAX_STRINGS: number = LEVEL_CAPS.strings;
export const MAX_SPEAKER: number = LEVEL_CAPS.speakerLength;
export const MAX_TEXT: number = LEVEL_CAPS.textLength;

/** Why `key` cannot be a string key, or undefined. Two keys that make the same constant (`Hello` and `HELLO`) clash. */
export function keyError(doc: LevelDoc, key: string, except?: string): string | undefined {
  if (!STRING_KEY.test(key)) return 'A key starts with a letter and then uses letters, digits and underscores (up to 40).';
  for (const k of Object.keys(doc.strings)) if (k !== except && mangle(k) === mangle(key)) return `"${k}" already gives the constant S_${mangle(k)}. Pick a key that differs by more than capitals or punctuation.`;
  return undefined;
}

/** `base`, `base2`, ... the first key not used. */
export function freshKey(doc: LevelDoc, base = 'line'): string {
  for (let n = 1; ; n++) {
    const key = `${base}${n}`;
    if (!keyError(doc, key)) return key;
  }
}

export function addString(doc: LevelDoc, key?: string, speaker = '', text = ''): LevelDoc {
  if (Object.keys(doc.strings).length >= MAX_STRINGS) return doc;
  const k = key ?? freshKey(doc);
  if (keyError(doc, k)) return doc;
  return { ...doc, strings: { ...doc.strings, [k]: { speaker, text } } };
}

export function setString(doc: LevelDoc, key: string, patch: Partial<LevelString>): LevelDoc {
  const was = doc.strings[key];
  if (!was) return doc;
  const next: LevelString = { speaker: (patch.speaker ?? was.speaker).slice(0, MAX_SPEAKER), text: (patch.text ?? was.text).slice(0, MAX_TEXT) };
  const portrait = 'portrait' in patch ? patch.portrait?.trim() : was.portrait;
  if (portrait && cleanPortrait(portrait)) next.portrait = portrait;
  const help = ('help' in patch ? patch.help : was.help)?.slice(0, MAX_TEXT);
  if (help) next.help = help;
  const voice = 'voice' in patch ? patch.voice : was.voice;
  if (voice) next.voice = voice;
  if (next.speaker === was.speaker && next.text === was.text && next.portrait === was.portrait && next.help === was.help && next.voice === was.voice) return doc;
  return { ...doc, strings: { ...doc.strings, [key]: next } };
}

export function deleteString(doc: LevelDoc, key: string): LevelDoc {
  if (!(key in doc.strings)) return doc;
  const { [key]: _gone, ...rest } = doc.strings;
  return { ...doc, strings: rest };
}

/** Renames a key (and the script's uses of it). Refused with a reason when the new key is not allowed. */
export function renameKey(doc: LevelDoc, from: string, to: string): { doc: LevelDoc; error?: string } {
  const key = to.trim();
  if (key === from) return { doc };
  const error = keyError(doc, key, from);
  return error ? { doc, error } : { doc: renameString(doc, from, key) };
}

/** Speaker names to offer: the portrait table's, the strings' and the factions'. */
export const speakerNames = (doc: LevelDoc): string[] => [...new Set([...Object.keys(doc.speakers ?? {}), ...Object.values(doc.strings).map((s) => s.speaker), ...doc.factions.map((f) => f.name)].filter(Boolean))];

/** Sets (or, with an empty portrait, clears) the portrait of a speaker in the table. A reference that is not safe is refused (the doc comes back unchanged). */
export function setSpeakerPortrait(doc: LevelDoc, speaker: string, portrait: string): LevelDoc {
  const name = speaker.trim().slice(0, MAX_SPEAKER);
  if (!name) return doc;
  const { [name]: _was, ...rest } = doc.speakers ?? {};
  const p = portrait.trim();
  if (p && !cleanPortrait(p)) return doc;
  if (p && !(name in (doc.speakers ?? {})) && Object.keys(rest).length >= LEVEL_CAPS.speakers) return doc;
  const speakers = p ? { ...rest, [name]: p } : rest;
  const { speakers: _old, ...base } = doc;
  return Object.keys(speakers).length ? { ...base, speakers } : base;
}

export interface StringRow {
  readonly key: string;
  readonly speaker: string;
  readonly portrait: string;
  readonly text: string;
  readonly constant: string;
  readonly used: boolean;
}

/** Every string with its constant and whether the script uses it, in the level's order. */
export function stringRows(doc: LevelDoc): StringRow[] {
  const { script } = missionOf(doc);
  return Object.entries(doc.strings).map(([key, s]) => ({ key, speaker: s.speaker, portrait: s.portrait ?? '', text: s.text, constant: `S_${mangle(key)}`, used: usesConstant(script, `S_${mangle(key)}`) }));
}

/** String constants the script uses that no string has: the keys to offer to create (`S_HELLO` -> `HELLO`). */
export function missingKeys(doc: LevelDoc): string[] {
  const { script } = missionOf(doc);
  const have = new Set(Object.keys(doc.strings).map((k) => `S_${mangle(k)}`));
  const out: string[] = [];
  for (const m of script.matchAll(/(?<![A-Za-z0-9_])S_([A-Za-z0-9_]+)/g)) if (!have.has(m[0]) && !out.includes(m[1])) out.push(m[1]);
  return out;
}
