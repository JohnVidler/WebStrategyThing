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
    expect(t.v('shown')).toBe(1);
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
