import { describe, expect, it } from 'vitest';
import { adoptAi, CORNERS, createLevelMatch, createMatch, parseLevel, scheduleDropAt, serialiseLevel, setUpPlayer, STARTING_CREDITS, migrateV1, type LevelDoc } from '../src';

const v1 = (map: Record<string, unknown> = {}) => ({
  name: 'Old level',
  briefing: { title: 'Old', story: ['Once.'], objectives: ['Win'], tips: [] },
  map: { layout: 'scattered', width: 56, height: 56, density: 1, outposts: 1, seed: 202, ...map },
  climate: { skies: ['dry', 'rain'], windMax: 60 },
  victory: { type: 'eliminate' },
  triggers: [],
});

describe('migrating a version 1 level', () => {
  it('writes out what the old way built: the same fields, scenery, wanderers and opposing base', () => {
    const result = migrateV1(v1());
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    const doc = result.doc!;
    // The old build, once, for comparison.
    const old = createMatch(202, { id: 'x', name: 'x', width: 56, height: 56, layout: 'scattered', description: '', density: 1, outposts: 1 });
    setUpPlayer(old, 2, CORNERS[1], STARTING_CREDITS);
    const built = createLevelMatch(doc);
    expect(built.problems).toEqual([]);
    const a = built.sim;
    expect(a.terrain.encode()).toBe(old.terrain.encode());
    expect(a.resource.dense.length).toBe(old.resource.dense.length);
    expect(a.feature.dense.length).toBe(old.feature.dense.length);
    const count = (s: typeof a, owner: number) => s.unit.dense.filter((e) => s.unit.f.owner[e] === owner).length;
    expect(count(a, 0)).toBe(count(old, 0));
    expect(count(a, 2)).toBe(count(old, 2));
    // Where the fields are, and what they hold.
    const fields = (s: typeof a) => s.resource.dense.map((e) => `${s.tileX(s.pos.f.x[e])},${s.tileY(s.pos.f.y[e])}:${s.resource.f.amount[e]}`).sort();
    expect(fields(a)).toEqual(fields(old));
    // The bot's silos hold what the old start gave them.
    const stock = (s: typeof a) => s.stockpile.dense.filter((e) => s.unit.f.owner[e] === 2).reduce((n, e) => n + s.stockpile.f.amount[e], 0);
    expect(stock(a)).toBe(stock(old));
    // The factions and the rest of the file.
    expect(doc.factions.map((f) => [f.slot, f.kind, f.start.type])).toEqual([[1, 'player', 'drop'], [2, 'bot', 'none']]);
    expect(doc.factions[1].bot?.home).toBeDefined();
    expect(doc.meta.briefing.story).toEqual(['Once.']);
    expect(doc.climate).toMatchObject({ skies: ['dry', 'rain'], windMax: 60 });
    expect(doc.seed).toBe(202);
    expect(doc.victory).toEqual({ type: 'eliminate' });
    // Stable: the file text parses back to the same document.
    expect(parseLevel(JSON.parse(serialiseLevel(doc))).doc).toEqual(doc);
  });

  it('keeps hand-drawn terrain as it is and refuses what is not a version 1 level', () => {
    const rows = Array.from({ length: 30 }, (_, y) => (y === 15 ? '5' + '0'.repeat(29) : '0'.repeat(30)));
    const doc = migrateV1(v1({ layout: undefined, terrain: rows })).doc!;
    expect(doc.terrain.width).toBe(30);
    expect(doc.terrain.rows[15][0]).toBe('5');
    expect(migrateV1({ name: 'x' }).doc).toBeUndefined();
    expect(migrateV1(v1({ layout: 'swamp' })).errors.length).toBeGreaterThan(0);
  });
});

describe('level starts and the AI', () => {
  const doc = (): LevelDoc =>
    parseLevel({
      format: 'wst-level',
      version: 2,
      terrain: { rows: Array.from({ length: 48 }, () => '0'.repeat(48)) },
      factions: [
        { slot: 1, kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
        { slot: 2, kind: 'bot', matter: 300, start: { type: 'base', x: 34, y: 33 }, bot: { skill: 2, pace: 1 } },
      ],
      objects: [
        { type: 'field', x: 30, y: 28, amount: 3000 },
        { type: 'unit', owner: 1, class: 'Laser Turret', x: 12, y: 20, hp: 100, energy: 100 },
        { type: 'unit', owner: 2, class: 'Harvester', x: 30, y: 30, hp: 100, energy: 100 },
      ],
    }).doc!;

  it('does not define a class twice for an owner who has placed one and then starts', () => {
    const b = createLevelMatch(doc());
    scheduleDropAt(b.sim, 1, 6, 6);
    const names = (owner: number) => b.sim.blueprints.ownedBy(owner).filter((c) => !c.retired).map((c) => c.name);
    for (const owner of [1, 2]) expect(new Set(names(owner)).size).toBe(names(owner).length);
    expect(names(2).filter((n) => n === 'Harvester')).toHaveLength(1);
    // The placed harvester is the base's class, not a second one.
    const harvesters = b.sim.unit.dense.filter((e) => b.sim.unit.f.owner[e] === 2 && b.sim.blueprintOf(e)?.name === 'Harvester');
    expect(new Set(harvesters.map((e) => b.sim.blueprintOf(e)!.id)).size).toBe(1);
  });

  it('runs an AI from a home tile and the places to look for the enemy, without a corner', () => {
    const b = createLevelMatch(doc());
    const { sim } = b;
    const set = adoptAi(sim, 2, { home: { x: 38, y: 36 }, enemies: [{ x: 6, y: 6 }] }, 1, 2);
    expect(set.classes.length).toBeGreaterThan(5);
    const mine = () => sim.unit.dense.filter((e) => sim.unit.f.owner[e] === 2);
    const before = mine().length;
    const spot = new Map(mine().map((e) => [e, `${sim.pos.f.x[e]},${sim.pos.f.y[e]}`]));
    for (let i = 0; i < 900; i++) {
      set.bot.step();
      sim.step();
    }
    const moved = mine().some((e) => spot.has(e) && spot.get(e) !== `${sim.pos.f.x[e]},${sim.pos.f.y[e]}`);
    expect(moved || mine().length !== before).toBe(true);
    // Its own base stands where the file put it.
    const hq = mine().find((e) => sim.blueprintOf(e)?.name === 'HQ')!;
    expect(sim.tileX(sim.pos.f.x[hq])).toBeGreaterThan(30);
  });
});
