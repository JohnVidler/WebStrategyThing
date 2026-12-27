import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { readLevel } from '../src/campaign';
import { Match, type MatchOptions } from '../src/match';
import { trainingLevels } from './trainingHarness';

/** A mission with recorded lines stands still until the player presses Start: a browser plays no sound before a click. */
class FakeSocket {
  readyState = 1;
  readonly sent: (string | Uint8Array)[] = [];
  send(data: string | Uint8Array): void {
    this.sent.push(data);
  }
  close(): void {
    this.readyState = 3;
  }
  all(t: string): { t: string; [k: string]: unknown }[] {
    return this.sent.filter((d): d is string => typeof d === 'string').map((d) => JSON.parse(d)).filter((m) => m.t === t);
  }
}
const ticks = (match: Match, n: number) => {
  for (let i = 0; i < n; i++) (match as unknown as { tick(): void }).tick();
};
const open = (id: string, change?: (doc: { strings: Record<string, { voice?: unknown }> }) => void, options: Partial<MatchOptions> = {}) => {
  const doc = JSON.parse(readFileSync(new URL(`../../../campaigns/training/maps/${id}.json`, import.meta.url), 'utf8'));
  change?.(doc);
  const match = new Match({ mode: 'campaign', level: readLevel('training', id, doc)!.level, ...options });
  const socket = new FakeSocket();
  match.join(socket as unknown as WebSocket, 'token-start-1234');
  ticks(match, 30);
  return { match, socket, send: (msg: Parameters<Match['receive']>[1]) => match.receive(socket as unknown as WebSocket, msg) };
};

describe('starting a voiced mission', () => {
  it('holds every tutorial mission still, unspoken, until Start, and then never stops it again', () => {
    for (const id of trainingLevels()) {
      const { match, socket, send } = open(id);
      expect(match.sim.tick, id).toBe(0);
      expect(socket.all('cue'), id).toEqual([]);
      const held = socket.all('pause').at(-1)!;
      expect(held.reasons, id).toHaveLength(1);
      expect((held.start as string[]).length, id).toBeGreaterThan(10);
      send({ t: 'pause', on: false });
      ticks(match, 100);
      expect(match.sim.tick, id).toBe(100);
      expect(socket.all('cue').some((m) => (m.cue as { kind: string }).kind === 'comms'), id).toBe(true);
      expect(socket.all('pause').at(-1), id).toMatchObject({ reasons: [] });
      expect(socket.all('pause').at(-1)!.start, id).toBeUndefined();
    }
  });

  it('is not started by the pause key, and can be paused and resumed as usual afterwards', () => {
    const { match, send } = open('01-first-orders');
    send({ t: 'pause', on: true });
    ticks(match, 5);
    expect(match.pauseReasons).toEqual(['Waiting for you to start the mission']);
    send({ t: 'pause', on: false });
    ticks(match, 5);
    send({ t: 'pause', on: true });
    ticks(match, 5);
    expect(match.sim.tick).toBe(5);
    expect(match.pauseReasons).toEqual(['You paused the game']);
  });

  it('sends the landing pod only once the mission starts', () => {
    const { match, socket, send } = open('07-full-drop');
    expect(socket.all('drop')).toEqual([]);
    send({ t: 'pause', on: false });
    ticks(match, 1);
    expect(socket.all('drop')).toHaveLength(1);
    expect(socket.all('drop')[0]).toMatchObject({ tick: 0 });
  });

  it('does not hold a mission without recordings, or the editor’s fast forward', () => {
    const silent = open('01-first-orders', (doc) => Object.values(doc.strings).forEach((s) => delete s.voice));
    expect(silent.match.sim.tick).toBe(30);
    expect(open('01-first-orders', undefined, { devTools: true, fastForwardTicks: 200 }).match.sim.tick).toBeGreaterThan(0);
  });
});
