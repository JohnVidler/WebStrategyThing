import { describe, expect, it } from 'vitest';
import { levelColours, readColours } from '../src/factionColours';
import { ownerColour, setOwnerColours } from '../src/renderer';

describe('faction colours (client logic)', () => {
  it('reads the welcome field, dropping anything malformed', () => {
    expect(readColours(undefined)).toBeUndefined();
    expect(readColours({})).toBeUndefined();
    expect([...readColours({ 1: 0x123456, 2: -1, 3: 'red', 99: 5, x: 1, 4: 0x1000000 })!]).toEqual([[1, 0x123456]]);
  });

  it('maps faction slots to owners', () => {
    expect(levelColours([{ slot: 1, colour: 5 }, { slot: 2, colour: 6 }], new Map([[1, 1], [2, 3]]))).toEqual({ 1: 5, 3: 6 });
    expect(levelColours([{ slot: 2, colour: 6 }])).toEqual({ 2: 6 });
  });

  it('overrides ownerColour per owner and falls back to the palette', () => {
    const normal = ownerColour(1);
    setOwnerColours(new Map([[1, 0x010203]]));
    expect(ownerColour(1)).toBe(0x010203);
    expect(ownerColour(2)).not.toBe(0x010203);
    setOwnerColours(undefined);
    expect(ownerColour(1)).toBe(normal);
  });
});
