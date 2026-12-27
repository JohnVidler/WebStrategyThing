import { describe, expect, it } from 'vitest';
import { TaskType, TILE } from '@wst/engine';
import { HUMAN_OWNER } from '../src/levelMatch';
import { playTraining, type Training } from './trainingHarness';

/** Mission 5, Eyes Open, played headless from its built file (scripts/tutorial/m5.mjs) with a player's own commands. */
const start = () => {
  const t = playTraining('05-eyes-open');
  t.run(5);
  return t;
};
const bp = (t: Training, name: string) => t.sim.blueprints.find(HUMAN_OWNER, name)!;
const place = (t: Training, name: string, x: number, y: number) => void t.sim.placeBlueprint(HUMAN_OWNER, bp(t, name).id, x, y, t.ofClass('Builder'), false);
const finished = (t: Training, name: string) => t.ofClass(name).filter((e) => !t.sim.isSite(e));
/** Queues units one by one, waiting for matter and a place in the queue as a player would. */
const produce = (t: Training, factory: number, name: string, count: number) => {
  for (let i = 0; i < count; i++) {
    t.runUntil(() => t.sim.pool(HUMAN_OWNER) >= bp(t, name).stats.cost && t.sim.productionQueue[factory]!.length < 8, 3000);
    t.sim.enqueueProduction(HUMAN_OWNER, factory, bp(t, name).id);
  }
};
const living = (t: Training, units: readonly number[]) => units.filter((e) => t.owned().includes(e));
const pathfinder = (t: Training) => {
  const n = t.ofClass('Pathfinder').length;
  produce(t, t.ofClass('Light Factory')[0], 'Pathfinder', 1);
  expect(t.runUntil(() => t.ofClass('Pathfinder').length > n, 600)).toBe(true);
  return t.ofClass('Pathfinder')[n];
};
/** Somewhere beside each beacon's ruin. */
const BEACONS: [number, number][] = [[12, 12], [19, 23], [52, 48]];
const beaconsHeard = (t: Training) => t.spoken.filter((s) => /^(pip_)?(one|two|three)$/.test(s.key)).length;
/** Goes to each beacon in turn, until its mark is gone from the map (it may already have been passed on the way). */
const marked = (t: Training, i: number) => t.d.pois.some((q) => Math.hypot(q.x - BEACONS[i][0], q.y - BEACONS[i][1]) < 5);
const hunt = (t: Training, unit: number, order: number[] = [0, 1, 2]) => {
  t.runUntil(() => t.state('beacons') === 'shown', 100);
  for (const i of order) {
    t.go([unit], ...BEACONS[i]);
    expect(t.runUntil(() => !marked(t, i), 900), `beacon ${i}`).toBe(true);
    t.run(40);
  }
};
const radar = (t: Training) => {
  place(t, 'Radar Tower', 16, 44);
  expect(t.runUntil(() => finished(t, 'Radar Tower').length === 1, 900)).toBe(true);
};
/** Two Mortar Trucks from the Vehicle Factory. */
const mortars = (t: Training) => {
  produce(t, t.ofClass('Vehicle Factory')[0], 'Mortar Truck', 2);
  expect(t.runUntil(() => t.ofClass('Mortar Truck').length === 2, 1500)).toBe(true);
  return t.ofClass('Mortar Truck');
};
/** Sends a unit to the overlook's marker. */
const spot = (t: Training, unit: number) => {
  t.go([unit], 36, 36);
  expect(t.runUntil(() => t.state('spotter') === 'done', 900)).toBe(true);
};
/** Builds an attacking force at the factories and gathers it. */
const army = (t: Training, scouts: number, tanks: number) => {
  const lf = t.ofClass('Light Factory')[0];
  const vf = t.ofClass('Vehicle Factory')[0];
  t.go([lf], 19, 44);
  t.go([vf], 22, 44);
  const have = t.ofClass('Scout').length;
  produce(t, lf, 'Scout', scouts);
  produce(t, vf, 'Tank', tanks);
  expect(t.runUntil(() => t.ofClass('Scout').length >= have + scouts && t.ofClass('Tank').length >= tanks, 3000)).toBe(true);
  t.run(100);
  return [...t.ofClass('Scout').filter((e) => e !== t.named('Pip')), ...t.ofClass('Tank')];
};
const attackMove = (t: Training, units: readonly number[], x: number, y: number) =>
  living(t, units).forEach((e, i) => void t.sim.issueCommand(HUMAN_OWNER, e, TaskType.Attack, x + (i % 3), y + Math.floor(i / 3), -1, false));
const campLeft = (t: Training) => [
  ...t.ofClass('Laser Turret', 2),
  ...['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((n) => t.named(`Guard_${n}`)).filter((e) => t.owned(2).includes(e)),
];
/** Attack-moves along a way, then on to whatever of the camp is nearest, until it is all gone or the force is. */
const assault = (t: Training, force: readonly number[], way: [number, number][]) => {
  way.forEach(([x, y], k) => {
    attackMove(t, force, x, y);
    t.runUntil(() => t.d.outcome !== 'none', k === 0 ? 300 : 150);
  });
  for (let i = 0; i < 12 && living(t, force).length > 0 && campLeft(t).length > 0; i++) {
    const lead = living(t, force)[0];
    const next = campLeft(t).sort((a, b) => t.sim.distSq(lead, a) - t.sim.distSq(lead, b))[0];
    attackMove(t, force, ...t.tileOf(next));
    t.runUntil(() => t.d.outcome !== 'none', 100);
  }
  if (campLeft(t).length === 0) t.runUntil(() => t.d.outcome !== 'none', 900);
};

const APPROACHES: [number, number][][] = [
  [[41, 36], [42, 21]],
  [[41, 30], [44, 22], [42, 19]],
  [[30, 21], [42, 21]],
  [[24, 21], [38, 21], [43, 22]],
  [[41, 42], [41, 28], [43, 20]],
  [[46, 34], [41, 28], [42, 19]],
];

describe('Eyes Open', () => {
  it('is won by doing the steps in order, with each line heard', () => {
    const t = start();
    t.run(300);
    const eye = pathfinder(t);
    t.run(100);
    hunt(t, eye);
    t.run(150);
    radar(t);
    place(t, 'Spotlight Tower', 18, 45);
    expect(t.runUntil(() => finished(t, 'Spotlight Tower').length === 1, 900)).toBe(true);
    t.run(10);
    expect(t.states()).toBe('pathfinder:done beacons:done radar:done spotlight:done mortars:shown spotter:hidden camp:hidden');
    t.run(100);
    const trucks = mortars(t);
    t.run(100);
    spot(t, eye);
    expect(t.states()).toBe('pathfinder:done beacons:done radar:done spotlight:done mortars:done spotter:done camp:shown');
    // The trucks shell the gun on the pass from where the spotter sees it, without driving into its reach.
    const gun = t.named('Turret_Pass');
    for (const m of trucks) t.sim.issueCommand(HUMAN_OWNER, m, TaskType.Attack, 42, 29, gun, false);
    expect(t.runUntil(() => !t.owned(2).includes(gun), 900), 'the pass gun').toBe(true);
    for (const m of living(t, trucks)) expect(t.sim.distSq(m, t.named('HQ'))).toBeLessThan((20 * TILE) ** 2);
    expect(living(t, trucks)).toHaveLength(2);
    t.run(100);
    assault(t, army(t, 6, 3), APPROACHES[0]);
    expect(t.d.outcome).toBe('won');
    const want = ['beacons_out', 'welcome', 'pip_dark', 'minimap', 'pathfinder', 'pip_quick', 'beacons', 'pip_one', 'pip_two', 'pip_three', 'radar', 'spotlight', 'seven_radar', 'mortars', 'spotter', 'eyes_on', 'seven_searching', 'next_gun', 'seven_found', 'pip_done', 'done'];
    expect(t.heard().filter((k) => want.includes(k))).toEqual(want);
    // Pip finishes about the ridge before Marlow moves on to radar.
    expect(t.d.commsLog.find((e) => e.text === t.doc.strings.pip_three.text)?.cut).toBeUndefined();
  });

  it('counts the beacons in whatever order they are found, with a Scout as well as a Pathfinder', () => {
    // A Pathfinder the far way round; then Pip to the two western ones, with a Pathfinder for the last.
    for (const legs of [[['pathfinder', [2, 1, 0]]], [['pip', [1, 0]], ['pathfinder', [2]]]] as const) {
      const t = start();
      t.run(950);
      for (const [who, order] of legs) hunt(t, who === 'pip' ? t.named('Pip') : pathfinder(t), [...order]);
      expect(t.runUntil(() => t.state('beacons') === 'done', 100)).toBe(true);
      expect(t.state('radar')).toBe('shown');
      const said = t.spoken.map((s) => s.key).filter((k) => /_(one|two|three)$/.test(k));
      expect(said).toEqual(['pip_one', 'pip_two', 'pip_three']);
    }
  });

  it('is not blocked by building the radar and the spotlight first', () => {
    const t = start();
    radar(t);
    place(t, 'Spotlight Tower', 18, 45);
    expect(t.runUntil(() => finished(t, 'Spotlight Tower').length === 1, 900)).toBe(true);
    hunt(t, pathfinder(t));
    expect(t.runUntil(() => t.state('mortars') === 'shown', 100)).toBe(true);
    expect(t.states()).toBe('pathfinder:done beacons:done radar:done spotlight:done mortars:shown spotter:hidden camp:hidden');
  });

  it('gives Marlow the beacon lines when Pip is lost, which can happen at any time', () => {
    const t = start();
    t.sim.damage(t.named('Pip'), 1_000_000, 2);
    t.run(30);
    expect(t.spoken.map((s) => s.key)).toContain('pip_down');
    t.run(900);
    hunt(t, pathfinder(t));
    const said = t.spoken.map((s) => s.key);
    for (const k of ['one', 'two', 'three']) expect(said).toContain(k);
    for (const k of ['pip_quick', 'pip_one', 'pip_two', 'pip_three']) expect(said).not.toContain(k);
    t.run(100);
    radar(t);
    assault(t, army(t, 6, 3), APPROACHES[0]);
    expect(t.d.outcome).toBe('won');
    expect(t.spoken.map((s) => s.key)).not.toContain('pip_done');
  });

  it('gives a camp that three Tanks and six Scouts beat from any side', () => {
    const left = APPROACHES.map((way) => {
      const t = start();
      const force = army(t, 6, 3);
      assault(t, force, way);
      expect(t.d.outcome, way.join(' ')).toBe('won');
      return living(t, force).length;
    });
    const mean = left.reduce((a, b) => a + b, 0) / left.length;
    console.info(`mission 5: survivors of 9 per approach ${left.join(' ')}, mean ${mean}`);
    expect(mean).toBeGreaterThanOrEqual(4.5);
  });

  it('can be won by going straight for the camp, dropping the lessons left', () => {
    const t = start();
    assault(t, army(t, 6, 4), APPROACHES[0]);
    expect(t.d.outcome).toBe('won');
    expect(t.states()).not.toContain('shown');
    const said = t.spoken.map((s) => s.key);
    for (const k of ['radar', 'spotlight', 'mortars', 'spotter', 'eyes_on']) expect(said).not.toContain(k);
  });

  it('keeps hinting a player who idles, shows the beacons anyway, and ticks nothing off', () => {
    const t = start();
    t.run(3000);
    expect(t.hints.filter((h) => h === 'pathfinder_hint').length).toBeGreaterThanOrEqual(3);
    expect(t.hints.filter((h) => h === 'beacons_hint').length).toBeGreaterThanOrEqual(3);
    expect(t.state('beacons')).toBe('shown');
    expect(beaconsHeard(t)).toBe(0);
    expect(t.states()).not.toContain('done');
    // The patrols never come to the base.
    expect(t.d.outcome).toBe('none');
    expect(t.sim.health.f.hp[t.named('HQ')]).toBe(t.sim.stats(t.named('HQ')).hp);
  });

  it('moves on to the mortars with a hint if the radar is never built, and hints at each step after', () => {
    const t = start();
    t.run(950);
    hunt(t, pathfinder(t));
    t.run(700);
    expect(t.hints).toContain('radar_hint');
    expect(t.runUntil(() => t.state('mortars') === 'shown', 700)).toBe(true);
    t.run(700);
    expect(t.hints).toContain('mortars_hint');
    mortars(t);
    t.run(700);
    expect(t.hints).toContain('spotter_hint');
    spot(t, t.ofClass('Pathfinder')[0]);
    t.run(700);
    expect(t.hints).toContain('camp_hint');
  });

  it('is lost with the headquarters, shot or demolished, with the last lines heard', () => {
    for (const fall of [(t: Training) => void t.sim.damage(t.named('HQ'), 1_000_000, 2), (t: Training) => void t.sim.demolish(HUMAN_OWNER, t.named('HQ'))]) {
      const t = start();
      t.run(100);
      fall(t);
      expect(t.runUntil(() => t.d.outcome === 'lost', 900)).toBe(true);
      expect(t.heard().slice(-2)).toEqual(['hq_lost', 'lost']);
    }
  });
});
