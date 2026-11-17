import { describe, expect, it } from 'vitest';
import { MAP_SIZES, MAPS, mapSizeOf } from '../src/game/map';

describe('map size groups', () => {
  it('buckets by area: under 6000 small, 11000 medium, 14000 large, else extra large', () => {
    expect(mapSizeOf({ width: 48, height: 48 })).toBe('small');
    expect(mapSizeOf({ width: 64, height: 64 })).toBe('small');
    expect(mapSizeOf({ width: 96, height: 96 })).toBe('medium');
    expect(mapSizeOf({ width: 112, height: 112 })).toBe('large');
    expect(mapSizeOf({ width: 128, height: 128 })).toBe('xlarge');
  });

  it('every size group has maps in the general list, and every map falls in one group', () => {
    const general = MAPS.filter((map) => !map.scenario);
    for (const size of MAP_SIZES) expect(general.filter((map) => mapSizeOf(map) === size.id).length, size.name).toBeGreaterThan(0);
    for (const map of MAPS) expect(MAP_SIZES.map((s) => s.id)).toContain(mapSizeOf(map));
  });

  it('the new liquid maps are not all in one group', () => {
    const groups = new Set(['mirrormere', 'cauldron', 'faultline', 'sinkhole', 'broadwater', 'lochkeep', 'windswept'].map((id) => mapSizeOf(MAPS.find((m) => m.id === id)!)));
    expect(groups.size).toBeGreaterThan(1);
  });
});
