import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { ROUTE_WAYPOINTS, TaskType, TILE } from '@wst/engine';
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
  /** Every route told so far, oldest first. */
  get routes(): number[][] {
    return this.sent.filter((d): d is string => typeof d === 'string').map((d) => JSON.parse(d) as { t: string; updates: number[][] }).filter((m) => m.t === 'routes').flatMap((m) => m.updates);
  }
}
const asSocket = (s: FakeSocket) => s as unknown as WebSocket;
const ticks = (match: Match, n: number) => {
  for (let i = 0; i < n; i++) (match as unknown as { tick(): void }).tick();
};

function start() {
  const match = new Match({ mode: 'solo', mapId: 'small-basin' });
  const socket = new FakeSocket();
  match.join(asSocket(socket), 'a-token-for-this-test');
  ticks(match, 80);
  const { sim } = match;
  const id = (JSON.parse(socket.sent.find((d): d is string => typeof d === 'string' && d.includes('"welcome"'))!) as { playerId: number }).playerId;
  const unit = sim.unit.dense.find((u) => sim.unit.f.owner[u] === id && !sim.stats(u).structure && !sim.stats(u).flying && sim.stats(u).speed > 0)!;
  return { match, socket, sim, id, unit };
}

describe('routes', () => {
  it('tells the owner the next waypoints when they change, and when the unit stops', () => {
    const { match, socket, sim, id, unit } = start();
    sim.halt(unit);
    ticks(match, 1);
    const before = socket.routes.length;
    const tx = sim.tileX(sim.pos.f.x[unit]), ty = sim.tileY(sim.pos.f.y[unit]);
    const goal = sim.terrain.nearestWalkable(tx + 8, ty + 8, 10)!;
    sim.setDestination(unit, goal[0] * TILE + TILE / 2, goal[1] * TILE + TILE / 2);
    const path = sim.paths[unit]!;
    const first = [unit, path.length > ROUTE_WAYPOINTS * 2 ? 1 : 0, ...path.slice(0, ROUTE_WAYPOINTS * 2)];
    const told = (match as unknown as { collectRouteUpdates(): Map<number, number[][]> }).collectRouteUpdates().get(id)!;
    expect(told.find((u) => u[0] === unit)).toEqual(first);
    // Nothing new: nothing is told again.
    expect((match as unknown as { collectRouteUpdates(): Map<number, number[][]> }).collectRouteUpdates().size).toBe(0);
    sim.halt(unit);
    ticks(match, 1);
    expect(socket.routes.slice(before).filter((u) => u[0] === unit).at(-1)?.slice(0, 2)).toEqual([unit, 0]);
  });

  it('tells nobody else', () => {
    const { match, socket, sim, id } = start();
    ticks(match, 300);
    expect(socket.routes.length).toBeGreaterThan(0);
    const foreign = new Set(sim.unit.dense.filter((u) => sim.unit.f.owner[u] !== id));
    for (const [e] of socket.routes) expect(foreign.has(e)).toBe(false);
  });

  it('tells a returning player again', () => {
    const { match, socket, sim, unit } = start();
    const goal = sim.terrain.nearestWalkable(Math.floor(sim.config.width / 2), Math.floor(sim.config.height / 2), 20)!;
    match.receive(asSocket(socket), { t: 'command', units: [unit], task: TaskType.Move, x: goal[0], y: goal[1], target: -1, queue: false } as never);
    ticks(match, 5);
    expect(sim.paths[unit]?.length).toBeGreaterThan(0);
    match.leave(asSocket(socket));
    const again = new FakeSocket();
    match.join(asSocket(again), 'a-token-for-this-test');
    ticks(match, 1);
    expect(again.routes.some((u) => u[0] === unit && u.length > 2)).toBe(true);
  });
});
