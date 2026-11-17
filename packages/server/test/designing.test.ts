import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { parseClientMessage } from '@wst/engine';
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
const designing = (match: Match, s: FakeSocket, on: boolean) => match.receive(asSocket(s), { t: 'designing', on });

describe('pause while designing', () => {
  it('validates the message', () => {
    expect(parseClientMessage({ t: 'designing', on: true })).toEqual({ t: 'designing', on: true });
    expect(parseClientMessage({ t: 'designing', on: 'yes' })).toBeNull();
    expect(parseClientMessage({ t: 'designing' })).toBeNull();
  });

  it('stops time in a solo room, quietly, until the Designer closes', () => {
    const match = new Match({ mode: 'solo', mapId: 'small-basin' });
    const sock = new FakeSocket();
    match.join(asSocket(sock));
    ticks(match, 65);
    designing(match, sock, true);
    const t0 = match.sim.tick;
    ticks(match, 20);
    expect(match.sim.tick).toBe(t0);
    expect(match.pauseReasons).toEqual([]);
    expect(sock.messages.filter((m) => m.t === 'pause').at(-1)).toMatchObject({ designing: true, reasons: [] });
    designing(match, sock, false);
    ticks(match, 5);
    expect(match.sim.tick).toBe(t0 + 5);
    expect(sock.messages.filter((m) => m.t === 'pause').at(-1)?.designing).toBeUndefined();
  });

  it('is ignored in a room with more than one human', () => {
    const match = new Match({ mode: 'coop', mapId: 'small-basin' });
    const a = new FakeSocket();
    const b = new FakeSocket();
    match.join(asSocket(a));
    match.join(asSocket(b));
    match.receive(asSocket(a), { t: 'startGame' });
    ticks(match, 65);
    designing(match, a, true);
    const t0 = match.sim.tick;
    ticks(match, 10);
    expect(match.sim.tick).toBe(t0 + 10);
  });

  it('is cleared when the socket closes', () => {
    const match = new Match({ mode: 'solo', mapId: 'small-basin' });
    const sock = new FakeSocket();
    match.join(asSocket(sock));
    ticks(match, 65);
    designing(match, sock, true);
    match.leave(asSocket(sock));
    expect(match.designPaused).toBe(false);
  });
});
