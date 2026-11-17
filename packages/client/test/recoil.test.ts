import { describe, expect, it } from 'vitest';
import { kickAmount, kickOf, kickOffset, NO_KICK } from '../src/recoil';

describe('recoil', () => {
  it('does not kick light weapons', () => {
    expect(kickOf('gun', 5)).toBe(NO_KICK);
    expect(kickOf('laser', 8)).toBe(NO_KICK);
    expect(kickOf('flak', 12)).toBe(NO_KICK);
  });

  it('kicks heavier guns further and longer, and only the biggest throw a lot of dust', () => {
    const cannon = kickOf('cannon', 25);
    const siege = kickOf('cannon', 120);
    expect(siege.travel).toBeGreaterThan(cannon.travel);
    expect(siege.ms).toBeGreaterThan(cannon.ms);
    expect(siege.puffs).toBeGreaterThan(cannon.puffs);
    expect(kickOf('lob', 200).puffs).toBeGreaterThan(kickOf('lob', 40).puffs);
  });

  it('snaps back fast, eases forward, and is over at the end', () => {
    expect(kickAmount(0, 500)).toBe(0);
    expect(kickAmount(60, 500)).toBeCloseTo(1, 5);
    expect(kickAmount(250, 500)).toBeLessThan(kickAmount(100, 500));
    expect(kickAmount(500, 500)).toBe(0);
    expect(kickAmount(-5, 500)).toBe(0);
  });

  it('moves the barrel backwards along the way it points', () => {
    const k = kickOf('cannon', 25);
    const o = kickOffset(k, k.ms * 0.12, 0, -1); // pointing up the screen: kicks down
    expect(o.x).toBeCloseTo(0);
    expect(o.y).toBeCloseTo(k.travel);
  });
});
