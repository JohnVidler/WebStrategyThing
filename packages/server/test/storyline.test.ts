import { describe, expect, it } from 'vitest';
import { BlueprintError, TILE } from '@wst/engine';
import { successorOf } from '../src/levelMatch';
import { playStory, STORY_LEVELS, type Story } from './storylineHarness';

/*
 * The real files of the Digital Chaos campaign (campaigns/storyline/maps, built by scripts/build-storyline-levels.mjs),
 * played headless: every level loads clean, its objectives complete, its waves fire, every ending is reachable, and the
 * campaign branches on what the player did. Never played in a browser (TODO.md).
 */

const FRAG = 2;
const landed = (t: Story): void => {
  t.runUntil(() => t.sim.drops[0].landed, 100);
  t.run(3);
  if (t.d.scenePaused) {
    t.d.skipScene();
    t.run(20);
  }
};
const kill = (t: Story, owner: number): void => {
  for (const e of t.owned(owner)) t.sim.damage(e, 1_000_000, 1);
};
const teleport = (t: Story, e: number, x: number, y: number): void => {
  t.sim.pos.f.x[e] = (x + 0.5) * TILE;
  t.sim.pos.f.y[e] = (y + 0.5) * TILE;
};
const hints = (t: Story, kind: string): number => t.d.cues.filter((c) => c.kind === kind).length;

describe('storyline: every level', () => {
  for (const id of STORY_LEVELS) {
    it(`${id} loads clean and has a mission with no problems`, () => {
      const t = playStory(id);
      expect(t.room.build.problems).toEqual([]);
      expect(t.d.problems).toEqual([]);
      expect(t.d.objectives.length).toBeGreaterThan(0);
      expect(t.doc.meta.briefing.story.some((s) => s.includes('[say Echo]') || s.includes('[say Warden]'))).toBe(true);
      expect(Object.keys(t.doc.strings).length).toBeGreaterThan(3);
    });
  }

  it('plays the same twice (every level, ten seconds of play after the landing)', () => {
    for (const id of STORY_LEVELS) {
      const run = () => {
        const t = playStory(id);
        t.run(900);
        return { world: t.world(), states: t.states(), tick: t.sim.tick };
      };
      expect(run()).toEqual(run());
    }
  }, 30_000);
});

describe('01 Landfall', () => {
  it('opens with a scene once the pod lands, shows three objectives and one point of interest', () => {
    const t = playStory('01-landfall');
    t.run(5);
    expect(t.states()).toBe('econ:hidden fragment:hidden relay:hidden');
    landed(t);
    t.run(400);
    expect(t.states()).toBe('econ:shown fragment:shown relay:shown');
    expect(t.d.successor).toBe('02-the-long-ridge');
    expect(t.d.pois.length).toBeGreaterThan(0);
  });

  it('warns, then wakes the fragment and sends three raiders at the drop site', () => {
    const t = playStory('01-landfall');
    landed(t);
    t.run(400);
    const before = t.owned(FRAG).length;
    t.run(1000);
    expect(t.owned(FRAG).length).toBe(before); // its AI is off for the grace period
    t.run(1500);
    expect(hints(t, 'hint')).toBeGreaterThanOrEqual(1);
    expect(t.ofClass(FRAG, 'Fragment Raider').length).toBeGreaterThanOrEqual(3);
  });

  it('three harvesters complete the economy objective', () => {
    const t = playStory('01-landfall');
    landed(t);
    t.run(300);
    expect(t.states()).toContain('econ:shown');
    t.d.spawn(t.d.names.classes.indexOf('Harvester'), 1, t.d.names.markers.indexOf('Drop'), 2);
    t.run(15);
    expect(t.states()).toContain('econ:done');
  });

  it('a plain win follows the order to the Long Ridge; finding the dead relay first branches to the bonus level', () => {
    const plain = playStory('01-landfall');
    landed(plain);
    plain.run(300);
    kill(plain, FRAG);
    plain.run(400);
    expect(plain.d.outcome).toBe('won');
    expect(successorOf(plain.room)).toBe('02-the-long-ridge');

    const side = playStory('01-landfall');
    landed(side);
    side.run(300);
    const relay = side.doc.markers.find((m) => m.name === 'Relay')!;
    teleport(side, side.ofClass(1, 'Scout')[0], relay.x, relay.y);
    side.run(15);
    expect(side.states()).toContain('relay:done');
    expect(successorOf(side.room)).toBe('01a-dead-relay');
    kill(side, FRAG);
    side.run(400);
    expect(side.d.outcome).toBe('won');
    expect(successorOf(side.room)).toBe('01a-dead-relay');
  });

  it('is lost when the player headquarters falls', () => {
    const t = playStory('01-landfall');
    landed(t);
    t.run(300);
    t.sim.damage(t.ofClass(1, 'HQ')[0], 1_000_000, FRAG);
    t.run(5);
    expect(t.d.outcome).toBe('lost');
  });
});

describe('01a The Dead Relay (bonus)', () => {
  it('shows its objective and sends three waves of static drones at the relay', () => {
    const t = playStory('01a-dead-relay');
    landed(t);
    t.run(5);
    expect(t.states()).toBe('hold:shown');
    expect(t.d.overlays.length).toBe(2);
    t.run(700);
    expect(t.ofClass(FRAG, 'Static Drone')).toHaveLength(3);
    t.run(400);
    expect(t.ofClass(FRAG, 'Static Drone').length).toBeGreaterThanOrEqual(7);
    t.run(500);
    expect(t.ofClass(FRAG, 'Static Drone').length).toBeGreaterThanOrEqual(12);
  });

  it('is won by the preset after four minutes with the relay standing, and lost when the relay falls', () => {
    const t = playStory('01a-dead-relay');
    landed(t);
    for (let i = 0; i < 24; i++) {
      t.run(100);
      for (const e of t.ofClass(FRAG, 'Static Drone')) t.sim.damage(e, 1_000_000, 1);
    }
    t.run(30);
    expect(t.states()).toBe('hold:done');
    expect(t.outcome()?.winners).toEqual([1]);

    const lost = playStory('01a-dead-relay');
    landed(lost);
    lost.run(300);
    lost.sim.damage(lost.room.build.named.get('Relay_Core')!, 1_000_000, FRAG);
    lost.run(5);
    expect(lost.states()).toBe('hold:failed');
    expect(lost.outcome()?.winners).toEqual([FRAG]);
  });

  it('runs at night with the day cycle held', () => {
    const t = playStory('01a-dead-relay');
    expect(t.doc.climate?.startTime).toBe(84);
    expect(t.doc.climate?.dayCycle).toBe(false);
  });
});

describe('02 The Long Ridge', () => {
  it('teaches armour and the cannon: limits, a level class for the player and a two plate cap', () => {
    const t = playStory('02-the-long-ridge');
    expect(t.sim.blueprints.find(2, 'Ridge Raider')?.origin).toBe('level');
    expect(t.sim.blueprints.find(1, 'Ridge Guard')?.origin).toBe('level');
    const mine = ['chassis.medium', 'cpu.basic', 'motor.small', 'sensor.short'];
    expect(t.sim.blueprints.define(1, 'Plated', [...mine, 'gun.cannon', 'armor.plate', 'armor.plate']).owner).toBe(1);
    expect(() => t.sim.blueprints.define(1, 'Triple', [...mine, 'gun.cannon', 'armor.plate', 'armor.plate', 'armor.plate'])).toThrow(BlueprintError);
    expect(() => t.sim.blueprints.define(1, 'Heavy', ['chassis.heavy', 'cpu.basic', 'motor.small'])).toThrow(BlueprintError);
  });

  it('opens with a message and two objectives, then warns and sends armoured raiders', () => {
    const t = playStory('02-the-long-ridge');
    landed(t);
    t.run(5);
    expect(t.states()).toBe('lanes:shown rival:shown');
    expect(t.d.pois).toHaveLength(2);
    t.run(1800);
    expect(t.d.overlays.length).toBe(3);
    t.run(1000);
    expect(t.d.overlays.length).toBe(0);
    expect(t.ofClass(FRAG, 'Ridge Raider')).toHaveLength(3);
  });

  const throughTheRidge = (): Story => {
    const t = playStory('02-the-long-ridge');
    landed(t);
    t.run(300);
    expect(t.d.cues.filter((c) => c.kind === 'choice')).toHaveLength(0);
    const m = t.doc.markers.find((q) => q.name === 'Rival_Gate')!;
    teleport(t, t.ofClass(1, 'Scout')[0], m.x, m.y);
    t.run(15);
    expect(t.states()).toBe('lanes:done rival:shown');
    expect(t.d.cues.filter((c) => c.kind === 'choice')).toHaveLength(1);
    return t;
  };

  it('breaking through the lanes asks once; hearing the terms wins and branches to the quiet gate', () => {
    const t = throughTheRidge();
    t.d.choose(1);
    t.run(400);
    expect(t.d.outcome).toBe('won');
    expect(t.states()).toBe('lanes:done rival:done');
    expect(successorOf(t.room)).toBe('03a-the-quiet-gate');
  });

  it('fighting on keeps the level open, and destroying the rival follows the order to the Citadel', () => {
    const t = throughTheRidge();
    t.d.choose(2);
    t.run(15);
    expect(t.d.outcome).toBe('none');
    expect(successorOf(t.room)).toBe('03-the-citadel');
    kill(t, FRAG);
    t.run(5);
    expect(t.d.outcome).toBe('won');
    expect(successorOf(t.room)).toBe('03-the-citadel');
  });

  it('destroying the rival without ever answering also wins the Citadel branch; losing the HQ loses', () => {
    const t = playStory('02-the-long-ridge');
    landed(t);
    t.run(300);
    kill(t, FRAG);
    t.run(5);
    expect(t.d.outcome).toBe('won');
    expect(successorOf(t.room)).toBe('03-the-citadel');
    const lost = playStory('02-the-long-ridge');
    landed(lost);
    lost.run(300);
    lost.sim.damage(lost.ofClass(1, 'HQ')[0], 1_000_000, FRAG);
    lost.run(5);
    expect(lost.d.outcome).toBe('lost');
  });
});

describe('03 The Citadel', () => {
  it('has a guard faction at four gates and a core, and ends the campaign after it', () => {
    const t = playStory('03-the-citadel');
    for (const n of ['Citadel_Core', 'Gate_North_One', 'Gate_South_Two', 'Gate_West_One', 'Gate_East_Two']) expect(t.room.build.named.has(n)).toBe(true);
    landed(t);
    t.run(5);
    expect(t.states()).toBe('core:shown fragment:shown');
    expect(successorOf(t.room)).toBe('');
  });

  it('warns about the gates, then sends raiders', () => {
    const t = playStory('03-the-citadel');
    landed(t);
    t.run(700);
    expect(t.d.overlays.length).toBe(4);
    t.run(2000);
    expect(t.d.overlays.length).toBe(0);
    expect(t.ofClass(FRAG, 'Fragment Raider').length).toBeGreaterThanOrEqual(4);
  });

  for (const [choice, line] of [[1, 'Open, then'], [2, 'Sealed']] as const) {
    it(`both the core and the fragment down asks for the ending; choice ${choice} wins`, () => {
      const t = playStory('03-the-citadel');
      landed(t);
      t.run(200);
      t.sim.damage(t.room.build.named.get('Citadel_Core')!, 1_000_000, 1);
      t.run(5);
      expect(t.states()).toBe('core:done fragment:shown');
      expect(t.d.outcome).toBe('none');
      kill(t, FRAG);
      t.run(5);
      expect(t.d.cues.filter((c) => c.kind === 'choice')).toHaveLength(1);
      t.d.choose(choice);
      t.run(400);
      expect(t.d.outcome).toBe('won');
      expect(t.d.cues.filter((c) => c.kind === 'say').at(-1)).toMatchObject({ text: expect.stringContaining(line) });
      expect(successorOf(t.room)).toBe('');
    });
  }

  it('the fragment going down first then the core also asks (either order)', () => {
    const t = playStory('03-the-citadel');
    landed(t);
    t.run(200);
    kill(t, FRAG);
    t.run(5);
    expect(t.d.cues.filter((c) => c.kind === 'choice')).toHaveLength(0);
    t.sim.damage(t.room.build.named.get('Citadel_Core')!, 1_000_000, 1);
    t.run(5);
    expect(t.states()).toBe('core:done fragment:done');
    expect(t.d.cues.filter((c) => c.kind === 'choice')).toHaveLength(1);
  });
});

describe('03a The Quiet Gate', () => {
  it('limits the player to light, weaponless designs and loads its patrols', () => {
    const t = playStory('03a-the-quiet-gate');
    expect(() => t.sim.blueprints.define(1, 'Gunner', ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'])).toThrow(/Not available/);
    expect(t.sim.blueprints.define(1, 'Runner', ['chassis.light', 'cpu.basic', 'motor.large', 'sensor.long']).owner).toBe(1);
    for (const n of ['Patrol_A', 'Patrol_B', 'Patrol_C', 'Court_Gun']) expect(t.room.build.named.has(n)).toBe(true);
    expect(t.doc.victory).toEqual({ type: 'reach-region', region: 'Court' });
  });

  it('a unit in the court wins quietly, or loudly if a sentry was destroyed', () => {
    const quiet = playStory('03a-the-quiet-gate');
    landed(quiet);
    quiet.run(100);
    expect(quiet.states()).toBe('court:shown quiet:shown');
    teleport(quiet, quiet.ofClass(1, 'Scout')[0], 57, 38);
    quiet.run(12);
    expect(quiet.states()).toBe('court:done quiet:done');
    expect(quiet.outcome()?.winners).toEqual([1]);
    expect(quiet.d.cues.filter((c) => c.kind === 'comms').at(-1)).toMatchObject({ text: expect.stringContaining('Not one sentry') });

    const loud = playStory('03a-the-quiet-gate');
    landed(loud);
    loud.run(100);
    loud.sim.damage(loud.room.build.named.get('Patrol_B')!, 1_000_000, 1);
    loud.run(5);
    expect(loud.states()).toBe('court:shown quiet:failed');
    teleport(loud, loud.ofClass(1, 'Scout')[0], 57, 38);
    loud.run(12);
    expect(loud.states()).toBe('court:done quiet:failed');
    expect(loud.outcome()?.winners).toEqual([1]);
    expect(loud.d.cues.filter((c) => c.kind === 'comms').at(-1)).toMatchObject({ text: expect.stringContaining('You are in') });
  });

  it('the court is reachable over open ground from the drop (through both gaps), and the patrols are moving', () => {
    const t = playStory('03a-the-quiet-gate');
    const rows = t.doc.terrain.rows;
    const seen = new Set<string>(['6,6']);
    const queue = [[6, 6]];
    for (let i = 0; i < queue.length; i++) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = queue[i][0] + dx;
        const y = queue[i][1] + dy;
        if (rows[y]?.[x] === '0' && !seen.has(`${x},${y}`)) {
          seen.add(`${x},${y}`);
          queue.push([x, y]);
        }
      }
    }
    expect(seen.has('57,38')).toBe(true);
    landed(t);
    t.run(5);
    const a = t.room.build.named.get('Patrol_A')!;
    const x0 = t.sim.pos.f.x[a];
    t.run(100);
    expect(Math.abs(t.sim.pos.f.x[a] - x0)).toBeGreaterThan(TILE);
  });

  it('is lost when the ten minutes run out', () => {
    const t = playStory('03a-the-quiet-gate');
    landed(t);
    t.run(5900);
    expect(t.outcome()).toBeUndefined();
    t.run(200);
    expect(t.outcome()?.winners).toEqual([2]);
  });
});
