import { describe, expect, it } from 'vitest';
import { devFinishSites, TILE } from '@wst/engine';
import { successorOf } from '../src/levelMatch';
import { playTutorial } from './tutorialHarness';

/** The real Gauntlet file (campaigns/tutorial/maps/03-the-gauntlet.json, built by scripts/build-tutorial-levels.mjs), played headless. */

const DRONES = 2;

describe('The Gauntlet (level file)', () => {
  it('loads clean: a beacon to protect, regions at the three gaps, a bot faction and an embedded drone class', () => {
    const t = playTutorial('03-the-gauntlet');
    expect(t.room.build.problems).toEqual([]);
    expect(t.d.problems).toEqual([]);
    expect(t.doc.regions.map((r) => r.name)).toEqual(['West_Gap', 'Mid_Gap', 'East_Gap', 'Wall']);
    expect(t.doc.victory.type).toBe('eliminate');
    expect(t.doc.defeat).toEqual({ type: 'destroy-named', names: ['Ridge_Beacon'] });
    expect(t.room.named.has('Ridge_Beacon')).toBe(true);
    expect(t.sim.blueprints.find(DRONES, 'Training Drone')?.origin).toBe('level');
    // The last level of the campaign: nothing chooses a successor, and the order ends here.
    expect(successorOf(t.room)).toBe('');
  });

  it('shows its three objectives and the gap highlights when the pod lands, then warns and sends a wave', () => {
    const t = playTutorial('03-the-gauntlet');
    t.run(5);
    expect(t.states()).toBe('gaps:hidden destroy:hidden beacon:hidden');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(3);
    expect(t.states()).toBe('gaps:shown destroy:shown beacon:shown');
    expect(t.d.overlays.length).toBe(4); // three gap highlights and the arrow on the beacon
    expect(t.d.pois).toHaveLength(1);
    t.run(310);
    expect(t.d.cues.filter((c) => c.kind === 'comms')).toHaveLength(2); // the briefing, then the note about the gaps
    expect(t.ofClass(DRONES, 'Training Drone')).toHaveLength(0);
    t.run(1200);
    expect(t.d.overlays.length).toBe(0);
    expect(t.ofClass(DRONES, 'Training Drone')).toHaveLength(5);
    expect(t.d.cues.filter((c) => c.kind === 'hint')).toHaveLength(1);
  });

  it('a Laser Turret of the player beside a gap completes its objective; one far from the gaps does not', () => {
    const t = playTutorial('03-the-gauntlet');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(300);
    const turret = t.sim.blueprints.find(1, 'Laser Turret')!;
    t.sim.spawnStructure(turret, 3, 14, 1, false);
    devFinishSites(t.sim, 1);
    t.run(5);
    expect(t.states()).toBe('gaps:shown destroy:shown beacon:shown');
    t.sim.spawnStructure(turret, 12, 20, 1, false);
    devFinishSites(t.sim, 1);
    t.run(5);
    expect(t.states()).toBe('gaps:done destroy:shown beacon:shown');
  });

  it('is won by destroying every drone (the preset), is lost when the beacon falls, and the triggers keep the objectives', () => {
    const won = playTutorial('03-the-gauntlet');
    won.runUntil(() => won.sim.drops[0].landed, 100);
    won.run(300);
    expect(won.outcome()).toBeUndefined();
    for (const e of won.owned(DRONES)) won.sim.damage(e, 1_000_000, 1);
    won.run(3);
    expect(won.states()).toBe('gaps:shown destroy:done beacon:done');
    expect(won.outcome()?.winners).toEqual([1]);

    const lost = playTutorial('03-the-gauntlet');
    lost.runUntil(() => lost.sim.drops[0].landed, 100);
    lost.run(300);
    lost.sim.damage(lost.room.build.named.get('Ridge_Beacon')!, 1_000_000, DRONES);
    lost.run(3);
    expect(lost.states()).toBe('gaps:shown destroy:shown beacon:failed');
    expect(lost.outcome()?.winners).toEqual([DRONES]);
  });

  it('drones that reach the wall make the instructor speak once', () => {
    const t = playTutorial('03-the-gauntlet');
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(1520);
    const drone = t.ofClass(DRONES, 'Training Drone')[0];
    const before = t.d.cues.filter((c) => c.kind === 'hint').length;
    t.sim.pos.f.x[drone] = 12.5 * TILE;
    t.sim.pos.f.y[drone] = 23.5 * TILE;
    t.run(20);
    expect(t.d.cues.filter((c) => c.kind === 'hint').length).toBe(before + 1);
  });

  it('plays the same twice', () => {
    const run = () => {
      const t = playTutorial('03-the-gauntlet');
      t.run(1800);
      return { world: t.world(), states: t.states(), tick: t.sim.tick };
    };
    expect(run()).toEqual(run());
  });
});
