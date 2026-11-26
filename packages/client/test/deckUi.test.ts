import { describe, expect, it } from 'vitest';
import { Library } from '../src/designStores';
import { deckCounts, deckWarning, dragNames, namesToMove, pruneSelected, rangeSelected, toggleSelected, type DeckDesign } from '../src/designer/deckLogic';

const d = (name: string, o: Partial<DeckDesign> = {}): DeckDesign => ({ name, structure: false, retired: false, deck: true, starter: false, ...o });

describe('deck selection', () => {
  it('toggles a name without changing the old set', () => {
    const a = new Set(['x']);
    const b = toggleSelected(a, 'y');
    expect([...b]).toEqual(['x', 'y']);
    expect([...a]).toEqual(['x']);
    expect([...toggleSelected(b, 'x')]).toEqual(['y']);
  });

  it('selects a range in the order shown, either direction, and keeps earlier picks', () => {
    const order = ['a', 'b', 'c', 'd', 'e'];
    expect([...rangeSelected(new Set(), order, 'b', 'd')].sort()).toEqual(['b', 'c', 'd']);
    expect([...rangeSelected(new Set(['a']), order, 'd', 'c')].sort()).toEqual(['a', 'c', 'd']);
  });

  it('selects just the target with no usable anchor', () => {
    expect([...rangeSelected(new Set(), ['a', 'b'], undefined, 'b')]).toEqual(['b']);
    expect([...rangeSelected(new Set(), ['a', 'b'], 'gone', 'b')]).toEqual(['b']);
    expect([...rangeSelected(new Set(['a']), ['a', 'b'], 'a', 'missing')]).toEqual(['a']);
  });

  it('forgets selected names that are no longer in the library', () => {
    expect([...pruneSelected(new Set(['a', 'zzz']), [d('a')])]).toEqual(['a']);
  });

  it('drags the whole selection when the grabbed card is in it, otherwise just the card', () => {
    expect(dragNames(new Set(['a', 'b']), 'b').sort()).toEqual(['a', 'b']);
    expect(dragNames(new Set(['a', 'b']), 'c')).toEqual(['c']);
  });
});

describe('moving designs', () => {
  const designs = [d('a'), d('b', { deck: false }), d('c')];
  it('only moves what would change, once, and ignores unknown names', () => {
    expect(namesToMove(['a', 'b', 'c', 'a', 'nope'], designs, false)).toEqual(['a', 'c']);
    expect(namesToMove(['a', 'b'], designs, true)).toEqual(['b']);
  });

  it('keeps a moved design in the library, not retired', () => {
    const lib = Library.fromEntries([{ name: 'a', parts: ['p'], program: '', retired: false }]);
    lib.setDeck('a', false);
    expect(lib.size).toBe(1);
    expect(lib.get('a')).toMatchObject({ deck: false, retired: false });
    expect(lib.outOfDeck().map((e) => e.name)).toEqual(['a']);
  });
});

describe('deck warning', () => {
  it('has none for a deck with a unit and a building', () => {
    expect(deckWarning([d('u'), d('b', { structure: true })])).toBeNull();
  });
  it('warns on an empty deck, also when everything left is retired or out of the deck', () => {
    expect(deckWarning([])).toMatch(/empty/);
    expect(deckWarning([d('u', { deck: false }), d('r', { retired: true })])).toMatch(/empty/);
  });
  it('warns when the deck has no units or no buildings', () => {
    expect(deckWarning([d('b', { structure: true })])).toMatch(/no units/);
    expect(deckWarning([d('u')])).toMatch(/no buildings/);
  });
  it('counts designs and starters left out, ignoring retired ones', () => {
    expect(deckCounts([d('a'), d('b', { deck: false, starter: true }), d('c', { deck: false }), d('r', { retired: true, deck: false, starter: true })])).toEqual({ inDeck: 1, libraryOnly: 2, startersOut: 1 });
  });
});
