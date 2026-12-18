import { describe, expect, it } from 'vitest';
import v1Json from './fixtures/design-files/v1.json';
import v2Json from './fixtures/design-files/v2.json';
import {
  CORNERS,
  createMatch,
  defaultDesigns,
  DESIGN_VERSION,
  entriesForMatch,
  makeDesignFile,
  MAX_CLASSES_PER_PLAYER,
  mergeDesigns,
  parseDesignFile,
  setUpPlayer,
  type DesignEntry,
} from '../src';

const LIGHT = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'];
const mine = (name: string, program = '', extra: Partial<DesignEntry> = {}): DesignEntry => ({ name, parts: LIGHT, program, ...extra });

describe('design files: the deck flag across versions', () => {
  it('a version 1 file loads with every design in the deck and nothing lost', () => {
    const raw = v1Json;
    const file = parseDesignFile(raw);
    expect(file.version).toBe(DESIGN_VERSION);
    expect(file.classes.map((c) => c.name)).toEqual(['Scout', 'Raider', 'Pad']);
    expect(file.classes.every((c) => c.deck === true)).toBe(true);
    expect(file.classes[2].retired).toBe(true);
    expect(entriesForMatch(file.classes).map((c) => c.name)).toEqual(['Scout', 'Raider', 'Pad']);
  });

  it('a version 2 file (what every player has today) loads byte for byte with every design in the deck', () => {
    const raw = v2Json;
    const file = parseDesignFile(raw);
    expect(file.classes.length).toBe(raw.classes.length);
    raw.classes.forEach((c, i) => {
      expect(file.classes[i]).toMatchObject({ name: c.name, parts: c.parts, program: c.program, retired: c.retired, base: c.base, deck: true });
    });
    expect(file.game).toBe('abc1234');
    // Matches behave as before: everything is sent, in the same order.
    expect(entriesForMatch(file.classes)).toEqual(file.classes);
    // Saving it again as version 3 loses nothing and keeps the base the file was saved against.
    const again = parseDesignFile(JSON.parse(JSON.stringify(makeDesignFile(file.classes, file.game))));
    expect(again.classes).toEqual(file.classes);
  });

  it('a version 3 file keeps its deck flags through download and upload', () => {
    const file = makeDesignFile([mine('In'), mine('Out', '', { deck: false }), mine('Back', '', { retired: true })], 'g');
    expect(file.version).toBe(3);
    const back = parseDesignFile(JSON.parse(JSON.stringify(file)));
    expect(back.classes.map((c) => c.deck)).toEqual([true, false, true]);
  });

  it('refuses a file from a newer version instead of misreading it', () => {
    expect(() => parseDesignFile({ format: 'wst-designs', version: DESIGN_VERSION + 1, classes: [] })).toThrow(/Unsupported/);
  });

  it('a library may hold more designs than a match is sent', () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ name: `D${i}`, parts: LIGHT, program: '', deck: i < 5 }));
    const file = parseDesignFile({ format: 'wst-designs', version: 3, classes: many });
    expect(file.classes.length).toBe(150);
    expect(entriesForMatch(file.classes).length).toBe(5);
  });
});

describe('what a match is sent', () => {
  it('sends the deck only: a custom design out of the deck is not sent', () => {
    const sent = entriesForMatch([mine('In'), mine('Out', '', { deck: false })]);
    expect(sent.map((e) => e.name)).toEqual(['In']);
  });

  it('sends a starter taken out of the deck as left out on purpose, and the match retires it', () => {
    const library = defaultDesigns().map((d) => (d.name === 'Scout' ? { ...d, program: 'edited', deck: false } : d));
    const sent = entriesForMatch(library);
    const scout = sent.find((e) => e.name === 'Scout')!;
    expect(scout.retired).toBe(true);
    expect(scout.program).toBe(defaultDesigns().find((d) => d.name === 'Scout')!.program); // the current default, not the edit
    const sim = createMatch(5);
    setUpPlayer(sim, 1, CORNERS[0], 300);
    const report = sim.loadDesigns(1, sent, MAX_CLASSES_PER_PLAYER);
    expect(report.errors).toEqual([]);
    expect(sim.blueprints.ownedBy(1).filter((b) => b.name === 'Scout').every((b) => b.retired)).toBe(true);
    expect(sim.blueprints.find(1, 'Hawk')?.retired).toBe(false); // the others are untouched
    // Without the "left out" entry the starter would have been spared: that is why it is sent.
    const sim2 = createMatch(5);
    setUpPlayer(sim2, 1, CORNERS[0], 300);
    sim2.loadDesigns(1, library.filter((d) => d.deck !== false), MAX_CLASSES_PER_PLAYER);
    expect(sim2.blueprints.ownedBy(1).some((b) => b.name === 'Scout' && !b.retired)).toBe(true);
  });

  it('never sends the player’s version of a mission class as a class of its own', () => {
    expect(entriesForMatch([mine('Hero', 'p', { levelClass: true })])).toEqual([]);
  });
});

describe('merging a match back into the saved set', () => {
  it('never drops designs the match did not load', () => {
    const merged = mergeDesigns([mine('A'), mine('B', '', { deck: false }), mine('C')], [mine('A')]);
    expect(merged.map((e) => e.name)).toEqual(['A', 'B', 'C']);
    expect(merged.find((e) => e.name === 'B')!.deck).toBe(false);
  });

  it('a design made or changed in the match is saved and joins the deck', () => {
    const merged = mergeDesigns([mine('A', 'old'), mine('B', 'old', { deck: false })], [mine('A', 'new'), mine('B', 'new'), mine('Fresh', 'x')]);
    expect(merged.map((e) => [e.name, e.program, e.deck])).toEqual([
      ['A', 'new', true],
      ['B', 'new', true],
      ['Fresh', 'x', true],
    ]);
  });

  it('keeps the untouched entry exactly as it was (its base too)', () => {
    const old = mine('A', 'same', { base: 'cafe1234' });
    expect(mergeDesigns([old], [mine('A', 'same')])[0]).toEqual(old);
  });

  it('a starter held in the match only as a retired default does not change a design left out on purpose', () => {
    const out = { ...defaultDesigns().find((d) => d.name === 'Scout')!, program: 'my edit', deck: false };
    const heldRetired = { ...defaultDesigns().find((d) => d.name === 'Scout')!, retired: true };
    expect(mergeDesigns([out], [heldRetired])[0]).toEqual(out);
  });

  it('a design the player retires in the match is retired in the library, still in the deck', () => {
    const merged = mergeDesigns([mine('A', 'p')], [mine('A', 'p', { retired: true })]);
    expect(merged[0]).toMatchObject({ retired: true, deck: true });
  });

  it('the menu designer (which holds the whole library) keeps every deck flag', () => {
    const merged = mergeDesigns([mine('A', 'old', { deck: false }), mine('B')], [mine('A', 'new'), mine('B'), mine('C')], true);
    expect(merged.map((e) => [e.name, e.program, e.deck !== false])).toEqual([
      ['A', 'new', false],
      ['B', '', true],
      ['C', '', true],
    ]);
  });
});
