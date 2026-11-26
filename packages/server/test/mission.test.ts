import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createLevelMatch, devFinishSites, MissionDirector, parseLevel, setUpPlayer } from '@wst/engine';

describe('First Steps', () => {
  it('its three objectives complete from the real level file, and the last one wins the level', () => {
    const file = JSON.parse(readFileSync(new URL('../../../campaigns/tutorial/maps/01-first-steps.json', import.meta.url), 'utf8'));
    const parsed = parseLevel(file);
    expect(parsed.errors).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    const doc = parsed.doc!;
    const build = createLevelMatch(doc);
    const sim = build.sim;
    setUpPlayer(sim, 1, { flipX: false, flipY: false, offsetX: 0, offsetY: 0 }, 100);
    const d = new MissionDirector(doc, build);
    expect(d.problems).toEqual([]);
    // A tick the way `Match` takes it: a scene that holds the world stops the simulation but not the director.
    const run = (n: number): void => {
      for (let i = 0; i < n; i++) {
        const held = d.scenePaused;
        if (!held) sim.step();
        d.step(!held);
        sim.commit();
      }
    };
    const states = (): string => d.objectives.map((o) => `${o.key}:${o.state}`).join(' ');
    run(2);
    expect(states()).toBe('harvest:shown build:shown destroy:shown');
    // The opening scene (camera to the base, a line, camera to the fields with a ping, a line) holds the world, then ends by itself.
    run(75);
    expect(d.sceneRunning).toBe(true);
    expect(d.scenePaused).toBe(true);
    run(400);
    expect(d.sceneRunning).toBe(false);
    expect(d.outbox.map((c) => c.body.kind)).toEqual(['camera', 'say', 'camera', 'ping', 'say']);
    expect(d.log.filter((l) => l.text.includes('problem'))).toEqual([]);
    // Harvest: the silos fill past 300.
    const silo = sim.stockpile.dense.find((e) => sim.unit.f.owner[e] === 1)!;
    sim.stockpile.f.amount[silo] = Math.max(sim.stockpile.f.amount[silo], 350);
    run(12);
    expect(states()).toBe('harvest:done build:shown destroy:shown');
    // Build: a construction site is finished.
    const solar = sim.blueprints.find(1, 'Solar Array')!;
    sim.spawnStructure(solar, 20, 5, 1, false);
    devFinishSites(sim, 1);
    run(2);
    expect(states()).toBe('harvest:done build:done destroy:shown');
    // Destroy: every unit and building of the opposition is hit down; the last one wins the level.
    expect(d.outcome).toBe('none');
    for (const e of [...sim.unit.dense]) if (sim.unit.f.owner[e] === 2) sim.damage(e, 1_000_000, 1);
    run(3);
    expect(states()).toBe('harvest:done build:done destroy:done');
    // The closing line plays first; the level is won once it has been said.
    expect(d.outcome).toBe('none');
    expect(d.sceneRunning).toBe(true);
    run(300);
    expect(d.sceneRunning).toBe(false);
    expect(d.outcome).toBe('won');
  });
});
