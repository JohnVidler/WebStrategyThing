import { describe, expect, it } from 'vitest';
import { TaskType } from '@wst/engine';
import { HUMAN_OWNER } from '../src/levelMatch';
import { playTraining, type Training } from './trainingHarness';

/** Mission 4, Call to Arms, played headless from its built file (scripts/tutorial/m4.mjs) with a player's own commands. */
const start = () => {
  const t = playTraining('04-call-to-arms');
  t.run(5);
  return t;
};
const bp = (t: Training, name: string) => t.sim.blueprints.find(HUMAN_OWNER, name)!;
/** Places a building with every Builder, as the left pane does. */
const place = (t: Training, name: string, x: number, y: number) => void t.sim.placeBlueprint(HUMAN_OWNER, bp(t, name).id, x, y, t.ofClass('Builder'), false);
/** Queues units one by one, waiting for the matter as a player would. */
const produce = (t: Training, factory: number, name: string, count: number) => {
  for (let i = 0; i < count; i++) {
    t.runUntil(() => t.sim.pool(HUMAN_OWNER) >= bp(t, name).stats.cost, 900);
    t.sim.enqueueProduction(HUMAN_OWNER, factory, bp(t, name).id);
  }
};
const finished = (t: Training, name: string) => t.ofClass(name).filter((e) => !t.sim.isSite(e));
const living = (t: Training, units: readonly number[]) => units.filter((e) => t.owned().includes(e));
const attackMove = (t: Training, units: readonly number[], x: number, y: number) =>
  living(t, units).forEach((e, i) => void t.sim.issueCommand(HUMAN_OWNER, e, TaskType.Attack, x + (i % 3), y + Math.floor(i / 3), -1, false));
const scouts = (t: Training) => t.ofClass('Scout');
const force = (t: Training) => [...t.ofClass('Scout'), ...t.ofClass('Tank')];

const lightFactory = (t: Training) => {
  place(t, 'Light Factory', 14, 12);
  expect(t.runUntil(() => finished(t, 'Light Factory').length === 1, 1200)).toBe(true);
  return t.ofClass('Light Factory')[0];
};
const muster = (t: Training, factory: number) => {
  t.go([factory], 22, 14);
  produce(t, factory, 'Scout', 6);
  expect(t.runUntil(() => t.state('muster') === 'done', 1500)).toBe(true);
};
/** `listen`: how long the player hears Control and Marlow out before attacking. */
const skirmish = (t: Training, listen = 0) => {
  expect(t.runUntil(() => t.state('attack') === 'shown', 600)).toBe(true);
  t.run(listen);
  attackMove(t, scouts(t), 29, 29);
  expect(t.runUntil(() => t.state('attack') === 'done', 900)).toBe(true);
  t.go(scouts(t), 22, 14);
};
const twoTanks = (t: Training, lightF: number) => {
  produce(t, lightF, 'Scout', 6 - scouts(t).length);
  place(t, 'Vehicle Factory', 12, 14);
  expect(t.runUntil(() => finished(t, 'Vehicle Factory').length === 1, 1500)).toBe(true);
  t.run(5);
  const vf = t.ofClass('Vehicle Factory')[0];
  t.go([vf], 22, 16);
  produce(t, vf, 'Tank', 2);
  expect(t.runUntil(() => t.ofClass('Tank').length === 2 && scouts(t).length >= 6, 1500)).toBe(true);
};

/** Ways in: straight, round either side, and by waypoints. */
const APPROACHES: [number, number][][] = [
  [[44, 44]],
  [[36, 36], [44, 44]],
  [[35, 45], [45, 45]],
  [[45, 35], [45, 45]],
  [[38, 38], [42, 42], [45, 45]],
  [[28, 28], [44, 42], [44, 46]],
  [[34, 40], [42, 45], [45, 43]],
  [[40, 34], [45, 42], [43, 45]],
];
/** Attack-moves the whole force along a way, and again at its end until the mission is decided or a minute and a half has gone. */
const assault = (t: Training, way: [number, number][]) => {
  const units = force(t);
  [...way, ...Array<[number, number]>(5).fill(way[way.length - 1])].forEach(([x, y], k) => {
    if (t.d.outcome !== 'none') return;
    attackMove(t, units, x, y);
    t.runUntil(() => t.d.outcome !== 'none', k === 0 ? 60 : 100);
  });
  t.runUntil(() => t.d.outcome !== 'none', 600);
};
/** Everything up to the assault, in order, quickly. */
const ready = () => {
  const t = start();
  const lf = lightFactory(t);
  muster(t, lf);
  skirmish(t);
  twoTanks(t, lf);
  t.run(150);
  return t;
};

describe('Call to Arms', () => {
  it('is won by doing the steps in order, with each line heard', () => {
    const t = start();
    t.run(250);
    const lf = lightFactory(t);
    t.run(150);
    muster(t, lf);
    skirmish(t, 200);
    t.run(150);
    twoTanks(t, lf);
    t.run(200);
    assault(t, [[44, 44]]);
    expect(t.d.outcome).toBe('won');
    expect(t.states()).not.toContain('shown');
    const heard = t.heard();
    const want = ['welcome', 'factory', 'tully_flat', 'tully_factory', 'rally', 'muster', 'group', 'contacts', 'first_fight', 'defend', 'seven_early', 'tanks', 'grist_turrets', 'grist_two', 'assault', 'assault_eyes', 'seven_outpost', 'grist_done'];
    expect(heard.filter((k) => want.includes(k))).toEqual(want);
    expect(['done_well', 'done_hard']).toContain(heard.at(-1));
    expect(heard).not.toContain('early');
  });

  it('brings about half the force home with two Tanks and six Scouts, however they go in', () => {
    const left = APPROACHES.map((way) => {
      const t = ready();
      expect(force(t)).toHaveLength(8);
      assault(t, way);
      expect(t.d.outcome, `${way.join(' ')}`).toBe('won');
      // The closing line says which it was.
      expect(t.heard().at(-1)).toBe(force(t).length >= 4 ? 'done_well' : 'done_hard');
      return force(t).length;
    });
    const mean = left.reduce((a, b) => a + b, 0) / left.length;
    console.info(`mission 4: survivors of 8 per approach ${left.join(' ')}, mean ${mean}`);
    expect(mean).toBeGreaterThanOrEqual(3.5);
  });

  it('can be won early with a big group of Scouts, dropping the lessons left', () => {
    const t = start();
    const lf = lightFactory(t);
    t.go([lf], 14, 16);
    produce(t, lf, 'Scout', 10);
    expect(t.runUntil(() => scouts(t).length === 10, 1500)).toBe(true);
    assault(t, [[44, 44]]);
    expect(t.d.outcome).toBe('won');
    expect(t.states()).not.toContain('shown');
    const spoken = t.spoken.map((s) => s.key);
    expect(spoken).toContain('early');
    for (const k of ['tanks', 'grist_turrets', 'assault', 'assault_eyes', 'grist_done']) expect(spoken).not.toContain(k);
  });

  it('is not blocked by building the Vehicle Factory and Tanks first', () => {
    const t = start();
    place(t, 'Vehicle Factory', 12, 14);
    expect(t.runUntil(() => finished(t, 'Vehicle Factory').length === 1, 1500)).toBe(true);
    const vf = t.ofClass('Vehicle Factory')[0];
    produce(t, vf, 'Tank', 2);
    expect(t.runUntil(() => t.ofClass('Tank').length === 2, 1500)).toBe(true);
    const lf = lightFactory(t);
    muster(t, lf);
    skirmish(t);
    expect(t.runUntil(() => t.state('outpost') === 'shown', 100)).toBe(true);
    expect(t.state('tanks')).toBe('done');
    assault(t, [[44, 44]]);
    expect(t.d.outcome).toBe('won');
  });

  it('accepts Tanks built at the HQ, without ticking off a factory that was never built', () => {
    const t = start();
    const lf = lightFactory(t);
    muster(t, lf);
    skirmish(t);
    produce(t, t.named('HQ'), 'Tank', 2);
    expect(t.runUntil(() => t.state('outpost') === 'shown', 1500)).toBe(true);
    expect(t.state('tanks')).toBe('done');
    expect(t.state('vehicle')).toBe('hidden');
  });

  it('keeps hinting a player who idles, and sends the attack after five minutes without ticking anything off', () => {
    const t = start();
    t.run(2900);
    expect(t.hints.filter((h) => h === 'factory_hint').length).toBeGreaterThanOrEqual(3);
    expect(t.spoken.map((s) => s.key)).not.toContain('contacts');
    t.run(3100);
    expect(t.heard()).toContain('contacts');
    expect(t.hints).toContain('attack_hint');
    // Drones that only ran their batteries down were not stopped by the player.
    expect(t.states()).not.toMatch(/:done/);
  });

  it('hints at each step', () => {
    const t = start();
    const lf = lightFactory(t);
    t.run(700);
    expect(t.hints).toContain('muster_hint');
    muster(t, lf);
    skirmish(t);
    t.run(700);
    expect(t.hints).toContain('tanks_hint');
    twoTanks(t, lf);
    expect(t.hints).toContain('shells_hint');
    t.run(700);
    expect(t.hints).toContain('assault_hint');
  });

  it('is lost with the headquarters, shot or demolished, with the last lines heard', () => {
    for (const fall of [(t: Training) => void t.sim.damage(t.named('HQ'), 1_000_000, 2), (t: Training) => void t.sim.demolish(HUMAN_OWNER, t.named('HQ'))]) {
      const t = start();
      t.run(100);
      fall(t);
      expect(t.runUntil(() => t.d.outcome === 'lost', 600)).toBe(true);
      expect(t.heard().slice(-2)).toEqual(['hq_lost', 'lost']);
    }
  });
});
