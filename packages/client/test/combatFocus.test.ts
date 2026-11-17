import { describe, expect, it } from 'vitest';
import { COMBAT_WINDOW_SECONDS, CombatLog, type Hotspot } from '../src/combatFocus';

const out = (): Hotspot => ({ x: 0, y: 0, spread: 0, weight: 0 });

describe('combat focus', () => {
  it('finds nothing when nothing has been hit', () => {
    expect(new CombatLog().hotspot(100, 10, out())).toBe(false);
  });

  it('picks the fight with the most damage, not the latest or the biggest single hit', () => {
    const log = new CombatLog();
    for (let i = 0; i < 12; i++) log.record(20 + (i % 3), 30 + (i % 2), 10, 90 + i);
    log.record(80, 80, 60, 101);
    const h = out();
    expect(log.hotspot(102, 10, h)).toBe(true);
    expect(Math.abs(h.x - 21)).toBeLessThan(2);
    expect(Math.abs(h.y - 30.5)).toBeLessThan(2);
  });

  it('forgets damage once it is older than the window', () => {
    const log = new CombatLog();
    log.record(5, 5, 20, 0);
    expect(log.hotspot(COMBAT_WINDOW_SECONDS * 10 + 1, 10, out())).toBe(false);
    log.record(60, 60, 5, COMBAT_WINDOW_SECONDS * 10);
    const h = out();
    expect(log.hotspot(COMBAT_WINDOW_SECONDS * 10 + 1, 10, h)).toBe(true);
    expect(h.x).toBeCloseTo(60);
  });

  it('survives more records than it holds', () => {
    const log = new CombatLog();
    for (let i = 0; i < 1000; i++) log.record(i % 50, 10, 5, 100);
    expect(log.hotspot(100, 10, out())).toBe(true);
  });
});
