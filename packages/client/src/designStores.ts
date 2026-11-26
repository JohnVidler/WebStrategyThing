import { CAMPAIGN_ID, DEFAULT_DESIGNS, makeDesignFile, type DesignEntry, type DesignFile } from '@wst/engine';

/*
 * The player's design stores, as plain data (no DOM, no storage access: designs.ts reads and
 * writes the text).
 *
 *  - Library: every design the player has (`wst-designs`). Each design is in or out of the
 *    DECK, the part taken into multiplayer and skirmish matches.
 *  - Campaign deck: one store per campaign (`wst-campaign-designs-<campaign id>`), same shape.
 *
 * A design file without deck flags (everything saved before the deck existed) loads with every
 * design in the deck, so nothing changes for the player until they move a design out.
 */

export type StoreKind = 'library' | 'campaign';

/** Which saved set a DesignStore reads and writes. */
export interface StoreKey {
  readonly kind: StoreKind;
  /** The localStorage key. */
  readonly key: string;
  /** Campaign stores only. */
  readonly campaign?: string;
}

export const LIBRARY_KEY = 'wst-designs';
export const LIBRARY_STORE: StoreKey = { kind: 'library', key: LIBRARY_KEY };

const CAMPAIGN_PREFIX = 'wst-campaign-designs-';

/** The store of one campaign. Throws if the id is not a plain campaign id (it becomes part of a storage key). */
export function campaignStore(campaignId: string): StoreKey {
  if (typeof campaignId !== 'string' || !CAMPAIGN_ID.test(campaignId)) throw new Error(`Not a valid campaign id: ${String(campaignId).slice(0, 40)}`);
  return { kind: 'campaign', key: CAMPAIGN_PREFIX + campaignId, campaign: campaignId };
}

/** A design in a library or campaign deck: an entry that always carries its deck flag. */
export type LibraryDesign = DesignEntry & { readonly deck: boolean };

const plain = (e: DesignEntry): DesignEntry => ({ name: e.name, parts: [...e.parts], program: e.program, retired: e.retired === true });

export class Library {
  private readonly byName = new Map<string, LibraryDesign>();

  /** From design entries; `deck` absent means in the deck. */
  static fromEntries(entries: readonly DesignEntry[]): Library {
    const lib = new Library();
    for (const e of entries) lib.put(e, e.deck !== false);
    return lib;
  }

  /** From a parsed design file (version 1 and 2 files have no flags: every design starts in the deck). */
  static fromFile(file: DesignFile): Library {
    return Library.fromEntries(file.classes);
  }

  get size(): number {
    return this.byName.size;
  }

  /** Every design, in the order they were added. */
  list(): LibraryDesign[] {
    return [...this.byName.values()];
  }

  get(name: string): LibraryDesign | undefined {
    return this.byName.get(name);
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  /** The designs taken into matches. */
  inDeck(): LibraryDesign[] {
    return this.list().filter((d) => d.deck);
  }

  /** The designs kept but not taken into matches. */
  outOfDeck(): LibraryDesign[] {
    return this.list().filter((d) => !d.deck);
  }

  /** Adds or replaces a design (the original position is kept when replacing). */
  put(entry: DesignEntry, deck = true): void {
    this.byName.set(entry.name, { ...plain(entry), deck });
  }

  /** Moves a design in or out of the deck. False if there is no such design. */
  setDeck(name: string, on: boolean): boolean {
    const d = this.byName.get(name);
    if (!d) return false;
    this.byName.set(name, { ...d, deck: on });
    return true;
  }

  /** Deletes a design from the store. False if there is no such design. */
  remove(name: string): boolean {
    return this.byName.delete(name);
  }

  /**
   * What an in-match autosave does: the match's classes update or add designs by name, and designs
   * the match did not load are never dropped. A design made or changed in a match joins the deck.
   * The exception is a retired copy of a design that is out of the deck: the match holds those only
   * because they were sent as "left out on purpose" (see `matchEntries`), so they change nothing.
   */
  mergeByName(incoming: readonly DesignEntry[]): { added: string[]; updated: string[] } {
    const added: string[] = [];
    const updated: string[] = [];
    for (const e of incoming) {
      const old = this.byName.get(e.name);
      if (old && !old.deck && e.retired === true) continue;
      this.put(e, true);
      (old ? updated : added).push(e.name);
    }
    return { added, updated };
  }

  /**
   * The offline Designer owns the whole library: replaces the designs with `entries` (which hold
   * every design) but keeps each design's deck flag. A name not seen before joins the deck.
   */
  syncFrom(entries: readonly DesignEntry[]): void {
    const flags = new Map([...this.byName].map(([n, d]) => [n, d.deck]));
    this.byName.clear();
    for (const e of entries) this.put(e, flags.get(e.name) ?? true);
  }

  /** Sets deck flags from entries that carry one (an uploaded file). Names not in the library are ignored. */
  applyFlags(entries: readonly DesignEntry[]): void {
    for (const e of entries) if (e.deck !== undefined) this.setDeck(e.name, e.deck);
  }

  /**
   * What joining a match sends: the deck, without flags. A STARTER or preset class that is out of
   * the deck is sent retired, because the server spares defaults a set does not mention (so a
   * default would otherwise stay in the match): retired means "left out on purpose". Any other
   * out-of-deck design is simply not sent. The library itself is not changed.
   */
  matchEntries(): DesignEntry[] {
    const out: DesignEntry[] = [];
    for (const d of this.byName.values()) {
      if (d.deck) out.push(plain(d));
      else if (DEFAULT_DESIGNS.has(d.name)) out.push({ ...plain(d), retired: true });
    }
    return out;
  }

  /** The store as a design file (carries every design and its deck flag). */
  toFile(game = ''): DesignFile {
    return makeDesignFile(this.list(), game);
  }
}
