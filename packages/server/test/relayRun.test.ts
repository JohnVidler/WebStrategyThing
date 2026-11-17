import { describe, expect, it } from 'vitest';
import { TILE } from '@wst/engine';
import { successorOf } from '../src/levelMatch';
import { playTutorial } from './tutorialHarness';

/** The real bonus level (campaigns/tutorial/maps/02a-relay-run.json, built by scripts/build-tutorial-levels.mjs), played headless. */

const DRONES = 2;

describe('Relay Run (bonus level file)', () => {
  it('loads clean: scripted drones, a relay region, reach-region victory and a time limit', () => {
    const t = playTutorial('02a-relay-run');
    expect(t.room.build.problems).toEqual([]);
    expect(t.d.problems).toEqual([]);
    expect(t.doc.factions.map((f) => `${f.slot}:${f.kind}`)).toEqual(['1:player', '2:scripted']);
    expect(t.doc.victory).toEqual({ type: 'reach-region', region: 'Relay' });
    expect(t.doc.defeat).toEqual({ type: 'survive', seconds: 480 });
    expect(t.owned(DRONES)).toHaveLength(6);
    // It sits in the campaign's order between level 2 and the Gauntlet, which is where a win leads by default.
    expect(successorOf(t.room)).toBe('03-the-gauntlet');
  });

  it('shows its objectives and a ping on the relay when the pod lands, and the clock warning two minutes out', () => {
    const t = playTutorial('02a-relay-run');
    t.run(5);
    expect(t.states()).toBe('reach:hidden turrets:hidden');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(3);
    expect(t.states()).toBe('reach:shown turrets:shown');
    expect(t.d.pois).toHaveLength(1);
    expect(t.d.overlays.length).toBe(1);
    t.run(3000);
    expect(t.d.cues.filter((c) => c.kind === 'hint')).toHaveLength(1);
  });

  it('a unit of the player in the relay zone wins by the preset; the objective ticks off by trigger', () => {
    const t = playTutorial('02a-relay-run');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(300);
    expect(t.outcome()).toBeUndefined();
    const scout = t.ofClass(1, 'Scout')[0];
    // The drones standing in the zone from the start (the relay guards) do not end the level; a mobile unit of the player does.
    expect(t.outcome()).toBeUndefined();
    t.sim.pos.f.x[scout] = 34.5 * TILE;
    t.sim.pos.f.y[scout] = 34.5 * TILE;
    t.run(12);
    expect(t.states()).toBe('reach:done turrets:shown');
    expect(t.outcome()?.winners).toEqual([1]);
  });

  it('is lost when the eight minutes run out', () => {
    const t = playTutorial('02a-relay-run');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(4700);
    expect(t.outcome()).toBeUndefined();
    t.run(110);
    expect(t.outcome()?.winners).toEqual([DRONES]);
  });

  it('silencing every turret completes the optional objective, and the drones alone do not', () => {
    const t = playTutorial('02a-relay-run');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(300);
    const turrets = ['Gate_Turret_West', 'Gate_Turret_East', 'Relay_Turret'].map((n) => t.room.build.named.get(n)!);
    t.sim.damage(t.room.build.named.get('Corridor_Drone')!, 1_000_000, 1);
    t.sim.damage(turrets[0], 1_000_000, 1);
    t.sim.damage(turrets[1], 1_000_000, 1);
    t.run(3);
    expect(t.states()).toBe('reach:shown turrets:shown');
    t.sim.damage(turrets[2], 1_000_000, 1);
    t.run(3);
    expect(t.states()).toBe('reach:shown turrets:done');
  });

  it('plays the same twice', () => {
    const run = () => {
      const t = playTutorial('02a-relay-run');
      t.run(1500);
      return { world: t.world(), states: t.states(), tick: t.sim.tick };
    };
    expect(run()).toEqual(run());
  });
});
