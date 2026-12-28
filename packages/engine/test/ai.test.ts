import { describe, expect, it } from 'vitest';
import { BOT_SKILLS, CORNERS, createMatch, DEFAULT_BOT_LEVEL, parseBotLevel, setUpAi, setUpPlayer, TaskType, type AiPlayer, type Simulation } from '../src';

declare const performance: { now(): number };

function run(sim: Simulation, bots: readonly AiPlayer[], ticks: number): void {
  for (let t = 0; t < ticks; t++) {
    for (const b of bots) b.step();
    sim.step();
    sim.commit();
  }
}

const owned = (sim: Simulation, owner: number, name: string): number =>
  sim.unit.dense.filter((e) => sim.unit.f.owner[e] === owner && sim.blueprintOf(e)?.name === name && !sim.isSite(e)).length;

const buildings = (sim: Simulation, owner: number): number => sim.unit.dense.filter((e) => sim.unit.f.owner[e] === owner && sim.stats(e).structure).length;

/** One human who does nothing (the starting base only) against one AI. */
function versusPassive(map = 'small-basin', seed = 7): { sim: Simulation; ai: AiPlayer } {
  const sim = createMatch(seed, map);
  sim.requirePlacementVision = true;
  setUpPlayer(sim, 1, CORNERS[0], 300);
  return { sim, ai: setUpAi(sim, 2, CORNERS[1]).bot };
}

describe('player-like AI', () => {
  it('plays by the same rules: no cheating, it mines, and grows its base and army', () => {
    const { sim, ai } = versusPassive();
    expect(sim.cheaters.has(2)).toBe(false);
    run(sim, [ai], 2000);
    expect(sim.cheaters.has(2)).toBe(false);
    expect(owned(sim, 2, 'Harvester')).toBeGreaterThan(2);
    expect(owned(sim, 2, 'Builder')).toBeGreaterThanOrEqual(2);
    expect(owned(sim, 2, 'Wind Turbine') + owned(sim, 2, 'Solar Array')).toBeGreaterThan(2);
    expect(owned(sim, 2, 'Vehicle Factory') + owned(sim, 2, 'Light Factory')).toBeGreaterThanOrEqual(1);
    expect(owned(sim, 2, 'Laser Turret')).toBeGreaterThanOrEqual(1);
    const army = sim.unit.dense.filter((e) => sim.unit.f.owner[e] === 2 && sim.motion.has(e) && sim.stats(e).weapon).length;
    expect(army).toBeGreaterThan(4);
  });

  it('spreads to another resource field with a silo of its own', () => {
    // Against a passive player, so it measures expansion and not who wins a war: two bots fighting each other on Crossroads
    // expand by tick 5000 in about 1 seed in 12 (a lottery that every combat change re-drew); alone it is 10 in 12, this
    // seed by about tick 2900.
    const { sim, ai } = versusPassive('crossroads', 6);
    run(sim, [ai], 5000);
    expect(owned(sim, 2, 'Resource Silo')).toBeGreaterThanOrEqual(1);
  });

  it('scouts, then attacks and destroys an opponent who does not defend', () => {
    const { sim, ai } = versusPassive();
    const before = buildings(sim, 1);
    run(sim, [ai], 6000);
    expect(ai.wavesSent).toBeGreaterThanOrEqual(1);
    expect(buildings(sim, 1)).toBeLessThan(before);
  }, 30_000);

  it('is deterministic', () => {
    const fingerprint = (): string => {
      const { sim, ai } = versusPassive();
      run(sim, [ai], 2500);
      return [sim.pool(2), sim.unit.dense.length, ...sim.unit.dense.slice(0, 40).map((e) => `${sim.pos.f.x[e]},${sim.pos.f.y[e]}`)].join('|');
    };
    expect(fingerprint()).toBe(fingerprint());
  });

  it('keeps four of them going in a free-for-all within a small share of the tick', () => {
    const sim = createMatch(11, 'crossroads');
    sim.requirePlacementVision = true;
    const bots = CORNERS.map((c, i) => setUpAi(sim, i + 1, c).bot);
    let thinking = 0;
    const ticks = 3000;
    for (let t = 0; t < ticks; t++) {
      const t0 = performance.now();
      for (const b of bots) b.step();
      thinking += performance.now() - t0;
      sim.step();
      sim.commit();
    }
    expect(thinking / ticks).toBeLessThan(2); // ms per tick for all four, against a 100 ms tick
    for (let i = 1; i <= 4; i++) expect(buildings(sim, i)).toBeGreaterThan(7);
  });
});

describe('bot difficulty levels', () => {
  const at = (level: number, ticks: number) => {
    const sim = createMatch(7, 'small-basin');
    sim.requirePlacementVision = true;
    setUpPlayer(sim, 1, CORNERS[0], 300);
    const ai = setUpAi(sim, 2, CORNERS[1], 1, level).bot;
    run(sim, [ai], ticks);
    return { sim, ai };
  };
  const units = (sim: Simulation) => sim.unit.dense.filter((e) => sim.unit.f.owner[e] === 2 && sim.motion.has(e)).length;

  it('names six levels from Patsy to Insane, each one gentler than the next in pace', () => {
    expect(BOT_SKILLS.map((s) => s.name)).toEqual(['Patsy', 'Beginner', 'Normal', 'Experienced', 'Hard', 'Insane']);
    for (let i = 1; i < BOT_SKILLS.length; i++) expect(BOT_SKILLS[i].pace).toBeLessThan(BOT_SKILLS[i - 1].pace);
    expect(parseBotLevel(3)).toBe(3);
    expect(parseBotLevel(6)).toBe(DEFAULT_BOT_LEVEL);
    expect(parseBotLevel('x', 1)).toBe(1);
  });

  it('grows a bigger base and army the higher the level', () => {
    // Score is what a side owns (stored matter plus the cost of everything built); measured on this seed it climbs with every level.
    const scores = [0, 2, 4, 5].map((l) => at(l, 4500).sim.score(2));
    for (let i = 1; i < scores.length; i++) expect(scores[i]).toBeGreaterThan(scores[i - 1]);
  }, 30_000); // four full matches of 4500 ticks: about 6 s, over the 5 s default

  it('keeps the army and each attack small on the gentle levels', () => {
    for (const level of [0, 1, 2]) {
      const sim = createMatch(7, 'small-basin');
      sim.requirePlacementVision = true;
      setUpPlayer(sim, 1, CORNERS[0], 300);
      const ai = setUpAi(sim, 2, CORNERS[1], 1, level).bot;
      const skill = BOT_SKILLS[level];
      let sent = 0, peak = 0, biggest = 0, last = 0, soonest = Infinity;
      for (let t = 0; t < 9000; t++) {
        run(sim, [ai], 1);
        // The passive player is kept alive, so the attacks go on.
        for (const e of sim.unit.dense) if (sim.unit.f.owner[e] === 1) sim.health.f.hp[e] = sim.stats(e).hp;
        if (t % 10 !== 0 && ai.wavesSent === sent) continue;
        const army = sim.unit.dense.filter((e) => sim.unit.f.owner[e] === 2 && sim.motion.has(e) && sim.stats(e).weapon);
        const value = (list: number[]) => list.reduce((c, e) => c + sim.stats(e).cost, 0);
        peak = Math.max(peak, value(army));
        if (ai.wavesSent === sent) continue;
        sent = ai.wavesSent;
        biggest = Math.max(biggest, value(army.filter((e) => (sim.tasks[e]?.count ?? 0) > 0 && sim.tasks[e]!.type(0) === TaskType.Attack)));
        if (last) soonest = Math.min(soonest, t - last);
        last = t;
      }
      expect(sent).toBeGreaterThanOrEqual(1);
      // A unit can finish training after the one that reached the cap, and survivors of the last attack march on with the next.
      expect(peak).toBeLessThan(skill.armyCap * 1.5);
      expect(biggest).toBeLessThanOrEqual(skill.armyCap);
      expect(soonest).toBeGreaterThanOrEqual(skill.waveRest);
    }
  }, 30_000);

  it('sends raiding parties after the harvesters at Insane only', () => {
    expect(BOT_SKILLS.map((s) => s.raidEvery > 0)).toEqual([false, false, false, false, false, true]);
    const sim = createMatch(7, 'small-basin');
    sim.requirePlacementVision = true;
    setUpPlayer(sim, 1, CORNERS[0], 300);
    const ai = setUpAi(sim, 2, CORNERS[1], 1, 5).bot;
    const harvesters = sim.unit.dense.filter((e) => sim.unit.f.owner[e] === 1 && sim.blueprintOf(e)?.name === 'Harvester').map((e) => sim.world.handle(e));
    expect(harvesters.length).toBeGreaterThan(0);
    for (let t = 0; t < 3600; t++) {
      run(sim, [ai], 1);
      // The buildings are kept standing, as a base a raid should drive past.
      for (const e of sim.unit.dense) if (sim.unit.f.owner[e] === 1 && sim.stats(e).structure) sim.health.f.hp[e] = sim.stats(e).hp;
    }
    expect(ai.raids).toBeGreaterThanOrEqual(1);
    expect(harvesters.filter((h) => sim.world.resolve(h) < 0).length).toBeGreaterThan(0);
  }, 30_000);

  it('Hard plays exactly as the AI did before levels', () => {
    const a = at(4, 1500).sim;
    const sim = createMatch(7, 'small-basin');
    sim.requirePlacementVision = true;
    setUpPlayer(sim, 1, CORNERS[0], 300);
    run(sim, [setUpAi(sim, 2, CORNERS[1]).bot], 1500);
    expect(units(a)).toBe(units(sim));
    expect(a.tick).toBe(sim.tick);
  });
});
