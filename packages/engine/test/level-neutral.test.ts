import { describe, expect, it } from 'vitest';
import { adoptAi, createLevelMatch, LEVEL_FORMAT, LEVEL_VERSION, MissionDirector, parseLevel, serialiseLevel, writeMissionScript, type LevelDoc, type LevelFaction } from '../src';

/** An open 40 x 32 level: the player (slot 1) and scripted raiders (slot 2), then two neutral factions (slots 3 and 4). */
function withNeutrals(extra: Partial<LevelDoc> = {}, neutral: Partial<LevelFaction> = {}): LevelDoc {
  const doc: LevelDoc = {
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    seed: 9,
    meta: { name: 'Neutral test', briefing: { title: 'Neutral test', story: [], objectives: [], tips: [] } },
    terrain: { width: 40, height: 32, rows: Array.from({ length: 32 }, () => '0'.repeat(40)) },
    features: [],
    factions: [
      { slot: 1, name: 'You', colour: 0x4ea1ff, kind: 'player', team: 0, matter: 0, start: { type: 'none' } },
      { slot: 2, name: 'Raiders', colour: 0xff6b5b, kind: 'scripted', team: 0, matter: 0, start: { type: 'none' } },
    ],
    objects: [],
    regions: [],
    markers: [],
    paths: [],
    classes: [],
    fog: false,
    victory: { type: 'eliminate' },
    defeat: { type: 'eliminate' },
    triggers: [],
    strings: {},
    ...extra,
  };
  doc.factions.push(
    { slot: 3, name: 'Wildlife', colour: 0x66aa44, kind: 'neutral', team: 0, matter: 0, start: { type: 'none' }, ...neutral },
    { slot: 4, name: 'Civilians', colour: 0xddcc88, kind: 'neutral', team: 0, matter: 0, start: { type: 'none' } },
  );
  return doc;
}

describe('neutral factions beyond slot 0: the format', () => {
  it('reads, writes and reads again unchanged, with two neutral factions that own classes and units', () => {
    const doc = withNeutrals();
    doc.classes.push({ name: 'Critter', parts: ['chassis.light', 'cpu.basic', 'motor.small', 'solar.panel'], program: '', owners: [3, 4], playerMay: false, required: false, lock: 'none' });
    doc.objects.push({ type: 'unit', owner: 3, class: 'Critter', x: 10, y: 10, hp: 100, energy: 100, name: 'Beast' }, { type: 'unit', owner: 4, class: 'Wanderer', x: 12, y: 10, hp: 100, energy: 100 });
    const text = serialiseLevel(doc);
    const parsed = parseLevel(JSON.parse(text));
    expect(parsed.errors).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.doc).toEqual(doc);
    expect(serialiseLevel(parsed.doc!)).toBe(text);
    expect(parsed.doc!.factions.filter((f) => f.kind === 'neutral').map((f) => f.slot)).toEqual([3, 4]);
    expect(parsed.doc!.classes[0].owners).toEqual([3, 4]);
  });

  it('keeps a neutral team, and drops a start and bot settings with a warning', () => {
    const json = JSON.parse(serialiseLevel(withNeutrals({}, { team: 1 })));
    json.factions[2].start = { type: 'base', x: 5, y: 5 };
    json.factions[3].bot = { skill: 5, pace: 2 };
    const parsed = parseLevel(json);
    expect(parsed.errors).toEqual([]);
    const [wild, civ] = parsed.doc!.factions.slice(2);
    expect(wild).toMatchObject({ kind: 'neutral', team: 1, start: { type: 'none' } });
    expect(civ.bot).toBeUndefined();
    expect(parsed.warnings.some((w) => /neutral faction has no start/.test(w))).toBe(true);
  });

  it('is tolerant: a second player or an unknown kind is dealt with, slot 0 stays neutral', () => {
    const json = JSON.parse(serialiseLevel(withNeutrals()));
    json.factions.push({ slot: 5, name: 'Other', kind: 'player' }, { slot: 6, name: 'Odd', kind: 'wibble' });
    json.factions.unshift({ slot: 0, name: 'Nobody', kind: 'bot' });
    const parsed = parseLevel(json);
    expect(parsed.errors).toEqual([]);
    const f = parsed.doc!.factions;
    expect(f.find((x) => x.slot === 0)!.kind).toBe('neutral');
    expect(f.some((x) => x.slot === 5)).toBe(false);
    expect(f.find((x) => x.slot === 6)!.kind).toBe('scripted');
    expect(f.filter((x) => x.kind === 'player')).toHaveLength(1);
  });
});

describe('neutral factions beyond slot 0: the world', () => {
  it('builds with their own owner ids, flagged neutral, and slot 0 unchanged', () => {
    const doc = withNeutrals();
    doc.objects.push({ type: 'unit', owner: 3, class: 'Wanderer', x: 10, y: 10, hp: 100, energy: 100 }, { type: 'unit', owner: 0, class: 'Wanderer', x: 12, y: 10, hp: 100, energy: 100 });
    const build = createLevelMatch(doc);
    expect(build.problems).toEqual([]);
    const { sim } = build;
    expect(build.owners.get(3)).toBe(3);
    expect(sim.isNeutralOwner(0)).toBe(true);
    expect(sim.isNeutralOwner(3)).toBe(true);
    expect(sim.isNeutralOwner(4)).toBe(true);
    expect(sim.isNeutralOwner(1)).toBe(false);
    expect(sim.isNeutralOwner(2)).toBe(false);
    expect(build.pendingStarts).toEqual([]);
    expect(sim.unit.dense.filter((e) => sim.unit.f.owner[e] === 3)).toHaveLength(1);
  });

  it('gives a neutral faction its starting matter in its silos', () => {
    const doc = withNeutrals({}, { matter: 300 });
    doc.objects.push({ type: 'unit', owner: 3, class: 'Resource Silo', x: 20, y: 20, hp: 100, energy: 100 });
    const { sim } = createLevelMatch(doc);
    const silo = sim.stockpile.dense.find((e) => sim.unit.f.owner[e] === 3)!;
    expect(sim.stockpile.f.amount[silo]).toBeGreaterThan(0);
  });

  it('is ignored by a bot, which still sees the player', () => {
    const doc = withNeutrals();
    doc.factions[1] = { slot: 2, name: 'Raiders', colour: 0xff6b5b, kind: 'bot', team: 0, matter: 0, start: { type: 'none' }, bot: { skill: 2, pace: 1 } };
    doc.objects = [
      { type: 'unit', owner: 2, class: 'Resource Silo', x: 20, y: 16, hp: 100, energy: 100 },
      { type: 'unit', owner: 1, class: 'Scout', x: 22, y: 16, hp: 100, energy: 100 },
      { type: 'unit', owner: 3, class: 'Wanderer', x: 22, y: 18, hp: 100, energy: 100 },
      { type: 'unit', owner: 0, class: 'Wanderer', x: 18, y: 18, hp: 100, energy: 100 },
    ];
    const { sim } = createLevelMatch(doc);
    const { bot } = adoptAi(sim, 2, { home: { x: 20, y: 16 }, enemies: [{ x: 5, y: 5 }] });
    for (let i = 0; i < 40; i++) {
      bot.step();
      sim.step();
      sim.commit();
    }
    const seen = (bot as unknown as { seen: Map<number, unknown> }).seen;
    const owners = [...seen.keys()].map((h) => sim.unit.f.owner[sim.world.resolve(h)]);
    expect(owners).toContain(1);
    expect(owners).not.toContain(3);
    expect(owners).not.toContain(0);
  });

  it('fights by the alliance rules: an armed neutral turret hits the player, one on the player team does not', () => {
    const run = (team: number) => {
      const doc = withNeutrals({}, { team });
      doc.factions[0].team = team;
      doc.objects = [
        { type: 'unit', owner: 1, class: 'Scout', x: 20, y: 16, hp: 100, energy: 100, name: 'Target' },
        { type: 'unit', owner: 3, class: 'Laser Turret', x: 22, y: 16, hp: 100, energy: 100 },
      ];
      const build = createLevelMatch(doc);
      expect(build.problems).toEqual([]);
      const { sim } = build;
      const target = build.named.get('Target')!;
      const full = sim.health.f.hp[target];
      for (let i = 0; i < 60; i++) {
        sim.step();
        sim.commit();
      }
      return !sim.unit.has(target) || sim.health.f.hp[target] < full;
    };
    expect(run(0)).toBe(true);
    expect(run(1)).toBe(false);
  });

  it('has an F_ constant, and mission calls reach it (give, count, immune, setOwner)', () => {
    const doc = withNeutrals();
    doc.objects.push({ type: 'unit', owner: 3, class: 'Resource Silo', x: 20, y: 20, hp: 100, energy: 100 }, { type: 'unit', owner: 3, class: 'Wanderer', x: 10, y: 10, hp: 100, energy: 100, name: 'Beast' });
    doc.triggers = writeMissionScript({
      script: 'let seen = 0;\nlet given = 0;\non(Start, () => {\n  give(F_WILDLIFE, 100);\n  given = pool(F_WILDLIFE);\n  immune(F_WILDLIFE, ON);\n  seen = count(F_WILDLIFE, ANY, ANY);\n  setOwner(U_BEAST, F_CIVILIANS);\n});',
      triggers: [{ name: 'begin', enabled: true, once: false }],
      objectives: [],
    });
    const parsed = parseLevel(JSON.parse(serialiseLevel(doc)));
    const build = createLevelMatch(parsed.doc!);
    const d = new MissionDirector(parsed.doc!, build);
    expect(d.problems).toEqual([]);
    for (let i = 0; i < 5; i++) {
      build.sim.step();
      d.step();
      build.sim.commit();
    }
    const v = (name: string): number => d.fs!.mem[d.program!.varNames.indexOf(name)];
    expect(v('given')).toBeGreaterThan(0);
    expect(v('seen')).toBe(2);
    expect(build.sim.immune[3]).toBe(1);
    expect(build.sim.unit.f.owner[build.named.get('Beast')!]).toBe(4);
  });
});
