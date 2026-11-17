import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { BASE_LAYOUT, DROP_LAND_TICKS, DROP_MATTER_MARGIN, DROP_UNLOCK_TICKS, HQ_CLASS, SMALL_STORAGE_CLASS } from '@wst/engine';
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

function solo() {
  const match = new Match({ mode: 'solo', mapId: 'small-basin' });
  const socket = new FakeSocket();
  match.join(asSocket(socket));
  ticks(match, 1);
  const id = socket.messages.find((m) => m.t === 'welcome')!.playerId as number;
  const mine = () => match.sim.unit.dense.filter((e) => match.sim.unit.f.owner[e] === id);
  const named = (name: string) => mine().filter((e) => match.sim.blueprintOf(e)?.name === name);
  return { match, socket, id, mine, named };
}

describe('the drop-in start', () => {
  it('starts with nothing on the map and tells the player where the pod lands', () => {
    const { match, socket, mine } = solo();
    expect(mine()).toHaveLength(0);
    const drop = socket.messages.find((m) => m.t === 'drop')!;
    expect(drop).toBeDefined();
    expect(drop.land).toBeGreaterThan(drop.start as number);
    expect(drop.unlock).toBe((drop.start as number) + DROP_LAND_TICKS + DROP_UNLOCK_TICKS);
    expect(match.sim.drops).toHaveLength(1);
  });

  it('lands the HQ, then unloads a Builder, two Harvesters and two Scouts', () => {
    const { match, mine, named } = solo();
    ticks(match, DROP_LAND_TICKS - 2);
    expect(mine()).toHaveLength(0);
    ticks(match, 4);
    expect(named('HQ')).toHaveLength(1);
    expect(mine().filter((e) => match.sim.motion.has(e))).toHaveLength(0);
    ticks(match, 20);
    expect(named('Builder')).toHaveLength(1);
    expect(named('Harvester')).toHaveLength(2);
    expect(named('Scout')).toHaveLength(2);
  });

  it('gives the HQ the matter the queued buildings cost (and a margin), and the Builder a site for each; the battery pack lands charged', () => {
    const { match, id, mine } = solo();
    ticks(match, DROP_LAND_TICKS + 20);
    const sites = mine().filter((e) => match.sim.isSite(e));
    expect(sites).toHaveLength(BASE_LAYOUT.filter((e) => e.cls !== HQ_CLASS && e.cls !== SMALL_STORAGE_CLASS).length);
    const cost = sites.reduce((sum, e) => sum + match.sim.stats(e).cost, 0);
    // Nothing is paid until builders work, so the pool still holds all of it.
    expect(match.sim.pool(id)).toBeGreaterThanOrEqual(cost);
    expect(match.sim.pool(id)).toBeLessThanOrEqual(Math.ceil(cost * (1 + DROP_MATTER_MARGIN)) + 10);
    const storage = mine().find((e) => match.sim.blueprintOf(e)?.name === SMALL_STORAGE_CLASS.name)!;
    expect(match.sim.isSite(storage)).toBe(false);
    expect(match.sim.energy.f.amount[storage]).toBeGreaterThan(match.sim.stats(storage).energyCapacity * 0.4);
  });

  it('builds the whole starting base on its own, without running out of matter', () => {
    const { match, mine } = solo();
    ticks(match, 1500);
    expect(mine().filter((e) => match.sim.isSite(e))).toHaveLength(0);
    expect(mine().filter((e) => match.sim.stats(e).structure)).toHaveLength(BASE_LAYOUT.length);
  });

  it('ignores orders until the units are out, then obeys them', () => {
    const { match, socket, mine, named } = solo();
    ticks(match, DROP_LAND_TICKS + 20);
    const scout = named('Scout')[0];
    expect(match.sim.tasks[scout]?.count ?? 0).toBe(0);
    match.receive(asSocket(socket), { t: 'order', units: [scout], x: 30, y: 30, target: -1, queue: false });
    ticks(match, 1);
    expect(match.sim.tasks[scout]?.count ?? 0).toBe(0);
    ticks(match, DROP_UNLOCK_TICKS);
    match.receive(asSocket(socket), { t: 'order', units: [scout], x: 30, y: 30, target: -1, queue: false });
    ticks(match, 1);
    expect(match.sim.tasks[scout]?.count ?? 0).toBeGreaterThan(0);
    expect(match.sim.drops).toHaveLength(0);
    expect(mine().length).toBeGreaterThan(5);
  });

  it('sends the pod again to a player who reconnects while it is coming down', () => {
    const { match, socket } = solo();
    ticks(match, 5);
    const before = socket.messages.filter((m) => m.t === 'drop').length;
    (match as unknown as { rejoin(s: WebSocket, p: unknown): void }).rejoin(asSocket(socket), [...match['players'].values()][0]);
    expect(socket.messages.filter((m) => m.t === 'drop').length).toBe(before + 1);
  });
});
