import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BlueprintError, devFinishSites, parseLevel, TILE, type LevelDoc } from '@wst/engine';
import { buildLevelRoom, setUpHuman, type LevelRoom } from '../src/levelMatch';

/** The real First Steps file (campaigns/tutorial/maps/01-first-steps.json, rebuilt by scripts/build-first-steps.mjs), played headless. */
const file = JSON.parse(readFileSync(new URL('../../../campaigns/tutorial/maps/01-first-steps.json', import.meta.url), 'utf8'));

function load(): { doc: LevelDoc; room: LevelRoom } {
  const parsed = parseLevel(file);
  expect(parsed.errors).toEqual([]);
  expect(parsed.warnings).toEqual([]);
  const room = buildLevelRoom(parsed.doc!);
  expect(room.build.problems).toEqual([]);
  expect(room.director.problems).toEqual([]);
  setUpHuman(room);
  return { doc: parsed.doc!, room };
}

/** The server's tick for a campaign room, without the bots (this level has none): world, director, commit. */
function play() {
  const { doc, room } = load();
  const { sim } = room.build;
  const d = room.director;
  const run = (n: number): void => {
    for (let i = 0; i < n; i++) {
      if (!d.scenePaused) sim.step();
      d.step();
      sim.commit();
    }
  };
  const states = (): string => d.objectives.map((o) => `${o.key}:${o.state}`).join(' ');
  const owned = (owner: number): number[] => sim.unit.dense.filter((e) => sim.unit.f.owner[e] === owner);
  const world = (): string => sim.unit.dense.map((e) => `${e}:${sim.unit.f.owner[e]}:${Math.round(sim.pos.f.x[e])},${Math.round(sim.pos.f.y[e])}:${sim.health.f.hp[e]}`).join('|');
  /** The opening scene starts when the drop pod has landed (about tick 30), not on the first step. */
  const waitForScene = (): void => {
    for (let i = 0; i < 100 && !d.scene; i++) run(1);
    expect(d.scene).toBeDefined();
  };
  /** Runs until the opening scene is over (it ends well inside a minute of scene time). */
  const runScene = (): void => {
    waitForScene();
    for (let i = 0; i < 1500 && d.scene; i++) run(1);
    expect(d.scene).toBeUndefined();
  };
  return { doc, room, sim, d, run, runScene, waitForScene, states, owned, world, drones: 2 };
}

describe('First Steps (level file)', () => {
  it('loads clean: a drop, a scripted training-drone faction, regions, markers, strings and an embedded class', () => {
    const { doc, room, sim } = play();
    expect(doc.factions.map((f) => `${f.slot}:${f.kind}`)).toEqual(['1:player', '2:scripted']);
    expect(doc.factions[0].start).toEqual({ type: 'drop', x: 6, y: 6 });
    expect(doc.factions[1].name).toBe('Training Drones');
    expect(doc.regions.map((r) => r.name)).toEqual(['Home_Fields', 'East_Fields', 'Drone_Camp']);
    expect(doc.markers.map((m) => m.name)).toEqual(['Drop', 'Home_Field', 'East_Field', 'Drone_Camp']);
    expect(Object.keys(doc.strings).sort()).toEqual(['done', 'fields', 'probe', 'welcome']);
    expect(doc.victory.type).toBe('script');
    expect(room.build.named.has('Probe')).toBe(true);
    // The drones belong to the level's own class, which the player never gets.
    expect(sim.blueprints.find(2, 'Training Drone')?.origin).toBe('level');
    expect(sim.blueprints.find(1, 'Training Drone')).toBeUndefined();
    expect(doc.objects.filter((o) => o.type === 'unit' && o.owner === 2)).toHaveLength(5);
  });

  it('limits what the player may design: light chassis, light gun, cargo bay and build arm', () => {
    const { sim } = play();
    const mine = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short'];
    expect(sim.blueprints.define(1, 'Carrier', [...mine, 'cargo.bay']).owner).toBe(1);
    expect(sim.blueprints.define(1, 'Gunner', [...mine, 'gun.light']).owner).toBe(1);
    expect(sim.blueprints.define(1, 'Maker', [...mine, 'build.arm']).owner).toBe(1);
    expect(() => sim.blueprints.define(1, 'Big', ['chassis.heavy', 'cpu.basic', 'motor.small'])).toThrow(BlueprintError);
    expect(() => sim.blueprints.define(1, 'Laserer', [...mine, 'laser.beam'])).toThrow(/Not available/);
  });

  it('the opening scene runs, pauses the world, ends, and shows the three objectives, with a ping on the first field', () => {
    const t = play();
    t.run(5);
    expect(t.d.scene).toBeUndefined(); // the pod is still coming down: nothing is frozen mid-air
    expect(t.states()).toBe('harvest:hidden build:hidden destroy:hidden');
    t.waitForScene();
    expect(t.sim.drops[0].landed).toBe(true);
    expect(t.d.scene).toBe('paused');
    expect(t.d.scenePaused).toBe(true);
    expect(t.states()).toBe('harvest:hidden build:hidden destroy:hidden');
    const tick = t.sim.tick;
    t.run(60);
    expect(t.sim.tick).toBe(tick); // the world stood still
    t.runScene();
    const kinds = t.d.cues.map((c) => c.kind);
    expect(kinds.filter((k) => k === 'camera')).toHaveLength(2);
    const lines = t.d.cues.filter((c) => c.kind === 'say');
    expect(lines.map((c) => (c as { speaker: string }).speaker)).toEqual(['Instructor', 'Instructor']);
    expect(t.states()).toBe('harvest:shown build:shown destroy:shown');
    expect(t.d.pois).toHaveLength(1);
    // The ping is on the east field, out of sight of the landing site, so it is still there once the scene is over.
    expect(t.d.pois[0].x).toBe(32.5);
    t.run(60);
    expect(t.d.pois).toHaveLength(1);
    expect(t.sim.tick).toBeGreaterThan(tick); // the world moves again
  });

  it('a skipped scene gives the same world and the same objectives as a watched one', () => {
    const watched = play();
    watched.runScene();
    watched.run(40);
    const skipped = play();
    skipped.waitForScene();
    expect(skipped.d.skipScene()).toBe(true);
    skipped.runScene();
    skipped.run(40);
    expect(skipped.d.pois.map((p) => [p.x, p.y])).toEqual(watched.d.pois.map((p) => [p.x, p.y]));
    expect(skipped.states()).toBe(watched.states());
    expect(skipped.sim.tick).toBe(watched.sim.tick);
    expect(skipped.world()).toBe(watched.world());
  });

  it('completes each objective and is won by the triggers alone', () => {
    const t = play();
    const { sim, d } = t;
    t.runScene();
    // The pod lands and the starter base goes up: neither of those finishes the harvest or build objective.
    t.run(300);
    expect(t.owned(1).length).toBeGreaterThan(3);
    expect(t.states()).toBe('harvest:shown build:shown destroy:shown');
    // Harvest: the silos fill past the threshold (the pod's 1080 and the base's cost do not reach it).
    const silo = sim.stockpile.dense.find((e) => sim.unit.f.owner[e] === 1)!;
    sim.stockpile.f.amount[silo] = Math.max(sim.stockpile.f.amount[silo], 1500);
    t.run(15);
    expect(t.states()).toBe('harvest:done build:shown destroy:shown');
    // Build: a silo of the player's own is raised.
    const probe = room_named(t, 'Probe');
    const before = Math.hypot(sim.pos.f.x[probe] - 6 * TILE, sim.pos.f.y[probe] - 6 * TILE);
    sim.spawnStructure(sim.blueprints.find(1, 'Resource Silo')!, 20, 5, 1, false);
    devFinishSites(sim, 1);
    t.run(3);
    expect(t.states()).toBe('harvest:done build:done destroy:shown');
    // The timer then warns with a hint (outside any scene) and sends the probe at the player's drop site.
    t.run(260);
    expect(d.cues.filter((c) => c.kind === 'hint')).toHaveLength(1);
    const after = Math.hypot(sim.pos.f.x[probe] - 6 * TILE, sim.pos.f.y[probe] - 6 * TILE);
    expect(after).toBeLessThan(before - TILE); // it is on its way
    // Destroy: every drone, turret and unit goes; a closing line, then the level is won.
    expect(d.outcome).toBe('none');
    for (const e of t.owned(2)) sim.damage(e, 1_000_000, 1);
    t.run(3);
    expect(t.states()).toBe('harvest:done build:done destroy:done');
    for (let i = 0; i < 600 && d.outcome === 'none'; i++) t.run(1);
    expect(d.outcome).toBe('won');
    expect(d.cues.filter((c) => c.kind === 'say')).toHaveLength(3); // two opening lines and the closing one
  });
});

function room_named(t: ReturnType<typeof play>, name: string): number {
  return t.room.build.named.get(name)!;
}
