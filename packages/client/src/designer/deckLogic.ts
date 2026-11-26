/*
 * The pure parts of the library and deck screen of the main-menu Designer: which designs are
 * selected, which moves actually change something, and the warning for a deck that would break a
 * match. No DOM, so it is tested directly (client/test/deckUi.test.ts).
 */

/** What the deck screen needs to know about one design. */
export interface DeckDesign {
  readonly name: string;
  readonly structure: boolean;
  readonly retired: boolean;
  readonly deck: boolean;
  /** One of the classes every player starts with. */
  readonly starter: boolean;
}

/** Ctrl/Cmd-click or the checkbox: adds the name to the selection, or takes it out if it is there. Returns a new set. */
export function toggleSelected(selected: ReadonlySet<string>, name: string): Set<string> {
  const next = new Set(selected);
  if (!next.delete(name)) next.add(name);
  return next;
}

/**
 * Shift-click: selects everything between the anchor and the target in the order shown (added to
 * the selection already made). With no usable anchor it selects just the target.
 */
export function rangeSelected(selected: ReadonlySet<string>, order: readonly string[], anchor: string | undefined, target: string): Set<string> {
  const next = new Set(selected);
  const a = anchor === undefined ? -1 : order.indexOf(anchor);
  const b = order.indexOf(target);
  if (b < 0) return next;
  if (a < 0) {
    next.add(target);
    return next;
  }
  for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(order[i]!);
  return next;
}

/** Drops names that are no longer in the library (after a delete or a reset). */
export function pruneSelected(selected: ReadonlySet<string>, designs: readonly DeckDesign[]): Set<string> {
  const known = new Set(designs.map((d) => d.name));
  return new Set([...selected].filter((n) => known.has(n)));
}

/** Which of `names` a move to `toDeck` really changes (already there: nothing to do). Order follows `names`. */
export function namesToMove(names: Iterable<string>, designs: readonly DeckDesign[], toDeck: boolean): string[] {
  const state = new Map(designs.map((d) => [d.name, d.deck]));
  const out: string[] = [];
  for (const n of names) if (state.has(n) && state.get(n) !== toDeck && !out.includes(n)) out.push(n);
  return out;
}

/** What dragging a card carries: the whole selection if the card is part of it, otherwise just the card. */
export function dragNames(selected: ReadonlySet<string>, grabbed: string): string[] {
  return selected.has(grabbed) ? [...selected] : [grabbed];
}

/**
 * A plain sentence when the deck would leave a match without something it needs, or null when it is
 * fine. A warning only: the player may still play with it. Retired designs do not count (a match
 * does not offer them).
 */
export function deckWarning(designs: readonly DeckDesign[]): string | null {
  const live = designs.filter((d) => d.deck && !d.retired);
  if (!live.length) return 'Your deck is empty: you would start matches with no units and no buildings. Add some designs to it.';
  const units = live.some((d) => !d.structure);
  const buildings = live.some((d) => d.structure);
  if (!units && !buildings) return null;
  if (!units) return 'Your deck has no units: you would not be able to produce anything that moves. Add a unit design.';
  if (!buildings) return 'Your deck has no buildings: you would not be able to build a base. Add a building design.';
  return null;
}

/** How many designs are in the deck and how many starter classes are left out of it (for the summary line). */
export function deckCounts(designs: readonly DeckDesign[]): { inDeck: number; libraryOnly: number; startersOut: number } {
  let inDeck = 0;
  let libraryOnly = 0;
  let startersOut = 0;
  for (const d of designs) {
    if (d.retired) continue;
    if (d.deck) inDeck++;
    else {
      libraryOnly++;
      if (d.starter) startersOut++;
    }
  }
  return { inDeck, libraryOnly, startersOut };
}
