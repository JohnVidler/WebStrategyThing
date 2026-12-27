import { describe, expect, it } from 'vitest';
import { HUMAN_OWNER } from '../src/levelMatch';
import { playTraining, type Training } from './trainingHarness';

/** Mission 6, Hold the Line, played headless from its built file (scripts/tutorial/m6.mjs). */
const ID = '06-hold-the-line';
type Spot = [number, number];
/** In the mouth of the gap, and a pair set back behind it. */
const TURRETS: Spot[] = [[22, 21], [25, 21]];
const BACK: Spot[] = [[22, 19], [26, 19]];
const FLAK: Spot = [24, 18];

const classId = (t: Training, name: string) => t.sim.blueprints.find(HUMAN_OWNER, name)!.id;
/** Tully builds, as a player's clicks would order it: the first at once, the rest queued behind. */
const build = (t: Training, name: string, spots: Spot[], queue = false) =>
  spots.map(([x, y], i) => t.sim.placeBlueprint(HUMAN_OWNER, classId(t, name), x, y, [t.named('Tully')], queue || i > 0));
const drone = (t: Training) => t.sim.enqueueProduction(HUMAN_OWNER, t.named('HQ'), classId(t, 'Repair Drone'));
const hear = (t: Training, key: string, max = 4000) => expect(t.runUntil(() => t.heard().includes(key), max), `never heard ${key}: ${t.heard().join(' ')}`).toBe(true);
const end = (t: Training, max = 4000) => t.runUntil(() => t.d.outcome !== 'none', max);
const hp = (t: Training, name: string) => t.ofClass(name).map((e) => t.sim.health.f.hp[e]);
const start = () => {
  const t = playTraining(ID);
  t.run(20);
  return t;
};
/** The mission played as asked, step by step, with what was left standing after each wave. */
function played(spots = TURRETS, how: { repair?: boolean; flak?: boolean } = {}) {
  const t = start();
  const left: { turrets: number[]; beacon: number; tick: number }[] = [];
  const note = () => left.push({ turrets: hp(t, 'Laser Turret'), beacon: t.sim.health.f.hp[t.named('Ridge_Beacon')] ?? 0, tick: t.sim.tick });
  build(t, 'Laser Turret', spots);
  hear(t, 'repair');
  note();
  if (how.repair !== false) drone(t);
  t.runUntil(() => t.heard().includes('flak') || t.d.outcome !== 'none', 6000);
  note();
  if (how.flak !== false && t.d.outcome === 'none') build(t, 'Flak Turret', [FLAK]);
  t.runUntil(() => t.heard().includes('wave_three') || t.d.outcome !== 'none', 4000);
  end(t);
  note();
  return { t, left };
}

const IN_ORDER = [
  'welcome', 'tully_beacon', 'turrets', 'tully_turrets', 'wave_one', 'protect', 'grist_polite', 'tully_dent', 'repair', 'tully_drone', 'wave_two',
  'seven_attendance', 'seven_declined', 'grist_rockets', 'flak', 'grist_flak', 'wave_three', 'interesting', 'seven_noted', 'tully_done', 'done',
];

describe('Hold the Line', () => {
  it('is won by doing the steps in order, with each line heard and the turrets taking damage', () => {
    const { t, left } = played();
    expect(t.d.outcome, t.states()).toBe('won');
    expect(t.heard()).toEqual(IN_ORDER);
    expect(t.states()).toBe('turrets:done protect:done repair:done flak:done');
    // The first two waves leave both turrets standing and hurt; the third is seen off without a scratch on the beacon.
    for (const l of left.slice(0, 2)) {
      expect(l.turrets).toHaveLength(2);
      expect(l.turrets.some((h) => h < 300)).toBe(true);
      expect(l.beacon).toBe(300);
    }
    expect(left[2].beacon).toBe(300);
    // About three and a half minutes for a quick player.
    expect(left[2].tick).toBeLessThan(3000);
  });

  it('can be held with the turrets set back, at a price', () => {
    const { t, left } = played(BACK);
    expect(t.d.outcome, t.states()).toBe('won');
    // (The Repair Drone may have finished one of them by now.)
    expect(left[1].turrets.some((h) => h < 300)).toBe(true);
    expect(left[2].turrets.length).toBeLessThan(2);
    expect(left[2].beacon).toBe(300);
  });

  it('is lost without the flak turret or without the repair drone, with the last lines heard', () => {
    for (const how of [{ flak: false }, { repair: false }]) {
      const { t } = played(BACK, how);
      expect(t.d.outcome, JSON.stringify(how)).toBe('lost');
      // Tully stands among the turrets he built, so he may not live to say his line. (Looked for by class: a dead unit's
      // number is used again.)
      expect(t.heard().slice(t.heard().indexOf('beacon_lost'))).toEqual(t.ofClass('Builder').includes(t.named('Tully')) ? ['beacon_lost', 'tully_lost'] : ['beacon_lost']);
    }
  });

  it('is lost by an undefended gap, soon after the fallback wave', () => {
    const t = start();
    expect(end(t, 3200)).toBe(true);
    expect(t.d.outcome).toBe('lost');
    expect(t.sim.tick).toBeGreaterThan(2400);
    expect(t.heard()).toEqual(['welcome', 'tully_beacon', 'turrets', 'wave_one', 'protect', 'beacon_hit', 'beacon_lost', 'tully_lost']);
    expect(t.states()).toBe('turrets:shown protect:failed repair:hidden flak:hidden');
    // The hint comes after 45 s and every 45 s after.
    expect(t.hints).toEqual(Array(5).fill('turrets_hint'));
  });

  it('is lost with the headquarters, with the last lines heard', () => {
    const t = start();
    t.sim.demolish(HUMAN_OWNER, t.named('HQ'));
    expect(end(t, 200)).toBe(true);
    expect(t.d.outcome).toBe('lost');
    expect(t.heard().slice(-2)).toEqual(['hq_lost', 'lost']);
  });

  it('is not blocked by building everything at once, before it is asked for', () => {
    const t = start();
    build(t, 'Laser Turret', TURRETS);
    build(t, 'Flak Turret', [FLAK], true);
    drone(t);
    end(t, 6000);
    expect(t.d.outcome, t.states()).toBe('won');
    expect(t.states()).toBe('turrets:done protect:done repair:done flak:done');
    expect(t.heard()).not.toContain('repair');
    expect(t.heard()).not.toContain('flak');
    expect(t.heard().slice(-1)).toEqual(['done']);
  });

  it('still counts turrets built after the first wave has come, and keeps hinting', () => {
    const t = start();
    // Grist and a scout's worth of patience hold the first wave: the drones are made harmless here.
    hear(t, 'wave_one', 2600);
    for (const e of t.ofClass('Training Drone', 2)) t.sim.damage(e, 1000);
    hear(t, 'repair');
    hear(t, 'repair');
    t.run(1000);
    expect(t.hints.filter((h) => h === 'repair_hint').length).toBeGreaterThanOrEqual(2);
    build(t, 'Laser Turret', TURRETS);
    expect(t.runUntil(() => t.state('turrets') === 'done', 800)).toBe(true);
  });

  it('gives Control the rockets line when Grist is gone', () => {
    const t = start();
    build(t, 'Laser Turret', TURRETS);
    hear(t, 'repair');
    t.sim.damage(t.named('Grist'), 1000);
    drone(t);
    t.runUntil(() => t.heard().includes('flak') || t.d.outcome !== 'none', 4000);
    expect(t.heard()).toContain('rockets');
    expect(t.heard()).not.toContain('grist_rockets');
    t.run(500);
    expect(t.hints).toContain('flak_hint');
  });

  it('has one way through the wall until the third wave opens a second', () => {
    const t = start();
    const open = (x: number) => [22, 23, 24, 25].every((y) => t.sim.terrain.elevationAt(x, y) === 0);
    const columns = () => Array.from({ length: 48 }, (_, x) => x).filter(open);
    expect(columns()).toEqual([23, 24]);
    build(t, 'Laser Turret', TURRETS);
    hear(t, 'repair');
    drone(t);
    hear(t, 'flak');
    build(t, 'Flak Turret', [FLAK]);
    hear(t, 'wave_three');
    expect(columns()).toEqual([23, 24, 34, 35, 36]);
  });

  it('can be built all over the near side of the outline from the start', () => {
    const t = start();
    const r = t.doc.regions.find((q) => q.name === 'Mid_Gap')!;
    const refused: string[] = [];
    for (let y = r.y; y < 22; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        try {
          const site = t.sim.placeBlueprint(HUMAN_OWNER, classId(t, 'Laser Turret'), x, y, [], false);
          t.sim.demolish(HUMAN_OWNER, site);
        } catch (err) {
          refused.push(`${x},${y} ${(err as Error).message}`);
        }
      }
    }
    // Only tiles with something already standing on them.
    expect(refused.filter((s) => s.includes('explored'))).toEqual([]);
    expect(refused.length).toBeLessThan(8);
  });
});
