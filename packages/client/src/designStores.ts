import {
  DEFAULT_DESIGNS,
  designHash,
  makeDesignFile,
  mergeDesigns,
  parseDesignFile,
  PARTS,
  type DesignEntry,
  type DesignFile,
} from '@wst/engine';
import { GAME_VERSION } from './version';

/*
 * Where the player's designs live in this browser (EDITOR_PLAN M3c). There are two kinds of store, both
 * a design file (see `engine/src/game/designs.ts`) under their own `localStorage` key:
 *
 *  - the library (`wst-designs`): every design the player has. Each carries a deck flag; only the deck is
 *    taken into multiplayer and skirmish matches.
 *  - a campaign's store (`wst-campaign-designs-<campaign id>`): the designs made for that campaign, plus the
 *    player's version of the mission classes they reprogrammed.
 *
 * Nothing here talks to a match; `designs.ts` (the in-match store) and `localdesigns.ts` (the menu Designer)
 * use it. Every write goes through `writeStore`, which caps the size and says so when a save does not fit.
 */

export interface DesignStoreSpec {
  readonly kind: 'library' | 'campaign';
  /** The `localStorage` key. */
  readonly key: string;
  readonly campaign?: string;
  /** Plain words for messages. */
  readonly label: string;
}

export const LIBRARY_STORE: DesignStoreSpec = { kind: 'library', key: 'wst-designs', label: 'your designs' };

export const CAMPAIGN_STORE_PREFIX = 'wst-campaign-designs-';

export const campaignStore = (campaign: string): DesignStoreSpec => ({
  kind: 'campaign',
  key: `${CAMPAIGN_STORE_PREFIX}${campaign}`,
  campaign,
  label: 'this campaign’s designs',
});

/** Most characters one store may take in `localStorage` (about 5 MB is shared by the whole site, so each store is capped). */
export const STORE_CAPS: Readonly<Record<DesignStoreSpec['kind'], number>> = { library: 1_500_000, campaign: 600_000 };

export type WriteResult = { ok: true } | { ok: false; reason: 'cap' | 'blocked'; message: string };

export function readStoreText(spec: DesignStoreSpec): string | null {
  try {
    return localStorage.getItem(spec.key);
  } catch {
    return null;
  }
}

/** Stores text, refusing (without touching what is stored) when it is over the store's cap or the browser will not take it. */
export function writeStoreText(spec: DesignStoreSpec, text: string): WriteResult {
  if (text.length > STORE_CAPS[spec.kind]) {
    return { ok: false, reason: 'cap', message: `${spec.label[0].toUpperCase()}${spec.label.slice(1)} are too big to save here (${Math.round(text.length / 1000)} KB; the limit is ${Math.round(STORE_CAPS[spec.kind] / 1000)} KB). Download them to keep a copy, and retire or delete designs you no longer need.` };
  }
  try {
    localStorage.setItem(spec.key, text);
    return { ok: true };
  } catch {
    return { ok: false, reason: 'blocked', message: 'This browser has no room left to store designs (or is blocking storage); use Download designs to keep a copy.' };
  }
}

export function clearStore(spec: DesignStoreSpec): void {
  try {
    localStorage.removeItem(spec.key);
  } catch {
    // nothing to clear
  }
}

/** The file in a store, or undefined when there is none or it cannot be read. */
export function readStoreFile(spec: DesignStoreSpec): DesignFile | undefined {
  const text = readStoreText(spec);
  if (!text) return undefined;
  try {
    return parseDesignFile(JSON.parse(text));
  } catch {
    return undefined;
  }
}

/** The designs in a store exactly as saved (deck flags and all), or an empty list. */
export function storedEntries(spec: DesignStoreSpec): DesignEntry[] {
  return [...(readStoreFile(spec)?.classes ?? [])];
}

/**
 * Saved files carry the git hash of the game they were last accepted under. Until the player has answered
 * the "game was updated" question, saves keep the old stamp (the menu designer saves too, and must not
 * hide the question from the match). One stamp per store.
 */
const stamps = new Map<string, string>();

export function currentStamp(spec: DesignStoreSpec): string {
  let s = stamps.get(spec.key);
  if (s === undefined) s = readStoreFile(spec)?.game ?? GAME_VERSION;
  stamps.set(spec.key, s);
  return s;
}

/** The player has dealt with this game version's changes to the defaults. */
export function acceptGameVersion(spec: DesignStoreSpec): void {
  stamps.set(spec.key, GAME_VERSION);
}

export function writeStoreEntries(spec: DesignStoreSpec, entries: readonly DesignEntry[], game = currentStamp(spec)): WriteResult {
  return writeStoreText(spec, JSON.stringify(makeDesignFile(entries, game)));
}

/** Drops default classes that are still exactly the current default and active: a campaign store only holds the player's own work. */
export function withoutPlainDefaults(entries: readonly DesignEntry[]): DesignEntry[] {
  return entries.filter((e) => {
    if (e.levelClass || e.retired) return true;
    const t = DEFAULT_DESIGNS.get(e.name);
    return !t || designHash(t.parts, t.program) !== designHash(e.parts, e.program);
  });
}

/**
 * Saves what a match (or the menu Designer) holds into a store, merging by name: designs the match did not
 * load stay. `keepDeck` is for the menu Designer, which holds the whole library, so being active there does
 * not put a design in the deck. A campaign store never keeps plain defaults.
 */
export function mergeIntoStore(
  spec: DesignStoreSpec,
  fromMatch: readonly DesignEntry[],
  opts: { keepDeck?: boolean; levelVersions?: ReadonlyMap<string, DesignEntry | null>; levelParts?: ReadonlyMap<string, readonly string[]> } = {},
): WriteResult {
  const stored = storedEntries(spec);
  let merged = mergeDesigns(stored, fromMatch, opts.keepDeck === true);
  if (opts.levelVersions || opts.levelParts) merged = mergeLevelVersions(merged, opts.levelVersions ?? new Map(), opts.levelParts ?? new Map());
  if (spec.kind === 'campaign') merged = withoutPlainDefaults(merged);
  return writeStoreEntries(spec, merged);
}

/**
 * The player's versions of mission classes in a campaign store. `versions` has, per class name the match holds,
 * the player's program (a `levelClass` entry) or null when it is back to the mission's own. A stored version
 * whose parts differ from the mission's class of that name (`levelParts`) belongs to a different class and is dropped.
 */
export function mergeLevelVersions(
  entries: readonly DesignEntry[],
  versions: ReadonlyMap<string, DesignEntry | null>,
  levelParts: ReadonlyMap<string, readonly string[]>,
): DesignEntry[] {
  const out: DesignEntry[] = [];
  const placed = new Set<string>();
  for (const e of entries) {
    if (!e.levelClass) {
      out.push(e);
      continue;
    }
    const parts = levelParts.get(e.name);
    if (parts && parts.join(',') !== e.parts.join(',')) continue; // a different class of that name: not this one's version
    if (versions.has(e.name)) {
      const v = versions.get(e.name);
      placed.add(e.name);
      if (v) out.push({ ...v, levelClass: true, deck: true, base: null });
      continue; // null: back to the mission's own program
    }
    out.push(e);
  }
  for (const [name, v] of versions) if (v && !placed.has(name)) out.push({ ...v, levelClass: true, deck: true, base: null });
  return out;
}

/** Sets the deck flag of designs by name in the library. */
export function setDeck(spec: DesignStoreSpec, names: readonly string[], inDeck: boolean): WriteResult {
  const set = new Set(names);
  const entries = storedEntries(spec).map((e) => (set.has(e.name) && !e.levelClass ? { ...e, deck: inDeck } : e));
  return writeStoreEntries(spec, entries);
}

/**
 * Puts designs into a store, by name, with their own deck flags (an upload, or a copy between stores).
 * `replace` also keeps the store's other designs, retired (what loading a replacing set does in a match).
 */
export function overlayIntoStore(spec: DesignStoreSpec, incoming: readonly DesignEntry[], replace = false): WriteResult {
  const stored = storedEntries(spec);
  const named = new Set(incoming.map((e) => e.name));
  const keep = stored.filter((e) => e.levelClass || !named.has(e.name)).map((e) => (replace && !e.levelClass && !DEFAULT_DESIGNS.has(e.name) ? { ...e, retired: true } : e));
  return writeStoreEntries(spec, [...keep, ...incoming.filter((e) => !e.levelClass)]);
}

/** Takes designs out of a store by name; returns what was removed. */
export function removeFromStore(spec: DesignStoreSpec, names: readonly string[]): { removed: DesignEntry[]; result: WriteResult } {
  const set = new Set(names);
  const stored = storedEntries(spec);
  const removed = stored.filter((e) => !e.levelClass && set.has(e.name));
  const result = writeStoreEntries(
    spec,
    stored.filter((e) => e.levelClass || !set.has(e.name)),
  );
  return { removed, result };
}

export const sameDesign = (a: DesignEntry, b: DesignEntry): boolean =>
  designHash(a.parts, a.program) === designHash(b.parts, b.program) && (a.retired === true) === (b.retired === true);

/**
 * Copies designs from one store to another. A design whose name is already in the target with different
 * contents is a clash: it is only replaced when its name is in `replace`, never quietly. Returns what went in
 * and what was left alone for a clash.
 */
export function copyBetween(
  from: DesignStoreSpec,
  to: DesignStoreSpec,
  names: readonly string[],
  opts: { deck: boolean; replace?: ReadonlySet<string> } = { deck: true },
): { copied: string[]; clashed: string[]; result: WriteResult } {
  const source = storedEntries(from).filter((e) => !e.levelClass && names.includes(e.name));
  return copyEntries(to, source, opts);
}

/** As `copyBetween`, for entries already in hand (a design that is only in the open match). */
export function copyEntries(
  to: DesignStoreSpec,
  source: readonly DesignEntry[],
  opts: { deck: boolean; replace?: ReadonlySet<string> } = { deck: true },
): { copied: string[]; clashed: string[]; result: WriteResult } {
  const target = storedEntries(to);
  const byName = new Map(target.filter((e) => !e.levelClass).map((e) => [e.name, e]));
  const copied: string[] = [];
  const clashed: string[] = [];
  const incoming: DesignEntry[] = [];
  for (const e of source) {
    const there = byName.get(e.name);
    if (there && !sameDesign(there, e) && !opts.replace?.has(e.name)) {
      clashed.push(e.name);
      continue;
    }
    copied.push(e.name);
    incoming.push({ name: e.name, parts: [...e.parts], program: e.program, retired: e.retired, deck: there && sameDesign(there, e) ? there.deck !== false : opts.deck, base: undefined });
  }
  if (!incoming.length) return { copied, clashed, result: { ok: true } };
  return { copied, clashed, result: overlayIntoStore(to, incoming) };
}

export interface PartLimits {
  readonly chassis?: Iterable<string>;
  readonly modules?: Iterable<string>;
  readonly starters?: Iterable<string>;
}

/** Whether a mission with these limits allows this design (every part, and a starter or drone preset only when listed). */
export function allowedByLimits(entry: Pick<DesignEntry, 'name' | 'parts'>, limits: PartLimits | undefined): boolean {
  if (!limits) return true;
  const chassis = limits.chassis && new Set(limits.chassis);
  const modules = limits.modules && new Set(limits.modules);
  for (const p of entry.parts) {
    const set = PARTS[p]?.slot === 'chassis' ? chassis : modules;
    if (set && !set.has(p)) return false;
  }
  if (limits.starters && DEFAULT_DESIGNS.has(entry.name) && !new Set(limits.starters).has(entry.name)) return false;
  return true;
}
