import { describe, expect, it } from 'vitest';
import {
  adoptAi,
  createLevelMatch,
  devBlueprint,
  devGive,
  devFinishSites,
  devSpawn,
  FLOW_HOST,
  LEVEL_FORMAT,
  LEVEL_VERSION,
  MISSION_HOST,
  MissionDirector,
  NEXT_END,
  type MissionCampaign,
  parseLevel,
  parseText,
  serialiseLevel,
  TILE,
  writeMissionScript,
  type LevelDoc,
  type MissionScript,
} from '../src';

/** A 40 x 32 open level: the player (slot 1, no start), a scripted enemy (slot 2), named units, regions and markers. */
export function missionDoc(script: string, triggers: { name: string; enabled?: boolean; once?: boolean }[] = [], extra: Partial<LevelDoc> = {}, objectives: MissionScript['objectives'] = []): LevelDoc {
  const rows = Array.from({ length: 32 }, () => '0'.repeat(40));
  return {
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    seed: 9,
    meta: { name: 'Mission test', briefing: { title: 'Mission test', story: [], objectives: [], tips: [] } },
    terrain: { width: 40, height: 32, rows },
    features: [],
    factions: [
      { slot: 1, name: 'You', colour: 0x4ea1ff, kind: 'player', team: 0, matter: 0, start: { type: 'none' } },
      { slot: 2, name: 'Raiders', colour: 0xff6b5b, kind: 'scripted', team: 0, matter: 0, start: { type: 'none' } },
    ],
    objects: [
      { type: 'unit', owner: 1, class: 'Scout', x: 6, y: 6, hp: 100, energy: 100, name: 'Hero' },
      { type: 'unit', owner: 1, class: 'Resource Silo', x: 4, y: 20, hp: 100, energy: 100 },
      { type: 'unit', owner: 1, class: 'Solar Array', x: 10, y: 20, hp: 100, energy: 100, site: true, name: 'Panel' },
      { type: 'unit', owner: 2, class: 'Laser Turret', x: 30, y: 10, hp: 100, energy: 100, name: 'Gate_Turret' },
      { type: 'unit', owner: 2, class: 'Scout', x: 25, y: 20, hp: 100, energy: 100, name: 'Raider1' },
      { type: 'unit', owner: 2, class: 'Scout', x: 26, y: 20, hp: 100, energy: 100 },
    ],
    regions: [
      { name: 'Gate', x: 18, y: 14, w: 6, h: 4 },
      { name: 'Camp', x: 22, y: 18, w: 8, h: 6 },
    ],
    markers: [
      { name: 'Gate_Mk', x: 20, y: 15 },
      { name: 'Rally', x: 12, y: 12 },
    ],
    paths: [],
    classes: [],
    fog: false,
    victory: { type: 'script' },
    defeat: { type: 'eliminate' },
    triggers: writeMissionScript({
      script,
      triggers: triggers.map((t) => ({ name: t.name, enabled: t.enabled ?? true, once: t.once ?? false })),
      objectives,
    }),
    strings: { welcome: { speaker: 'Command', text: 'Welcome.' } },
    ...extra,
  };
}

export function start(script: string, triggers: { name: string; enabled?: boolean; once?: boolean }[] = [], objectives: MissionScript['objectives'] = [], extra: Partial<LevelDoc> = {}, campaign?: MissionCampaign) {
  const parsed = parseLevel(JSON.parse(serialiseLevel(missionDoc(script, triggers, extra, objectives))));
  expect(parsed.errors).toEqual([]);
  const build = createLevelMatch(parsed.doc!);
  expect(build.problems).toEqual([]);
  const d = new MissionDirector(parsed.doc!, build, { campaign });
  const sim = build.sim;
  /** One server tick: the world steps, then the director, then the changes are committed. */
  const run = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) {
      if (!d.scenePaused) sim.step();
      d.step();
      sim.commit();
    }
  };
  const v = (name: string): number => d.fs!.mem[d.program!.varNames.indexOf(name)];
  const entity = (name: string): number => build.named.get(name)!;
  return { d, sim, build, run, v, entity };
}

const T1 = [{ name: 'one' }];

describe('mission script compile', () => {
  it('a level with no script plays with no triggers', () => {
    const t = start('');
    expect(t.d.problems).toEqual([]);
    expect(t.d.fs).toBeUndefined();
    t.run(3);
    expect(t.d.outcome).toBe('none');
  });

  it('a script that does not compile is reported and the level still loads, with no triggers', () => {
    const t = start('on(Start, () => {\n  nothere(1);\n});', T1);
    expect(t.d.problems.some((p) => p.includes('nothere'))).toBe(true);
    expect(t.d.fs).toBeUndefined();
    t.run(3);
    expect(t.sim.tick).toBe(3);
  });

  it('keeps the unit script host and the mission host apart', () => {
    const unitSide = ['on(Start, () => {\n  spawn(C_SCOUT, F_YOU, MK_RALLY, 1);\n});', 'on(Idle, () => {\n  win();\n});'];
    for (const src of unitSide) expect(parseText(src, FLOW_HOST).errors.length).toBeGreaterThan(0);
    const t = start('on(Detected, () => {\n});', T1);
    expect(t.d.problems.some((p) => /Unknown event 'Detected'/.test(p))).toBe(true);
    for (const src of ['on(Start, () => {\n  hpMax();\n});', 'on(Start, () => {\n  harvest(1);\n});', 'on(Idle, () => {\n});', 'use(HarvestLoop);']) {
      expect(parseText(src, MISSION_HOST).errors.length, src).toBeGreaterThan(0);
    }
    expect(MISSION_HOST.events!.byName.has('Spawned')).toBe(false);
    expect(MISSION_HOST.events!.custom).toBe(false);
  });

  it('names the level\'s things as constants and rejects clashes', () => {
    const t = start('let x = 0;\non(Start, () => {\n  x = R_CAMP + MK_RALLY * 10 + U_PANEL * 100 + F_RAIDERS * 1000 + C_SCOUT * 100000 + T_ONE;\n});', T1);
    expect(t.d.problems).toEqual([]);
    const c = t.d.names.constants;
    expect(c.get('R_GATE')).toBe(0);
    expect(c.get('MK_GATE_MK')).toBe(0);
    expect(c.get('U_GATE_TURRET')).toBe(2);
    expect(c.get('F_YOU')).toBe(1);
    expect(c.get('S_WELCOME')).toBe(0);
    t.run(1);
    expect(t.v('x')).toBe(1 + 10 + 100 + 2000 + c.get('C_SCOUT')! * 100000 + 0);
    const clash = start('', [], [], { regions: [{ name: 'North_Gate', x: 1, y: 1, w: 2, h: 2 }, { name: 'North__Gate', x: 5, y: 5, w: 2, h: 2 }] });
    expect(clash.d.problems.some((p) => p.includes('R_NORTH_GATE'))).toBe(true);
  });
});

describe('mission events', () => {
  it('Start runs once; Every repeats; after() raises Timer with its id', () => {
    const t = start(
      'let starts = 0;\nlet beats = 0;\nlet timed = 0;\nlet which = 0;\n' +
        'on(Start, () => {\n  starts = starts + 1;\n  after(25, 7);\n});\n' +
        'on(Every, { ticks: 10 }, () => {\n  beats = beats + 1;\n});\n' +
        'on(Timer, { ids: [7] }, (id) => {\n  timed = timed + 1;\n  which = id;\n});\n' +
        'on(Timer, { ids: [9] }, (id) => {\n  timed = timed + 100;\n});',
      [{ name: 's' }, { name: 'e' }, { name: 't7' }, { name: 't9' }],
    );
    expect(t.d.problems).toEqual([]);
    t.run(40);
    expect(t.v('starts')).toBe(1);
    expect(t.v('beats')).toBe(3);
    expect(t.v('timed')).toBe(1);
    expect(t.v('which')).toBe(7);
  });

  it('Entered and Left watch a region, with a faction filter, and ignore who was already inside', () => {
    const t = start(
      'let inn = 0;\nlet out = 0;\nlet who = -2;\nlet raiders = 0;\n' +
        'on(Entered, { region: R_GATE, faction: F_YOU }, (unit, faction) => {\n  inn = inn + 1;\n  who = unit;\n});\n' +
        'on(Left, { region: R_GATE }, (unit, faction) => {\n  out = out + 1;\n});\n' +
        'on(Entered, { region: R_GATE, faction: F_RAIDERS }, (unit) => {\n  raiders = raiders + 1;\n});',
      [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
    );
    expect(t.d.problems).toEqual([]);
    t.run(12);
    expect(t.v('inn')).toBe(0);
    t.sim.issueCommand(1, t.entity('Hero'), 1, 20, 15, -1, false);
    t.run(300);
    expect(t.v('inn')).toBe(1);
    expect(t.v('who')).toBe(t.d.names.constants.get('U_HERO'));
    expect(t.v('raiders')).toBe(0);
    t.sim.issueCommand(1, t.entity('Hero'), 1, 20, 28, -1, false);
    t.run(400);
    expect(t.v('out')).toBe(1);
  });

  it('Entered and Left can ask for one named unit', () => {
    const t = start(
      'let hero = 0;\nlet other = 0;\n' +
        'on(Entered, { region: R_GATE, unit: U_HERO }, () => {\n  hero = hero + 1;\n});\n' +
        'on(Entered, { region: R_GATE, unit: U_GATE_TURRET }, () => {\n  other = other + 1;\n});\n' +
        'on(Left, { region: R_GATE, unit: U_HERO }, () => {\n  hero = hero + 10;\n});',
      [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
    );
    expect(t.d.problems).toEqual([]);
    t.run(12);
    t.sim.issueCommand(1, t.entity('Hero'), 1, 20, 15, -1, false);
    t.run(300);
    expect(t.v('hero')).toBe(1);
    expect(t.v('other')).toBe(0);
    t.sim.issueCommand(1, t.entity('Hero'), 1, 20, 28, -1, false);
    t.run(400);
    expect(t.v('hero')).toBe(11);
  });

  it('Destroyed matches a named object, a class and a faction, and tells which', () => {
    const t = start(
      'let turret = 0;\nlet anyRaider = 0;\nlet scouts = 0;\nlet mine = 0;\n' +
        'on(Destroyed, { unit: U_GATE_TURRET }, () => {\n  turret = turret + 1;\n});\n' +
        'on(Destroyed, { faction: F_RAIDERS }, (unit, faction) => {\n  anyRaider = anyRaider + 1;\n});\n' +
        'on(Destroyed, { class: C_SCOUT }, () => {\n  scouts = scouts + 1;\n});\n' +
        'on(Destroyed, { faction: F_YOU }, () => {\n  mine = mine + 1;\n});',
      [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }],
    );
    t.run(2);
    t.sim.damage(t.entity('Gate_Turret'), 1_000_000, 1);
    t.run(2);
    expect(t.v('turret')).toBe(1);
    expect(t.v('anyRaider')).toBe(1);
    expect(t.v('scouts')).toBe(0);
    t.sim.damage(t.entity('Raider1'), 1_000_000, 1);
    t.run(2);
    expect(t.v('scouts')).toBe(1);
    expect(t.v('anyRaider')).toBe(2);
    expect(t.v('turret')).toBe(1);
    expect(t.v('mine')).toBe(0);
    t.sim.damage(t.entity('Hero'), 1_000_000, 2);
    t.run(2);
    expect(t.v('mine')).toBe(1);
    expect(t.v('scouts')).toBe(2);
  });

  it('Built fires when a construction site is finished, not for buildings placed finished', () => {
    const t = start('let built = 0;\nlet fac = 0;\non(Built, { faction: F_YOU }, (faction) => {\n  built = built + 1;\n  fac = faction;\n});', T1);
    t.run(3);
    expect(t.v('built')).toBe(0);
    devFinishSites(t.sim, 1);
    t.run(2);
    expect(t.v('built')).toBe(1);
    expect(t.v('fac')).toBe(1);
  });

  it('Held fires when matter or a unit count reaches a threshold, and again only after it dropped below', () => {
    const t = start(
      'let rich = 0;\nlet army = 0;\n' +
        'on(Start, () => {\n  give(F_YOU, 300);\n});\n' +
        'on(Held, { faction: F_YOU, what: MATTER, atLeast: 250 }, () => {\n  rich = rich + 1;\n});\n' +
        'on(Held, { faction: F_YOU, what: UNITS, atLeast: 4, class: C_SCOUT }, () => {\n  army = army + 1;\n});',
      [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
    );
    t.run(25);
    expect(t.v('rich')).toBe(1);
    expect(t.v('army')).toBe(0);
    t.run(30);
    expect(t.v('rich')).toBe(1);
    const silo = t.sim.stockpile.dense[0];
    t.sim.stockpile.f.amount[silo] = 0;
    t.run(12);
    t.sim.stockpile.f.amount[silo] = 400;
    t.run(12);
    expect(t.v('rich')).toBe(2);
    // Three more scouts for the player make four.
    t.sim.spawnUnit(t.sim.blueprints.find(1, 'Scout')!, 8 * TILE, 8 * TILE);
    t.sim.spawnUnit(t.sim.blueprints.find(1, 'Scout')!, 9 * TILE, 8 * TILE);
    t.sim.spawnUnit(t.sim.blueprints.find(1, 'Scout')!, 10 * TILE, 8 * TILE);
    t.run(12);
    expect(t.v('army')).toBe(1);
  });
});

describe('mission calls', () => {
  it('spawn, remove, give, field, weather and the queries', () => {
    const t = start(
      'let spawned = 0;\nlet seen = 0;\nlet gone = 0;\nlet pooled = 0;\nlet inGate = 0;\nlet when = 0;\nlet n = 0;\n' +
        'on(Start, () => {\n' +
        '  const made = spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 3);\n  spawned = made;\n' +
        '  n = count(F_RAIDERS, C_SCOUT, R_GATE);\n' +
        '  remove(U_RAIDER1);\n' +
        '  gone = alive(U_RAIDER1);\n' +
        '  seen = alive(U_HERO);\n' +
        '  give(F_YOU, 120);\n' +
        '  pooled = pool(F_YOU);\n' +
        '  field(MK_RALLY, 500);\n' +
        '  weather(STORM, 80);\n' +
        '});\n' +
        'on(Every, { ticks: 5 }, () => {\n  when = time();\n  inGate = inRegion(U_HERO, R_GATE);\n});',
      [{ name: 'a' }, { name: 'b' }],
    );
    const fields = t.sim.resource.dense.length;
    t.run(11);
    expect(t.d.problems).toEqual([]);
    expect(t.v('spawned')).toBe(3);
    expect(t.v('n')).toBe(3);
    expect(t.v('gone')).toBe(0);
    expect(t.v('seen')).toBe(1);
    expect(t.v('pooled')).toBe(120);
    expect(t.sim.resource.dense.length).toBe(fields + 1);
    expect(t.d.weatherChanged).toBe(true);
    expect(t.sim.weather.intensity).toBe(80);
    expect(t.v('when')).toBeGreaterThanOrEqual(10);
    expect(t.v('inGate')).toBe(0);
    expect(t.d.created.length).toBe(0); // the Scout class already existed for the raiders
  });

  it('spawn makes a class for a faction that has none and reports it for the clients', () => {
    const t = start('let k = 0;\non(Start, () => {\n  const made = spawn(C_TANK, F_RAIDERS, MK_RALLY, 2);\n  k = made;\n});', T1);
    t.run(2);
    expect(t.v('k')).toBe(2);
    expect(t.d.created.map((b) => b.name)).toEqual(['Tank']);
  });

  it('order goes through the owner\'s own order path; setHp, setEnergy, setOwner and hold act on a named unit', () => {
    const t = start(
      'let ok = 0;\nlet owned = 0;\n' +
        'on(Start, () => {\n  const o = order(U_HERO, MOVE, MK_RALLY);\n  ok = o;\n  setHp(U_HERO, 40);\n  setEnergy(U_HERO, 10);\n  hold(U_RAIDER1, ON);\n  const w = setOwner(U_RAIDER1, F_YOU);\n  owned = w;\n});',
      T1,
    );
    t.run(2);
    const hero = t.entity('Hero');
    expect(t.v('ok')).toBe(1);
    expect(t.sim.health.f.hp[hero]).toBe(Math.floor(t.sim.stats(hero).hp * 0.4));
    // The unit has used a little (or charged a little) since the call, so it is about a tenth, not exactly.
    expect(Math.abs(t.sim.energy.f.amount[hero] - t.sim.stats(hero).energyCapacity * 0.1)).toBeLessThan(t.sim.stats(hero).energyCapacity * 0.05);
    const raider = t.entity('Raider1');
    expect(t.v('owned')).toBe(1);
    expect(t.sim.unit.f.owner[raider]).toBe(1);
    expect(t.sim.blueprintOf(raider)!.owner).toBe(1);
    expect(t.sim.stunUntil[raider]).toBeGreaterThan(t.sim.tick);
    // Released again.
    const u = start('on(Start, () => {\n  hold(U_HERO, ON);\n});\non(Every, { ticks: 3 }, () => {\n  hold(U_HERO, OFF);\n});', [{ name: 'a' }, { name: 'b' }]);
    u.run(2);
    expect(u.sim.stunUntil[u.entity('Hero')]).toBeGreaterThan(u.sim.tick);
    u.run(4);
    expect(u.sim.stunUntil[u.entity('Hero')]).toBe(0);
  });

  it('immune stops hits to a faction (or ALL) until switched off; immuneNow reads it', () => {
    const t = start(
      'let now = 0;\nlet all = 0;\n' +
        'on(Start, () => {\n  immune(F_RAIDERS, ON);\n  now = immuneNow(F_RAIDERS);\n  all = immuneNow(ALL);\n});\n' +
        'on(Timer, () => {\n  immune(F_RAIDERS, OFF);\n});\n' +
        'on(Every, { ticks: 50 }, () => {\n  after(1, 1);\n});',
      [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
    );
    t.run(2);
    expect(t.v('now')).toBe(1);
    expect(t.v('all')).toBe(0);
    const turret = t.entity('Gate_Turret');
    const hp = t.sim.health.f.hp[turret];
    t.sim.damage(turret, 20, 1);
    expect(t.sim.health.f.hp[turret]).toBe(hp);
    const hero = t.entity('Hero');
    const hhp = t.sim.health.f.hp[hero];
    t.sim.damage(hero, 5, 2);
    expect(t.sim.health.f.hp[hero]).toBe(hhp - 5);
    t.run(60);
    t.sim.damage(turret, 20, 1);
    expect(t.sim.health.f.hp[turret]).toBe(hp - 20);
    expect(t.d.setImmune(-1, true)).toBe(true);
    expect(t.d.immuneNow(-1)).toBe(1);
    t.sim.damage(hero, 5, 2);
    expect(t.sim.health.f.hp[hero]).toBe(hhp - 5);
  });

  it('objectives, win and lose; the first outcome stands', () => {
    const t = start(
      'on(Start, () => {\n  objective(O_FIRST, DONE);\n  objective(O_SECOND, SHOWN);\n  win();\n  lose();\n});',
      T1,
      [
        { key: 'first', text: 'Do the first thing', state: 'shown' },
        { key: 'second', text: 'Then the second', state: 'hidden' },
      ],
    );
    expect(t.d.objectives.map((o) => o.state)).toEqual(['shown', 'hidden']);
    t.run(2);
    expect(t.d.objectives.map((o) => o.state)).toEqual(['done', 'shown']);
    expect(t.d.outcome).toBe('won');
    expect(t.d.history.map((h) => `${h.key}:${h.state}`)).toEqual(['first:done', 'second:shown']);
    expect(t.d.revision).toBe(2);
  });
});

describe('mission flow', () => {
  it('wait pauses a straight-line trigger on the mission clock and carries on at the next statement', () => {
    const t = start('let step = 0;\non(Start, () => {\n  step = 1;\n  wait(20);\n  step = 2;\n  wait(5);\n  step = 3;\n});', T1);
    t.run(1);
    expect(t.v('step')).toBe(1);
    t.run(15);
    expect(t.v('step')).toBe(1);
    t.run(8);
    expect(t.v('step')).toBe(2);
    t.run(10);
    expect(t.v('step')).toBe(3);
  });

  it('enable and disable arm triggers; once fires a single time until enabled again', () => {
    const t = start(
      'let beats = 0;\nlet onceCount = 0;\nlet late = 0;\n' +
        'on(Every, { ticks: 5 }, () => {\n  beats = beats + 1;\n  if (beats === 2) {\n    enable(T_LATE);\n    disable(T_SELF);\n  }\n});\n' +
        'on(Every, { ticks: 5 }, () => {\n  onceCount = onceCount + 1;\n});\n' +
        'on(Every, { ticks: 5 }, () => {\n  late = late + 1;\n});',
      [{ name: 'self' }, { name: 'once', once: true }, { name: 'late', enabled: false }],
    );
    t.run(40);
    expect(t.d.problems).toEqual([]);
    expect(t.v('beats')).toBe(2);
    expect(t.v('onceCount')).toBe(1);
    expect(t.v('late')).toBeGreaterThanOrEqual(5);
    t.d.enable(1);
    t.run(7);
    expect(t.v('onceCount')).toBe(2);
  });

  it('an endless loop stops that trigger only; the others and the match go on', () => {
    const t = start('let spin = 0;\nlet fine = 0;\non(Start, () => {\n  while (1 === 1) {\n    spin = spin + 1;\n  }\n});\non(Every, { ticks: 5 }, () => {\n  fine = fine + 1;\n});', [{ name: 'loop' }, { name: 'ok' }]);
    t.run(30);
    expect(t.sim.tick).toBe(30);
    expect(t.d.faulted).toEqual(['loop']);
    expect(t.d.log.some((l) => l.text.includes('trigger loop stopped'))).toBe(true);
    expect(t.v('fine')).toBeGreaterThanOrEqual(4);
    expect(t.d.enabled[0]).toBe(0);
    expect(t.d.fs!.fault).toBe(0);
  });

  it('fire starts a trigger by name whatever its state', () => {
    const t = start('let hit = 0;\non(Start, () => {\n});\non(Timer, () => {\n  hit = hit + 1;\n});', [{ name: 'a' }, { name: 'manual', enabled: false }]);
    t.run(2);
    expect(t.d.fire('Manual')).toBe(true);
    expect(t.d.fire('nothere')).toBe(false);
    t.run(2);
    expect(t.v('hit')).toBe(1);
  });
});

describe('determinism', () => {
  const script =
    'let kills = 0;\nlet inn = 0;\nlet beat = 0;\n' +
    'on(Start, () => {\n  spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 4);\n  order(U_HERO, MOVE, MK_GATE_MK);\n  wait(15);\n  objective(O_A, DONE);\n  give(F_YOU, 50);\n});\n' +
    'on(Entered, { region: R_GATE }, () => {\n  inn = inn + 1;\n});\n' +
    'on(Destroyed, { faction: F_RAIDERS }, () => {\n  kills = kills + 1;\n});\n' +
    'on(Every, { ticks: 7 }, () => {\n  beat = beat + 1;\n});';
  const once = (): { world: string; history: string; mem: string } => {
    const t = start(script, [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }], [{ key: 'a', text: 'A', state: 'shown' }]);
    t.run(60);
    for (const e of t.sim.unit.dense.slice(0, 3)) t.sim.damage(e, 1_000_000, 1);
    t.run(40);
    const world = t.sim.unit.dense.map((e) => `${e}:${t.sim.unit.f.owner[e]}:${Math.round(t.sim.pos.f.x[e])},${Math.round(t.sim.pos.f.y[e])}:${t.sim.health.f.hp[e]}`).join('|');
    return { world, history: JSON.stringify(t.d.history), mem: Array.from(t.d.fs!.mem).join(',') };
  };

  it('the same level run twice gives the same world, objective history and script state', () => {
    const a = once();
    const b = once();
    expect(a).toEqual(b);
    expect(a.history).toContain('"state":"done"');
  });
});

describe('cutscenes and cues', () => {
  const strings = {
    welcome: { speaker: 'Command', text: 'Welcome.' },
    long: { speaker: 'Instructor', text: 'This line is long enough that its length follows its text, not a number.' },
  };
  const scene =
    'let step = 0;\nlet later = 0;\n' +
    'on(Start, () => {\n  cutscene();\n  fade(ON, 0);\n  camera(MK_GATE_MK, 200, 10);\n  fade(OFF, 5);\n  say(S_WELCOME, 20);\n  spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 3);\n  step = 1;\n  say(S_LONG);\n  give(F_YOU, 70);\n  order(U_HERO, MOVE, MK_RALLY);\n  step = 2;\n  endCutscene();\n  later = 1;\n});\n' +
    'on(Every, { ticks: 5 }, () => {\n  later = later + 10;\n});';
  const make = () => start(scene, [{ name: 'intro' }, { name: 'beat' }], [], { strings });

  it('a pausing scene runs top to bottom on the scene clock while the world stands still, then hands back', () => {
    const t = make();
    t.run(2);
    expect(t.d.problems).toEqual([]);
    expect(t.d.scene).toBe('paused');
    expect(t.d.scenePaused).toBe(true);
    expect(t.d.cues.map((c) => c.kind)).toEqual(['fade', 'camera']);
    const tick = t.sim.tick;
    t.run(10);
    expect(t.v('step')).toBe(0);
    t.run(30);
    expect(t.v('step')).toBe(1);
    expect(t.sim.tick).toBe(tick); // the world did not move
    expect(t.v('later')).toBe(0); // Every uses world ticks, which stood still
    const lines = t.d.cues.filter((c) => c.kind === 'say');
    expect(lines).toHaveLength(2); // the second line starts as the first ends
    t.run(90);
    expect(t.d.scene).toBeUndefined();
    expect(t.v('step')).toBe(2);
    expect(t.sim.tick).toBeGreaterThan(tick); // it moves again once the scene is over
    t.run(12);
    expect(t.v('later')).toBeGreaterThan(10);
  });

  it('cues carry the string, the marker as tile coordinates and a length that follows the text when left out', () => {
    const t = make();
    t.run(40);
    const cues = t.d.cues;
    const cam = cues.find((c) => c.kind === 'camera')!;
    expect(cam).toMatchObject({ x: 20.5, y: 15.5, zoom: 200, ticks: 10 });
    const say = cues.find((c) => c.kind === 'say')!;
    expect(say).toMatchObject({ speaker: 'Command', text: 'Welcome.', ticks: 20 });
    t.run(30);
    const long = t.d.cues.filter((c) => c.kind === 'say')[1];
    expect(long).toMatchObject({ speaker: 'Instructor' });
    expect(long.ticks).toBeGreaterThan(60);
    expect(new Set(t.d.cues.map((c) => c.id)).size).toBe(t.d.cues.length);
  });

  it('a scene run twice is identical', () => {
    const once = () => {
      const t = make();
      t.run(150);
      return JSON.stringify([worldOf(t.sim), Array.from(t.d.fs!.mem), t.d.cues, t.d.log]);
    };
    expect(once()).toEqual(once());
  });

  it('a skipped scene gives the same world as a watched one, and sends no more cues', () => {
    const watched = make();
    for (let i = 0; i < 400 && (i < 2 || watched.d.scene); i++) watched.run(1);
    const skipped = make();
    skipped.run(2);
    const before = skipped.d.cues.length;
    expect(skipped.d.skipScene()).toBe(true);
    expect(skipped.d.skipping).toBe(true);
    for (let i = 0; i < 400 && skipped.d.scene; i++) skipped.run(1);
    expect(skipped.d.scene).toBeUndefined();
    expect(skipped.d.skipping).toBe(false);
    expect(skipped.d.cues.length).toBe(before);
    expect(watched.d.scene).toBeUndefined();
    // The world stood still through both scenes, so the same number of ticks later the two worlds agree.
    watched.run(30);
    skipped.run(30);
    expect(skipped.sim.tick).toBe(watched.sim.tick);
    expect(worldOf(skipped.sim)).toEqual(worldOf(watched.sim));
    expect(skipped.v('step')).toBe(2);
    expect(skipped.v('later')).toBe(watched.v('later'));
  });

  it('a running scene lets the world step; camera and fade outside a scene do nothing', () => {
    const t = start('let n = 0;\non(Start, () => {\n  camera(MK_RALLY, 100, 5);\n  n = 1;\n  cutscene(RUNNING);\n  wait(30);\n  n = 2;\n  endCutscene();\n});', [{ name: 'a' }], [], { strings });
    t.run(3);
    expect(t.d.cues).toEqual([]);
    expect(t.v('n')).toBe(1);
    expect(t.d.scene).toBe('running');
    expect(t.d.scenePaused).toBe(false);
    const tick = t.sim.tick;
    t.run(10);
    expect(t.sim.tick).toBe(tick + 10);
    t.run(30);
    expect(t.v('n')).toBe(2);
    expect(t.d.scene).toBeUndefined();
  });

  it('a joining client is told the camera, the black screen and the rest of the line', () => {
    const t = make();
    t.run(20);
    const mid = t.d.activeCues();
    expect(mid.find((c) => c.kind === 'camera')).toMatchObject({ ticks: 0, zoom: 200 });
    expect(mid.find((c) => c.kind === 'say')).toMatchObject({ speaker: 'Command' });
    expect(mid.find((c) => c.kind === 'say')!.ticks).toBeLessThanOrEqual(20);
    t.run(150);
    expect(t.d.activeCues()).toEqual([]);
  });

  it('cues are capped per tick', () => {
    const lines = Array.from({ length: 20 }, () => '  fade(ON, 0);').join('\n');
    const t = start(`on(Start, () => {\n  cutscene(RUNNING);\n${lines}\n  endCutscene();\n});`, [{ name: 'a' }]);
    t.run(40);
    expect(t.d.cues.length).toBeLessThanOrEqual(8 * 40);
    expect(t.d.cues.length).toBeGreaterThan(0);
  });

  it('an endless loop inside a scene ends the scene and stops that trigger only', () => {
    const t = start('let fine = 0;\non(Start, () => {\n  cutscene();\n  wait(2);\n  while (1 === 1) {\n    fine = fine + 0;\n  }\n});\non(Every, { ticks: 5 }, () => {\n  fine = fine + 1;\n});', [{ name: 'loop' }, { name: 'ok' }]);
    t.run(10);
    expect(t.d.faulted).toEqual(['loop']);
    expect(t.d.scene).toBeUndefined();
    t.run(30);
    expect(t.v('fine')).toBeGreaterThanOrEqual(5);
    expect(t.sim.tick).toBeGreaterThan(30);
  });

  it('a scene that never ends is ended by the director', () => {
    const t = start('on(Start, () => {\n  cutscene();\n});', [{ name: 'a' }]);
    t.run(6100);
    expect(t.d.scene).toBeUndefined();
  });

  it('forceEndScene ends a scene with no script help; endCutscene with no scene returns 0', () => {
    const t = make();
    t.run(5);
    expect(t.d.forceEndScene()).toBe(true);
    expect(t.d.scene).toBeUndefined();
    expect(t.d.forceEndScene()).toBe(false);
    expect(t.d.endCutscene()).toBe(0);
  });
});

function worldOf(sim: { unit: { dense: readonly number[]; f: { owner: ArrayLike<number> } }; pos: { f: { x: ArrayLike<number>; y: ArrayLike<number> } }; health: { f: { hp: ArrayLike<number> } } }): string {
  return sim.unit.dense.map((e) => `${e}:${sim.unit.f.owner[e]}:${Math.round(sim.pos.f.x[e])},${Math.round(sim.pos.f.y[e])}:${sim.health.f.hp[e]}`).join('|');
}

describe('points of interest', () => {
  const fogged = { fog: true } as Partial<LevelDoc>;
  const mem = (t: ReturnType<typeof start>) => t.d.pois.map((p) => ({ x: p.x, y: p.y }));

  it('poi and poiRegion mark a marker or a region centre, and clearPoi / poiShown / movePoi work by id', () => {
    const t = start(
      'let a = 0;\nlet b = 0;\nlet shown = 0;\nlet moved = 0;\nlet cleared = 0;\n' +
        'on(Start, () => {\n  const pa = poi(MK_GATE_MK);\n  a = pa;\n  const pb = poiRegion(R_CAMP);\n  b = pb;\n  shown = poiShown(a);\n  const mv = movePoi(b, MK_RALLY);\n  moved = mv;\n  const cl = clearPoi(a);\n  cleared = cl;\n});',
      T1, [], fogged,
    );
    t.run(1);
    expect(t.v('a')).toBe(1);
    expect(t.v('b')).toBe(2);
    expect(t.v('moved')).toBe(1);
    expect(t.v('cleared')).toBe(1);
    expect(mem(t)).toEqual([{ x: 12.5, y: 12.5 }]);
  });

  it('clearPoi(ANY) removes all, and at most 16 are shown (the 17th returns 0)', () => {
    const calls = Array.from({ length: 17 }, (_, i) => `  const p${i} = poi(MK_GATE_MK);\n  last = p${i};`).join('\n');
    const t = start(`let last = 0;\nlet n = 0;\non(Start, () => {\n${calls}\n});\non(Every, { ticks: 50 }, () => {\n  const c = clearPoi(ANY);\n  n = c;\n});`, [{ name: 'a' }, { name: 'b' }], [], fogged);
    t.run(1);
    expect(t.v('last')).toBe(0);
    expect(t.d.pois.length).toBe(16);
    t.run(60);
    expect(t.v('n')).toBe(16);
    expect(t.d.pois.length).toBe(0);
  });

  it('is gone for good once the spot is in sight of the player, and the script can mark it again', () => {
    const t = start('on(Start, () => {\n  poi(MK_GATE_MK);\n  poi(MK_RALLY);\n});', T1, [], fogged);
    t.run(12);
    // The Scout at (6,6) cannot see the gate marker at (20,15) but the silo and scout reach the rally point at (12,12) or not; whichever, the far one stays.
    expect(t.d.pois.some((p) => p.x === 20.5)).toBe(true);
    // Move the hero next to the gate marker: it is seen, so it goes, and stays gone when he walks away.
    const hero = t.entity('Hero');
    t.sim.pos.f.x[hero] = 20 * TILE;
    t.sim.pos.f.y[hero] = 15 * TILE;
    t.run(6);
    expect(t.d.pois.some((p) => p.x === 20.5)).toBe(false);
    t.sim.pos.f.x[hero] = 6 * TILE;
    t.sim.pos.f.y[hero] = 6 * TILE;
    t.run(10);
    expect(t.d.pois.some((p) => p.x === 20.5)).toBe(false);
  });

  it('stays while the level has no fog, and a bad marker is refused', () => {
    const t = start('let bad = 5;\non(Start, () => {\n  poi(MK_RALLY);\n  const b = poi(99);\n  bad = b;\n});', T1);
    t.run(20);
    expect(t.d.pois.length).toBe(1);
    expect(t.v('bad')).toBe(0);
  });

  it('is deterministic: two runs of the same script agree', () => {
    const src = 'on(Start, () => {\n  poi(MK_GATE_MK);\n  poi(MK_RALLY);\n});';
    const a = start(src, T1, [], fogged);
    const b = start(src, T1, [], fogged);
    a.run(30);
    b.run(30);
    expect(mem(a)).toEqual(mem(b));
    expect(a.d.revision).toBe(b.d.revision);
  });
});

describe('mission log', () => {
  it('records triggers started, calls run, objectives and points of interest while recording, in a bounded ring', () => {
    const t = start('on(Start, () => {\n  objective(O_FIRST, SHOWN);\n  poi(MK_RALLY);\n});\non(Every, { ticks: 2 }, () => {\n  give(F_YOU, 1);\n});', [{ name: 'begin' }, { name: 'beat' }], [{ key: 'first', text: 'First', state: 'hidden' }]);
    t.d.recording = true;
    t.run(60);
    const text = t.d.log.map((e) => e.text);
    expect(text).toContain('trigger begin started (Start)');
    expect(text.some((x) => x.startsWith('call objective('))).toBe(true);
    expect(text).toContain('objective first: shown');
    expect(text.some((x) => x.startsWith('call give(1, 1)'))).toBe(true);
    expect(text.some((x) => x.includes('trigger beat started'))).toBe(false);
    expect(text.some((x) => x.startsWith('point of interest 1 shown'))).toBe(true);
    expect(t.d.log.length).toBeLessThanOrEqual(200);
    expect(t.d.logSeq).toBe(t.d.log.length);
    t.run(400);
    expect(t.d.log.length).toBe(200);
    expect(t.d.logSeq).toBeGreaterThan(200);
  });

  it('logs no calls or trigger starts unless recording, but still logs faults', () => {
    const t = start('on(Start, () => {\n  objective(O_FIRST, SHOWN);\n});', T1, [{ key: 'first', text: 'First', state: 'hidden' }]);
    t.run(5);
    expect(t.d.log.map((e) => e.text)).toEqual(['objective first: shown']);
  });
});

describe('later events', () => {
  it('Damaged fires for hits on what the trigger names, with the amount, and not for tiny hits when minAmount is set', () => {
    const t = start('let hits = 0;\nlet total = 0;\nlet big = 0;\non(Damaged, { faction: F_RAIDERS }, (unit, faction, amount) => {\n  hits = hits + 1;\n  total = total + amount;\n});\non(Damaged, { unit: U_HERO, minAmount: 5 }, (unit, faction, amount) => {\n  big = big + 1;\n});', T1.concat([{ name: 'two' }]));
    expect(t.sim.trackDamage).toBe(true);
    t.run(3);
    t.sim.damage(t.entity('Raider1'), 3, 1);
    t.sim.damage(t.entity('Hero'), 2, 2);
    t.sim.damage(t.entity('Hero'), 7, 2);
    t.run(2);
    expect(t.v('hits')).toBe(1);
    expect(t.v('total')).toBe(3);
    expect(t.v('big')).toBe(1);
  });

  it('Damaged is off (no hits kept) without such a trigger, and caps what one tick sends to the script', () => {
    const off = start('on(Start, () => {\n});', T1);
    expect(off.sim.trackDamage).toBe(false);
    off.sim.damage(off.entity('Raider1'), 3, 1);
    expect(off.sim.damageSeen.length).toBe(0);
    const t = start('let hits = 0;\non(Damaged, () => {\n  hits = hits + 1;\n});', T1);
    t.run(2);
    t.sim.health.f.hp[t.entity('Raider1')] = 100_000;
    for (let i = 0; i < 200; i++) t.sim.damage(t.entity('Raider1'), 1, 1);
    t.run(1);
    expect(t.v('hits')).toBeLessThanOrEqual(16);
    expect(t.v('hits')).toBeGreaterThan(0);
    expect(t.d.log.some((e) => e.text.includes('Damaged events over the limit'))).toBe(true);
  });

  it('ObjectiveDone fires for the objective that was completed, by script or by hand', () => {
    const objs: MissionScript['objectives'] = [
      { key: 'a', text: 'A', state: 'shown' },
      { key: 'b', text: 'B', state: 'shown' },
    ];
    const t = start('let seenA = 0;\nlet any = 0;\non(Start, () => {\n  objective(O_A, DONE);\n});\non(ObjectiveDone, { objective: O_A }, () => {\n  seenA = seenA + 1;\n});\non(ObjectiveDone, () => {\n  any = any + 1;\n});', [{ name: 'a' }, { name: 'b' }, { name: 'c' }], objs);
    t.run(4);
    expect(t.v('seenA')).toBe(1);
    expect(t.v('any')).toBe(1);
    t.d.setObjective('b', 'done');
    t.run(2);
    expect(t.v('seenA')).toBe(1);
    expect(t.v('any')).toBe(2);
  });

  it('PlayerChoice fires with the choice, only for a valid one, at most 4 a step, and only when a trigger listens', () => {
    const t = start('let last = 0;\nlet n = 0;\nlet two = 0;\non(PlayerChoice, () => {\n  n = n + 1;\n});\non(PlayerChoice, { choice: 2 }, (choice) => {\n  two = two + 1;\n  last = choice;\n});', [{ name: 'any' }, { name: 'two' }]);
    t.run(2);
    expect(t.d.choose(0)).toBe(false);
    expect(t.d.choose(100)).toBe(false);
    expect(t.d.choose(2)).toBe(true);
    t.run(2);
    expect(t.v('n')).toBe(1);
    expect(t.v('two')).toBe(1);
    expect(t.v('last')).toBe(2);
    for (let i = 0; i < 6; i++) t.d.choose(1);
    t.run(2);
    expect(t.v('n')).toBe(5);
    expect(start('on(Start, () => {\n});', T1).d.choose(1)).toBe(false);
  });

  it('Produced fires when a factory finishes a unit', () => {
    const t = start('let made = 0;\nlet fac = 0;\non(Produced, { faction: F_YOU }, (faction, cls) => {\n  made = made + 1;\n  fac = faction;\n});', T1);
    const owner = t.build.owners.get(1)!;
    const spawned = devSpawn(t.sim, owner, 'Light Factory', 8, 8, 1);
    const f = spawned!.entities[0];
    const scout = t.sim.blueprints.ownedBy(owner).find((b) => b.name === 'Scout') ?? devBlueprint(t.sim, owner, 'Scout')!.bp;
    devGive(t.sim, owner, 1000);
    t.sim.enqueueProduction(owner, f, scout.id);
    t.run(400);
    expect(t.v('made')).toBe(1);
    expect(t.v('fac')).toBe(1);
  });
});

describe('later calls', () => {
  const markers = { markers: [
    { name: 'Boom', x: 25, y: 20 },
    { name: 'A', x: 10, y: 10 },
    { name: 'B', x: 20, y: 10 },
  ] };
  const mem = (t: ReturnType<typeof start>) => t.d.pois.map((p) => ({ x: p.x, y: p.y })).concat(t.d.terrainPatches.flat().map((n) => ({ x: n, y: 0 })));
  const obj = (t: ReturnType<typeof start>, name: string): number => t.d.names.objects.indexOf(name);

  it('terrain reshapes ground near a marker, reports the patch for the clients, and refuses bad arguments', () => {
    const t = start('let n = 0;\nlet bad = 0;\non(Start, () => {\n  const a = terrain(MK_A, 2, 3);\n  const b = terrain(MK_A, 2, 99);\n  n = a;\n  bad = b;\n});', T1, [], markers);
    expect(t.d.problems).toEqual([]);
    t.run(3);
    expect(t.v('n')).toBeGreaterThan(0);
    expect(t.v('bad')).toBe(0);
    expect(t.sim.terrain.elevationAt(10, 10)).toBe(3);
    expect(t.d.terrainPatches.length).toBe(1);
    expect(t.d.terrainPatches[0].length).toBe(t.v('n') * 2);
  });

  it('explode hurts what stands in the radius, not immune factions, and fire starts fires', () => {
    const t = start('let hit = 0;\nlet fires = 0;\non(Start, () => {\n  immune(F_YOU, ON);\n  const a = explode(MK_BOOM, 3, 5000);\n  const b = fire(MK_BOOM, 3);\n  hit = a;\n  fires = b;\n});', T1, [], markers);
    t.run(3);
    expect(t.v('hit')).toBe(2);
    expect(t.v('fires')).toBeGreaterThan(0);
    expect(t.d.alive(obj(t, 'Raider1'))).toBe(0);
    expect(t.d.alive(obj(t, 'Hero'))).toBe(1);
  });

  it('stun, breakModule, repair and setModule act on a named unit', () => {
    const t = start('on(Start, () => {\n});', T1, [], markers);
    const hero = obj(t, 'Hero');
    const e = t.entity('Hero');
    t.run(2);
    expect(t.d.stun(hero, 50)).toBe(1);
    expect(t.sim.stunUntil[e]).toBeGreaterThan(t.sim.tick + 40);
    expect(t.d.stun(hero, 0)).toBe(0);
    expect(t.d.breakModule(hero, 0)).toBe(1);
    expect(t.sim.modules.f.broken[e]).not.toBe(0);
    expect(t.d.breakModule(hero, 99)).toBe(0);
    t.d.setHp(hero, 10);
    expect(t.d.repair(hero)).toBe(1);
    expect(t.sim.modules.f.broken[e]).toBe(0);
    expect(t.sim.health.f.hp[e]).toBe(t.sim.stats(e).hp);
    expect(t.d.setModule(hero, 99, 0)).toBe(0);
    let switched = 0;
    for (let i = 0; i < 12; i++) switched += t.d.setModule(hero, i, 0);
    expect(switched).toBeGreaterThan(0);
    expect(t.d.stun(-5, 10)).toBe(0);
  });

  it('patrol sends a unit back and forth between two markers, and ends on ANY', () => {
    const t = start('on(Start, () => {\n  patrol(U_HERO, MK_A, MK_B);\n});', T1, [], markers);
    const e = t.entity('Hero');
    const xs = new Set<number>();
    for (let i = 0; i < 40; i++) {
      t.run(10);
      xs.add(Math.round(t.sim.tileX(t.sim.pos.f.x[e]) / 5));
    }
    expect(xs.size).toBeGreaterThan(2);
    expect(t.d.patrol(obj(t, 'Hero'), -1, -1)).toBe(1);
    expect(t.d.patrol(obj(t, 'Hero'), -1, -1)).toBe(0);
  });

  it('drop schedules a pod once at a time, for the server to announce', () => {
    const t = start('let a = 0;\nlet b = 0;\non(Start, () => {\n  const x = drop(F_YOU, MK_A);\n  const y = drop(F_YOU, MK_B);\n  a = x;\n  b = y;\n});', T1, [], markers);
    t.run(3);
    expect(t.v('a')).toBe(1);
    expect(t.v('b')).toBe(0);
    expect(t.d.drops.length).toBe(1);
    expect(t.d.created.length).toBeGreaterThan(0);
  });

  it('aiPace, aiOn, aiOff and aiAttack reach a registered AI and answer 0 for a faction with none', () => {
    const t = start('let r = 0;\nlet none = 0;\non(Start, () => {\n  aiOff(F_RAIDERS);\n  const x = aiPace(F_RAIDERS, 50);\n  const y = aiAttack(F_RAIDERS, MK_B);\n  const z = aiOn(F_YOU);\n  r = x + y;\n  none = z;\n});', T1, [], markers);
    const bot = adoptAi(t.sim, t.build.owners.get(2)!, { home: { x: 30, y: 20 }, enemies: [{ x: 8, y: 8 }] }).bot;
    t.d.registerAi(2, bot);
    t.run(3);
    expect(bot.active).toBe(false);
    expect(t.v('r')).toBe(2);
    expect(t.v('none')).toBe(0);
    expect(t.d.aiPace(2, 500)).toBe(0);
    expect(t.d.aiOn(2)).toBe(1);
    expect(bot.active).toBe(true);
  });

  it('caps heavy calls in one step and logs it', () => {
    const calls = Array.from({ length: 12 }, () => '  terrain(MK_A, 1, 2);').join('\n');
    const t = start(`on(Start, () => {\n${calls}\n});`, T1, [], markers);
    t.run(3);
    expect(t.d.log.some((e) => e.text.includes('too many heavy calls'))).toBe(true);
  });

  it('is deterministic: two runs of a script using the new calls agree', () => {
    const src = 'let n = 0;\nlet h = 0;\non(Start, () => {\n  const a = terrain(MK_A, 3, -1);\n  const b = explode(MK_BOOM, 4, 30);\n  n = a;\n  h = b;\n  fire(MK_BOOM, 2);\n  patrol(U_HERO, MK_A, MK_B);\n});';
    const a = start(src, T1, [], markers);
    const b = start(src, T1, [], markers);
    a.run(80);
    b.run(80);
    expect(mem(a)).toEqual(mem(b));
    expect(a.d.terrainPatches).toEqual(b.d.terrainPatches);
    expect(a.sim.pos.f.x[a.entity('Hero')]).toBe(b.sim.pos.f.x[b.entity('Hero')]);
  });
});

describe('hint, choice and Landed (First Steps gaps)', () => {
  const strings = {
    warn: { speaker: 'Command', text: 'Probe launched.' },
    ask: { speaker: 'Command', text: 'Which way?' },
    left: { speaker: '', text: 'Left' },
    right: { speaker: '', text: 'Right' },
  };

  it('hint shows a banner cue outside a scene with a length that follows the text, and logs it', () => {
    const t = start('on(Start, () => {\n  hint(S_WARN);\n  hint(S_WARN, 25);\n});', T1, [], { strings });
    t.run(2);
    expect(t.d.problems).toEqual([]);
    const hints = t.d.cues.filter((c) => c.kind === 'hint');
    expect(hints).toMatchObject([{ text: 'Probe launched.', ticks: 50 + Math.ceil(15 * 0.7) }, { text: 'Probe launched.', ticks: 25 }]);
    expect(t.d.scene).toBeUndefined();
    expect(t.d.log.some((e) => e.text === 'hint: Probe launched.')).toBe(true);
  });

  it('hints respect the cue cap of a tick', () => {
    const t = start(`on(Start, () => {\n${'  hint(S_WARN);\n'.repeat(12)}});`, T1, [], { strings });
    t.run(2);
    expect(t.d.cues.filter((c) => c.kind === 'hint')).toHaveLength(8);
    expect(t.d.log.some((e) => e.text.includes('too many cues'))).toBe(true);
  });

  it('choice asks, the pick raises PlayerChoice and closes it, and a joining client gets it again', () => {
    const t = start('let picked = 0;\non(Start, () => {\n  ask(S_ASK, S_LEFT, S_RIGHT);\n});\non(PlayerChoice, (n) => {\n  picked = n;\n});', [{ name: 'one' }, { name: 'two' }], [], { strings });
    t.run(2);
    expect(t.d.cues.filter((c) => c.kind === 'choice')).toMatchObject([{ prompt: 'Which way?', options: ['Left', 'Right'] }]);
    expect(t.d.activeCues().map((c) => c.kind)).toEqual(['choice']);
    t.d.cues.length = 0;
    expect(t.d.choose(2)).toBe(true);
    expect(t.d.cues).toMatchObject([{ kind: 'choice', options: [] }]);
    expect(t.d.activeCues()).toEqual([]);
    t.run(2);
    expect(t.v('picked')).toBe(2);
  });

  it('ask refuses fewer than two options or an unknown string, without stopping the trigger', () => {
    const t = start('on(Start, () => {\n  ask(S_ASK, S_LEFT, 99);\n});', T1, [], { strings });
    t.run(2);
    expect(t.d.problems).toEqual([]);
    expect(t.d.cues.filter((c) => c.kind === 'choice')).toEqual([]);
  });
});

describe('Landed and the starter base', () => {
  const script =
    'let landed = 0;\nlet any = 0;\nlet mine = 0;\nlet landedAt = 0;\n' +
    'on(Start, () => {\n  drop(F_YOU, MK_RALLY);\n});\n' +
    'on(Landed, { faction: F_YOU }, () => {\n  landed = landed + 1;\n  landedAt = time();\n});\n' +
    'on(Built, { faction: F_YOU }, () => {\n  any = any + 1;\n});\n' +
    'on(Built, { faction: F_YOU, starter: 0 }, () => {\n  mine = mine + 1;\n});';
  const make = () => {
    const t = start(script, [{ name: 'start' }, { name: 'landed' }, { name: 'any' }, { name: 'mine' }]);
    return t;
  };

  it('Landed is raised once when the pod comes down, and starter sites do not count for Built with starter 0', () => {
    const t = make();
    t.run(20);
    expect(t.d.problems).toEqual([]);
    expect(t.v('landed')).toBe(0);
    for (let i = 0; i < 40 && t.v('landed') === 0; i++) t.run(1);
    expect(t.v('landed')).toBe(1);
    expect(t.v('landedAt')).toBeGreaterThan(0);
    t.run(400);
    expect(t.v('landed')).toBe(1);
    expect(t.v('any')).toBeGreaterThan(0); // the starter base raises sites as before
    expect(t.v('mine')).toBe(0);
    devFinishSites(t.sim, 1);
    t.sim.spawnStructure(t.sim.blueprints.find(1, 'Resource Silo')!, 20, 20, 0, false);
    devFinishSites(t.sim, 1);
    t.run(3);
    expect(t.v('mine')).toBe(1);
  });
});

describe('overlays and effect, sound and music cues', () => {
  const strings = { track: { speaker: '', text: 'calm-one' } };

  it('highlight and arrow make overlays, clearOverlay removes them by id or all, and at most 8 exist', () => {
    const t = start('let a = 0;\nlet b = 0;\nlet c = 0;\non(Start, () => {\n  const x = highlight(R_CAMP);\n  a = x;\n  const y = arrow(U_HERO);\n  b = y;\n  const z = clearOverlay(a);\n  c = z;\n});', T1);
    t.run(1);
    expect([t.v('a'), t.v('b'), t.v('c')]).toEqual([1, 2, 1]);
    expect(t.d.overlays.map((o) => o.kind)).toEqual(['arrow']);
    expect(t.d.overlays[0].unit).toBe(t.entity('Hero'));
    const many = Array.from({ length: 9 }, (_, i) => `  const h${i} = highlight(R_CAMP);\n  last = h${i};`).join('\n');
    const u = start(`let last = 0;\non(Start, () => {\n${many}\n});`, T1);
    u.run(1);
    expect(u.v('last')).toBe(0);
    expect(u.d.overlays.length).toBe(8);
  });

  it('lists the units whose name players see, until they are gone', () => {
    const t = start('on(Start, () => {\n});', T1, [], { objects: missionDoc('').objects.map((o) => ('name' in o && o.name === 'Hero' ? { ...o, showName: true } : o)) });
    t.run(1);
    expect(t.d.shownNames()).toEqual([{ unit: t.entity('Hero'), name: 'Hero' }]);
    const before = t.d.revision;
    t.sim.damage(t.entity('Hero'), 1_000_000, 2);
    t.run(2);
    expect(t.d.shownNames()).toEqual([]);
    expect(t.d.revision).toBeGreaterThan(before);
  });

  it('an arrow on a unit that is destroyed goes with it', () => {
    const t = start('on(Start, () => {\n  arrow(U_HERO);\n});', T1);
    t.run(1);
    expect(t.d.overlays.length).toBe(1);
    t.sim.destroyEntity(t.entity('Hero'));
    t.run(10);
    expect(t.d.overlays.length).toBe(0);
  });

  it('effect, sound and music make cues, and bad numbers make none', () => {
    const t = start('on(Start, () => {\n  effect(FX_SMOKE, MK_RALLY, 20);\n  sound(SND_ALARM);\n  music(S_TRACK);\n  musicClear();\n  effect(7, MK_RALLY);\n  sound(9);\n});', T1, [], { strings });
    t.run(1);
    const cues = t.d.cues.map((c) => c.kind === 'effect' ? `effect:${c.effect}:${c.size}` : c.kind === 'sound' ? `sound:${c.tag}` : c.kind === 'music' ? `music:${c.track}` : c.kind);
    expect(cues).toEqual(['effect:smoke:8', 'sound:mission.alarm', 'music:calm-one', 'music:']);
  });
});

describe('next: choosing the level after a win', () => {
  const camp: MissionCampaign = { level: 'a', levels: ['a', 'b', 'c-end'] };
  const choose = (call: string) => start(`on(Start, () => {\n  ${call}\n  win();\n});`, T1, [], {}, camp);

  it('records the chosen level, and a win follows', () => {
    const t = choose('next(L_B);');
    expect(t.d.problems).toEqual([]);
    t.run(2);
    expect(t.d.outcome).toBe('won');
    expect(t.d.successor).toBe('b');
  });

  it('level ids with dashes make constants, END finishes, DEFAULT clears, and the last call wins', () => {
    const t = choose('next(L_C_END);');
    t.run(2);
    expect(t.d.successor).toBe('c-end');
    const e = choose('next(L_B);\n  next(END);');
    e.run(2);
    expect(e.d.successor).toBe(NEXT_END);
    const d = choose('next(L_B);\n  next(DEFAULT);');
    d.run(2);
    expect(d.d.successor).toBeUndefined();
  });

  it('refuses the level itself and unknown numbers, with a log line', () => {
    const t = start('let r = 5;\nlet q = 5;\non(Start, () => {\n  const x = next(L_A);\n  r = x;\n  const y = next(77);\n  q = y;\n});', T1, [], {}, camp);
    t.run(1);
    expect([t.v('r'), t.v('q')]).toEqual([0, 0]);
    expect(t.d.successor).toBeUndefined();
    expect(t.d.log.some((l) => l.text.includes('refused'))).toBe(true);
    expect(t.d.log.some((l) => l.text.includes('no level number 77'))).toBe(true);
  });

  it('a level that is not in a campaign accepts END and DEFAULT, logs them and records nothing; L_ names do not exist', () => {
    const t = start('on(Start, () => {\n  next(END);\n  next(DEFAULT);\n});', T1);
    t.run(1);
    expect(t.d.successor).toBeUndefined();
    expect(t.d.log.some((l) => l.text.includes('next:'))).toBe(true);
    const u = start('on(Start, () => {\n  next(L_B);\n});', T1);
    expect(u.d.problems.some((p) => p.includes('L_B'))).toBe(true);
  });

  it('a branch chosen by game state: objective failed picks B, otherwise C', () => {
    const script = 'on(Start, () => {\n  next(L_C_END);\n});\non(Destroyed, { unit: U_HERO }, () => {\n  next(L_B);\n  win();\n});';
    const t = start(script, [{ name: 'one' }, { name: 'two' }], [], {}, camp);
    t.run(2);
    expect(t.d.successor).toBe('c-end');
    t.sim.damage(t.entity('Hero'), 1_000_000, 2);
    t.run(3);
    expect(t.d.successor).toBe('b');
    expect(t.d.outcome).toBe('won');
  });

  it('the dev setSuccessor validates the level', () => {
    const t = choose('');
    expect(t.d.setSuccessor('b')).toBe(true);
    expect(t.d.setSuccessor('a')).toBe(false);
    expect(t.d.setSuccessor('nope')).toBe(false);
    expect(t.d.setSuccessor(NEXT_END)).toBe(true);
    expect(t.d.setSuccessor(undefined)).toBe(true);
    expect(t.d.successor).toBeUndefined();
  });
});

describe('comms (NPC messages)', () => {
  const strings = {
    hi: { speaker: 'Mara', text: 'Hello there.[wait 2s] Go.' },
    two: { speaker: 'Joe', text: 'Second.', portrait: 'joe.png' },
    third: { speaker: 'Mara', text: 'Third.' },
  };
  const extra = { strings, speakers: { Mara: 'mara.png' } };
  const comms = (t: ReturnType<typeof start>) => t.d.cues.filter((c) => c.kind === 'comms');

  it('sends a bottom message at once with the speaker table portrait, a length that follows the text, and logs it', () => {
    const t = start('on(Start, () => {\n  comms(S_HI, BOTTOM);\n});', T1, [], extra);
    t.run(2);
    expect(t.d.problems).toEqual([]);
    expect(comms(t)).toMatchObject([{ mode: 'bottom', speaker: 'Mara', portrait: 'mara.png', text: 'Hello there.[wait 2s] Go.', ticks: 30 + Math.ceil(16 * 0.7) + 20 }]);
    expect(t.d.log.some((e) => e.text.startsWith('comms (bottom): Mara:'))).toBe(true);
    expect(t.d.scene).toBeUndefined();
  });

  it('queues messages one at a time in order, using a string portrait over the table', () => {
    const t = start('on(Start, () => {\n  comms(S_TWO, MODAL, 20);\n  comms(S_THIRD, BOTTOM, 15);\n  comms(S_HI, BOTTOM, 10);\n});', T1, [], extra);
    t.run(2);
    expect(comms(t).map((c) => (c as { text: string }).text)).toEqual(['Second.']);
    expect(comms(t)[0]).toMatchObject({ mode: 'modal', portrait: 'joe.png', ticks: 20 });
    t.d.cues.length = 0;
    t.run(18);
    expect(comms(t)).toEqual([]);
    t.run(1);
    expect(comms(t)).toMatchObject([{ text: 'Third.', ticks: 15 }]);
    t.d.cues.length = 0;
    t.run(15);
    expect(comms(t)).toMatchObject([{ text: expect.stringContaining('Hello'), ticks: 10 }]);
  });

  it('caps the queue, rejects a bad mode, and a join mid-message gets the rest of it', () => {
    const calls = Array.from({ length: 14 }, () => '  comms(S_THIRD, BOTTOM, 10);').join('\n');
    const t = start(`on(Start, () => {\n${calls}\n  comms(S_THIRD, 7);\n});`, T1, [], extra);
    t.run(2);
    expect(comms(t).filter((c) => !(c as { silent?: boolean }).silent)).toHaveLength(1);
    // What does not fit the queue of 8 goes out unspoken, not lost.
    expect(comms(t).filter((c) => (c as { silent?: boolean }).silent)).toHaveLength(5);
    expect(t.d.log.filter((e) => e.text.includes('too many messages waiting'))).toHaveLength(5);
    expect(t.d.log.some((e) => e.text.includes('mode is BOTTOM or MODAL'))).toBe(true);
    t.run(3);
    expect(t.d.activeCues()).toMatchObject([{ kind: 'comms', text: 'Third.', ticks: 6 }]);
  });

  it('commsWait holds the trigger for the turn and the length; ', () => {
    const t = start('let flag = 0;\non(Start, () => {\n  comms(S_THIRD, BOTTOM, 20);\n  commsWait(S_TWO, MODAL, 30);\n  flag = 1;\n});', T1, [], extra);
    t.run(2);
    expect(t.v('flag')).toBe(0);
    t.run(49);
    expect(t.v('flag')).toBe(1);
  });

  it('is deterministic: the same level gives the same cues with and without a pausing scene', () => {
    const script = 'on(Start, () => {\n  cutscene(PAUSED);\n  comms(S_TWO, MODAL, 12);\n  commsWait(S_THIRD, BOTTOM, 12);\n  endCutscene();\n  comms(S_HI, BOTTOM);\n});';
    const run = () => {
      const t = start(script, T1, [], extra);
      const seen: unknown[] = [];
      for (let i = 0; i < 80; i++) {
        t.run(1);
        seen.push(...t.d.cues.splice(0));
      }
      return JSON.stringify(seen);
    };
    expect(run()).toBe(run());
    expect(run()).toContain('Third.');
  });

  it('skipping a scene drops its queued messages', () => {
    const t = start('on(Start, () => {\n  cutscene(PAUSED);\n  comms(S_TWO, MODAL, 50);\n  comms(S_THIRD, BOTTOM, 50);\n  wait(100);\n  endCutscene();\n});', T1, [], extra);
    t.run(2);
    expect(comms(t)).toHaveLength(1);
    t.d.skipScene();
    t.d.cues.length = 0;
    t.run(60);
    expect(comms(t)).toEqual([]);
  });

  it('the dev call makes the same cue for free text and refuses a bad mode', () => {
    const t = start('', [], [], extra);
    t.run(1);
    expect(t.d.devComms('Dev', 'Hi', 'x.png', 1, 0)).toBe(1);
    expect(t.d.devComms('Dev', 'Hi', undefined, 5, 0)).toBe(0);
    expect(comms(t)).toMatchObject([{ mode: 'modal', speaker: 'Dev', portrait: 'x.png', ticks: 32 }]);
  });
});

describe('Seen event', () => {
  const fogged = { fog: true } as Partial<LevelDoc>;
  const moveHero = (t: ReturnType<typeof start>, tx: number, ty: number): void => {
    const hero = t.entity('Hero');
    t.sim.pos.f.x[hero] = tx * TILE;
    t.sim.pos.f.y[hero] = ty * TILE;
  };

  it('is raised once for each point of interest when the player first sees it, with its id', () => {
    const t = start(
      'let n = 0;\nlet first = 0;\nlet only2 = 0;\nlet a = 0;\nlet b = 0;\n' +
        'on(Start, () => {\n  const pa = poi(MK_GATE_MK);\n  a = pa;\n  const pb = poi(MK_RALLY);\n  b = pb;\n});\n' +
        'on(Seen, (id) => {\n  n = n + 1;\n  first = id;\n});\n' +
        'on(Seen, { poi: 2 }, (id) => {\n  only2 = id;\n});',
      [{ name: 'any' }, { name: 'two' }], [], fogged,
    );
    t.run(12);
    expect(t.v('a')).toBe(1);
    expect(t.v('b')).toBe(2);
    // Nothing is in sight of the far gate marker yet.
    const before = t.v('n');
    expect(before).toBeLessThanOrEqual(1);
    moveHero(t, 12, 12);
    t.run(12);
    expect(t.v('only2')).toBe(2);
    moveHero(t, 20, 15);
    t.run(12);
    expect(t.d.pois.length).toBe(0);
    expect(t.v('n')).toBe(2);
    expect(t.v('first')).toBe(1);
    // Walking away and back never raises it again.
    moveHero(t, 6, 6);
    t.run(12);
    moveHero(t, 20, 15);
    t.run(12);
    expect(t.v('n')).toBe(2);
  });

  it('is not raised when the point is cleared by the script, or in a level with no fog', () => {
    const cleared = start('let n = 0;\non(Start, () => {\n  const p = poi(MK_GATE_MK);\n  clearPoi(p);\n});\non(Seen, () => {\n  n = n + 1;\n});', [{ name: 'a' }, { name: 'b' }], [], fogged);
    moveHero(cleared, 20, 15);
    cleared.run(20);
    expect(cleared.v('n')).toBe(0);
    const open = start('let n = 0;\non(Start, () => {\n  poi(MK_GATE_MK);\n});\non(Seen, () => {\n  n = n + 1;\n});', [{ name: 'a' }, { name: 'b' }]);
    moveHero(open, 20, 15);
    open.run(20);
    expect(open.v('n')).toBe(0);
    expect(open.d.pois.length).toBe(1);
  });
});

describe('follow (camera cue onto a unit)', () => {
  const run = (script: string, extra: Partial<LevelDoc> = {}) => start(script, T1, [], extra);
  const follows = (t: ReturnType<typeof start>) => t.d.cues.filter((c) => c.kind === 'follow');

  it('sends a follow cue, waits its length, keeps following, and the camera is given back at the scene end', () => {
    const t = run('let step = 0;\non(Start, () => {\n  cutscene(RUNNING);\n  follow(U_HERO, 150, 20);\n  step = 1;\n  wait(30);\n  endCutscene();\n  step = 2;\n});');
    t.run(2);
    const cue = follows(t)[0] as Extract<(typeof t.d.cues)[number], { kind: 'follow' }>;
    expect(cue).toMatchObject({ kind: 'follow', ticks: 20, zoom: 150, unit: t.entity('Hero') });
    expect(cue.x).toBeCloseTo(6.5, 1);
    expect(t.v('step')).toBe(0);
    t.run(25);
    expect(t.v('step')).toBe(1);
    // A client joining now is told to follow the unit, with no length left.
    expect(t.d.activeCues().find((c) => c.kind === 'follow')).toMatchObject({ ticks: 0, unit: t.entity('Hero') });
    t.run(30);
    expect(t.v('step')).toBe(2);
    expect(t.d.scene).toBeUndefined();
    expect(t.d.activeCues()).toEqual([]);
  });

  it('stops if the unit dies: the camera stays where it fell and the wait ends early', () => {
    const t = run('let step = 0;\non(Start, () => {\n  cutscene(RUNNING);\n  follow(U_HERO, 100, 200);\n  step = 1;\n  endCutscene();\n});');
    t.run(5);
    expect(t.v('step')).toBe(0);
    const hero = t.entity('Hero');
    const x = t.sim.pos.f.x[hero] / TILE;
    t.sim.damage(hero, 1_000_000, 2);
    t.run(3);
    expect(t.v('step')).toBe(1);
    expect(t.d.scene).toBeUndefined();
    const stay = t.d.cues.filter((c) => c.kind === 'camera');
    expect(stay).toHaveLength(1);
    expect(stay[0]).toMatchObject({ ticks: 0, zoom: 100 });
    expect((stay[0] as { x: number }).x).toBeCloseTo(x, 1);
  });

  it('does nothing outside a scene or for a missing unit, and is skip-safe and deterministic', () => {
    const outside = run('let step = 0;\non(Start, () => {\n  follow(U_HERO, 100, 10);\n  step = 1;\n});');
    outside.run(3);
    expect(follows(outside)).toEqual([]);
    expect(outside.v('step')).toBe(1);
    const src = 'let step = 0;\non(Start, () => {\n  cutscene();\n  follow(U_HERO, 120, 40);\n  step = 1;\n  endCutscene();\n  step = 2;\n});';
    const watched = run(src);
    for (let i = 0; i < 200 && (i < 2 || watched.d.scene); i++) watched.run(1);
    const skipped = run(src);
    skipped.run(2);
    expect(skipped.d.skipScene()).toBe(true);
    for (let i = 0; i < 200 && skipped.d.scene; i++) skipped.run(1);
    expect(skipped.v('step')).toBe(2);
    expect(watched.v('step')).toBe(2);
    expect(worldOf(skipped.sim)).toEqual(worldOf(watched.sim));
    const again = () => {
      const t = run(src);
      t.run(80);
      return JSON.stringify([Array.from(t.d.fs!.mem), t.d.cues, t.d.log]);
    };
    expect(again()).toEqual(again());
  });

  it('the dev call follows the unit nearest a spot in a running scene and refuses when none is near', () => {
    const t = start('', [], [], {});
    t.run(1);
    const hero = t.entity('Hero');
    expect(t.d.devFollow(60, 60, 200, 10)).toBe(false);
    expect(t.d.devFollow(6, 6, 200, 10)).toBe(true);
    expect(t.d.scene).toBe('running');
    expect(follows(t)[0]).toMatchObject({ unit: hero, zoom: 200, ticks: 10 });
    expect(t.d.forceEndScene()).toBe(true);
    expect(t.d.activeCues()).toEqual([]);
  });
});

describe('gaps found while rebuilding the tutorial levels', () => {
  const OBJ = [{ key: 'a', text: 'A', state: 'hidden' as const }, { key: 'b', text: 'B', state: 'shown' as const }];

  it('objectiveState reads an objective back as HIDDEN, SHOWN, DONE or FAILED, and -1 for none', () => {
    const t = start(
      'let s0 = 9;\nlet s1 = 9;\nlet s2 = 9;\nlet bad = 9;\n' +
        'on(Start, () => {\n  s0 = objectiveState(O_A);\n  s1 = objectiveState(O_B);\n  objective(O_A, DONE);\n  s2 = objectiveState(O_A);\n  bad = objectiveState(99);\n});',
      T1,
      OBJ,
    );
    t.run(2);
    expect([t.v('s0'), t.v('s1'), t.v('s2'), t.v('bad')]).toEqual([0, 1, 2, -1]);
    expect(t.d.objectiveState(1)).toBe(1);
  });

  it('spawn into a group returns handles the script can order, hold, count and remove, capped at 32 live units', () => {
    const t = start(
      'let made = 0;\nlet size = 0;\nlet ordered = 0;\nlet held = 0;\nlet there = 0;\nlet gone = 0;\nlet rest = 0;\nlet capped = 0;\n' +
        'on(Start, () => {\n  const m = spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 3, 1);\n  made = m;\n  size = groupSize(1);\n' +
        '  const o = orderGroup(1, MOVE, MK_RALLY);\n  ordered = o;\n  const h = holdGroup(1, ON);\n  held = h;\n' +
        '  there = groupIn(1, R_GATE);\n' +
        '  spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 16, 2);\n  spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 16, 2);\n  const c = spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 16, 2);\n  capped = c;\n' +
        '  const r = removeGroup(1);\n  gone = r;\n  rest = groupSize(1);\n});',
      T1,
    );
    t.run(2);
    expect(t.d.problems).toEqual([]);
    expect([t.v('made'), t.v('size'), t.v('ordered'), t.v('held'), t.v('there')]).toEqual([3, 3, 3, 3, 3]);
    expect(t.v('capped')).toBe(0);
    expect(t.v('gone')).toBe(3);
    expect(t.v('rest')).toBe(0);
    expect(t.d.groupSize(2)).toBe(32);
    // An old call without a group still makes anonymous units; a group number out of range makes none.
    expect(t.d.spawn(t.d.names.classes.indexOf('Scout'), 2, 0, 2)).toBe(2);
    expect(t.d.spawn(t.d.names.classes.indexOf('Scout'), 2, 0, 2, 9)).toBe(0);
  });

  it('a group forgets units that died', () => {
    const t = start('on(Start, () => {\n  spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 4, 3);\n});', T1);
    t.run(2);
    expect(t.d.groupSize(3)).toBe(4);
    const g = t.sim.unit.dense.filter((e) => t.sim.unit.f.owner[e] === 2 && !t.sim.isSite(e) && t.sim.pos.f.x[e] > 15 * TILE && t.sim.pos.f.x[e] < 25 * TILE && t.sim.pos.f.y[e] > 12 * TILE && t.sim.pos.f.y[e] < 18 * TILE);
    t.sim.destroyEntity(g[0]);
    t.run(1);
    expect(t.d.groupSize(3)).toBe(3);
  });

  it('Built takes a region: only a building finished inside it fires', () => {
    const regions = [{ name: 'Gate', x: 18, y: 14, w: 6, h: 4 }, { name: 'Yard', x: 8, y: 18, w: 8, h: 6 }];
    const t = start(
      'let yard = 0;\nlet gate = 0;\nlet any = 0;\n' +
        'on(Built, { faction: F_YOU, region: R_YARD }, () => {\n  yard = yard + 1;\n});\n' +
        'on(Built, { faction: F_YOU, region: R_GATE }, () => {\n  gate = gate + 1;\n});\n' +
        'on(Built, { faction: F_YOU }, () => {\n  any = any + 1;\n});',
      [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
      [],
      { regions },
    );
    t.run(2);
    devFinishSites(t.sim, 1);
    t.run(2);
    expect([t.v('yard'), t.v('gate'), t.v('any')]).toEqual([1, 0, 1]);
  });

  it('Held HARVESTED counts matter taken from fields, not what is in the silos', () => {
    const t = start(
      'let got = 0;\nlet rich = 0;\n' +
        'on(Start, () => {\n  field(MK_RALLY, 3000);\n  spawn(C_HARVESTER, F_YOU, MK_RALLY, 1);\n});\n' +
        'on(Held, { faction: F_YOU, what: HARVESTED, atLeast: 30 }, () => {\n  got = got + 1;\n});\n' +
        'on(Held, { faction: F_YOU, what: MATTER, atLeast: 30 }, () => {\n  rich = rich + 1;\n});',
      [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
    );
    t.run(300);
    expect(t.sim.harvested[1]).toBeGreaterThan(30);
    expect(t.v('got')).toBe(1);
    // Spending does not lower HARVESTED; it only ever fires again after dropping below.
    t.sim.harvested[1] = 5;
    t.run(12);
    t.sim.harvested[1] = 500;
    t.run(12);
    expect(t.v('got')).toBe(2);
  });

  it('timeLeft and clockLeft follow a survive rule (defeat first), and are -1 without one', () => {
    const t = start('let left = 0;\non(Every, { ticks: 5 }, () => {\n  left = timeLeft();\n});', T1, [], { defeat: { type: 'survive', seconds: 20 } });
    t.run(31);
    expect(t.v('left')).toBeGreaterThan(0);
    expect(t.v('left')).toBeLessThanOrEqual(170);
    expect(t.d.clockLeft()).toMatchObject({ limit: true });
    const win = start('', T1, [], { victory: { type: 'survive', seconds: 5 } });
    win.run(60);
    expect(win.d.clockLeft()).toEqual({ ticks: 0, limit: false });
    const none = start('let left = 7;\non(Start, () => {\n  left = timeLeft();\n});', T1);
    none.run(2);
    expect(none.v('left')).toBe(-1);
    expect(none.d.clockLeft()).toBeUndefined();
  });

  it('aiNoAttack reaches a registered AI, and answers 0 for a faction with none', () => {
    const t = start('let r = 0;\nlet none = 0;\non(Start, () => {\n  const a = aiNoAttack(F_RAIDERS, 600);\n  const b = aiNoAttack(F_YOU, 600);\n  r = a;\n  none = b;\n});', T1);
    const bot = adoptAi(t.sim, t.build.owners.get(2)!, { home: { x: 30, y: 20 }, enemies: [{ x: 8, y: 8 }] }).bot;
    t.d.registerAi(2, bot);
    t.run(2);
    expect([t.v('r'), t.v('none')]).toEqual([1, 0]);
  });

  it('U_HQ and U_BUILDER exist as constants unless the level named an object that way', () => {
    const t = start('', T1);
    expect(t.d.names.constants.has('U_HQ')).toBe(true);
    expect(t.d.names.constants.has('U_BUILDER')).toBe(true);
    expect(t.d.alive(t.d.names.hq)).toBe(0);
    const own = start('', T1, [], {
      objects: [{ type: 'unit', owner: 1, class: 'Scout', x: 6, y: 6, hp: 100, energy: 100, name: 'HQ' }],
    });
    expect(own.d.names.hq).toBe(-1);
    expect(own.d.names.constants.get('U_HQ')).toBe(0);
  });
});

describe('text values and lookup', () => {
  it('lookup finds a name known only at run time, by its prefix, and says NOT_FOUND otherwise', () => {
    const t = start(
      'let a = 0;\nlet b = 0;\nlet c = 0;\nlet d = 0;\nlet e = 0;\nlet n = 0;\n' +
        'on(Start, () => {\n  a = lookup("T_LATE");\n  n = 2;\n  b = lookup("T_" + "LA" + "TE");\n  c = lookup("r_gate");\n  d = lookup("T_NOPE");\n  e = lookup("RAIN");\n});\non(Every, { ticks: 5 }, () => {\n  n = n + 1;\n});',
      [{ name: 'first' }, { name: 'late', enabled: false }],
    );
    t.run(2);
    expect(t.d.problems).toEqual([]);
    expect(t.v('a')).toBe(1);
    expect(t.v('b')).toBe(1);
    expect(t.v('c')).toBe(t.d.names.regions.indexOf('Gate'));
    expect(t.v('d')).toBe(-2);
    expect(t.v('e')).toBe(1);
  });

  it('joined text can be built from a number, kept in a variable across statements and waits, and used to arm a trigger', () => {
    const t = start(
      'let name = 0;\nlet hits = 0;\nlet len = 0;\n' +
        'on(Start, () => {\n  name = "T_" + "L" + 1;\n  wait(5);\n  len = strLen(name);\n  enable(lookup(name));\n});\n' +
        'on(Every, { ticks: 5 }, () => {\n  hits = hits + 1;\n});',
      [{ name: 'boot' }, { name: 'l1', enabled: false }],
    );
    t.run(30);
    expect(t.d.problems).toEqual([]);
    expect(t.v('len')).toBe(4);
    expect(t.d.enabled[1]).toBe(1);
  });

  it('strEq compares text; == on text is refused; text is only a value in the mission host', () => {
    const t = start('let same = 0;\nlet diff = 1;\non(Start, () => {\n  same = strEq("A" + 1, "A1");\n  diff = strEq("A", "B");\n});', T1);
    t.run(2);
    expect(t.v('same')).toBe(1);
    expect(t.v('diff')).toBe(0);
    expect(start('let x = 0;\non(Start, () => {\n  x = "a" == "b";\n});', T1).d.problems.join(' ')).toContain('strEq');
    expect(parseText('on(Start, () => {\n  let x = 0;\n});', FLOW_HOST).errors).toBeDefined();
  });

  it('substr and indexOf cut and search text; results can be joined, compared and looked up', () => {
    const t = start(
      `let at = 0;
let miss = 0;
let same = 0;
let tail = 0;
let found = 0;
let empty = 0;
let name = 0;
on(Start, () => {
  name = "T_LATE_7";
  at = indexOf(name, "LATE");
  miss = indexOf(name, "zzz");
  same = strEq(substr(name, 2, 4), "LATE");
  tail = strLen(substr(name, 7));
  found = lookup(substr(name, 0, 6));
  empty = strLen(substr(name, 99, 3));
});
on(Every, { ticks: 5 }, () => {
  tail = tail + 0;
});`,
      [{ name: 'first' }, { name: 'late', enabled: false }],
    );
    t.run(2);
    expect(t.d.problems).toEqual([]);
    expect(t.v('at')).toBe(2);
    expect(t.v('miss')).toBe(-1);
    expect(t.v('same')).toBe(1);
    expect(t.v('tail')).toBe(1);
    expect(t.v('found')).toBe(1);
    expect(t.v('empty')).toBe(0);
  });

  it('a stale text handle reads as empty text once the pool has moved on', () => {
    const t = start(
      'let old = 0;\nlet len = 0;\nlet i = 0;\n' +
        'on(Start, () => {\n  old = "xx" + 1;\n  while (i < 140) {\n    len = strLen("n" + i);\n    i = i + 1;\n  }\n  len = strLen(old);\n});',
      T1,
    );
    t.run(120);
    expect(t.d.problems).toEqual([]);
    expect(t.v('i')).toBe(140);
    expect(t.v('len')).toBe(0);
  });
});
