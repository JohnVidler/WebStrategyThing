import { describe, expect, it } from 'vitest';
import { CombatMusic, type CombatPhase } from '../src/combatMusic';

const RATE = 10;

/** Runs ticks 1..`until` with damage on the given ticks; returns the phase at each tick. */
function run(hits: number[], until: number): CombatPhase[] {
  const music = new CombatMusic();
  const phases: CombatPhase[] = [];
  let last = -Infinity;
  for (let tick = 1; tick <= until; tick++) {
    if (hits.includes(tick)) last = tick;
    phases[tick] = music.update(tick, last, RATE);
  }
  return phases;
}

describe('combat music timing', () => {
  it('stays calm with no damage', () => {
    expect(run([], 100)[100]).toBe('calm');
  });

  it('waits on a first hit, then returns to calm if nothing follows', () => {
    const p = run([10], 200);
    expect(p[10]).toBe('waiting');
    expect(p[39]).toBe('waiting');
    expect(p[40]).toBe('calm');
    expect(p[200]).toBe('calm');
  });

  it('treats a single volley as one hit', () => {
    expect(run([10, 12, 15], 40)[40]).toBe('calm');
  });

  it('turns to combat if the action continues, then settles after the linger', () => {
    const p = run([10, 25], 200);
    expect(p[39]).toBe('waiting');
    expect(p[40]).toBe('fighting');
    expect(p[175]).toBe('fighting');
    expect(p[176]).toBe('calm');
    expect(p[200]).toBe('calm');
  });

  it('gives a later hit its own wait', () => {
    const p = run([10, 80], 120);
    expect(p[79]).toBe('calm');
    expect(p[80]).toBe('waiting');
    expect(p[110]).toBe('calm');
  });
});
