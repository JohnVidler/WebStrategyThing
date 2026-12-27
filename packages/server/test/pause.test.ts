import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { DROP_LAND_TICKS, DROP_UNLOCK_TICKS, parseClientMessage } from '@wst/engine';
import { Match, type MatchOptions } from '../src/match';

class FakeSocket {
  readyState = 1;
  code: number | undefined;
  readonly sent: (string | Uint8Array)[] = [];
  send(data: string | Uint8Array): void {
    this.sent.push(data);
  }
  close(code?: number): void {
    this.readyState = 3;
    this.code = code;
  }
  get messages(): { t: string; [k: string]: unknown }[] {
    return this.sent.filter((d): d is string => typeof d === 'string').map((d) => JSON.parse(d));
  }
  last(t: string) {
    return this.messages.filter((m) => m.t === t).at(-1);
  }
}

const MINUTE = 60_000;
const LANDED = Math.ceil((DROP_LAND_TICKS + DROP_UNLOCK_TICKS + 1) / 5) * 5;
const asSocket = (s: FakeSocket) => s as unknown as WebSocket;
const ticks = (match: Match, n: number) => {
  for (let i = 0; i < n; i++) (match as unknown as { tick(): void }).tick();
};
const send = (match: Match, s: FakeSocket, msg: Parameters<Match['receive']>[1]) => match.receive(asSocket(s), msg);
const ownedBy = (match: Match, id: number) => match.sim.unit.dense.filter((e) => match.sim.unit.f.owner[e] === id);
const kill = (match: Match, ...ids: number[]) => {
  for (const id of ids) for (const e of ownedBy(match, id)) match.sim.destroyEntity(e);
  ticks(match, 10);
};

/** A match with `people` humans, started and landed. */
function open(options: MatchOptions = { mode: 'solo', mapId: 'small-basin' }, people = 1) {
  const match = new Match(options);
  const sockets = Array.from({ length: people }, () => new FakeSocket());
  sockets.forEach((s, i) => match.join(asSocket(s), `token-pause-${i}-1234`));
  if (match.inLobby) send(match, sockets[0], { t: 'startGame' });
  ticks(match, LANDED);
  const id = (s: FakeSocket) => s.last('welcome')!.playerId as number;
  return { match, sockets, a: sockets[0], id };
}

/** Moves the clock on and runs a tick, which is where expiry is noticed. */
const later = (match: Match, ms: number) => {
  vi.advanceTimersByTime(ms);
  ticks(match, 1);
};

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

describe('pausing', () => {
  it('validates the messages', () => {
    expect(parseClientMessage({ t: 'pause', on: true })).toEqual({ t: 'pause', on: true });
    expect(parseClientMessage({ t: 'pause', on: 1 })).toBeNull();
    expect(parseClientMessage({ t: 'here', on: true })).toEqual({ t: 'here' });
  });

  it('stops time in a solo room and carries out orders given meanwhile afterwards', () => {
    const { match, a } = open();
    send(match, a, { t: 'pause', on: true });
    const tick = match.sim.tick;
    const unit = ownedBy(match, 1).find((e) => match.sim.motion.has(e))!;
    send(match, a, { t: 'order', units: [match.sim.world.handle(unit)], x: 5, y: 5, target: -1, queue: false });
    ticks(match, 20);
    expect(match.sim.tick).toBe(tick);
    expect(a.last('pause')).toMatchObject({ byPlayer: true, reasons: ['You paused the game'] });
    expect(a.last('closing')).toMatchObject({ why: 'paused', inMs: 30 * MINUTE });
    send(match, a, { t: 'pause', on: false });
    ticks(match, 5);
    expect(match.sim.tick).toBe(tick + 5);
    expect(a.last('closing')).toMatchObject({ inMs: null });
    expect(match.sim.tasks[unit]).toBeDefined();
  });

  it('is ignored in multiplayer rooms, during the drop and once the match is over', () => {
    for (const mode of ['coop', 'versus'] as const) {
      const { match, a } = open({ mode, mapId: 'small-basin' }, 2);
      send(match, a, { t: 'pause', on: true });
      expect(match.pauseReasons).toEqual([]);
    }
    const dropping = new Match({ mode: 'solo', mapId: 'small-basin' });
    const s = new FakeSocket();
    dropping.join(asSocket(s));
    ticks(dropping, 2);
    send(dropping, s, { t: 'pause', on: true });
    expect(dropping.pauseReasons).toEqual([]);

    const { match, a } = open();
    kill(match, 1);
    send(match, a, { t: 'pause', on: true });
    expect(match.pauseReasons).toEqual([]);
  });

  it('closes after 30 minutes with nobody at the keyboard', () => {
    const { match, a } = open();
    send(match, a, { t: 'pause', on: true });
    ticks(match, 1);
    later(match, 30 * MINUTE - 1000);
    expect(match.empty).toBe(false);
    later(match, 1000);
    expect(a.last('closed')).toMatchObject({ why: 'paused' });
    expect(a.code).toBe(1013);
    expect(match.empty).toBe(true);
    const again = new FakeSocket();
    match.join(asSocket(again));
    expect(again.code).toBe(1013);
  });

  it('counts a Designer left open the same way', () => {
    const { match, a } = open();
    send(match, a, { t: 'designing', on: true });
    ticks(match, 1);
    later(match, 30 * MINUTE);
    expect(a.last('closed')).toMatchObject({ why: 'paused' });
  });

  it('restarts the count when the player is there, without repeating messages', () => {
    const { match, a } = open();
    send(match, a, { t: 'pause', on: true });
    ticks(match, 1);
    later(match, 20 * MINUTE);
    send(match, a, { t: 'here' });
    later(match, 20 * MINUTE);
    expect(match.empty).toBe(false);
    const sent = a.messages.filter((m) => m.t === 'closing').length;
    ticks(match, 20);
    expect(a.messages.filter((m) => m.t === 'closing')).toHaveLength(sent);
    expect(match.pauseReasons).toEqual(['You paused the game']);
  });

  it('keeps a paused game 10 minutes for a player who drops, and an unpaused one 60 seconds', () => {
    const { match, a } = open();
    send(match, a, { t: 'pause', on: true });
    ticks(match, 1);
    match.leave(asSocket(a));
    later(match, 9 * MINUTE);
    expect(match.empty).toBe(false);
    const back = new FakeSocket();
    match.join(asSocket(back), 'token-pause-0-1234');
    ticks(match, 1);
    expect(back.last('pause')).toMatchObject({ byPlayer: true });
    match.leave(asSocket(back));
    later(match, 10 * MINUTE);
    ticks(match, 1);
    expect(match.empty).toBe(true);

    const plain = open();
    plain.match.leave(asSocket(plain.a));
    later(plain.match, MINUTE);
    ticks(plain.match, 1);
    expect(plain.match.empty).toBe(true);
  });

  it('still reaches a result when the player forfeits while paused', () => {
    const { match, a } = open();
    ticks(match, 1); // off the scoreboard's beat
    send(match, a, { t: 'pause', on: true });
    ticks(match, 1);
    send(match, a, { t: 'forfeit' });
    ticks(match, 10);
    expect(a.last('matchOver')).toBeDefined();
  });
});

describe('closing a finished match', () => {
  it('closes 5 minutes after it is lost, however busy the player is', () => {
    const { match, a } = open();
    kill(match, 1);
    expect(a.last('closing')).toMatchObject({ why: 'ended' });
    later(match, 4 * MINUTE);
    send(match, a, { t: 'here' });
    expect(match.empty).toBe(false);
    later(match, MINUTE);
    expect(a.last('closed')).toMatchObject({ why: 'ended' });
  });

  it('closes 5 minutes after it is won', () => {
    const { match, sockets } = open({ mapId: 'small-basin' }, 2);
    kill(match, 2);
    expect(sockets[0].last('matchOver')).toBeDefined();
    later(match, 5 * MINUTE);
    expect(sockets.map((s) => s.code)).toEqual([1013, 1013]);
  });

  it('counts from the last human falling, even while computer players fight on', () => {
    const { match, a, id } = open({ mode: 'solo', mapId: 'small-basin', bots: [{ name: '', level: 1 }, { name: '', level: 1 }] });
    kill(match, id(a));
    expect(match.isOver).toBe(false);
    expect(a.last('closing')).toMatchObject({ why: 'ended' });
    later(match, 5 * MINUTE);
    expect(match.empty).toBe(true);
  });

  it('offers watching only while two or more other people are still playing', () => {
    const three = open({ mapId: 'small-basin' }, 3);
    kill(three.match, 2);
    expect(three.sockets[1].last('spectateOffer')).toMatchObject({ allowed: true });
    expect(three.sockets[1].last('closing')).toBeUndefined();
    kill(three.match, 3);
    expect(three.sockets[1].last('spectateOffer')).toMatchObject({ allowed: false });

    // Two people against computer players: one person left playing is not a game to watch.
    const two = open({ mode: 'coop', mapId: 'small-basin' }, 2);
    kill(two.match, two.id(two.a));
    expect(two.match.isOver).toBe(false);
    expect(two.a.last('spectateOffer')).toMatchObject({ allowed: false });
    expect(two.a.last('closing')).toBeUndefined();
    send(two.match, two.a, { t: 'spectate' });
    ticks(two.match, 2);
    expect(two.a.last('welcome')!.spectating).toBe(false);
  });

  it('runs no more ticks once it has closed, in the real loop', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'performance'] });
    const { match, a } = open();
    send(match, a, { t: 'pause', on: true });
    ticks(match, 1);
    match.start();
    vi.advanceTimersByTime(30 * MINUTE + 1000);
    expect(a.code).toBe(1013);
    expect(vi.getTimerCount()).toBe(0);
  });
});
