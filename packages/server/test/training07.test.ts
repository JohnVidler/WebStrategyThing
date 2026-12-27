import { describe, expect, it } from 'vitest';
import { TaskType } from '@wst/engine';
import { HUMAN_OWNER } from '../src/levelMatch';
import { playTraining, type Training } from './trainingHarness';

/** Mission 7, The Full Drop, played headless from its built file (scripts/tutorial/m7.mjs) against the real computer player. */
const ID = '07-full-drop';
const ENEMY = 2;

const classId = (t: Training, name: string) => t.sim.blueprints.find(HUMAN_OWNER, name)!.id;
const at = (t: Training, tick: number) => t.runUntil(() => t.sim.tick >= tick || t.d.outcome !== 'none', tick + 2000);
const count = (t: Training, key: string) => t.spoken.filter((s) => s.key === key).length;
const produce = (t: Training, building: number, name: string) => t.sim.tryEnqueueProduction(building, classId(t, name));
const done = (t: Training, name: string) => t.ofClass(name).filter((e) => !t.sim.isSite(e));
/** The pod has landed and its Builder has raised the starting base. */
function landed() {
  const t = playTraining(ID);
  at(t, 600);
  return t;
}
/** Six harvesters' worth of economy, a Vehicle Factory and Tanks from it and the headquarters; the army then attack-moves in. */
function campaign(t: Training, army: number, max = 9000) {
  const hq = t.ofClass('HQ')[0];
  for (let i = 0; i < 4; i++) produce(t, hq, 'Harvester');
  let factory = false;
  let marching = false;
  for (let turn = 0; t.d.outcome === 'none' && t.sim.tick < max; turn++) {
    t.run(50);
    if (!factory && t.sim.pool(HUMAN_OWNER) >= 330) {
      t.sim.placeBlueprint(HUMAN_OWNER, classId(t, 'Vehicle Factory'), 11, 4, t.ofClass('Builder'), false);
      factory = true;
    }
    const tanks = t.ofClass('Tank');
    for (const f of [hq, ...done(t, 'Vehicle Factory')]) {
      if (!marching && tanks.length < army && t.ofClass('Harvester').length >= 5 && !t.sim.productionQueue[f]?.length) produce(t, f, 'Tank');
    }
    if (tanks.length >= army) marching = true;
    else if (tanks.length < army / 2) marching = false;
    if (marching && turn % 8 === 0) {
      const enemy = t.owned(ENEMY);
      const goal = enemy.find((e) => t.sim.stats(e).structure) ?? enemy[0];
      if (goal === undefined) continue;
      const [x, y] = t.tileOf(goal);
      for (const e of tanks) t.sim.issueCommand(HUMAN_OWNER, e, TaskType.Attack, x, y, -1, false);
    }
  }
}
const untouched = (t: Training) => t.owned().every((e) => t.sim.health.f.hp[e] >= t.sim.stats(e).hp);

describe('The Full Drop', () => {
  it('opens with a scene that can be watched or skipped, then shows the objectives', () => {
    for (const skip of [false, true]) {
      const t = playTraining(ID);
      expect(t.runUntil(() => !!t.d.scene, 400)).toBe(true);
      // The world runs on behind it, so the pod comes down.
      expect(t.d.scenePaused).toBe(false);
      expect(t.states()).toBe('destroy:hidden hq:hidden harvesters:hidden silo:hidden');
      if (skip) t.d.skipScene();
      expect(t.runUntil(() => !t.d.scene, 600)).toBe(true);
      expect(t.states()).toBe('destroy:shown hq:shown harvesters:shown silo:shown');
      expect(t.spoken.map((s) => s.key)).toEqual(['pip_down', 'welcome', 'yours']);
    }
  });

  it('lands with the whole starting base, on ground that takes it', () => {
    const t = landed();
    const base = t.owned().map((e) => `${t.sim.blueprintOf(e)!.name}${t.sim.isSite(e) ? ' (site)' : ''}`).sort();
    expect(base).toEqual(['Builder', 'Charging Pad', 'Charging Pad', 'HQ', 'Harvester', 'Harvester', 'Power Pylon', 'Scout', 'Scout', 'Small Energy Storage', 'Solar Array', 'Wind Turbine']);
    expect(t.room.build.problems).toEqual([]);
  });

  it('leaves an idle player alone for five minutes, advises once each, and only loses them the base much later', () => {
    const t = landed();
    at(t, 3000);
    expect(untouched(t)).toBe(true);
    expect(t.owned().length).toBe(12);
    expect(t.states()).not.toContain(':done');
    for (const [key, tick] of [['sunset', 840], ['more_harvesters', 1200], ['no_factory', 2100], ['no_army', 2700]] as const) {
      expect(count(t, key), key).toBe(1);
      expect(t.spoken.find((s) => s.key === key)!.tick - tick, key).toBeLessThan(30);
    }
    at(t, 3050);
    expect(t.hints).toContain('docs_hint');
    t.runUntil(() => t.d.outcome !== 'none', 12_000);
    expect(t.d.outcome).toBe('lost');
    // About eleven minutes in.
    expect(t.sim.tick).toBeGreaterThan(5000);
    expect(count(t, 'pip_corner')).toBe(1);
    expect(count(t, 'hq_hit')).toBe(1);
    expect(t.hints).toContain('players_hint');
    expect(t.heard().slice(-2)).toEqual(['hq_lost', 'lost']);
    expect(t.states()).toContain('hq:failed');
  });

  it('keeps advice to itself for a player who does not need it', () => {
    const t = landed();
    const hq = t.ofClass('HQ')[0];
    for (let i = 0; i < 2; i++) produce(t, hq, 'Harvester');
    for (let i = 0; i < 2; i++) produce(t, hq, 'Scout');
    at(t, 800);
    t.sim.placeBlueprint(HUMAN_OWNER, classId(t, 'Light Factory'), 11, 4, t.ofClass('Builder'), false);
    at(t, 2800);
    for (const key of ['more_harvesters', 'no_factory', 'no_army']) expect(count(t, key), key).toBe(0);
  });

  it('can be won by a modest force, and marks what happens on the way', () => {
    const t = landed();
    campaign(t, 8);
    expect(t.d.outcome, t.states()).toBe('won');
    // Well inside the fifteen to twenty minutes the mission is meant to take, for a player who knows what to do.
    expect(t.sim.tick).toBeLessThan(9000);
    expect(t.heard().slice(-4)).toEqual(['seven_closed', 'grist_done', 'medal', 'done']);
    for (const key of ['grist_ready', 'sunset', 'seven_building', 'pip_found', 'attack_base']) expect(count(t, key), key).toBe(1);
    expect(t.states()).toBe('destroy:done hq:done harvesters:done silo:hidden');
    expect(t.d.problems).toEqual([]);
  });

  it('counts a silo claimed in the middle', () => {
    const t = landed();
    const scouts = t.ofClass('Scout');
    t.go(scouts, 28, 25);
    t.runUntil(() => {
      try {
        t.sim.placeBlueprint(HUMAN_OWNER, classId(t, 'Resource Silo'), 27, 23, t.ofClass('Builder'), false);
        return true;
      } catch {
        return false;
      }
    }, 600);
    expect(t.runUntil(() => t.state('silo') === 'done', 2500)).toBe(true);
    t.run(100);
    expect(count(t, 'centre')).toBe(1);
  });

  it('is lost with the headquarters, however it goes, with the last lines heard', () => {
    const t = landed();
    t.sim.demolish(HUMAN_OWNER, t.ofClass('HQ')[0]);
    expect(t.runUntil(() => t.d.outcome !== 'none', 400)).toBe(true);
    expect(t.d.outcome).toBe('lost');
    expect(t.heard().slice(-2)).toEqual(['hq_lost', 'lost']);
  });
});
