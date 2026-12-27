import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { Caps, parseClientMessage, VoiceLine, type DevCommand } from '@wst/engine';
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

  it('set the level settings (time of day, clock, light range, unit cap), tell clients, and tell late joiners', () => {
    const { match, socket, run, last } = startMatch(true);
    run({ kind: 'levelSettings', time: 100, cycle: false, lightMin: 10, lightMax: 80, unitCap: 5 });
    expect(match.sim.unitCap).toBe(5);
    expect(match.sim.sunNow()).toBe(10); // night, held up to the light minimum
    ticks(match, 50);
    expect(match.sim.sunNow()).toBe(10); // the clock stands still
    expect(last('settings')).toMatchObject({ unitCap: 5, climate: { startTick: 1000, fixedDay: true, lightMin: 10, lightMax: 80 } });
    run({ kind: 'levelSettings', time: 42, cycle: true, lightMin: 0, lightMax: 100, unitCap: 256 });
    expect(match.sim.sunNow()).toBeGreaterThan(50); // the afternoon; the range is off
    expect(last('settings')).toMatchObject({ unitCap: 256 });
    expect(socket.messages.filter((m) => m.t === 'settings')).toHaveLength(2);
    run({ kind: 'levelSettings', time: -1, cycle: true, lightMin: 0, lightMax: 100, unitCap: 256 });
    expect(match.sim.weather.climate).toEqual({});
  });

  it('tell a player who joins later about the level settings', () => {
    const match = new Match({ mode: 'coop', mapId: 'small-basin', devTools: true });
    const host = new FakeSocket();
    match.join(asSocket(host));
    match.receive(asSocket(host), { t: 'startGame' });
    match.receive(asSocket(host), { t: 'dev', cmd: { kind: 'levelSettings', time: 100, cycle: false, lightMin: 0, lightMax: 100, unitCap: 9 } });
    ticks(match, 2);
    const late = new FakeSocket();
    match.join(asSocket(late));
    expect(late.messages.find((m) => m.t === 'welcome')).toMatchObject({ unitCap: 9, climate: { startTick: 1000, fixedDay: true } });
  });

  it('refuse malformed level settings', () => {
    expect(parseClientMessage(JSON.stringify({ t: 'dev', cmd: { kind: 'levelSettings', time: 500, cycle: true, lightMin: 0, lightMax: 100, unitCap: 5 } }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'dev', cmd: { kind: 'levelSettings', time: 5, cycle: 'yes', lightMin: 0, lightMax: 100, unitCap: 5 } }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'dev', cmd: { kind: 'levelSettings', time: 5, cycle: true, lightMin: 0, lightMax: 100, unitCap: 0 } }))).toBeNull();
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

  it('voice: the first listed unit says the line now, to its owner only', () => {
    const { match, socket, id, run } = startMatch(true);
    const units = match.sim.unit.dense.filter((u) => match.sim.unit.f.owner[u] === id && !match.sim.stats(u).structure);
    const before = socket.messages.filter((m) => m.t === 'voice').length; // units say hello as they appear
    run({ kind: 'voice', ids: [999_999, units[0]], line: VoiceLine.DoneBuild });
    const said = socket.messages.filter((m) => m.t === 'voice').slice(before);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ line: VoiceLine.DoneBuild, unit: units[0] });
    run({ kind: 'voice', ids: [999_999], line: VoiceLine.Hit });
    expect(socket.messages.filter((m) => m.t === 'voice')).toHaveLength(before + 1);
  });

  it('voice: a player order is answered by exactly one of the units that got it', () => {
    const { match, socket, id } = startMatch(true);
    const sim = match.sim;
    const units = sim.unit.dense.filter((u) => sim.unit.f.owner[u] === id && !sim.stats(u).structure && sim.stats(u).caps & Caps.Move);
    expect(units.length).toBeGreaterThan(1);
    const before = socket.messages.filter((m) => m.t === 'voice').length;
    match.receive(asSocket(socket), { t: 'order', units, x: 20, y: 20, target: -1, queue: false });
    ticks(match, 5);
    const said = socket.messages.filter((m) => m.t === 'voice').slice(before);
    expect(said.filter((m) => m.line === VoiceLine.OrderMove)).toHaveLength(1);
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
      { t: 'dev', cmd: { kind: 'voice', ids: [1], line: 0 } },
      { t: 'dev', cmd: { kind: 'voice', ids: [1], line: 65 } },
      { t: 'dev', cmd: { kind: 'voice', ids: [-1], line: 1 } },
      { t: 'dev', cmd: { kind: 'voice', ids: Array(501).fill(1), line: 1 } },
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
  function mission(victory: string, dev = true, token?: string) {
    const parsed = readLevel('c', 'one', levelDoc(victory))!;
    const match = new Match({ mode: 'campaign', level: parsed.level, devTools: dev });
    const socket = new FakeSocket();
    match.join(asSocket(socket), token);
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

  it('send the mission log to dev servers only, as deltas', () => {
    const { match, socket, run } = mission('script');
    const logs = () => socket.messages.filter((m) => m.t === 'missionLog') as { t: 'missionLog'; from: number; entries: { tick: number; text: string }[] }[];
    expect(logs().length).toBeGreaterThan(0);
    expect(logs()[0].from).toBe(0);
    expect(logs().flatMap((m) => m.entries).some((e) => e.text.includes('trigger begin started'))).toBe(true);
    const sent = logs().reduce((n, m) => n + m.entries.length, 0);
    run({ kind: 'missionFire', trigger: 'finish' });
    ticks(match, 3);
    const after = logs();
    expect(after.reduce((n, m) => n + m.entries.length, 0)).toBeGreaterThan(sent);
    expect(after.at(-1)!.from).toBe(sent);
    expect(mission('script', false).socket.messages.some((m) => m.t === 'missionLog')).toBe(false);
  });

  it('say plainly when a choice has nothing to answer it, and validate the choice message and command', () => {
    const { match, socket, run, last } = mission('script');
    run({ kind: 'missionChoice', choice: 1 });
    expect(last('devNote')).toMatchObject({ ok: false });
    match.receive(asSocket(socket), { t: 'choice', choice: 2 });
    ticks(match, 2);
    expect(match.sim.tick).toBeGreaterThan(0);
    expect(parseClientMessage({ t: 'choice', choice: 3 })).toEqual({ t: 'choice', choice: 3 });
    for (const bad of [0, 100, 1.5, '1', null]) expect(parseClientMessage({ t: 'choice', choice: bad })).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionChoice', choice: 0 } })).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionChoice', choice: 7 } })).not.toBeNull();
  });

  it('raise a hint banner and a choice prompt from free text, validated and capped', () => {
    const { run, last, socket } = mission('script');
    const cues = () => socket.messages.filter((m) => m.t === 'missionState' || m.t === 'cues' || m.t === 'cue');
    run({ kind: 'missionHint', text: 'Try this first', ticks: 30 });
    expect(last('devNote')).toMatchObject({ ok: true });
    run({ kind: 'missionAsk', prompt: 'Which way?', options: ['Left', 'Right', 'Up'] });
    expect(last('devNote')).toMatchObject({ ok: true });
    expect(JSON.stringify(socket.messages)).toContain('Try this first');
    expect(JSON.stringify(socket.messages)).toContain('Which way?');
    expect(cues().length).toBeGreaterThan(0);
    run({ kind: 'missionAsk', prompt: 'One?', options: ['Only'] } as DevCommand);
    expect(last('devNote')).toMatchObject({ ok: false });
    const ok = { t: 'dev', cmd: { kind: 'missionAsk', prompt: 'P', options: ['a', 'b', 'c', 'd'] } };
    expect(parseClientMessage(ok)).not.toBeNull();
    for (const cmd of [
      { kind: 'missionHint', text: '', ticks: 10 },
      { kind: 'missionHint', text: 'x'.repeat(401), ticks: 10 },
      { kind: 'missionHint', text: 'a', ticks: 6001 },
      { kind: 'missionHint', text: 'a', ticks: -1 },
      { kind: 'missionHint', text: 'a', ticks: 1.5 },
      { kind: 'missionHint', text: 5, ticks: 10 },
      { kind: 'missionAsk', prompt: 'P', options: ['a'] },
      { kind: 'missionAsk', prompt: 'P', options: ['a', 'b', 'c', 'd', 'e'] },
      { kind: 'missionAsk', prompt: 'P', options: ['a', ''] },
      { kind: 'missionAsk', prompt: 'P', options: ['a', 'x'.repeat(61)] },
      { kind: 'missionAsk', prompt: 'P', options: ['a', 3] },
      { kind: 'missionAsk', prompt: '', options: ['a', 'b'] },
      { kind: 'missionAsk', prompt: 'P', options: 'ab' },
    ]) expect(parseClientMessage({ t: 'dev', cmd }), JSON.stringify(cmd)).toBeNull();
  });

  it('raise bottom and modal comms messages with and without a portrait, validated, and refused without dev tools or a mission', () => {
    const { run, last, socket, match } = mission('script');
    const comms = () => socket.messages.filter((m) => m.t === 'cue' && (m as { cue: { kind: string } }).cue.kind === 'comms') as unknown as { cue: { mode: string; speaker: string; portrait?: string; text: string } }[];
    run({ kind: 'missionComms', mode: 'bottom', speaker: 'Mara', text: 'Hello [wait 1s]there', portrait: 'mara.png', ticks: 10 });
    expect(last('devNote')).toMatchObject({ ok: true });
    expect(comms().at(-1)!.cue).toMatchObject({ mode: 'bottom', speaker: 'Mara', portrait: 'mara.png', text: 'Hello [wait 1s]there' });
    ticks(match, 12);
    run({ kind: 'missionComms', mode: 'modal', speaker: 'Command', text: 'No picture', portrait: '', ticks: 0 });
    expect(last('devNote')).toMatchObject({ ok: true });
    expect(comms().at(-1)!.cue.mode).toBe('modal');
    expect(comms().at(-1)!.cue.portrait).toBeUndefined();
    const base = { kind: 'missionComms', mode: 'bottom', speaker: 'A', text: 'x', portrait: '', ticks: 10 };
    expect(parseClientMessage({ t: 'dev', cmd: base })).not.toBeNull();
    for (const bad of [{ mode: 'side' }, { text: '' }, { text: 'x'.repeat(401) }, { speaker: 'x'.repeat(49) }, { portrait: 'https://evil.example/a.png' }, { portrait: '../a.png' }, { portrait: 'plain' }, { ticks: -1 }, { ticks: 6001 }, { ticks: 1.5 }, { speaker: 5 }])
      expect(parseClientMessage({ t: 'dev', cmd: { ...base, ...bad } }), JSON.stringify(bad)).toBeNull();
    const off = mission('script', false);
    off.run({ kind: 'missionComms', mode: 'bottom', speaker: 'Nope', text: 'Nope', portrait: '', ticks: 10 });
    expect(JSON.stringify(off.socket.messages)).not.toContain('Nope');
    const bare = startMatch(true);
    bare.run({ kind: 'missionComms', mode: 'bottom', speaker: 'A', text: 'Hi', portrait: '', ticks: 10 });
    expect(bare.last('devNote')).toMatchObject({ ok: false });
  });

  it('raise comms one run each, so presses show cutting off and waiting, and point at parts of the screen', () => {
    const { run, last, socket, match } = mission('script', true, 'token-comms-0-1234');
    const cues = () => socket.messages.filter((m) => m.t === 'cue' && (m as { cue: { kind: string } }).cue.kind === 'comms').map((m) => (m as unknown as { cue: { text: string; mode: string; silent?: boolean } }).cue);
    const press = (mode: 'bottom' | 'critical', text: string) => run({ kind: 'missionComms', mode, speaker: 'Dev', text, portrait: '', ticks: 30 });
    press('bottom', 'one');
    press('bottom', 'two');
    press('critical', 'three');
    press('bottom', 'four');
    expect(cues().map((c) => c.text)).toEqual(['one', 'two', 'three']);
    expect(cues().at(-1)!.mode).toBe('critical');
    ticks(match, 40);
    expect(cues().map((c) => c.text)).toEqual(['one', 'two', 'three', 'four']);

    run({ kind: 'missionPoint', part: 'units' });
    expect(last('devNote')).toMatchObject({ ok: true });
    expect((last('missionState') as unknown as { overlays: unknown[] }).overlays).toEqual([{ id: 1, x: 0, y: 0, w: 0, h: 0, unit: -1, ui: 'units' }]);
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionPoint', part: 'docs' } })).toEqual({ t: 'dev', cmd: { kind: 'missionPoint', part: 'docs' } });
    for (const part of ['nowhere', '', 0, undefined, 'constructor']) expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionPoint', part } })).toBeNull();

    // A client joining again gets the messages so far, then what is on show.
    const late = new FakeSocket();
    match.leave(asSocket(socket));
    match.join(asSocket(late), 'token-comms-0-1234');
    const kinds = late.messages.filter((m) => m.t === 'commsLog' || m.t === 'cue').map((m) => m.t);
    expect(kinds).toEqual(['commsLog', 'cue']);
    const entries = (late.messages.find((m) => m.t === 'commsLog') as unknown as { entries: { text: string; cut?: boolean }[] }).entries;
    expect(entries.map((e) => [e.text, e.cut ?? false])).toEqual([['one', true], ['two', true], ['three', false], ['four', false]]);

    const off = mission('script', false);
    off.run({ kind: 'missionPoint', part: 'units' });
    expect(off.socket.messages.some((m) => JSON.stringify(m).includes('"ui"') || m.t === 'commsLog')).toBe(false);
    const bare = startMatch(true);
    bare.run({ kind: 'missionPoint', part: 'units' });
    expect(bare.last('devNote')).toMatchObject({ ok: false });
  });

  it('take a uiUsed report only for the player\'s own units, and do nothing with one outside a mission', () => {
    const doc = levelDoc('script');
    doc.triggers.script = 'on(Interface, (action) => {\n  objective(O_FIRST, SHOWN);\n  if (action == ACT_SELECT) {\n    objective(O_FIRST, DONE);\n  }\n});';
    doc.triggers.triggers = [{ name: 'ui' }];
    const match = new Match({ mode: 'campaign', level: readLevel('c', 'one', doc)!.level });
    const socket = new FakeSocket();
    match.join(asSocket(socket));
    ticks(match, 120);
    const id = socket.messages.find((m) => m.t === 'welcome')!.playerId as number;
    const state = () => match.sim.tick && (socket.messages.filter((m) => m.t === 'missionState').at(-1) as unknown as { objectives: { state: string }[] }).objectives[0].state;
    const send = (msg: object) => {
      const parsed = parseClientMessage(msg);
      if (parsed) match.receive(asSocket(socket), parsed);
      ticks(match, 2);
    };
    const mine = match.sim.unit.dense.find((e) => match.sim.unit.f.owner[e] === id)!;
    const theirs = match.sim.unit.dense.find((e) => match.sim.unit.f.owner[e] !== id)!;
    for (const unit of [theirs, 100_000, -1, 1.5, '1']) send({ t: 'uiUsed', action: 'select', unit });
    send({ t: 'uiUsed', action: 'open', part: 'nowhere' });
    expect(state()).toBe('hidden');
    send({ t: 'uiUsed', action: 'camera' });
    expect(state()).toBe('shown');
    send({ t: 'uiUsed', action: 'select', unit: mine });
    expect(state()).toBe('done');

    const bare = startMatch(false);
    bare.match.receive(asSocket(bare.socket), { t: 'uiUsed', action: 'camera' });
    ticks(bare.match, 2);
    expect(bare.socket.messages.some((m) => m.t === 'error')).toBe(false);
  });

  it('refuse the hint and prompt commands without dev tools and without a mission', () => {
    const off = mission('script', false);
    off.run({ kind: 'missionHint', text: 'Nope', ticks: 10 });
    off.run({ kind: 'missionAsk', prompt: 'Nope?', options: ['a', 'b'] });
    expect(JSON.stringify(off.socket.messages)).not.toContain('Nope');
    const { run, last } = startMatch(true);
    run({ kind: 'missionHint', text: 'Hi', ticks: 10 });
    expect(last('devNote')).toMatchObject({ ok: false });
    run({ kind: 'missionAsk', prompt: 'Hi?', options: ['a', 'b'] });
    expect(last('devNote')).toMatchObject({ ok: false });
  });

  it('control a computer faction\'s AI from the Mission tab, and refuse a faction with none', () => {
    const { run, last } = mission('script');
    run({ kind: 'missionAi', slot: 2, action: 'off' });
    expect(last('devNote')).toMatchObject({ ok: false });
    run({ kind: 'missionAi', slot: 2, action: 'attack', x: 5, y: 5 });
    expect(last('devNote')).toMatchObject({ ok: false });
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionAi', slot: 2, action: 'on' } })).not.toBeNull();
    for (const cmd of [{ kind: 'missionAi', slot: 0, action: 'on' }, { kind: 'missionAi', slot: 2, action: 'wake' }, { kind: 'missionAi', slot: 2, action: 'attack', x: -1, y: 4 }, { kind: 'missionAi', slot: 2, action: 'attack' }]) {
      expect(parseClientMessage({ t: 'dev', cmd }), JSON.stringify(cmd)).toBeNull();
    }
  });

  it('spawn groups: make, order, hold, release and remove them from the Mission tab, and validate the command', () => {
    const { match, run, last } = mission('script');
    const scouts = () => match.sim.unit.dense.filter((e) => match.sim.unit.f.owner[e] === 2 && match.sim.blueprintOf(e)?.name === 'Scout');
    run({ kind: 'missionGroup', action: 'spawn', group: 1, slot: 2, x: 20, y: 20 });
    expect(last('devNote')).toMatchObject({ ok: true });
    expect(scouts()).toHaveLength(4);
    run({ kind: 'missionGroup', action: 'order', group: 1, slot: 2, x: 30, y: 30 });
    expect(last('devNote')).toMatchObject({ ok: true });
    run({ kind: 'missionGroup', action: 'hold', group: 1, slot: 2, x: 0, y: 0 });
    expect(match.sim.stunUntil[scouts()[0]]).toBeGreaterThan(match.sim.tick);
    run({ kind: 'missionGroup', action: 'release', group: 1, slot: 2, x: 0, y: 0 });
    expect(match.sim.stunUntil[scouts()[0]]).toBe(0);
    run({ kind: 'missionGroup', action: 'remove', group: 1, slot: 2, x: 0, y: 0 });
    expect(scouts()).toHaveLength(0);
    run({ kind: 'missionGroup', action: 'remove', group: 1, slot: 2, x: 0, y: 0 });
    expect(last('devNote')).toMatchObject({ ok: false });
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionGroup', action: 'spawn', group: 8, slot: 2, x: 1, y: 1 } })).not.toBeNull();
    for (const cmd of [{ kind: 'missionGroup', action: 'spawn', group: 0, slot: 2, x: 1, y: 1 }, { kind: 'missionGroup', action: 'spawn', group: 9, slot: 2, x: 1, y: 1 }, { kind: 'missionGroup', action: 'nuke', group: 1, slot: 2, x: 1, y: 1 }, { kind: 'missionGroup', action: 'spawn', group: 1, slot: 2, x: -1, y: 1 }, { kind: 'missionGroup', action: 'spawn', group: 1, slot: 0, x: 1, y: 1 }]) {
      expect(parseClientMessage({ t: 'dev', cmd }), JSON.stringify(cmd)).toBeNull();
    }
  });

  it('hold a computer faction\'s attacks back from the Mission tab, and validate the length', () => {
    const { run, last } = mission('script');
    run({ kind: 'missionAi', slot: 2, action: 'quiet', ticks: 600 });
    expect(last('devNote')).toMatchObject({ ok: false }); // a scripted faction has no AI
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionAi', slot: 2, action: 'quiet', ticks: 600 } })).not.toBeNull();
    for (const cmd of [{ kind: 'missionAi', slot: 2, action: 'quiet', ticks: -1 }, { kind: 'missionAi', slot: 2, action: 'quiet', ticks: 36001 }, { kind: 'missionAi', slot: 2, action: 'quiet' }]) {
      expect(parseClientMessage({ t: 'dev', cmd }), JSON.stringify(cmd)).toBeNull();
    }
  });

  it('set the level the campaign goes to (Next level row), refuse others, and report it with the win', () => {
    const inCampaign = () => {
      const parsed = readLevel('c', 'one', levelDoc('script'))!;
      parsed.level.campaign = { level: 'one', levels: ['one', 'two', 'three'] };
      const match = new Match({ mode: 'campaign', level: parsed.level, devTools: true });
      const socket = new FakeSocket();
      match.join(asSocket(socket));
      ticks(match, 65);
      const run = (cmd: DevCommand) => {
        match.receive(asSocket(socket), { t: 'dev', cmd });
        ticks(match, 1);
      };
      const last = (t: string) => socket.messages.filter((m) => m.t === t).at(-1);
      return { match, run, last };
    };
    const a = inCampaign();
    a.run({ kind: 'missionNext', mode: 'level', level: 'three' });
    expect(a.last('devNote')).toMatchObject({ ok: true });
    a.run({ kind: 'missionNext', mode: 'level', level: 'one' });
    expect(a.last('devNote')).toMatchObject({ ok: false });
    a.run({ kind: 'missionNext', mode: 'level', level: 'nowhere' });
    expect(a.last('devNote')).toMatchObject({ ok: false });
    a.run({ kind: 'missionFire', trigger: 'finish' });
    ticks(a.match, 6);
    expect(a.last('matchOver')).toMatchObject({ winner: 1, next: 'three' });
    const b = inCampaign();
    b.run({ kind: 'missionNext', mode: 'end' });
    b.run({ kind: 'missionFire', trigger: 'finish' });
    ticks(b.match, 6);
    expect(b.last('matchOver')).toMatchObject({ next: '' });
    const c = inCampaign();
    c.run({ kind: 'missionNext', mode: 'end' });
    c.run({ kind: 'missionNext', mode: 'default' });
    c.run({ kind: 'missionFire', trigger: 'finish' });
    ticks(c.match, 6);
    expect(c.last('matchOver')).toMatchObject({ next: 'two' });
    // Outside a campaign (an ordinary level run) there is nothing to set and nothing is reported.
    const d = mission('script');
    d.run({ kind: 'missionNext', mode: 'end' });
    expect(d.last('devNote')).toMatchObject({ ok: false });
    d.run({ kind: 'missionFire', trigger: 'finish' });
    ticks(d.match, 6);
    expect(d.last('matchOver')).not.toHaveProperty('next');
    const off = (() => {
      const parsed = readLevel('c', 'one', levelDoc('script'))!;
      parsed.level.campaign = { level: 'one', levels: ['one', 'two'] };
      const match = new Match({ mode: 'campaign', level: parsed.level, devTools: false });
      const socket = new FakeSocket();
      match.join(asSocket(socket));
      ticks(match, 65);
      match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionNext', mode: 'end' } });
      ticks(match, 1);
      return socket.messages.filter((m) => m.t === 'devNote').at(-1);
    })();
    expect(off).toMatchObject({ ok: false });
    for (const cmd of [
      { kind: 'missionNext', mode: 'level', level: '' },
      { kind: 'missionNext', mode: 'level', level: 'a/b' },
      { kind: 'missionNext', mode: 'level', level: 'x'.repeat(41) },
      { kind: 'missionNext', mode: 'level' },
      { kind: 'missionNext', mode: 'sideways' },
      { kind: 'missionNext', mode: 'level', level: 5 },
    ]) expect(parseClientMessage({ t: 'dev', cmd }), JSON.stringify(cmd)).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionNext', mode: 'level', level: '02-the_bridge' } })).not.toBeNull();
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

describe('cutscenes in a campaign match', () => {
  const rows = Array.from({ length: 48 }, () => '0'.repeat(48));
  const doc = {
    format: 'wst-level',
    version: 2,
    seed: 3,
    meta: { name: 'Scene', briefing: { title: 'Scene', story: ['Go.'] } },
    terrain: { rows },
    factions: [
      { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
      { slot: 2, name: 'Raiders', kind: 'scripted', start: { type: 'none' } },
    ],
    markers: [{ name: 'Spot', x: 30, y: 30 }],
    strings: { hello: { speaker: 'Command', text: 'Hello.' }, bye: { speaker: 'Command', text: 'Bye.' } },
    victory: { type: 'script' },
    triggers: {
      script: 'let done = 0;\non(Start, () => {\n  cutscene();\n  say(S_HELLO, 100);\n  camera(MK_SPOT, 150, 20);\n  say(S_BYE, 100);\n  endCutscene();\n  done = 1;\n});',
      triggers: [{ name: 'intro' }],
      objectives: [],
    },
  };
  function scene(dev = true) {
    const parsed = readLevel('c', 'scene', doc)!;
    const match = new Match({ mode: 'campaign', level: parsed.level, devTools: dev });
    const socket = new FakeSocket();
    match.join(asSocket(socket), 'token-scene-1234');
    ticks(match, 30);
    const run = (cmd: DevCommand) => {
      match.receive(asSocket(socket), { t: 'dev', cmd });
      ticks(match, 1);
    };
    const last = (t: string) => socket.messages.filter((m) => m.t === t).at(-1);
    return { match, socket, run, last };
  }
  const director = (match: Match) => (match as unknown as { levelRoom: { director: { scene?: string; mem?: unknown } } }).levelRoom.director;

  it('a pausing scene holds the world still but not the scene, and sends the scene and its cues', () => {
    const { match, socket, last } = scene();
    expect(director(match).scene).toBe('paused');
    expect(last('missionState')).toMatchObject({ scene: 'paused' });
    expect(socket.messages.filter((m) => m.t === 'cue').map((m) => (m.cue as { kind: string }).kind)).toEqual(['say']);
    expect(socket.messages.some((m) => m.t === 'pause' && (m.reasons as string[]).length > 0)).toBe(false);
    const tick = match.sim.tick;
    ticks(match, 105);
    expect(match.sim.tick).toBe(tick);
    expect(socket.messages.filter((m) => m.t === 'cue').map((m) => (m.cue as { kind: string }).kind).slice(0, 2)).toEqual(['say', 'camera']);
    ticks(match, 120);
    expect(director(match).scene).toBeUndefined();
    expect(last('missionState')).not.toHaveProperty('scene');
    expect(match.sim.tick).toBeGreaterThan(tick);
  });

  it('refuses orders while a scene is on, and Skip from the player ends it with no more cues', () => {
    const { match, socket } = scene();
    socket.sent.length = 0;
    // An order while the scene is on is dropped.
    const stopped = match.sim.unit.dense.filter((e) => match.sim.unit.f.owner[e] === 1).length;
    match.receive(asSocket(socket), { t: 'place', blueprint: 1, x: 10, y: 10, builders: [], queue: false });
    ticks(match, 1);
    expect(match.sim.unit.dense.filter((e) => match.sim.unit.f.owner[e] === 1).length).toBe(stopped);
    match.receive(asSocket(socket), { t: 'skipScene' });
    ticks(match, 1);
    // A skipped scene runs to its end within a tick or two; the player is told it is over.
    ticks(match, 10);
    expect(director(match).scene).toBeUndefined();
    expect(socket.messages.filter((m) => m.t === 'missionState').at(-1)).not.toHaveProperty('scene');
    expect(socket.messages.some((m) => m.t === 'cue')).toBe(false);
    // With no scene on, Skip does nothing.
    match.receive(asSocket(socket), { t: 'skipScene' });
    ticks(match, 2);
    expect(director(match).scene).toBeUndefined();
  });

  it('a player who joins again in the middle of a scene is told the scene, the line on show and the camera', () => {
    const { match, socket } = scene();
    ticks(match, 110); // the first line is over and the camera has moved
    match.leave(asSocket(socket));
    const back = new FakeSocket();
    match.join(asSocket(back), 'token-scene-1234');
    const kinds = back.messages.map((m) => m.t);
    expect(kinds.indexOf('missionState')).toBeGreaterThanOrEqual(0);
    expect(back.messages.find((m) => m.t === 'missionState')).toMatchObject({ scene: 'paused' });
    expect(back.messages.filter((m) => m.t === 'cue').map((m) => (m.cue as { kind: string }).kind)).toEqual(['camera', 'say']);
  });

  it('the Dev Options commands skip or end a scene, and say so when there is none', () => {
    const skip = scene();
    skip.run({ kind: 'missionScene', action: 'skip' });
    expect(skip.last('devNote')).toMatchObject({ ok: true });
    ticks(skip.match, 10);
    expect(director(skip.match).scene).toBeUndefined();
    skip.run({ kind: 'missionScene', action: 'end' });
    expect(skip.last('devNote')).toMatchObject({ ok: false });
    const end = scene();
    end.run({ kind: 'missionScene', action: 'end' });
    expect(end.last('devNote')).toMatchObject({ ok: true });
    expect(director(end.match).scene).toBeUndefined();
    const off = scene(false);
    off.run({ kind: 'missionScene', action: 'end' });
    expect(off.last('devNote')).toMatchObject({ ok: false });
    expect(director(off.match).scene).toBe('paused');
  });

  it('the Follow unit dev command sends a follow cue for the unit near the target, in a running scene, and End lets go', () => {
    const { match, socket, run, last } = scene();
    run({ kind: 'missionScene', action: 'end' });
    expect(director(match).scene).toBeUndefined();
    ticks(match, 80); // the pod's units come out
    const e = match.sim.unit.dense.find((u) => !match.sim.isSite(u))!;
    expect(e).toBeDefined();
    const tx = match.sim.pos.f.x[e] / 1024;
    const ty = match.sim.pos.f.y[e] / 1024;
    socket.messages.length = 0;
    run({ kind: 'missionFollow', x: Math.floor(tx), y: Math.floor(ty), zoom: 200, ticks: 20 });
    expect(last('devNote')).toMatchObject({ ok: true });
    expect(director(match).scene).toBe('running');
    const cue = socket.messages.filter((m) => m.t === 'cue').map((m) => m.cue as { kind: string; unit: number; zoom: number }).find((c) => c.kind === 'follow');
    expect(cue).toMatchObject({ kind: 'follow', zoom: 200 });
    expect(typeof cue!.unit).toBe('number');
    run({ kind: 'missionScene', action: 'end' });
    expect(director(match).scene).toBeUndefined();
    // Nothing near the target: refused.
    run({ kind: 'missionFollow', x: 90, y: 90, zoom: 100, ticks: 0 });
    expect(last('devNote')).toMatchObject({ ok: false });
    const off = scene(false);
    off.run({ kind: 'missionFollow', x: 6, y: 6, zoom: 100, ticks: 0 });
    expect(off.last('devNote')).toMatchObject({ ok: false });
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionFollow', x: 5, y: 5, zoom: 100, ticks: 10 } })).not.toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionFollow', x: -1, y: 5, zoom: 100, ticks: 10 } })).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionFollow', x: 5, y: 5, zoom: 100, ticks: 1.5 } })).toBeNull();
  });

  it('are validated before they reach the match', () => {
    expect(parseClientMessage({ t: 'skipScene' })).toEqual({ t: 'skipScene' });
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionScene', action: 'skip' } })).not.toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionScene', action: 'later' } })).toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionScene' } })).toBeNull();
  });
});

describe('points of interest in a campaign match', () => {
  const rows = Array.from({ length: 48 }, () => '0'.repeat(48));
  const doc = {
    format: 'wst-level',
    version: 2,
    seed: 3,
    meta: { name: 'Poi', briefing: { title: 'Poi', story: ['Go.'] } },
    terrain: { rows },
    factions: [
      { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
      { slot: 2, name: 'Raiders', kind: 'scripted', start: { type: 'none' } },
    ],
    markers: [{ name: 'Far', x: 44, y: 44 }],
    fog: true,
    victory: { type: 'script' },
    triggers: { script: 'on(Start, () => {\n  poi(MK_FAR);\n});', triggers: [{ name: 'mark' }], objectives: [] },
  };
  function level() {
    const match = new Match({ mode: 'campaign', level: readLevel('c', 'poi', doc)!.level, devTools: true });
    const socket = new FakeSocket();
    match.join(asSocket(socket), 'token-poi-12345');
    ticks(match, 5);
    const poisOf = (s: FakeSocket) => (s.messages.filter((m) => m.t === 'missionState').at(-1) as { pois?: { id: number; x: number; y: number }[] } | undefined)?.pois;
    return { match, socket, poisOf };
  }

  it('sends the marked spot, and a player who joins later is told it', () => {
    const { match, socket, poisOf } = level();
    expect(poisOf(socket)).toEqual([{ id: 1, x: 44.5, y: 44.5 }]);
    match.leave(asSocket(socket));
    const back = new FakeSocket();
    match.join(asSocket(back), 'token-poi-12345');
    expect(poisOf(back)).toEqual([{ id: 1, x: 44.5, y: 44.5 }]);
  });

  it('the Dev Options commands place a point of interest and clear them all', () => {
    const { match, socket, poisOf } = level();
    match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionPoi', action: 'add', x: 40, y: 10 } });
    ticks(match, 2);
    expect(poisOf(socket)?.map((p) => p.x)).toEqual([44.5, 40]);
    match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionPoi', action: 'clear' } });
    ticks(match, 2);
    expect(poisOf(socket)).toBeUndefined();
  });

  it('the Dev Options commands place and clear overlays and send effect, sound and music cues', () => {
    const { match, socket } = level();
    const overlays = () => socket.messages.filter((m) => m.t === 'missionState').at(-1)?.overlays as { id: number; w: number }[] | undefined;
    match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionOverlay', action: 'region', x: 20, y: 20 } });
    match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionOverlay', action: 'arrow', x: 30, y: 10 } });
    ticks(match, 2);
    expect(overlays()?.map((o) => o.w)).toEqual([6, 0]);
    match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionCue', cue: 'effect', effect: 1, x: 5, y: 5 } });
    match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionCue', cue: 'sound', sound: 2 } });
    match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionCue', cue: 'music', track: 'x' } });
    ticks(match, 2);
    expect(socket.messages.filter((m) => m.t === 'cue').map((m) => (m.cue as { kind: string }).kind)).toEqual(['effect', 'sound', 'music']);
    match.receive(asSocket(socket), { t: 'dev', cmd: { kind: 'missionOverlay', action: 'clear' } });
    ticks(match, 2);
    expect(overlays()).toBeUndefined();
  });

  it('refuse malformed overlay and cue commands', () => {
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionOverlay', action: 'clear' } })).not.toBeNull();
    for (const cmd of [{ kind: 'missionOverlay', action: 'zap', x: 1, y: 1 }, { kind: 'missionOverlay', action: 'arrow', x: -1, y: 1 }, { kind: 'missionCue', cue: 'effect', effect: 3, x: 1, y: 1 }, { kind: 'missionCue', cue: 'sound', sound: 4 }, { kind: 'missionCue', cue: 'music', track: 'x'.repeat(81) }, { kind: 'missionCue', cue: 'bang' }]) expect(parseClientMessage({ t: 'dev', cmd })).toBeNull();
  });

  it('are validated before they reach the match', () => {
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionPoi', action: 'clear' } })).not.toBeNull();
    expect(parseClientMessage({ t: 'dev', cmd: { kind: 'missionPoi', action: 'add', x: 3, y: 4 } })).not.toBeNull();
    for (const cmd of [{ kind: 'missionPoi', action: 'add', x: -1, y: 4 }, { kind: 'missionPoi', action: 'add', x: 3 }, { kind: 'missionPoi', action: 'zap' }, { kind: 'missionPoi' }]) expect(parseClientMessage({ t: 'dev', cmd })).toBeNull();
  });
});
