import { describe, expect, it } from 'vitest';
import { BlueprintError, TILE } from '@wst/engine';
import { successorOf } from '../src/levelMatch';
import { playTutorial } from './tutorialHarness';

/** The real Making a Stand file (campaigns/tutorial/maps/02-making-a-stand.json, built by scripts/build-tutorial-levels.mjs), played headless. */

const DRONES = 2;

describe('Making a Stand (level file)', () => {
  it('loads clean: a drop, a bot faction with a placed base, regions, level classes and limits', () => {
    const t = playTutorial('02-making-a-stand');
    expect(t.room.build.problems).toEqual([]);
    expect(t.d.problems).toEqual([]);
    expect(t.doc.factions.map((f) => `${f.slot}:${f.kind}`)).toEqual(['1:player', '2:bot']);
    expect(t.doc.regions.map((r) => r.name)).toEqual(['Home_Fields', 'Centre', 'Approach', 'Drone_Base']);
    expect(t.room.build.named.has('Forward_Pad')).toBe(true);
    expect(t.room.build.named.has('Drone_HQ')).toBe(true);
    expect(t.doc.victory.type).toBe('script');
    // The raider is the drones' own design; the Bulwark is the player's to build.
    expect(t.sim.blueprints.find(2, 'Range Raider')?.origin).toBe('level');
    expect(t.sim.blueprints.find(1, 'Range Raider')).toBeUndefined();
    expect(t.sim.blueprints.find(1, 'Bulwark')?.origin).toBe('level');
    const mine = ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short'];
    expect(t.sim.blueprints.define(1, 'Plated', [...mine, 'gun.light', 'armor.plate']).owner).toBe(1);
    expect(() => t.sim.blueprints.define(1, 'Heavy', ['chassis.heavy', 'cpu.basic', 'motor.small'])).toThrow(BlueprintError);
    expect(() => t.sim.blueprints.define(1, 'Laserer', [...mine, 'laser.beam'])).toThrow(/Not available/);
  });

  it('opens with a message and three objectives once the pod has landed, and holds the computer back for the grace period', () => {
    const t = playTutorial('02-making-a-stand');
    t.run(5);
    expect(t.states()).toBe('hq:hidden destroy:hidden expand:hidden');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(3);
    expect(t.states()).toBe('hq:shown destroy:shown expand:shown');
    expect(t.d.cues.filter((c) => c.kind === 'comms')).toHaveLength(1);
    expect(t.d.pois).toHaveLength(1);
    expect(t.d.successor).toBe('03-the-gauntlet');
    // The drones do nothing while their AI is off: no fresh units for two minutes.
    const before = t.owned(DRONES).length;
    t.run(1000);
    expect(t.owned(DRONES).length).toBe(before);
  });

  it('warns, then sends a scripted wave and the AI wakes up', () => {
    const t = playTutorial('02-making-a-stand');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(1300);
    expect(t.d.cues.filter((c) => c.kind === 'hint')).toHaveLength(1);
    expect(t.d.overlays.length).toBe(2); // the highlight and the arrow
    expect(t.ofClass(DRONES, 'Range Raider')).toHaveLength(0);
    t.run(560);
    expect(t.d.overlays.length).toBe(0);
    expect(t.ofClass(DRONES, 'Range Raider')).toHaveLength(3);
    // They set off for the player's drop site (north west of where they appeared).
    const e = t.ofClass(DRONES, 'Range Raider')[0];
    const gate = t.d.names.markers.indexOf('Raid_Gate');
    expect(gate).toBeGreaterThanOrEqual(0);
    t.run(200);
    const here = Math.hypot(t.sim.pos.f.x[e] / TILE - 6, t.sim.pos.f.y[e] / TILE - 6);
    expect(here).toBeLessThan(Math.hypot(40 - 6, 36 - 6) - 1);
  });

  it('is lost when the headquarters falls', () => {
    const t = playTutorial('02-making-a-stand');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(300);
    const hq = t.ofClass(1, 'HQ')[0];
    t.sim.damage(hq, 1_000_000, DRONES);
    t.run(3);
    expect(t.states()).toBe('hq:failed destroy:shown expand:shown');
    expect(t.d.outcome).toBe('lost');
  });

  /** Plays until every drone object is gone: optionally having first reached five harvesters. */
  function finish(expand: boolean) {
    const t = playTutorial('02-making-a-stand');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(300);
    if (expand) {
      const have = (): number => t.ofClass(1, 'Harvester').length;
      expect(have()).toBe(2);
      t.d.spawn(t.d.names.classes.indexOf('Harvester'), 1, t.d.names.markers.indexOf('Drop'), 3);
      t.run(15);
      expect(have()).toBe(5);
      expect(t.states()).toBe('hq:shown destroy:shown expand:done');
    }
    for (const e of t.owned(DRONES)) t.sim.damage(e, 1_000_000, 1);
    t.run(3);
    return t;
  }

  it('a plain win follows the campaign to the Gauntlet', () => {
    const t = finish(false);
    expect(t.states()).toBe('hq:done destroy:done expand:shown');
    expect(t.d.outcome).toBe('won');
    expect(successorOf(t.room)).toBe('03-the-gauntlet');
    expect(t.d.cues.filter((c) => c.kind === 'comms').at(-1)).toMatchObject({ text: expect.stringContaining('Good stand') });
  });

  it('five harvesters (the optional objective) send the win to the bonus level instead', () => {
    const t = finish(true);
    expect(t.states()).toBe('hq:done destroy:done expand:done');
    expect(t.d.outcome).toBe('won');
    expect(successorOf(t.room)).toBe('02a-relay-run');
    expect(t.d.cues.filter((c) => c.kind === 'comms').at(-1)).toMatchObject({ text: expect.stringContaining('bonus exercise') });
  });

  it('plays the same twice, with the AI running', () => {
    const run = () => {
      const t = playTutorial('02-making-a-stand');
      t.run(2200);
      return { world: t.world(), states: t.states(), tick: t.sim.tick };
    };
    expect(run()).toEqual(run());
  });
});
