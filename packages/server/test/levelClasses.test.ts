import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { programFromText, type ClientMessage } from '@wst/engine';
import { readLevel } from '../src/campaign';
import { Match } from '../src/match';

/** M3b: a level's own designs, their locks, and the player's part limits, enforced on the server whatever the client sends. */

class FakeSocket {
  readyState = 1;
  readonly sent: (string | Uint8Array)[] = [];
  send(data: string | Uint8Array): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = 3;
  }
  get messages(): { t: string; [k: string]: unknown }[] {
    return this.sent.filter((d): d is string => typeof d === 'string').map((d) => JSON.parse(d));
  }
}
const asSocket = (s: FakeSocket) => s as unknown as WebSocket;
const ticks = (match: Match, n: number) => {
  for (let i = 0; i < n; i++) (match as unknown as { tick(): void }).tick();
};

const rows = (w: number, h: number) => Array.from({ length: h }, () => '0'.repeat(w));
const PARTS = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];
const PROGRAM = programFromText('test', 'on(Order, { types: [MOVE] }, (type, tx, ty) => {\n  goTo(tx, ty);\n});');
const OTHER_PROGRAM = programFromText('test', 'on(Order, { types: [ATTACK] }, (type, tx, ty) => {\n  goTo(tx, ty);\n});');

const cls = (name: string, extra: Record<string, unknown> = {}) => ({ name, parts: PARTS, program: PROGRAM, owners: [1], playerMay: true, required: false, lock: 'none', ...extra });

const level = (extra: Record<string, unknown> = {}) => ({
  format: 'wst-level',
  version: 2,
  seed: 7,
  meta: { name: 'Classes', briefing: { title: 'Classes', story: ['Hi.'], objectives: ['Win'] } },
  terrain: { rows: rows(48, 48) },
  factions: [
    { slot: 1, name: 'You', kind: 'player', start: { type: 'base', x: 14, y: 14 }, matter: 500 },
    { slot: 2, name: 'Garrison', kind: 'scripted', start: { type: 'none' } },
  ],
  objects: [
    { type: 'unit', owner: 1, class: 'Story', x: 36, y: 10 },
    { type: 'unit', owner: 2, class: 'Grunt', x: 30, y: 30 },
  ],
  classes: [
    cls('Story', { lock: 'both', required: true }),
    cls('Free'),
    cls('FixedDesign', { lock: 'design' }),
    cls('FixedScript', { lock: 'script' }),
    cls('Ward', { playerMay: false }),
    cls('Grunt', { owners: [2], program: OTHER_PROGRAM }),
  ],
  ...extra,
});

function room(doc: unknown) {
  const parsed = readLevel('c', 'one', doc as Record<string, unknown>)!;
  expect(parsed).toBeTruthy();
  const match = new Match({ mode: 'campaign', level: parsed.level });
  const socket = new FakeSocket();
  match.join(asSocket(socket));
  ticks(match, 1);
  const send = (msg: ClientMessage) => {
    match.receive(asSocket(socket), msg);
    ticks(match, 1);
  };
  const bp = (name: string) => match.sim.blueprints.all().find((b) => b.owner === 1 && b.name === name && !b.retired) ?? match.sim.blueprints.all().find((b) => b.owner === 1 && b.name === name)!;
  const result = (id: number) => socket.messages.filter((m) => m.t === 'programResult' && m.blueprint === id).at(-1);
  return { match, socket, send, bp, result, parsed };
}

describe('level classes', () => {
  it('are flagged as the level\'s own, with their rules, in the class list the client gets', () => {
    const { socket, bp } = room(level());
    const infos = socket.messages.filter((m) => m.t === 'blueprints').flatMap((m) => m.list as { id: number; name: string; origin?: string; lock?: string; required?: boolean; playerMay?: boolean }[]);
    const story = infos.find((i) => i.id === bp('Story').id)!;
    expect(story).toMatchObject({ origin: 'level', lock: 'both', required: true, playerMay: true });
    expect(infos.find((i) => i.id === bp('Ward').id)).toMatchObject({ origin: 'level', playerMay: false });
    // The player's starter classes are not level classes.
    expect(infos.find((i) => i.name === 'HQ')!.origin).toBeUndefined();
  });

  it('never send the program of an enemy class to the player, but do send their own', () => {
    const { socket, bp, match } = room(level());
    const grunt = match.sim.blueprints.all().find((b) => b.owner === 2 && b.name === 'Grunt')!;
    expect(grunt.program).not.toBeNull();
    const sent = socket.messages.filter((m) => m.t === 'program').map((m) => m.blueprint as number);
    expect(sent).not.toContain(grunt.id);
    expect(sent).toContain(bp('Free').id);
    expect(sent).toContain(bp('Story').id);
  });

  it('places the level\'s own classes for both sides', () => {
    const { match } = room(level());
    const owners = (name: string) => match.sim.unit.dense.filter((e) => match.sim.blueprints.get(match.sim.unit.f.blueprint[e])?.name === name).map((e) => match.sim.unit.f.owner[e]);
    expect(owners('Story')).toEqual([1]);
    expect(owners('Grunt')).toEqual([2]);
  });
});

describe('lock states on the server', () => {
  const NEW = programFromText('test', 'on(Order, { types: [HARVEST] }, (type, tx, ty) => {\n  goTo(tx, ty);\n});');

  it('script: refuses a new program for script and both, allows it for none and design', () => {
    const r = room(level());
    for (const [name, allowed] of [['Free', true], ['FixedDesign', true], ['FixedScript', false], ['Story', false]] as const) {
      const id = r.bp(name).id;
      r.send({ t: 'setProgram', blueprint: id, source: NEW });
      expect(r.result(id)).toMatchObject({ ok: allowed });
      expect(r.match.sim.blueprints.get(id)!.program?.source === NEW).toBe(allowed);
    }
  });

  it('design: refuses to retire design and both classes and required ones, allows none and script', () => {
    const r = room(level());
    for (const [name, allowed] of [['Free', true], ['FixedScript', true], ['FixedDesign', false], ['Story', false]] as const) {
      const bp = r.bp(name);
      r.send({ t: 'retireClass', blueprint: bp.id, retired: true });
      expect(bp.retired).toBe(!allowed ? false : true);
    }
  });

  it('a required class cannot be retired even when its lock is none', () => {
    const r = room(level({ classes: [cls('Needed', { required: true })], objects: [] }));
    const bp = r.bp('Needed');
    r.send({ t: 'retireClass', blueprint: bp.id, retired: true });
    expect(bp.retired).toBe(false);
  });

  it('design: a player definition cannot reuse the name of a design-locked or required class, but can reuse an unlocked one', () => {
    const r = room(level());
    const before = r.match.sim.blueprints.all().length;
    r.send({ t: 'defineBlueprint', name: 'FixedDesign', parts: ['chassis.light', 'cpu.basic', 'motor.small'] });
    r.send({ t: 'defineBlueprint', name: 'Story', parts: ['chassis.light', 'cpu.basic', 'motor.small'] });
    expect(r.match.sim.blueprints.all().length).toBe(before);
    r.send({ t: 'defineBlueprint', name: 'Free', parts: ['chassis.light', 'cpu.basic', 'motor.small'] });
    expect(r.match.sim.blueprints.all().length).toBe(before + 1);
  });

  it('a class the player may not produce or place is refused, whatever the client sends', () => {
    const r = room(level({ objects: [] }));
    const ward = r.bp('Ward');
    const factory = r.match.sim.production.dense.find((e) => r.match.sim.unit.f.owner[e] === 1)!;
    expect(factory).toBeDefined();
    const errors = () => r.socket.messages.filter((m) => m.t === 'error').map((m) => m.message as string);
    r.send({ t: 'produce', building: factory, blueprint: ward.id });
    r.send({ t: 'place', blueprint: ward.id, x: 30, y: 30, builders: [], queue: false });
    expect(errors().filter((m) => /not yours to build/.test(m))).toHaveLength(2);
    expect(r.match.sim.productionQueue[factory]).toHaveLength(0);
    expect(r.match.sim.construction.dense.length).toBe(0);
    // A class the mission does give the player is not refused by this rule.
    r.send({ t: 'place', blueprint: r.bp('Free').id, x: 30, y: 30, builders: [], queue: false });
    expect(errors().filter((m) => /not yours to build/.test(m))).toHaveLength(2);
  });
});

describe('loading saved designs into a level', () => {
  it('a saved class with a level class\'s name does not replace it, and a set that omits level classes does not retire them', () => {
    const r = room(level());
    const free = r.bp('Free');
    r.send({ t: 'loadDesigns', reason: 'session', classes: [{ name: 'Free', parts: ['chassis.light', 'cpu.basic', 'motor.small'], program: '', retired: false }], merge: false });
    expect(r.bp('Free')).toBe(free);
    expect(free.retired).toBe(false);
    for (const name of ['Story', 'Ward', 'FixedDesign']) expect(r.bp(name).retired).toBe(false);
    const loaded = r.socket.messages.filter((m) => m.t === 'designsLoaded').at(-1)!;
    expect(loaded.unavailable).toEqual(['Free']);
    expect(loaded.errors).toEqual([]);
    expect(r.match.sim.blueprints.all().filter((b) => b.owner === 1 && b.name === 'Free')).toHaveLength(1);
  });
});

describe('part limits', () => {
  const limited = (extra: Record<string, unknown> = {}) =>
    level({
      limits: { chassis: ['chassis.light'], modules: ['cpu.basic', 'motor.small', 'battery.cell'], starters: ['HQ', 'Solar Array'], ...extra },
      objects: [],
    });

  it('go to the client with the welcome, and mark a campaign room', () => {
    const { socket } = room(limited());
    const welcome = socket.messages.find((m) => m.t === 'welcome')!;
    expect(welcome.campaign).toBe(true);
    expect(welcome.partLimits).toEqual({ chassis: ['chassis.light'], modules: ['cpu.basic', 'motor.small', 'battery.cell'] });
  });

  it('refuse a design with a forbidden part, and accept one with allowed parts only', () => {
    const r = room(limited());
    const before = r.match.sim.blueprints.all().length;
    r.send({ t: 'defineBlueprint', name: 'Gunner', parts: ['chassis.light', 'cpu.basic', 'motor.small', 'gun.light'] });
    r.send({ t: 'defineBlueprint', name: 'Heavy', parts: ['frame.large', 'cpu.basic'] });
    expect(r.match.sim.blueprints.all().length).toBe(before);
    r.send({ t: 'defineBlueprint', name: 'Runner', parts: ['chassis.light', 'cpu.basic', 'motor.small'] });
    expect(r.match.sim.blueprints.all().length).toBe(before + 1);
  });

  it('hold back the starter classes the level does not list: retired, and they cannot be brought back', () => {
    const r = room(limited());
    const wind = r.match.sim.blueprints.find(1, 'Wind Turbine')!;
    expect(wind.retired).toBe(true);
    expect(r.match.sim.blueprints.find(1, 'HQ')!.retired).toBe(false);
    r.send({ t: 'retireClass', blueprint: wind.id, retired: false });
    expect(wind.retired).toBe(true);
    // A retired class cannot be produced or placed.
    expect(() => r.match.sim.placeBlueprint(1, wind.id, 12, 12, [], false)).toThrow(/retired/);
  });

  it('list saved classes with forbidden parts as unavailable (not as errors), and load the rest', () => {
    const r = room(limited());
    r.send({
      t: 'loadDesigns',
      reason: 'session',
      merge: true,
      classes: [
        { name: 'Gunner', parts: ['chassis.light', 'cpu.basic', 'motor.small', 'gun.light'], program: '', retired: false },
        { name: 'Runner', parts: ['chassis.light', 'cpu.basic', 'motor.small'], program: '', retired: false },
      ],
    });
    const loaded = r.socket.messages.filter((m) => m.t === 'designsLoaded').at(-1)!;
    expect(loaded.unavailable).toEqual(['Gunner']);
    expect(loaded.errors).toEqual([]);
    expect(loaded.defined).toBe(1);
    expect(r.match.sim.blueprints.find(1, 'Gunner')).toBeUndefined();
  });

  it('do not limit the level own classes, which may use parts the player may not', () => {
    const r = room(limited({ chassis: ['frame.large'] }));
    expect(r.bp('Story')).toMatchObject({ origin: 'level', parts: PARTS });
    expect(r.match.sim.blueprints.forbiddenPart(1, PARTS)).toBe('chassis.light');
  });
});
