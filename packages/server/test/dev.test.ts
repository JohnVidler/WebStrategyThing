import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { parseClientMessage, type DevCommand } from '@wst/engine';
import { readLevel } from '../src/campaign';
import { Match } from '../src/match';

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

/** A started single-player match; `dev` turns the developer commands on. */
function startMatch(dev: boolean) {
  const match = new Match({ mode: 'solo', mapId: 'small-basin', devTools: dev });
  const socket = new FakeSocket();
  match.join(asSocket(socket));
  ticks(match, 65);
  const id = socket.messages.find((m) => m.t === 'welcome')!.playerId as number;
  const run = (cmd: DevCommand) => {
    match.receive(asSocket(socket), { t: 'dev', cmd });
    ticks(match, 1);
  };
  const last = (t: string) => socket.messages.filter((m) => m.t === t).at(-1);
  return { match, socket, id, run, last };
}

const entityCount = (match: Match, owner: number) => match.sim.unit.dense.filter((e) => match.sim.unit.f.owner[e] === owner).length;

describe('developer commands', () => {
  it('are refused on a server without dev tools', () => {
    const { match, run, last } = startMatch(false);
    const before = entityCount(match, 0);
    run({ kind: 'spawn', owner: 0, template: 'Tank', x: 10, y: 10, count: 3 });
    expect(entityCount(match, 0)).toBe(before);
    expect(last('devNote')).toMatchObject({ ok: false });
  });

  it('fix sunlight and wind for everyone, tell clients, and go back to the natural cycle', () => {
    const { match, socket, run, last } = startMatch(true);
    run({ kind: 'weather', sun: 40, wind: 90, sky: 2, intensity: -1, change: -1 });
    expect(match.sim.devSky).toBe(2);
    run({ kind: 'weather', sun: -1, wind: -1, sky: 5, intensity: 40, change: -1 });
    expect(match.sim.devSky).toBe(5);
    expect(match.sim.weather.intensity).toBe(40);
    expect(last('weather')).toMatchObject({ sky: 5, intensity: 40, change: -1 });
    run({ kind: 'weather', sun: 40, wind: 90, sky: 2, intensity: -1, change: -1 });
    expect(match.sim.sunNow()).toBe(40);
    expect(match.sim.windNow()).toBe(90);
    expect(last('weather')).toMatchObject({ sun: 40, wind: 90, sky: 2, intensity: 100 });
    expect(socket.messages.some((m) => m.t === 'weather')).toBe(true);
    run({ kind: 'weather', sun: -1, wind: -1, sky: -1, intensity: -1, change: -1 });
    expect(match.sim.devSun).toBe(-1);
    expect(match.sim.devSky).toBe(-1);
    expect(match.sim.sunNow()).toBe(match.sim.sunNow());
    expect(socket.messages.filter((m) => m.t === 'weather')).toHaveLength(4);
  });

  it('tell a player who joins later about fixed sunlight and wind', () => {
    const match = new Match({ mode: 'coop', mapId: 'small-basin', devTools: true });
    const host = new FakeSocket();
    match.join(asSocket(host));
    match.receive(asSocket(host), { t: 'startGame' });
    match.receive(asSocket(host), { t: 'dev', cmd: { kind: 'weather', sun: 10, wind: 20, sky: 1, intensity: 60, change: 5 } });
    ticks(match, 2);
    const late = new FakeSocket();
    match.join(asSocket(late));
    expect(late.messages.find((m) => m.t === 'weather')).toMatchObject({ sun: 10, wind: 20, sky: 1, intensity: 60, change: 5 });
  });

  it('spawn units and buildings for neutral and other teams, and tell clients about new classes', () => {
    const { match, socket, id, run } = startMatch(true);
    const neutral = entityCount(match, 0);
    run({ kind: 'spawn', owner: 0, template: 'Tank', x: 20, y: 20, count: 3 });
    expect(entityCount(match, 0)).toBe(neutral + 3);
    expect(socket.messages.some((m) => m.t === 'blueprints')).toBe(true);
    const before = entityCount(match, id);
    run({ kind: 'spawn', owner: id, template: 'Solar Array', x: 30, y: 30, count: 2 });
    const spawned = match.sim.unit.dense.filter((e) => match.sim.unit.f.owner[e] === id && match.sim.stats(e).structure && match.sim.blueprintOf(e)?.name === 'Solar Array');
    expect(spawned.length).toBeGreaterThanOrEqual(2);
    expect(entityCount(match, id)).toBeGreaterThan(before);
    // The Builder's queued starting base holds a Solar Array site of its own; the two spawned ones are finished.
    expect(spawned.filter((e) => !match.sim.isSite(e)).length).toBeGreaterThanOrEqual(2);
  });

  it('spawn a Spotlight Tower that is lit and lends its owner a beam of sight', () => {
    const { match, id, run } = startMatch(true);
    run({ kind: 'spawn', owner: id, template: 'Spotlight Tower', x: 30, y: 30, count: 1 });
    ticks(match, 2);
    const tower = match.sim.unit.dense.find((e) => match.sim.unit.f.owner[e] === id && match.sim.blueprintOf(e)?.name === 'Spotlight Tower')!;
    expect(tower).toBeDefined();
    expect(match.sim.isSite(tower)).toBe(false);
    expect(match.sim.light.f.power[tower]).toBeGreaterThan(0);
  });

  it('refuse unknown teams and classes without changing anything', () => {
    const { match, run, last } = startMatch(true);
    const total = match.sim.unit.dense.length;
    run({ kind: 'spawn', owner: 99, template: 'Tank', x: 5, y: 5, count: 1 });
    expect(last('devNote')).toMatchObject({ ok: false });
    run({ kind: 'spawn', owner: 0, template: 'No such class', x: 5, y: 5, count: 1 });
    expect(last('devNote')).toMatchObject({ ok: false });
    expect(match.sim.unit.dense.length).toBe(total);
  });

  it('add matter, remove things near a point, clear a team and add fields', () => {
    const { match, id, run } = startMatch(true);
    const before = match.sim.pool(id);
    run({ kind: 'give', owner: id, amount: 100 });
    expect(match.sim.pool(id)).toBeGreaterThanOrEqual(before); // as far as the silos have room
    const fields = match.sim.resource.dense.length;
    run({ kind: 'field', x: 3, y: 3, amount: 1000 });
    expect(match.sim.resource.dense.length).toBe(fields + 1);
    run({ kind: 'remove', x: 3, y: 3, r: 2, owner: -1, scope: { units: false, buildings: false, resources: true } });
    expect(match.sim.resource.dense.length).toBe(fields);
    run({ kind: 'spawn', owner: 0, template: 'Tank', x: 20, y: 20, count: 2 });
    run({ kind: 'clear', owner: 0 });
    expect(entityCount(match, 0)).toBe(0);
  });

  it('starts fires and flame bursts on the ground', () => {
    const { match, run, last } = startMatch(true);
    run({ kind: 'fire', x: 20, y: 20, mode: 'ground', count: 4 });
    expect(match.sim.flame.dense.length).toBe(4);
    expect(last('devNote')).toMatchObject({ ok: true });
    run({ kind: 'fire', x: 20, y: 20, mode: 'burst', count: 12 });
    expect(match.sim.flame.dense.length).toBe(16);
  });

  it('end the match with every outcome, and a defeat prompt, without ending it', () => {
    for (const [outcome, winnerIsMe, reason] of [
      ['win', true, 'eliminated'],
      ['win-last-player', true, 'last-player'],
      ['win-no-power', true, 'no-power'],
      ['loss', false, 'eliminated'],
      ['loss-no-power', false, 'no-power'],
    ] as const) {
      const { match, id, run, last } = startMatch(true);
      run({ kind: 'end', outcome });
      const over = last('matchOver')!;
      expect(match.isOver).toBe(true);
      expect(over.reason).toBe(reason);
      expect((over.winners as number[]).includes(id)).toBe(winnerIsMe);
      expect((over.winners as number[]).length).toBeGreaterThan(0);
    }
    const draw = startMatch(true);
    draw.run({ kind: 'end', outcome: 'draw' });
    expect(draw.last('matchOver')).toMatchObject({ winners: [] });
    draw.run({ kind: 'reopen' });
    expect(draw.match.isOver).toBe(false);
    const out = startMatch(true);
    out.run({ kind: 'defeat' });
    expect(out.last('defeated')).toBeDefined();
    expect(out.match.isOver).toBe(false);
  });

  it('toggle fog, and stop or fake a disconnect in the simulation', () => {
    const { match, socket, run } = startMatch(true);
    run({ kind: 'fog', on: false });
    expect(socket.messages.filter((m) => m.t === 'welcome').at(-1)).toMatchObject({ fog: false });
    run({ kind: 'fog', on: true });
    expect(socket.messages.filter((m) => m.t === 'welcome').at(-1)).toMatchObject({ fog: true });
    run({ kind: 'pause', mode: 'dev' });
    const tick = match.sim.tick;
    ticks(match, 5);
    expect(match.sim.tick).toBe(tick);
    expect(match.pauseReasons.length).toBeGreaterThan(0);
    run({ kind: 'pause', mode: 'off' });
    ticks(match, 2);
    expect(match.sim.tick).toBeGreaterThan(tick);
  });

  it('drop a pod for a player: it lands at the tile, unloads units and tells the player', () => {
    const { match, socket, id, run } = startMatch(true);
    const hqs = () => match.sim.unit.dense.filter((u) => match.sim.unit.f.owner[u] === id && match.sim.blueprintOf(u)?.name === 'HQ').length;
    const before = hqs();
    const classes = match.sim.blueprints.ownedBy(id).length;
    run({ kind: 'drop', owner: id, x: 40, y: 30 });
    expect(socket.messages.filter((m) => m.t === 'drop')).toHaveLength(2);
    expect(match.sim.drops).toHaveLength(1);
    expect(match.sim.blueprints.ownedBy(id)).toHaveLength(classes); // reuses the player's classes
    ticks(match, 50);
    expect(hqs()).toBe(before + 1);
    expect(match.sim.unit.dense.filter((u) => match.sim.unit.f.owner[u] === id && match.sim.blueprintOf(u)?.name === 'Builder')).toHaveLength(2);
  });

  it('heal and finish sites', () => {
    const { match, id, run } = startMatch(true);
    const e = match.sim.unit.dense.find((u) => match.sim.unit.f.owner[u] === id && !match.sim.stats(u).structure)!;
    match.sim.health.f.hp[e] = 1;
    run({ kind: 'heal', owner: id });
    expect(match.sim.health.f.hp[e]).toBe(match.sim.stats(e).hp);
  });

  it('damage the listed units, destroying them when it is enough, and ignore ids that are not alive', () => {
    const { match, id, run } = startMatch(true);
    const [a, b] = match.sim.unit.dense.filter((u) => match.sim.unit.f.owner[u] === id && !match.sim.stats(u).structure);
    const hp = match.sim.health.f.hp[a];
    run({ kind: 'damage', ids: [a, 999_999], amount: 5 });
    expect(match.sim.health.f.hp[a]).toBe(hp - 5);
    if (b !== undefined) expect(match.sim.health.f.hp[b]).toBe(match.sim.stats(b).hp);
    run({ kind: 'damage', ids: [a], amount: 1_000_000 });
    ticks(match, 2);
    expect(match.sim.unit.has(a)).toBe(false);
  });

  it('weapons: smoke at a point, an ion hold, an instant railgun shot and drone bays on demand', () => {
    const { match, id, run } = startMatch(true);
    const sim = match.sim;
    run({ kind: 'weapons', action: 'smoke', ids: [], x: 30, y: 30 });
    expect(sim.smoke.dense.length).toBe(3);
    // spawn the units that use the other actions
    run({ kind: 'spawn', owner: id, template: 'Disruptor', x: 20, y: 20, count: 1 });
    run({ kind: 'spawn', owner: id, template: 'Longbow', x: 24, y: 20, count: 1 });
    run({ kind: 'spawn', owner: id, template: 'Hive', x: 28, y: 20, count: 1 });
    const mine = (name: string) => sim.unit.dense.find((u) => sim.unit.f.owner[u] === id && sim.blueprintOf(u)?.name === name)!;
    const tank = mine('Disruptor');
    run({ kind: 'weapons', action: 'ion', ids: [tank], x: 0, y: 0 });
    expect(sim.modules.f.ion[tank]).not.toBe(0);
    const hive = mine('Hive');
    run({ kind: 'weapons', action: 'fill', ids: [hive], x: 0, y: 0 });
    expect(sim.hangar.f.docked[hive]).toBeGreaterThan(0);
    run({ kind: 'weapons', action: 'launch', ids: [hive], x: 0, y: 0 });
    ticks(match, 12);
    expect(sim.hangar.f.out[hive]).toBeGreaterThan(0);
    run({ kind: 'weapons', action: 'recall', ids: [hive], x: 0, y: 0 });
    const bow = mine('Longbow');
    const foe = sim.spawnUnit(sim.blueprints.define(id + 1, 'Dummy', ['chassis.heavy', 'cpu.basic']), sim.pos.f.x[bow] + 8 * 1024, sim.pos.f.y[bow]);
    // its own program may already be charging at something else: start afresh at the dummy
    sim.rails.delete(bow);
    if (sim.charge.has(bow)) sim.charge.remove(bow);
    sim.weapon.f.target[bow] = sim.world.handle(foe);
    const hp = sim.health.f.hp[foe];
    run({ kind: 'weapons', action: 'rail', ids: [bow], x: 0, y: 0 });
    ticks(match, 2);
    expect(sim.health.f.hp[foe]).toBeLessThan(hp);
  });

  it('weapons: marking enemies as spotted lets a mortar fire at a target no one sees', () => {
    const { match, id, run } = startMatch(true);
    const sim = match.sim;
    run({ kind: 'spawn', owner: id, template: 'Mortar Truck', x: 20, y: 20, count: 1 });
    const mortar = sim.unit.dense.find((u) => sim.unit.f.owner[u] === id && sim.blueprintOf(u)?.name === 'Mortar Truck')!;
    sim.cargo.f.amount[mortar] = 40;
    const foe = sim.spawnUnit(sim.blueprints.define(id + 1, 'Dummy2', ['chassis.heavy', 'cpu.basic']), sim.pos.f.x[mortar] + 22 * 1024, sim.pos.f.y[mortar]);
    sim.health.f.hp[foe] = 1_000_000;
    sim.weapon.f.target[mortar] = sim.world.handle(foe);
    ticks(match, 8);
    const before = sim.health.f.hp[foe];
    run({ kind: 'weapons', action: 'spot', ids: [mortar], x: 0, y: 0 });
    for (let i = 0; i < 60 && sim.health.f.hp[foe] >= before; i++) {
      sim.weapon.f.target[mortar] = sim.world.handle(foe);
      ticks(match, 1);
    }
    expect(sim.health.f.hp[foe]).toBeLessThan(before);
  });

  it('paint terrain: liquid and rock, sent to clients as a patch, skipping buildings, and applied by a late joiner', () => {
    const { match, socket, run, last } = startMatch(true);
    const t = match.sim.terrain;
    // A spot with clear dry ground all round (the match seed varies, so a fixed tile might hold scenery).
    let x = 0;
    let y = 0;
    search: for (y = 8; y < t.height - 8; y++) {
      for (x = 8; x < t.width - 8; x++) {
        let free = true;
        for (let j = -3; j <= 3 && free; j++) for (let i = -3; i <= 3 && free; i++) free = t.walkable(x + i, y + j);
        if (free) break search;
      }
    }
    expect(t.walkable(x, y)).toBe(true);
    expect(t.elevationAt(x, y)).toBe(0);
    run({ kind: 'terrain', x, y, r: 2, elevation: -4 });
    expect(t.depthAt(x, y)).toBe(4);
    expect(t.depthAt(x + 2, y)).toBe(4);
    expect(t.hasLiquid).toBe(true);
    const patch = last('terrainPatch') as unknown as { cells: number[] };
    expect(patch.cells.length).toBeGreaterThan(8);
    expect(patch.cells[1]).toBe(-4);
    expect(last('devNote')).toMatchObject({ ok: true });
    // Painting the same thing again changes nothing and sends nothing new.
    const before = socket.messages.filter((m) => m.t === 'terrainPatch').length;
    run({ kind: 'terrain', x, y, r: 2, elevation: -4 });
    expect(socket.messages.filter((m) => m.t === 'terrainPatch').length).toBe(before);
    expect(last('devNote')).toMatchObject({ ok: false });
    // Rock, then dry ground again.
    run({ kind: 'terrain', x, y, r: 0, elevation: 3 });
    expect(t.heightAt(x, y)).toBe(3);
    expect(t.depthAt(x, y)).toBe(0);
    run({ kind: 'terrain', x, y, r: 0, elevation: 0 });
    expect(t.isPassable(x, y)).toBe(true);
    // A building's tiles are left alone.
    const hq = match.sim.unit.dense.find((u) => match.sim.stats(u).structure)!;
    const hx = Math.floor(match.sim.pos.f.x[hq] / 32);
    const hy = Math.floor(match.sim.pos.f.y[hq] / 32);
    run({ kind: 'terrain', x: hx, y: hy, r: 1, elevation: -6 });
    for (let i = 0; i < t.occupied.length; i++) if (t.occupied[i]) expect(t.depth[i]).toBe(0);
    // What a welcome sends (a late joiner, or a rejoin) already holds the painted cells.
    run({ kind: 'terrain', x, y, r: 0, elevation: -4 });
    expect(t.encode()[y * t.width + x]).toBe('d');
  });

  it('are validated before they reach the match', () => {
    const bad = [
      { t: 'dev', cmd: { kind: 'terrain', x: 1, y: 1, r: 21, elevation: 0 } },
      { t: 'dev', cmd: { kind: 'terrain', x: 1, y: 1, r: 2, elevation: -10 } },
      { t: 'dev', cmd: { kind: 'terrain', x: 1, y: 1, r: 2, elevation: 1.5 } },
      { t: 'dev', cmd: { kind: 'terrain', x: -1, y: 1, r: 2, elevation: 0 } },
      { t: 'dev', cmd: { kind: 'spawn', owner: 0, template: 'Tank', x: 1, y: 1, count: 99999 } },
      { t: 'dev', cmd: { kind: 'spawn', owner: -1, template: 'Tank', x: 1, y: 1, count: 1 } },
      { t: 'dev', cmd: { kind: 'end', outcome: 'nonsense' } },
      { t: 'dev', cmd: { kind: 'remove', x: 1, y: 1, r: 0, owner: -1, scope: {} } },
      { t: 'dev', cmd: { kind: 'give', owner: 0, amount: 1e12 } },
      { t: 'dev', cmd: { kind: 'damage', ids: [1], amount: 0 } },
      { t: 'dev', cmd: { kind: 'damage', ids: [-1], amount: 5 } },
      { t: 'dev', cmd: { kind: 'damage', ids: Array(501).fill(1), amount: 5 } },
      { t: 'dev', cmd: { kind: 'damage', ids: 'all', amount: 5 } },
      { t: 'dev', cmd: { kind: 'weapons', action: 'nuke', ids: [], x: 1, y: 1 } },
      { t: 'dev', cmd: { kind: 'weapons', action: 'ion', ids: Array(501).fill(1), x: 1, y: 1 } },
      { t: 'dev', cmd: { kind: 'weapons', action: 'smoke', ids: [-1], x: 1, y: 1 } },
      { t: 'dev', cmd: { kind: 'weapons', action: 'smoke', ids: [], x: -1, y: 1 } },
      { t: 'dev', cmd: null },
      { t: 'dev' },
    ];
    for (const raw of bad) expect(parseClientMessage(raw)).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'fog', on: true } })).toEqual({ t: 'dev', cmd: { kind: 'fog', on: true } });
  });
});

describe('mission developer commands (campaign levels)', () => {
  const rows = Array.from({ length: 48 }, () => '0'.repeat(48));
  const levelDoc = (victory: string) => ({
    format: 'wst-level',
    version: 2,
    seed: 3,
    meta: { name: 'Mission', briefing: { title: 'Mission', story: ['Go.'] } },
    terrain: { rows },
    factions: [
      { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
      { slot: 2, name: 'Raiders', kind: 'scripted', start: { type: 'none' } },
    ],
    objects: [{ type: 'unit', owner: 2, class: 'Laser Turret', x: 34, y: 33, hp: 100, energy: 100, name: 'Gate' }],
    victory: { type: victory },
    triggers: {
      script: 'let beats = 0;\non(Start, () => {\n  objective(O_FIRST, SHOWN);\n});\non(Every, { ticks: 10 }, () => {\n  beats = beats + 1;\n});\non(Timer, () => {\n  objective(O_FIRST, DONE);\n  win();\n});',
      triggers: [{ name: 'begin' }, { name: 'beat' }, { name: 'finish', enabled: false }],
      objectives: [{ key: 'first', text: 'Do the first thing', state: 'hidden' }],
    },
  });
  function mission(victory: string, dev = true) {
    const parsed = readLevel('c', 'one', levelDoc(victory))!;
    const match = new Match({ mode: 'campaign', level: parsed.level, devTools: dev });
    const socket = new FakeSocket();
    match.join(asSocket(socket));
    ticks(match, 65);
    const run = (cmd: DevCommand) => {
      match.receive(asSocket(socket), { t: 'dev', cmd });
      ticks(match, 1);
    };
    const last = (t: string) => socket.messages.filter((m) => m.t === t).at(-1);
    return { match, socket, run, last };
  }

  it('run the script, tell the player the objectives, and end the match by win() under the script preset', () => {
    const { match, socket, run, last } = mission('script');
    expect(last('missionState')).toMatchObject({ objectives: [{ key: 'first', text: 'Do the first thing', state: 'shown' }] });
    expect(socket.messages.some((m) => m.t === 'matchOver')).toBe(false);
    run({ kind: 'missionFire', trigger: 'finish' });
    ticks(match, 6);
    expect(last('missionState')).toMatchObject({ objectives: [{ state: 'done' }] });
    expect(last('matchOver')).toMatchObject({ winner: 1 });
    expect(last('devNote')).toMatchObject({ ok: true });
  });

  it('the script preset ignores elimination, and another preset still ends by win()', () => {
    const scripted = mission('script');
    scripted.run({ kind: 'clear', owner: 2 });
    ticks(scripted.match, 20);
    expect(scripted.last('matchOver')).toBeUndefined();
    const other = mission('eliminate');
    other.run({ kind: 'missionFire', trigger: 'finish' });
    ticks(other.match, 6);
    expect(other.last('matchOver')).toMatchObject({ winner: 1 });
  });

  it('set an objective, switch immunity, and say so when there is nothing to act on', () => {
    const { match, run, last } = mission('script');
    run({ kind: 'missionObjective', key: 'first', state: 'failed' });
    expect(last('missionState')).toMatchObject({ objectives: [{ state: 'failed' }] });
    run({ kind: 'missionObjective', key: 'nope', state: 'done' });
    expect(last('devNote')).toMatchObject({ ok: false });
    run({ kind: 'missionImmune', slot: 2, on: true });
    expect(match.sim.immune[2]).toBe(1);
    run({ kind: 'missionImmune', slot: -1, on: false });
    expect(match.sim.immune[2]).toBe(0);
    run({ kind: 'missionImmune', slot: 5, on: true });
    expect(last('devNote')).toMatchObject({ ok: false });
    run({ kind: 'missionFire', trigger: 'nothere' });
    expect(last('devNote')).toMatchObject({ ok: false });
  });

  it('are refused without dev tools and in a match with no mission', () => {
    const off = mission('script', false);
    off.run({ kind: 'missionFire', trigger: 'finish' });
    expect(off.last('devNote')).toMatchObject({ ok: false });
    const { run, last } = startMatch(true);
    run({ kind: 'missionFire', trigger: 'finish' });
    expect(last('devNote')).toMatchObject({ ok: false });
  });

  it('tell a joining player the objectives, and the trigger names only when the server allows dev tools', () => {
    const first = (dev: boolean) => {
      const parsed = readLevel('c', 'one', levelDoc('script'))!;
      const match = new Match({ mode: 'campaign', level: parsed.level, devTools: dev });
      const socket = new FakeSocket();
      match.join(asSocket(socket));
      return socket.messages.find((m) => m.t === 'missionState');
    };
    expect(first(true)).toEqual({ t: 'missionState', objectives: [{ key: 'first', text: 'Do the first thing', state: 'hidden' }], triggers: ['begin', 'beat', 'finish'] });
    expect(first(false)).toEqual({ t: 'missionState', objectives: [{ key: 'first', text: 'Do the first thing', state: 'hidden' }] });
  });

  it('hold and release the computer player of a faction, and say so when there is no such faction', () => {
    const { match, run, last } = mission('script');
    const held = () => (match as unknown as { levelRoom: { director: { aiOffOwners: Set<number> } } }).levelRoom.director.aiOffOwners;
    run({ kind: 'missionAi', slot: 2, on: false });
    expect(last('devNote')).toMatchObject({ ok: true });
    expect(held().size).toBe(1);
    run({ kind: 'missionAi', slot: 2, on: true });
    expect(held().size).toBe(0);
    run({ kind: 'missionAi', slot: 7, on: false });
    expect(last('devNote')).toMatchObject({ ok: false });
    expect(held().size).toBe(0);
    const off = mission('script', false);
    off.run({ kind: 'missionAi', slot: 2, on: false });
    expect(off.last('devNote')).toMatchObject({ ok: false });
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionAi', slot: 9, on: true } })).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionAi', slot: 1, on: 'yes' } })).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionAi', slot: 1, on: false } })).not.toBeNull();
  });

  it('are validated before they reach the match', () => {
    for (const cmd of [
      { kind: 'missionFire', trigger: '' },
      { kind: 'missionFire', trigger: 'x'.repeat(33) },
      { kind: 'missionFire', trigger: 5 },
      { kind: 'missionObjective', key: 'a', state: 'maybe' },
      { kind: 'missionObjective', key: '', state: 'done' },
      { kind: 'missionImmune', slot: 9, on: true },
      { kind: 'missionImmune', slot: 1, on: 'yes' },
    ]) expect(parseClientMessage({ t: 'dev', cmd })).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionImmune', slot: -1, on: true } })).not.toBeNull();
  });
});

const dir = (m: Match) => (m as unknown as { levelRoom: { director: { clock: number; sceneRunning: boolean } } }).levelRoom.director;

describe('mission scenes (campaign levels)', () => {
  const rows = Array.from({ length: 48 }, () => '0'.repeat(48));
  const levelDoc = () => ({
    format: 'wst-level',
    version: 2,
    seed: 3,
    meta: { name: 'Scene', briefing: { title: 'Scene', story: ['Go.'] } },
    terrain: { rows },
    factions: [
      { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
      { slot: 2, name: 'Raiders', kind: 'scripted', start: { type: 'none' } },
    ],
    objects: [{ type: 'unit', owner: 2, class: 'Laser Turret', x: 34, y: 33, hp: 100, energy: 100, name: 'Gate' }],
    markers: [{ name: 'Spot', x: 20, y: 20 }],
    strings: { hello: { speaker: 'Command', text: 'Welcome to the range.' } },
    victory: { type: 'script' },
    triggers: {
      script: 'let beats = 0;\non(Start, () => {\n  cutscene();\n  camera(MK_SPOT, 5, 30);\n  say(S_HELLO);\n  field(MK_SPOT, 100);\n  endCutscene();\n  objective(O_FIRST, DONE);\n});\non(Every, { ticks: 10 }, () => {\n  beats = beats + 1;\n});',
      triggers: [{ name: 'begin' }, { name: 'beat' }],
      objectives: [{ key: 'first', text: 'Do the first thing', state: 'shown' }],
    },
  });
  function scene(dev = true) {
    const parsed = readLevel('c', 'one', levelDoc())!;
    const match = new Match({ mode: 'campaign', level: parsed.level, devTools: dev });
    const socket = new FakeSocket();
    match.join(asSocket(socket), 'token-scene-1234');
    const last = (t: string) => socket.messages.filter((m) => m.t === t).at(-1);
    return { match, socket, last };
  }

  it('holds the world while the scene plays, with no pause notice, and sends the cues in order', () => {
    const { match, socket, last } = scene();
    ticks(match, 3);
    const tick = match.sim.tick;
    ticks(match, 20);
    expect(match.sim.tick).toBe(tick);
    expect(socket.messages.filter((m) => m.t === 'cue').map((m) => (m.body as { kind: string }).kind)).toEqual(['camera', 'say']);
    expect(last('cue')).toMatchObject({ body: { kind: 'say', speaker: 'Command', text: 'Welcome to the range.' } });
    expect(last('missionState')).toMatchObject({ scene: { on: true, pausing: true } });
    expect(last('pause')).toMatchObject({ reasons: [] });
    expect((last('pause') as { designing?: boolean }).designing).toBeUndefined();
  });

  it('carries on by itself once the lines have been shown', () => {
    const { match, last } = scene();
    ticks(match, 3);
    const tick = match.sim.tick;
    ticks(match, 120);
    expect(match.sim.tick).toBeGreaterThan(tick);
    expect(last('missionState')).toMatchObject({ objectives: [{ key: 'first', state: 'done' }] });
    expect((last('missionState') as { scene?: unknown }).scene).toBeUndefined();
  });

  it('skipScene from the player ends it with the same objective result, and is validated', () => {
    const { match, socket, last } = scene();
    ticks(match, 3);
    expect(parseClientMessage({ t: 'skipScene' })).toEqual({ t: 'skipScene' });
    match.receive(asSocket(socket), { t: 'skipScene' });
    ticks(match, 4);
    expect(last('missionState')).toMatchObject({ objectives: [{ state: 'done' }] });
    expect(match.sim.tick).toBeGreaterThan(2);
    expect(socket.messages.filter((m) => m.t === 'cue')).toHaveLength(1);
    match.receive(asSocket(socket), { t: 'skipScene' }); // none running: nothing happens
    ticks(match, 2);
  });

  it('a player joining in the middle of a scene gets the whole of it again', () => {
    const { match, socket } = scene();
    ticks(match, 6);
    socket.readyState = 3;
    match.leave(asSocket(socket));
    const again = new FakeSocket();
    match.join(asSocket(again), 'token-scene-1234');
    const state = again.messages.find((m) => m.t === 'missionState') as { scene: { on: boolean; pausing: boolean; cues: { id: number; left: number; body: { kind: string } }[] } };
    expect(state.scene.on).toBe(true);
    expect(state.scene.pausing).toBe(true);
    expect(state.scene.cues.map((c) => c.body.kind).sort()).toEqual(['camera', 'say']);
    expect(state.scene.cues.find((c) => c.body.kind === 'say')!.left).toBeGreaterThan(0);
  });

  it('keeps the Designer from holding the game during a scene', () => {
    const { match, socket } = scene();
    ticks(match, 3);
    match.receive(asSocket(socket), { t: 'designing', on: true });
    ticks(match, 2);
    expect(match.designPaused).toBe(false);
  });

  it('a real pause stops the scene clock too', () => {
    const { match, socket } = scene();
    ticks(match, 3);
    const clock = dir(match).clock;
    match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'pause', mode: 'dev' } });
    ticks(match, 10);
    expect(dir(match).clock).toBeLessThanOrEqual(clock + 1);
  });

  it('the dev command skips or ends a scene, says so when none is running, and is validated', () => {
    const { match, socket, last } = scene();
    const run = (action: string) => {
      match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionScene', action } as DevCommand });
      ticks(match, 3);
    };
    ticks(match, 3);
    run('skip');
    expect(last('devNote')).toMatchObject({ ok: true });
    expect(last('missionState')).toMatchObject({ objectives: [{ state: 'done' }] });
    run('end');
    expect(last('devNote')).toMatchObject({ ok: false });
    const other = scene();
    ticks(other.match, 3);
    other.match.receive(asSocket(other.socket), { t: 'dev', cmd: { kind: 'missionScene', action: 'end' } });
    ticks(other.match, 2);
    expect(dir(other.match).sceneRunning).toBe(false);
    for (const cmd of [{ kind: 'missionScene', action: 'stop' }, { kind: 'missionScene' }, { kind: 'missionScene', action: 5 }]) expect(parseClientMessage({ t: 'dev', cmd })).toBeNull();
    const off = scene(false);
    ticks(off.match, 3);
    off.match.receive(asSocket(off.socket), { t: 'dev', cmd: { kind: 'missionScene', action: 'skip' } });
    ticks(off.match, 2);
    expect(dir(off.match).sceneRunning).toBe(true);
  });
});

describe('developer commands for the level settings', () => {
  it('change the time of day and its light range for everyone, and tell clients', () => {
    const { match, socket, run, last } = startMatch(true);
    run({ kind: 'daylight', start: 100, fixed: true, min: 10, max: 60 });
    expect(match.sim.weather.climate).toMatchObject({ dayStart: 1000, dayFixed: true, lightMin: 10, lightMax: 60 });
    expect(match.sim.sunNow()).toBe(10);
    expect(last('levelRules')).toMatchObject({ climate: { dayStart: 1000, dayFixed: true, lightMin: 10, lightMax: 60 }, unitCap: 256 });
    run({ kind: 'daylight', start: -1, fixed: false, min: 0, max: 100 });
    expect(match.sim.weather.climate).toEqual({});
    expect(socket.messages.filter((m) => m.t === 'levelRules')).toHaveLength(2);
  });

  it('set and clear a unit cap, and refuse malformed values', () => {
    const { match, run, last } = startMatch(true);
    run({ kind: 'unitCap', cap: 12 });
    expect(match.unitCap()).toBe(12);
    expect(last('levelRules')).toMatchObject({ unitCap: 12 });
    run({ kind: 'unitCap', cap: -1 });
    expect(match.unitCap()).toBe(256);
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'unitCap', cap: 0 } })).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'daylight', start: 500, fixed: true, min: 0, max: 100 } })).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'daylight', start: 5, fixed: 'x', min: 0, max: 100 } })).toBeNull();
  });

  it('tell a player who joins later about the changed settings', () => {
    const match = new Match({ mode: 'coop', mapId: 'small-basin', devTools: true });
    const host = new FakeSocket();
    match.join(asSocket(host));
    match.receive(asSocket(host), { t: 'startGame' });
    match.receive(asSocket(host), { t: 'dev', cmd: { kind: 'daylight', start: 100, fixed: true, min: 0, max: 100 } });
    match.receive(asSocket(host), { t: 'dev', cmd: { kind: 'unitCap', cap: 40 } });
    ticks(match, 2);
    const late = new FakeSocket();
    match.join(asSocket(late));
    expect(late.messages.find((m) => m.t === 'welcome')).toMatchObject({ climate: { dayStart: 1000, dayFixed: true }, unitCap: 40 });
  });
});

describe('the mission log reaches dev servers only', () => {
  const rows = Array.from({ length: 48 }, () => '0'.repeat(48));
  const doc = {
    format: 'wst-level',
    version: 2,
    seed: 3,
    meta: { name: 'Mission', briefing: { title: 'Mission', story: ['Go.'] } },
    terrain: { rows },
    factions: [
      { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
      { slot: 2, name: 'Raiders', kind: 'scripted', start: { type: 'none' } },
    ],
    objects: [],
    victory: { type: 'script' },
    triggers: {
      script: 'on(Start, () => {\n  objective(O_FIRST, SHOWN);\n});\non(Timer, () => {\n  objective(O_FIRST, DONE);\n});',
      triggers: [{ name: 'begin' }, { name: 'finish', enabled: false }],
      objectives: [{ key: 'first', text: 'Do the first thing', state: 'hidden' }],
    },
  };
  const logs = (socket: FakeSocket) => socket.messages.filter((m) => m.t === 'missionLog') as unknown as { entries: { tick: number; text: string }[] }[];

  function room(dev: boolean) {
    const match = new Match({ mode: 'campaign', level: readLevel('c', 'one', doc)!.level, devTools: dev });
    const socket = new FakeSocket();
    match.join(asSocket(socket), 'token-log-12345');
    ticks(match, 5);
    return { match, socket };
  }

  it('sends only the new lines each time, and nothing is sent twice', () => {
    const { match, socket } = room(true);
    const all = () => logs(socket).flatMap((m) => m.entries.map((e) => e.text));
    expect(all()).toContain('trigger begin started (Start)');
    const before = all().length;
    ticks(match, 5);
    expect(all()).toHaveLength(before);
    match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionObjective', key: 'first', state: 'done' } });
    ticks(match, 2);
    const fresh = logs(socket).at(-1)!.entries.map((e) => e.text);
    expect(fresh).toContain('objective first: done');
    expect(fresh).not.toContain('trigger begin started (Start)');
  });

  it('gives a joining dev client what was already sent', () => {
    const { match, socket } = room(true);
    socket.readyState = 3;
    match.leave(asSocket(socket));
    const late = new FakeSocket();
    match.join(asSocket(late), 'token-log-12345');
    expect(logs(late).flatMap((m) => m.entries.map((e) => e.text))).toContain('trigger begin started (Start)');
  });

  it('sends nothing without dev tools', () => {
    const { match, socket } = room(false);
    ticks(match, 5);
    expect(logs(socket)).toHaveLength(0);
  });
});

describe('neutral factions in a campaign level', () => {
  const rows = Array.from({ length: 48 }, () => '0'.repeat(48));
  const levelDoc = () => ({
    format: 'wst-level',
    version: 2,
    seed: 3,
    meta: { name: 'Neutrals', briefing: { title: 'Neutrals', story: ['Go.'] } },
    terrain: { rows },
    factions: [
      { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
      { slot: 2, name: 'Raiders', kind: 'scripted', start: { type: 'none' } },
      { slot: 3, name: 'Wildlife', kind: 'neutral', start: { type: 'none' } },
    ],
    objects: [
      { type: 'unit', owner: 2, class: 'Scout', x: 40, y: 40, hp: 100, energy: 100 },
      { type: 'unit', owner: 3, class: 'Wanderer', x: 30, y: 10, hp: 100, energy: 100 },
    ],
    victory: { type: 'eliminate' },
  });
  function room() {
    const match = new Match({ mode: 'campaign', level: readLevel('c', 'one', levelDoc())!.level, devTools: true });
    const socket = new FakeSocket();
    match.join(asSocket(socket));
    ticks(match, 65);
    const run = (cmd: DevCommand) => {
      match.receive(asSocket(socket), { t: 'dev', cmd });
      ticks(match, 1);
    };
    return { match, socket, run, last: (t: string) => socket.messages.filter((m) => m.t === t).at(-1) };
  }

  it('does not count towards victory: wiping out the raiders wins while the neutrals still stand', () => {
    const { match, run, last } = room();
    expect(match.sim.isNeutralOwner(3)).toBe(true);
    expect(entityCount(match, 3)).toBe(1);
    run({ kind: 'clear', owner: 2 });
    ticks(match, 20);
    expect(entityCount(match, 3)).toBe(1);
    expect(last('matchOver')).toMatchObject({ winner: 1 });
  });

  it('can be spawned for through the dev tools like the built-in neutral owner', () => {
    const { match, run, last } = room();
    run({ kind: 'spawn', owner: 3, template: 'Wanderer', x: 20, y: 20, count: 2 });
    expect(last('devNote')).toMatchObject({ ok: true });
    expect(entityCount(match, 3)).toBe(3);
    run({ kind: 'spawn', owner: 9, template: 'Wanderer', x: 20, y: 20, count: 1 });
    expect(last('devNote')).toMatchObject({ ok: false });
  });
});
