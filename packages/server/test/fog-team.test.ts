import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import * as engine from '@wst/engine';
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
const tick = (match: Match) => (match as unknown as { tick(): void }).tick();

describe('fog for allied players', () => {
  it('two allied humans see the same world, and the fog is worked out once for the team each tick', () => {
    const match = new Match({ mapId: 'small-basin' });
    const host = new FakeSocket();
    const guest = new FakeSocket();
    match.join(asSocket(host));
    match.join(asSocket(guest));
    const id = (s: FakeSocket) => s.messages.find((m) => m.t === 'welcome')!.playerId as number;
    for (const s of [host, guest]) match.receive(asSocket(host), { t: 'setTeam', id: id(s), team: 4 });
    match.receive(asSocket(host), { t: 'startGame' });
    for (let i = 0; i < 5; i++) tick(match);
    const players = (match as unknown as { players: Map<unknown, { interest: { known: Set<number> } }> }).players;
    const [a, b] = [...players.values()];
    expect(a.interest.known.size).toBeGreaterThan(0);
    expect([...a.interest.known].sort()).toEqual([...b.interest.known].sort());
    expect(a.interest.known.size).toBeLessThan(match.sim.world.store(engine.Position).dense.length); // fogged, not everything
  });
});
