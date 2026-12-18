import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { TICK_RATE, TILE } from '@wst/engine';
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

/** A level with a player base, a scripted enemy with a named turret and a scout, and a far region. */
const base = {
  format: 'wst-level',
  version: 2,
  meta: { name: 'Settings' },
  terrain: { rows: Array.from({ length: 64 }, () => '0'.repeat(64)) },
  factions: [
    { slot: 1, name: 'You', kind: 'player', start: { type: 'base', x: 12, y: 12 }, matter: 500 },
    { slot: 2, name: 'Garrison', kind: 'scripted', start: { type: 'none' } },
  ],
  objects: [
    { type: 'unit', owner: 2, class: 'Laser Turret', x: 50, y: 50, name: 'Gate_Turret' },
    { type: 'unit', owner: 2, class: 'Scout', x: 56, y: 56, name: 'Raider' },
  ],
  regions: [{ name: 'Goal', x: 40, y: 8, w: 6, h: 6 }, { name: 'Home', x: 0, y: 0, w: 5, h: 5 }],
};

function play(extra: Record<string, unknown> = {}, wait = 12) {
  const parsed = readLevel('c', 'one', { ...base, ...extra } as unknown as Record<string, unknown>)!;
  const match = new Match({ mode: 'campaign', level: parsed.level });
  const socket = new FakeSocket();
  match.join(asSocket(socket));
  ticks(match, wait);
  const over = () => socket.messages.find((m) => m.t === 'matchOver') as { winner: number; winners?: number[] } | undefined;
  const ownedBy = (owner: number) => match.sim.unit.dense.filter((e) => match.sim.unit.f.owner[e] === owner);
  return { match, socket, over, ownedBy };
}

const wipe = (r: ReturnType<typeof play>, owner: number) => {
  for (const e of r.ownedBy(owner)) r.match.sim.destroyEntity(e);
  ticks(r.match, 10);
};

describe('unit cap', () => {
  it('reaches the client in the welcome, and refuses the next unit', () => {
    const r = play({ unitCap: 2 });
    expect(r.socket.messages.find((m) => m.t === 'welcome')?.unitCap).toBe(2);
    expect(r.match.sim.unitCap).toBe(2);
    const hq = r.ownedBy(1).find((e) => r.match.sim.productionQueue[e])!;
    const scout = r.match.sim.blueprints.find(1, 'Scout')!;
    r.socket.sent.length = 0;
    r.match.receive(asSocket(r.socket), { t: 'produce', building: hq, blueprint: scout.id });
    ticks(r.match, 1);
    expect(r.socket.messages.find((m) => m.t === 'error')?.message).toMatch(/Unit cap \(2\) reached/);
    expect(r.match.sim.productionQueue[hq]).toHaveLength(0);
  });

  it('is the game limit when the level does not set one, and then the next unit is accepted', () => {
    const r = play();
    expect(r.socket.messages.find((m) => m.t === 'welcome')?.unitCap).toBeUndefined();
    const hq = r.ownedBy(1).find((e) => r.match.sim.productionQueue[e])!;
    const scout = r.match.sim.blueprints.find(1, 'Scout')!;
    r.match.receive(asSocket(r.socket), { t: 'produce', building: hq, blueprint: scout.id });
    ticks(r.match, 1);
    expect(r.match.sim.productionQueue[hq]).toHaveLength(1);
  });
});

describe('victory presets', () => {
  it('eliminate: wins when every opposing faction has gone', () => {
    const r = play();
    expect(r.over()).toBeUndefined();
    wipe(r, 2);
    expect(r.over()?.winners ?? [r.over()?.winner]).toEqual([1]);
  });

  it('survive: wins when the time is up, not before', () => {
    const r = play({ victory: { type: 'survive', seconds: 8 } });
    ticks(r.match, 40);
    expect(r.over()).toBeUndefined();
    ticks(r.match, 8 * TICK_RATE);
    expect(r.over()?.winner).toBe(1);
  });

  it('survive: the enemy dying does not win it', () => {
    const r = play({ victory: { type: 'survive', seconds: 600 } });
    wipe(r, 2);
    expect(r.over()).toBeUndefined();
  });

  it('destroy-named: wins when every named object is gone', () => {
    const r = play({ victory: { type: 'destroy-named', names: ['Gate_Turret', 'Raider'] } });
    ticks(r.match, 10);
    const [turret, raider] = r.ownedBy(2);
    r.match.sim.destroyEntity(turret);
    ticks(r.match, 10);
    expect(r.over()).toBeUndefined();
    r.match.sim.destroyEntity(raider);
    ticks(r.match, 10);
    expect(r.over()?.winner).toBe(1);
  });

  it('reach-region: wins when a mobile unit of the player stands in the region', () => {
    const r = play({ victory: { type: 'reach-region', region: 'Goal' } });
    ticks(r.match, 10);
    expect(r.over()).toBeUndefined();
    const mobile = r.ownedBy(1).find((e) => !r.match.sim.stats(e).structure)!;
    r.match.sim.pos.f.x[mobile] = 42 * TILE + TILE / 2;
    r.match.sim.pos.f.y[mobile] = 10 * TILE + TILE / 2;
    ticks(r.match, 10);
    expect(r.over()?.winner).toBe(1);
  });

  it('script: nothing but the mission ends it', () => {
    const r = play({ victory: { type: 'script' } });
    wipe(r, 2);
    ticks(r.match, 20);
    expect(r.over()).toBeUndefined();
  });
});

describe('defeat presets', () => {
  it('eliminate: the player losing everything loses the level, and the opposition wins', () => {
    const r = play();
    wipe(r, 1);
    expect(r.over()?.winner).toBe(2);
  });

  it('survive: a time limit', () => {
    const r = play({ defeat: { type: 'survive', seconds: 5 }, victory: { type: 'script' } });
    ticks(r.match, 30);
    expect(r.over()).toBeUndefined();
    ticks(r.match, 40);
    expect(r.over()?.winner).toBe(2);
  });

  it('destroy-named: losing the thing to protect loses the level', () => {
    const r = play({ defeat: { type: 'destroy-named', names: ['Gate_Turret'] }, victory: { type: 'script' } });
    ticks(r.match, 10);
    expect(r.over()).toBeUndefined();
    r.match.sim.destroyEntity(r.ownedBy(2).find((e) => r.match.sim.stats(e).structure)!);
    ticks(r.match, 10);
    expect(r.over()?.winner).toBe(2);
  });

  it('reach-region: an opposing unit reaching the region loses the level; the player standing there does not', () => {
    const r = play({ defeat: { type: 'reach-region', region: 'Home' }, victory: { type: 'script' } });
    ticks(r.match, 10);
    expect(r.over()).toBeUndefined();
    const mine = r.ownedBy(1).find((e) => !r.match.sim.stats(e).structure)!;
    r.match.sim.pos.f.x[mine] = 2 * TILE + TILE / 2;
    r.match.sim.pos.f.y[mine] = 2 * TILE + TILE / 2;
    ticks(r.match, 10);
    expect(r.over()).toBeUndefined();
    const raider = r.ownedBy(2).find((e) => !r.match.sim.stats(e).structure)!;
    r.match.sim.pos.f.x[raider] = 2 * TILE + TILE / 2;
    r.match.sim.pos.f.y[raider] = 2 * TILE + TILE / 2;
    ticks(r.match, 10);
    expect(r.over()?.winner).toBe(2);
  });
});

describe('faction colours', () => {
  it('reach the client in the welcome by owner id', () => {
    const r = play({ factions: [{ slot: 1, name: 'You', kind: 'player', colour: 0x112233, start: { type: 'base', x: 12, y: 12 }, matter: 500 }, { slot: 2, name: 'Garrison', kind: 'scripted', colour: 0xaabbcc, start: { type: 'none' } }] });
    expect(r.socket.messages.find((m) => m.t === 'welcome')?.colours).toEqual({ 1: 0x112233, 2: 0xaabbcc });
  });
});
