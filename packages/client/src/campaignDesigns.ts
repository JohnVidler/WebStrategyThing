import { DEFAULT_DESIGNS, defaultDesigns, locksScript, MAX_DESIGNS, PARTS, type CampaignLevelInfo, type DesignEntry } from '@wst/engine';
import { resetProgress } from './campaignProgress';
import { campaignStore, Library } from './designStores';
import { readLibrary, readStorage, writeLibrary, writeStorage } from './designs';
import type { ClientState } from './state';

/*
 * What the campaign half of the design stores does, apart from the screens (EDITOR_PLAN.md M3c).
 *
 *  - The player's campaign deck is the campaign store (`wst-campaign-designs-<id>`, see designStores.ts).
 *  - A level class the player reprogrammed is kept beside it (`wst-campaign-levelclasses-<id>`) as their
 *    version, and applied again in any level of the campaign with a class of that name and those parts.
 *  - Nothing here touches the library unless the player asked (`saveToLibrary`, `moveToLibrary`).
 *  - Bringing a design in copies it; the library keeps its own.
 */

/** Why a design cannot be used in a mission, or undefined when it can. Names only: this is for the picker and the parked list. */
export function missionRefusal(entry: Pick<DesignEntry, 'name' | 'parts'>, level: Pick<CampaignLevelInfo, 'limits' | 'missionClasses'> | undefined): string | undefined {
  if (!level) return undefined;
  if (level.missionClasses?.includes(entry.name)) return 'This mission has a class with this name';
  const { limits } = level;
  if (!limits) return undefined;
  if (limits.starters && DEFAULT_DESIGNS.has(entry.name) && !limits.starters.includes(entry.name)) return 'This mission holds this starter class back';
  for (const id of entry.parts) {
    const set = PARTS[id]?.slot === 'chassis' ? limits.chassis : limits.modules;
    if (set && !set.includes(id)) return `${PARTS[id]?.name ?? id} is not available in this mission`;
  }
  return undefined;
}

const entryOf = (d: DesignEntry): DesignEntry => ({ name: d.name, parts: [...d.parts], program: d.program, retired: d.retired === true });

/** The player's library as it is now: what is saved, or the defaults if nothing is (as the offline Designer shows it). */
export function libraryNow(): Library {
  return readLibrary(undefined, true) ?? Library.fromEntries(defaultDesigns());
}

/** The designs saved for a campaign (its deck), empty when there are none. */
export function campaignDeck(campaign: string): Library {
  return readLibrary(campaignStore(campaign), true) ?? new Library();
}

/**
 * Copies library designs into a campaign's deck by name (the library keeps its own). A design of the
 * same name already in the deck is replaced by the player's choice. Returns the names copied and why
 * any were not.
 */
export function bringFromLibrary(campaign: string, names: readonly string[]): { brought: DesignEntry[]; refused: string[] } {
  const library = libraryNow();
  const store = campaignStore(campaign);
  const deck = campaignDeck(campaign);
  const brought: DesignEntry[] = [];
  const refused: string[] = [];
  for (const name of names) {
    const d = library.get(name);
    if (!d || (!deck.has(name) && deck.size >= MAX_DESIGNS)) {
      refused.push(name);
      continue;
    }
    deck.put(entryOf(d), true);
    brought.push(entryOf(d));
  }
  if (brought.length && !writeLibrary(deck, store)) return { brought: [], refused: [...names] };
  return { brought, refused };
}

/** A name for a copy that does not clash: the name, then "name (campaign)", then "name (campaign 2)" and on, at most 24 characters. */
function freeName(name: string, taken: (n: string) => boolean): string {
  const fit = (suffix: string) => name.slice(0, 24 - suffix.length).trimEnd() + suffix;
  let candidate = fit(' (campaign)');
  for (let i = 2; taken(candidate) && i < 100; i++) candidate = fit(` (campaign ${i})`);
  return candidate;
}

const same = (a: DesignEntry, b: DesignEntry) => a.program === b.program && a.parts.length === b.parts.length && a.parts.every((p, i) => p === b.parts[i]);

/**
 * Parking: takes a design out of a campaign's deck and keeps it in the library. A design that is
 * not in the library is copied (out of the multiplayer deck). The library's own design of the same
 * name is never overwritten: when it differs, the copy is kept as well under a new name. Returns the
 * name it has in the library, or undefined if there was no such design.
 */
export function moveToLibrary(campaign: string, name: string): string | undefined {
  const store = campaignStore(campaign);
  const deck = campaignDeck(campaign);
  const d = deck.get(name);
  if (!d) return undefined;
  const library = readLibrary(undefined, true) ?? Library.fromEntries(defaultDesigns());
  const old = library.get(name);
  let kept = name;
  if (!old) library.put(entryOf(d), false);
  else if (!same(old, d)) {
    kept = freeName(name, (n) => library.has(n));
    library.put({ ...entryOf(d), name: kept }, false);
  }
  if (library.size > MAX_DESIGNS || !writeLibrary(library)) return undefined;
  deck.remove(name);
  writeLibrary(deck, store);
  return kept;
}

/** Whether the library already has a different design under this name (saving would replace it, so the player is asked). */
export function libraryClash(entry: DesignEntry): boolean {
  const old = readLibrary(undefined, true)?.get(entry.name);
  return !!old && !same(old, entry);
}

/**
 * "Save to my library": a copy of a design (a class the player owns in the match, a level class they
 * were given included). It joins the multiplayer deck only if it was already in it. Replaces a library
 * design of the same name, so ask first when `libraryClash`.
 */
export function saveToLibrary(entry: DesignEntry): boolean {
  const library = libraryNow();
  const old = library.get(entry.name);
  if (!old && library.size >= MAX_DESIGNS) return false;
  library.put(entryOf(entry), old ? old.deck : false);
  return writeLibrary(library);
}

/** Forgets what the player saved for a campaign: its designs and its kept level classes. The library is untouched. */
export function clearCampaignDesigns(campaign: string): void {
  const key = campaignStore(campaign).key;
  try {
    localStorage.removeItem(key);
    localStorage.removeItem(overridesKey(campaign));
  } catch {
    // the browser refuses: nothing to clear
  }
}

/** The campaign's Reset: progress always, and the campaign's saved designs only when the player chose to clear them too. The library is never touched. */
export function resetCampaign(campaign: string, alsoDesigns: boolean): void {
  resetProgress(campaign);
  if (alsoDesigns) clearCampaignDesigns(campaign);
}

// --- the player's version of a level class ------------------------------------------------------

/** The player's version of a level class: their program for the class with these parts. */
export interface ClassOverride {
  readonly parts: readonly string[];
  readonly program: string;
}

const overridesKey = (campaign: string): string => `wst-campaign-levelclasses-${campaign}`;

export function readOverrides(campaign: string): Record<string, ClassOverride> {
  const out: Record<string, ClassOverride> = {};
  try {
    const raw: unknown = JSON.parse(readStorage(overridesKey(campaign)) ?? '{}');
    if (raw && typeof raw === 'object') {
      for (const [name, v] of Object.entries(raw)) {
        const o = v as Partial<ClassOverride> | null;
        if (o && typeof o.program === 'string' && Array.isArray(o.parts) && o.parts.every((p) => typeof p === 'string')) out[name] = { parts: o.parts as string[], program: o.program };
      }
    }
  } catch {
    // unreadable: no overrides
  }
  return out;
}

export function writeOverrides(campaign: string, overrides: Record<string, ClassOverride>): boolean {
  return writeStorage(JSON.stringify(overrides), overridesKey(campaign));
}

const SETTLE_MS = 600;
const PENDING_MS = 5000;

/**
 * Keeps the player's reprogramming of the level classes they were given: applies a kept version when
 * the match starts and records a new one when the program changes. Needs the class and program messages
 * to have arrived, so a class is looked at `SETTLE_MS` after it is first seen.
 */
export class LevelClassKeeper {
  /** Last known program per class id (the level's own at first). */
  private readonly known = new Map<number, string>();
  private readonly seenAt = new Map<number, number>();
  private readonly pending = new Map<number, { program: string; until: number }>();
  private overrides: Record<string, ClassOverride>;

  constructor(
    private readonly state: ClientState,
    readonly campaign: string,
    private readonly upload: (blueprint: number, source: string) => void,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.overrides = readOverrides(campaign);
  }

  /** Call whenever class info or programs arrive. */
  sync(): void {
    const t = this.now();
    let changed = false;
    for (const bp of this.state.blueprints.ownedBy(this.state.myId)) {
      if (bp.origin !== 'level' || locksScript(bp) || bp.stats.cyclesPerTick <= 0) continue;
      const first = this.seenAt.get(bp.id);
      if (first === undefined) {
        this.seenAt.set(bp.id, t);
        continue;
      }
      const cur = this.state.programs.get(bp.id) ?? '';
      if (!this.known.has(bp.id)) {
        if (t - first < SETTLE_MS) continue;
        this.known.set(bp.id, cur);
        const mine = this.overrides[bp.name];
        if (mine && mine.program !== cur && mine.parts.join(',') === bp.parts.join(',')) {
          this.pending.set(bp.id, { program: mine.program, until: t + PENDING_MS });
          this.known.set(bp.id, mine.program);
          this.upload(bp.id, mine.program);
        }
        continue;
      }
      const wait = this.pending.get(bp.id);
      if (wait && cur !== wait.program && t < wait.until) continue;
      this.pending.delete(bp.id);
      if (cur !== this.known.get(bp.id)) {
        this.known.set(bp.id, cur);
        this.overrides[bp.name] = { parts: [...bp.parts], program: cur };
        changed = true;
      }
    }
    if (changed) writeOverrides(this.campaign, this.overrides);
    // A class seen a moment ago is looked at again once its program has had time to arrive.
    if (!this.timer && [...this.seenAt.keys()].some((id) => !this.known.has(id))) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.sync();
      }, SETTLE_MS + 50);
    }
  }

  private timer: ReturnType<typeof setTimeout> | undefined;
}
