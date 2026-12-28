import { describe, expect, it } from 'vitest';
import type { Cue } from '@wst/engine';
import { HUMAN_OWNER } from '../src/levelMatch';
import { playTraining, type Training } from './trainingHarness';

/** Mission 1, First Orders, played headless from its built file (scripts/tutorial/m1.mjs). */
const squad = (t: Training) => ['Pip', 'Scout_Two', 'Scout_Three', 'Scout_Four'].map(t.named);
const start = () => {
  const t = playTraining('01-first-orders');
  return t;
};
/** Clears the range and then the canyon, driving through both. */
const shoot = (t: Training, stops: [number, number][]) => {
  for (const [x, y] of stops) {
    t.go(squad(t), x, y);
    t.run(200);
  }
};
const RANGE: [number, number][] = [[21, 12], [22, 9]];
const CANYON: [number, number][] = [[24, 19], [30, 20], [34, 20]];
const ready = (t: Training) => {
  t.runUntil(() => t.cues.some((c: Cue) => c.kind === 'choice'), 200);
  t.d.choose(1);
  t.run(2);
};

describe('First Orders', () => {
  it('is won by doing the steps in order, with each line heard', () => {
    const t = start();
    ready(t);
    expect(t.states()).toBe('move:shown squad:hidden targets:hidden sweep:hidden');
    t.run(60);
    t.go([t.named('Pip')], 12, 19);
    expect(t.runUntil(() => t.state('move') === 'done', 200)).toBe(true);
    t.run(100);
    t.go(squad(t), 19, 19);
    expect(t.runUntil(() => t.state('squad') === 'done', 300)).toBe(true);
    t.run(80);
    shoot(t, RANGE);
    expect(t.state('targets')).toBe('done');
    t.run(120);
    shoot(t, CANYON);
    expect(t.runUntil(() => t.d.outcome === 'won', 200)).toBe(true);
    expect(t.heard()).toEqual(['welcome', 'camera', 'move', 'pip_there', 'squad', 'squad_done', 'targets', 'seven_targets', 'sweep', 'sweep_go', 'pip_done', 'done']);
  });

  it('is won soon after the last target falls, however fast the player is', () => {
    const t = start();
    ready(t);
    t.go([t.named('Pip')], 12, 19);
    t.runUntil(() => t.state('move') === 'done', 200);
    t.go(squad(t), 19, 19);
    t.runUntil(() => t.state('squad') === 'done', 300);
    shoot(t, [...RANGE, ...CANYON]);
    expect(t.runUntil(() => t.state('sweep') === 'done', 300)).toBe(true);
    const at = t.sim.tick;
    t.runUntil(() => t.d.outcome === 'won', 300);
    // Only the two closing lines are waited for, not the lines the player outran.
    expect(t.sim.tick - at).toBeLessThanOrEqual(60);
    expect(t.heard().slice(-2)).toEqual(['pip_done', 'done']);
  });

  it('can be won by shooting everything first, whichever group goes first', () => {
    for (const route of [[...RANGE, ...CANYON], [...CANYON, [24, 20], ...RANGE]] as [number, number][][]) {
      const t = start();
      shoot(t, route);
      expect(t.runUntil(() => t.d.outcome === 'won', 400)).toBe(true);
      expect(t.states()).not.toContain('shown');
    }
  });

  it('asks again until the player is ready, and keeps the hints coming', () => {
    const t = start();
    t.runUntil(() => t.cues.some((c) => c.kind === 'choice'), 200);
    t.d.choose(2);
    t.run(80);
    expect(t.heard()).toContain('camera_more');
    expect(t.cues.filter((c) => c.kind === 'choice' && c.options.length > 0)).toHaveLength(2);
    t.d.choose(1);
    t.run(620);
    expect(t.hints).toEqual(['move_hint', 'move_hint']);
  });

  it('lets Pip answer when picked, but never over Marlow', () => {
    const quiet = start();
    ready(quiet);
    quiet.run(60);
    quiet.d.uiUsed(HUMAN_OWNER, 'select', undefined, quiet.named('Pip'));
    quiet.run(2);
    expect(quiet.heard()).toContain('pip_ready');

    const busy = start();
    ready(busy);
    busy.d.uiUsed(HUMAN_OWNER, 'select', undefined, busy.named('Pip'));
    busy.run(60);
    expect(busy.spoken.map((s) => s.key)).not.toContain('pip_ready');
  });

  it('moves on only for Pip, not for another Scout on the pad', () => {
    const t = start();
    ready(t);
    t.go([t.named('Scout_Two')], 12, 19);
    t.run(200);
    expect(t.state('move')).toBe('shown');
    t.go([t.named('Pip')], 12, 20);
    expect(t.runUntil(() => t.state('move') === 'done', 200)).toBe(true);
  });

  it('counts Pip who reached the pad before being asked', () => {
    const t = start();
    t.go([t.named('Pip')], 12, 19);
    t.run(200);
    ready(t);
    expect(t.runUntil(() => t.state('move') === 'done', 20)).toBe(true);
  });

  it('cannot be lost: nothing can hurt the Scouts, and they never run flat', () => {
    const t = start();
    t.run(3000);
    expect(squad(t).every((e) => t.owned().includes(e) && t.sim.energy.f.amount[e] > 0)).toBe(true);
  });
});
