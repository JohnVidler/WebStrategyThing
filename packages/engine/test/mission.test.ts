import { describe, expect, it } from 'vitest';
import {
  createLevelMatch,
  devFinishSites,
  FLOW_HOST,
  LEVEL_FORMAT,
  LEVEL_VERSION,
  MISSION_HOST,
  MissionDirector,
  parseLevel,
  parseText,
  SCENE_LIMITS,
  sayTicks,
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

export function start(script: string, triggers: { name: string; enabled?: boolean; once?: boolean }[] = [], objectives: MissionScript['objectives'] = [], extra: Partial<LevelDoc> = {}) {
  const parsed = parseLevel(JSON.parse(serialiseLevel(missionDoc(script, triggers, extra, objectives))));
  expect(parsed.errors).toEqual([]);
  const build = createLevelMatch(parsed.doc!);
  expect(build.problems).toEqual([]);
  const d = new MissionDirector(parsed.doc!, build);
  const sim = build.sim;
  /** One server tick: the world steps, then the director, then the changes are committed. */
  const run = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) {
      sim.step();
      d.step();
      sim.commit();
    }
  };
  /** One server tick the way `Match` takes it: a scene that holds the world stops the simulation but not the director. */
  const play = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) {
      const held = d.scenePaused;
      if (!held) sim.step();
      d.step(!held);
      sim.commit();
    }
  };
  const v = (name: string): number => d.fs!.mem[d.program!.varNames.indexOf(name)];
  const entity = (name: string): number => build.named.get(name)!;
  return { d, sim, build, run, play, v, entity };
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
    for (const src of ['on(Start, () => {\n  fire(1);\n});', 'on(Start, () => {\n  harvest(1);\n});', 'on(Idle, () => {\n});', 'use(HarvestLoop);']) {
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
        '  const made = spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 3);\n  spawned = listCount(made);\n' +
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
    const t = start('let k = 0;\non(Start, () => {\n  const made = spawn(C_TANK, F_RAIDERS, MK_RALLY, 2);\n  k = listCount(made);\n});', T1);
    t.run(2);
    expect(t.v('k')).toBe(2);
    expect(t.d.created.map((b) => b.name)).toEqual(['Tank']);
  });

  it('spawn returns a list that calls act on as a whole, and lists can be walked, merged, found and freed', () => {
    const t = start(
      'let ordered = 0;\nlet total = 0;\nlet visited = 0;\nlet found = 0;\nlet freed = 0;\nlet stale = 0;\nlet inHalf = 0;\nlet i = 0;\n' +
        'on(Start, () => {\n' +
        '  const a = spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 3);\n' +
        '  const b = spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 2);\n' +
        '  const all = newList();\n  listAdd(all, a);\n  listAdd(all, b);\n  listAdd(all, U_HERO);\n' +
        '  total = listCount(all);\n' +
        '  const o = order(a, MOVE, MK_RALLY);\n  ordered = o;\n' +
        '  setHp(all, 50);\n' +
        '  while (i < listCount(all)) {\n    if (alive(listAt(all, i)) === 1) {\n      visited = visited + 1;\n    }\n    i = i + 1;\n  }\n' +
        '  const f = find(F_RAIDERS, C_SCOUT, ANY);\n  found = listCount(f);\n' +
        '  const r = listFree(b);\n  freed = r;\n  stale = listCount(b);\n' +
        '  const none = spawn(C_SCOUT, F_RAIDERS, MK_GATE_MK, 0);\n  inHalf = listCount(none);\n' +
        '});',
      T1,
    );
    t.run(2);
    expect(t.v('total')).toBe(6);
    expect(t.v('ordered')).toBe(3);
    expect(t.v('visited')).toBe(6);
    expect(t.v('found')).toBeGreaterThanOrEqual(5);
    expect(t.v('freed')).toBe(1);
    expect(t.v('stale')).toBe(0);
    expect(t.v('inHalf')).toBe(0);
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
  const STR = { strings: { hello: { speaker: 'Command', text: 'Welcome, commander.' }, bye: { speaker: 'Command', text: 'Good luck out there.' } } };
  const A = [{ key: 'a', text: 'A', state: 'shown' as const }];
  const scene =
    'let fin = 0;\non(Start, () => {\n  cutscene();\n  camera(MK_RALLY, 20, 30);\n  say(S_HELLO);\n  spawn(C_SCOUT, F_RAIDERS, MK_RALLY, 2);\n  fade(100, 10);\n  wait(30);\n  give(F_YOU, 40);\n  fade(0, 10);\n  endCutscene();\n  fin = 1;\n  objective(O_A, DONE);\n});';

  it('say sends the line and waits a fixed time set by its length, then carries on', () => {
    const t = start('let step = 0;\non(Start, () => {\n  step = 1;\n  say(S_HELLO);\n  step = 2;\n});', T1, [], STR);
    t.play(1);
    expect(t.d.outbox).toHaveLength(1);
    expect(t.d.outbox[0].body).toEqual({ kind: 'say', speaker: 'Command', text: 'Welcome, commander.' });
    const ticks = t.d.outbox[0].ticks;
    expect(ticks).toBe(sayTicks('Welcome, commander.'));
    expect(t.v('step')).toBe(1);
    t.play(ticks - 2);
    expect(t.v('step')).toBe(1);
    t.play(3);
    expect(t.v('step')).toBe(2);
    expect(sayTicks('x'.repeat(5000))).toBe(SCENE_LIMITS.sayMax);
  });

  it('a pausing scene stops the world but not the scene clock; endCutscene starts the world again', () => {
    const t = start(scene, T1, A, STR);
    t.play(2);
    expect(t.d.scenePaused).toBe(true);
    const tick = t.sim.tick;
    const clock = t.d.clock;
    t.play(20);
    expect(t.sim.tick).toBe(tick);
    expect(t.d.clock).toBe(clock + 20);
    t.play(200);
    expect(t.d.sceneRunning).toBe(false);
    expect(t.v('fin')).toBe(1);
    expect(t.sim.tick).toBeGreaterThan(tick);
    expect(t.d.objectives[0].state).toBe('done');
    expect(t.d.outbox.map((c) => c.body.kind)).toEqual(['camera', 'say', 'fade', 'fade']);
  });

  it('cutscene(RUNNING) lets the world step; Every does not fire against a held world', () => {
    const run = start('on(Start, () => {\n  cutscene(RUNNING);\n  wait(30);\n  endCutscene();\n});', T1);
    run.play(10);
    expect(run.d.scenePaused).toBe(false);
    expect(run.sim.tick).toBe(10);
    const held = start('let beats = 0;\non(Start, () => {\n  cutscene();\n  wait(50);\n  endCutscene();\n});\non(Every, { ticks: 5 }, () => {\n  beats = beats + 1;\n});', [{ name: 'a' }, { name: 'b' }]);
    held.play(30);
    const beats = held.v('beats');
    held.play(15);
    expect(held.sim.tick).toBeLessThan(30);
    expect(held.v('beats')).toBe(beats);
  });

  it('skipping gives the world the same result as watching, without sending the later cues', () => {
    const world = (t: ReturnType<typeof start>): string => `${t.sim.tick}|${t.sim.unit.dense.map((e) => `${e}:${t.sim.unit.f.owner[e]}:${Math.round(t.sim.pos.f.x[e])},${Math.round(t.sim.pos.f.y[e])}`).join(',')}|${t.sim.pool(1)}|${JSON.stringify(t.d.objectives)}`;
    const watched = start(scene, T1, A, STR);
    watched.play(300);
    const skipped = start(scene, T1, A, STR);
    skipped.play(2);
    expect(skipped.d.sceneRunning).toBe(true);
    expect(skipped.d.outbox.map((c) => c.body.kind)).toEqual(['camera']);
    expect(skipped.d.skipScene()).toBe(true);
    expect(skipped.d.skipScene()).toBe(false);
    skipped.d.outbox.length = 0;
    skipped.play(2);
    expect(skipped.d.sceneRunning).toBe(false);
    expect(skipped.d.outbox).toEqual([]);
    expect(skipped.v('fin')).toBe(1);
    // Both ran the same world ticks once the scene was over; compare at the same world tick.
    while (skipped.sim.tick < watched.sim.tick) skipped.play(1);
    expect(world(skipped)).toBe(world(watched));
  });

  it('a scene whose trigger faults or finishes without endCutscene still ends; the match goes on', () => {
    const loop = start('let spin = 0;\non(Start, () => {\n  cutscene();\n  while (1 === 1) {\n    spin = spin + 1;\n  }\n});', T1);
    loop.play(5);
    expect(loop.d.faulted).toEqual(['one']);
    expect(loop.d.sceneRunning).toBe(false);
    expect(loop.sim.tick).toBeGreaterThan(0);
    const lazy = start('on(Start, () => {\n  cutscene();\n  wait(10);\n});', T1);
    lazy.play(5);
    expect(lazy.d.sceneRunning).toBe(true);
    lazy.play(10);
    expect(lazy.d.sceneRunning).toBe(false);
  });

  it('a scene that runs too long is skipped', () => {
    const t = start('let done = 0;\non(Start, () => {\n  cutscene();\n  wait(100000);\n  done = 1;\n  endCutscene();\n});', T1);
    t.play(SCENE_LIMITS.sceneMax + 5);
    expect(t.d.sceneRunning).toBe(false);
    expect(t.v('done')).toBe(1);
  });

  it('caps the cues of one step; the blocking ones still return', () => {
    const pings = Array.from({ length: 20 }, () => '  ping(MK_RALLY);').join('\n');
    const t = start(`let fin = 0;\non(Start, () => {\n${pings}\n  say(S_HELLO);\n  fin = 1;\n});`, T1, [], STR);
    expect(t.d.problems).toEqual([]);
    t.play(1);
    expect(t.d.outbox).toHaveLength(SCENE_LIMITS.cuesPerStep);
    expect(t.d.log.some((l) => l.text.includes('cues in one step'))).toBe(true);
    t.play(2);
    expect(t.v('fin')).toBe(1);
  });

  it('camera outside a scene does not hang the trigger', () => {
    const t = start('let step = 0;\non(Start, () => {\n  camera(MK_RALLY, 10, 20);\n  step = 1;\n  fade(50, 5);\n  step = 2;\n});', T1);
    t.play(1);
    expect(t.v('step')).toBe(1);
    expect(t.d.outbox.map((c) => c.body.kind)).toEqual(['fade']);
    t.play(8);
    expect(t.v('step')).toBe(2);
  });

  it('the snapshot of a scene in progress carries the line, the camera and how long is left', () => {
    const t = start(scene, T1, A, STR);
    expect(t.d.sceneSnapshot()).toBeUndefined();
    t.play(25);
    const s = t.d.sceneSnapshot()!;
    expect(s.on).toBe(true);
    expect(s.pausing).toBe(true);
    const say = s.cues.find((c) => c.body.kind === 'say')!;
    expect(say.left).toBeGreaterThan(0);
    expect(say.left).toBeLessThanOrEqual(say.ticks);
    expect(s.cues.some((c) => c.body.kind === 'camera')).toBe(true);
    t.play(300);
    expect(t.d.sceneSnapshot()).toBeUndefined();
  });

  it('marks expire on their own', () => {
    const t = start('on(Start, () => {\n  ping(MK_RALLY);\n  highlight(R_GATE, 20);\n  arrow(U_HERO, 30);\n});', T1);
    t.play(1);
    expect(t.d.sceneSnapshot()!.cues.map((c) => c.body.kind)).toEqual(['ping', 'highlight', 'arrow']);
    t.play(25);
    expect(t.d.sceneSnapshot()!.cues.map((c) => c.body.kind)).toEqual(['ping', 'arrow']);
    t.play(60);
    expect(t.d.sceneSnapshot()).toBeUndefined();
  });

  it('runs twice to the same state, with and without a pausing scene', () => {
    const state = (script: string): string => {
      const t = start(script, T1, A, STR);
      t.play(150);
      return `${t.sim.tick}|${t.d.clock}|${Array.from(t.d.fs!.mem).join(',')}|${JSON.stringify(t.d.history)}|${JSON.stringify(t.d.outbox)}|${t.sim.unit.dense.length}`;
    };
    expect(state(scene)).toBe(state(scene));
    const plain = scene.replace('cutscene();', '').replace('endCutscene();', '');
    expect(state(plain)).toBe(state(plain));
  });
});

describe('the mission log (dev tools)', () => {
  const T = [{ name: 'begin' }, { name: 'beat' }];
  const O = [{ key: 'first', text: 'Do it', state: 'hidden' as const }];

  it('notes triggers starting and finishing, objective changes and the outcome', () => {
    const t = start('on(Start, () => {\n  objective(O_FIRST, DONE);\n  win();\n});', [{ name: 'begin' }], O);
    t.play(3);
    const text = t.d.log.map((e) => e.text);
    expect(text).toContain('trigger begin started (Start)');
    expect(text).toContain('objective first: done');
    expect(text).toContain('the mission was won');
    expect(text).toContain('trigger begin finished');
    expect(t.d.logSeq).toBe(t.d.log.length);
  });

  it('notes a trigger fired by hand', () => {
    const t = start('on(Start, () => {\n  win();\n});\non(Every, { ticks: 1000 }, () => {\n  lose();\n});', [...T]);
    t.play(2);
    expect(t.d.fire('beat')).toBe(true);
    t.play(2);
    expect(t.d.log.some((e) => e.text === 'trigger beat fired by hand')).toBe(true);
  });

  it('does not let an Every at one tick flood the log, and keeps the ring capped', () => {
    const t = start('on(Every, { ticks: 1 }, () => {\n  objective(O_FIRST, SHOWN);\n});', [{ name: 'beat' }], O);
    t.play(400);
    const starts = t.d.log.filter((e) => e.text.startsWith('trigger beat started')).length;
    expect(starts).toBeLessThanOrEqual(400 / 20 + 1);
    expect(t.d.log.length).toBeLessThanOrEqual(200);
  });
});

describe('later events and calls (ObjectiveDone, Produced, Damaged, drop, explode, stun, breakModule, repair, aiOn, aiOff)', () => {
  const OBJ = [
    { key: 'a', text: 'A', state: 'shown' as const },
    { key: 'b', text: 'B', state: 'shown' as const },
  ];
  const boom = [{ name: 'Boom', x: 25, y: 20 }];

  it('ObjectiveDone is raised for DONE and FAILED, filtered by objective and state, one step after the change', () => {
    const t = start(
      'let any = 0;\nlet doneA = 0;\nlet failedB = 0;\nlet last = 0;\n' +
        'on(Start, () => {\n  objective(O_A, DONE);\n  objective(O_B, FAILED);\n  objective(O_B, SHOWN);\n});\n' +
        'on(ObjectiveDone, () => {\n  any = any + 1;\n});\n' +
        'on(ObjectiveDone, { objective: O_A, state: DONE }, (o, s) => {\n  doneA = doneA + 1;\n  last = o * 10 + s;\n});\n' +
        'on(ObjectiveDone, { objective: O_B, state: FAILED }, () => {\n  failedB = failedB + 1;\n});',
      [{ name: 'begin' }, { name: 'any' }, { name: 'doneA' }, { name: 'failedB' }],
      OBJ,
    );
    t.run(1);
    expect(t.v('any')).toBe(0);
    t.run(3);
    expect(t.v('any')).toBe(2);
    expect(t.v('doneA')).toBe(1);
    expect(t.v('failedB')).toBe(1);
    expect(t.v('last')).toBe(2);
    t.d.setObjective('a', 'shown');
    t.d.setObjective('a', 'done');
    t.run(3);
    expect(t.v('doneA')).toBe(2);
  });

  it('Produced is raised for a unit a factory finished (and a finished site), with a unit number to order at once, and not for spawn', () => {
    const t = start(
      'let made = 0;\nlet scouts = 0;\nlet other = 0;\nlet built = 0;\n' +
        'on(Start, () => {\n  spawn(C_SCOUT, F_YOU, MK_BOOM, 1);\n});\n' +
        'on(Produced, () => {\n  made = made + 1;\n});\n' +
        'on(Produced, { class: C_SCOUT, faction: F_YOU }, (u, f) => {\n  scouts = scouts + 1;\n  order(u, MOVE, MK_BOOM);\n});\n' +
        'on(Produced, { faction: F_RAIDERS }, () => {\n  other = other + 1;\n});',
      [{ name: 'begin' }, { name: 'any' }, { name: 'scout' }, { name: 'raiders' }],
      [],
      { markers: boom },
    );
    t.run(3);
    expect(t.v('made')).toBe(0);
    const sim = t.sim;
    const owner = t.build.owners.get(1)!;
    const scout = sim.blueprints.ownedBy(owner).find((b) => b.name === 'Scout')!;
    const maker = sim.blueprints.define(owner, 'Maker', ['frame.medium', 'cpu.fast', 'factory.basic', 'battery.bank', 'silo']);
    const f = sim.spawnStructure(maker, 20, 25);
    sim.addStock(f, 1000);
    sim.enqueueProduction(owner, f, scout.id);
    t.run(scout.stats.buildTime + 20);
    expect(t.v('made')).toBe(1);
    expect(t.v('scouts')).toBe(1);
    expect(t.v('other')).toBe(0);
    // A site finished into a building is a product too.
    const before = t.v('made');
    sim.spawnStructure(maker, 20, 28, 1, false);
    devFinishSites(sim, owner);
    t.run(3);
    expect(t.v('made')).toBe(before + 2); // this site and the level's own Panel site
  });

  it('Damaged is raised for hits, filtered by object, class and faction, and at most 4 events a step', () => {
    const t = start(
      'let hero = 0;\nlet byClass = 0;\nlet raiders = 0;\nlet amount = 0;\n' +
        'on(Damaged, { unit: U_HERO }, (u, f, a) => {\n  hero = hero + 1;\n  amount = a;\n});\n' +
        'on(Damaged, { class: C_LASER_TURRET }, () => {\n  byClass = byClass + 1;\n});\n' +
        'on(Damaged, { faction: F_RAIDERS }, () => {\n  raiders = raiders + 1;\n});',
      [{ name: 'hero' }, { name: 'cls' }, { name: 'raiders' }],
    );
    t.run(2);
    t.sim.damage(t.entity('Hero'), 7, 0);
    t.run(1);
    expect(t.v('hero')).toBe(1);
    expect(t.v('amount')).toBe(7);
    expect(t.v('raiders')).toBe(0);
    t.sim.damage(t.entity('Gate_Turret'), 3, 0);
    t.run(1);
    expect(t.v('byClass')).toBe(1);
    expect(t.v('raiders')).toBe(1);
    for (let i = 0; i < 40; i++) t.sim.damage(t.entity('Raider1'), 1, 0);
    t.run(1);
    expect(t.v('raiders')).toBe(1 + 4);
    expect(t.d.log.some((e) => e.text.startsWith('Damaged:') && e.text.includes('were not looked at'))).toBe(true);
    // Hits that no trigger takes do not use the budget, and nothing is recorded without a Damaged trigger.
    expect(t.sim.trackHits).toBe(true);
    expect(start('on(Start, () => {\n  win();\n});', [{ name: 'a' }]).sim.trackHits).toBe(false);
  });

  it('drop brings a base in at a marker once at a time, and refuses a bad faction or marker', () => {
    const t = start(
      'let a = 0;\nlet b = 0;\nlet c = 0;\nlet d = 0;\n' +
        'on(Start, () => {\n  const r1 = drop(F_YOU, MK_BOOM);\n  a = r1;\n  const r2 = drop(F_YOU, MK_BOOM);\n  b = r2;\n  const r3 = drop(7, MK_BOOM);\n  c = r3;\n  const r4 = drop(F_YOU, 9);\n  d = r4;\n});',
      [{ name: 'begin' }],
      [],
      { markers: boom },
    );
    expect(t.d.problems).toEqual([]);
    t.run(2);
    expect([t.v('a'), t.v('b'), t.v('c'), t.v('d')]).toEqual([1, 0, 0, 0]);
    expect(t.d.drops.length).toBe(1);
    expect(t.sim.drops.length).toBe(1);
    t.run(60);
    expect(t.d.drops[0].landed).toBe(true);
    expect(t.sim.blueprints.ownedBy(t.build.owners.get(1)!).length).toBeGreaterThan(0);
  });

  it('explode hurts what stands within the radius, bounded, and stun, breakModule and repair act on named units', () => {
    const t = start(
      'let hit = 0;\nlet far = 0;\nlet stunned = 0;\nlet broke = 0;\nlet bad = 0;\nlet fixed = 0;\n' +
        'on(Start, () => {\n  const r1 = explode(MK_BOOM, 3, 10);\n  hit = r1;\n  const r2 = explode(MK_BOOM, 0, 1);\n  far = r2;\n  const r3 = stun(U_HERO, 50);\n  stunned = r3;\n  const r4 = breakModule(U_HERO, 1);\n  broke = r4;\n  const r5 = breakModule(U_HERO, 99);\n  bad = r5;\n});\n' +
        'on(Timer, () => {\n  const f1 = repair(U_RAIDER1);\n  const f2 = repair(U_HERO);\n  fixed = f1 + f2;\n});\n' +
        'on(Every, { ticks: 1000 }, () => {\n});',
      [{ name: 'begin' }, { name: 'fix' }, { name: 'idle' }],
      [],
      { markers: boom },
    );
    const raider = t.entity('Raider1');
    const hero = t.entity('Hero');
    const before = t.sim.health.f.hp[raider];
    expect(t.d.problems).toEqual([]);
    t.run(2);
    expect(t.v('hit')).toBe(2);
    expect(t.v('far')).toBe(2); // radius 0 is raised to 1 tile: the same two scouts
    expect(t.sim.health.f.hp[raider]).toBeLessThan(before - 10);
    expect(t.v('stunned')).toBe(1);
    expect(t.sim.stunUntil[hero]).toBeGreaterThan(t.sim.tick + 40);
    expect(t.v('broke')).toBe(1);
    expect(t.v('bad')).toBe(0);
    expect(t.sim.modules.f.broken[hero]).not.toBe(0);
    t.d.after(2, 1);
    t.run(4);
    expect(t.v('fixed')).toBe(2);
    expect(t.sim.modules.f.broken[hero]).toBe(0);
    expect(t.sim.health.f.hp[raider]).toBe(t.sim.stats(raider).hp);
  });

  it('aiOff and aiOn hold and release a faction\'s computer player for the server', () => {
    const t = start(
      'let a = 0;\nlet b = 0;\nlet c = 0;\n' +
        'on(Start, () => {\n  const r1 = aiOff(F_RAIDERS);\n  a = r1;\n  const r2 = aiOff(9);\n  c = r2;\n});\n' +
        'on(Timer, () => {\n  const r3 = aiOn(F_RAIDERS);\n  b = r3;\n});',
      [{ name: 'begin' }, { name: 'back' }],
    );
    expect(t.d.problems).toEqual([]);
    t.run(2);
    const owner = t.build.owners.get(2)!;
    expect([t.v('a'), t.v('c')]).toEqual([1, 0]);
    expect(t.d.aiOffOwners.has(owner)).toBe(true);
    t.d.after(1, 1);
    t.run(4);
    expect(t.v('b')).toBe(1);
    expect(t.d.aiOffOwners.size).toBe(0);
  });

  it('the same level with all of these gives the same world and script state twice', () => {
    const script =
      'let n = 0;\nlet d = 0;\nlet p = 0;\n' +
      'on(Start, () => {\n  explode(MK_BOOM, 4, 5);\n  stun(U_HERO, 20);\n  objective(O_A, DONE);\n});\n' +
      'on(ObjectiveDone, () => {\n  n = n + 1;\n});\n' +
      'on(Damaged, { faction: F_RAIDERS }, (u, f, a) => {\n  d = d + a;\n});\n' +
      'on(Produced, () => {\n  p = p + 1;\n});';
    const once = (): string => {
      const t = start(script, [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }], OBJ, { markers: boom });
      t.run(5);
      for (const e of t.sim.unit.dense.slice(0, 4)) t.sim.damage(e, 3, 1);
      t.run(30);
      const world = t.sim.unit.dense.map((e) => `${e}:${t.sim.health.f.hp[e]}`).join('|');
      return `${world}#${Array.from(t.d.fs!.mem).join(',')}#${JSON.stringify(t.d.history)}`;
    };
    expect(once()).toBe(once());
  });
});
