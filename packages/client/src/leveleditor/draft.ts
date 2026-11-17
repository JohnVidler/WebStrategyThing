import { parseLevel, serialiseLevel, type LevelDoc } from '@wst/engine';

/**
 * The autosaved draft: the document as level-file text in `localStorage`, offered back when the editor opens. Every access is guarded: the editor works without storage.
 *
 * One draft per slot: '' for a level with no file yet (New, Open file), and `campaign/level` for a level saved in the campaigns folder, so
 * editing one never overwrites the draft of another. A slot's draft also remembers `base`, the hash of the file it was started from;
 * `draftChoice` decides from that whether it is offered (see below).
 */

const KEY = 'wst-level-editor-draft';
const keyOf = (slot: string): string => (slot ? `${KEY}:${slot}` : KEY);
const baseKeyOf = (slot: string): string => `${keyOf(slot)}:base`;

export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const defaultStorage = (): DraftStorage | undefined => {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
};

export function saveDraft(doc: LevelDoc, storage: DraftStorage | undefined = defaultStorage(), slot = '', base = ''): boolean {
  try {
    storage?.setItem(keyOf(slot), serialiseLevel(doc));
    storage?.setItem(baseKeyOf(slot), base);
    return storage !== undefined;
  } catch {
    return false;
  }
}

/** The saved draft, if there is one that still reads as a level. */
export function loadDraft(storage: DraftStorage | undefined = defaultStorage(), slot = ''): LevelDoc | undefined {
  try {
    const text = storage?.getItem(keyOf(slot));
    if (!text) return undefined;
    return parseLevel(JSON.parse(text)).doc;
  } catch {
    return undefined;
  }
}

/** The hash of the file the slot's draft was started from ('' when it was not made from a file). */
export function loadDraftBase(storage: DraftStorage | undefined = defaultStorage(), slot = ''): string {
  try {
    return storage?.getItem(baseKeyOf(slot)) ?? '';
  } catch {
    return '';
  }
}

export function clearDraft(storage: DraftStorage | undefined = defaultStorage(), slot = ''): void {
  try {
    storage?.removeItem(keyOf(slot));
    storage?.removeItem(baseKeyOf(slot));
  } catch {
    // Nothing to do: the draft is a convenience.
  }
}

/**
 * What to do with a slot's draft when the editor opens. `loaded` is the level file the editor just read (its canonical text and hash), or
 * undefined for a level with no file.
 *  - 'none': there is no draft worth offering (it is the file as it stands).
 *  - 'offer': restoring it continues the person's work on exactly the file they loaded.
 *  - 'stale': the file has changed on disk since the draft began (another tab, or a person). It is still offered, with a warning; if
 *    restored it keeps its old base hash, so the next Save meets the conflict question instead of overwriting the newer file.
 */
export function draftChoice(draftText: string, base: string, loaded?: { text: string; hash: string }): 'none' | 'offer' | 'stale' {
  if (!loaded) return 'offer';
  if (draftText === loaded.text) return 'none';
  return base === loaded.hash ? 'offer' : 'stale';
}
