import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { parseClientMessage, VoiceLine } from '@wst/engine';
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

function start() {
  const match = new Match({ mode: 'solo', mapId: 'small-basin' });
  const socket = new FakeSocket();
  match.join(asSocket(socket));
  ticks(match, 65);
  const id = socket.messages.find((m) => m.t === 'welcome')!.playerId as number;
  const sim = match.sim;
  const own = sim.unit.dense.filter((u) => sim.unit.f.owner[u] === id);
  const unit = own.find((u) => !sim.stats(u).structure && sim.stats(u).caps)!;
  const building = own.find((u) => sim.stats(u).structure)!;
  const voices = () => socket.messages.filter((m) => m.t === 'voice');
  return { match, socket, id, sim, unit, building, voices };
}

describe('voiceSelect', () => {
  it('is validated', () => {
    expect(parseClientMessage({ t: 'voiceSelect', unit: 3, again: true })).toEqual({ t: 'voiceSelect', unit: 3, again: true });
    for (const bad of [{ t: 'voiceSelect' }, { t: 'voiceSelect', unit: -1, again: false }, { t: 'voiceSelect', unit: 1.5, again: false }, { t: 'voiceSelect', unit: 'a', again: false }, { t: 'voiceSelect', unit: 1, again: 'yes' }]) {
      expect(parseClientMessage(bad)).toBeNull();
    }
  });

  it('a clicked own unit answers its owner (and a repeated click gets the grumble)', () => {
    const { match, socket, unit, voices } = start();
    const before = voices().length;
    match.receive(asSocket(socket), { t: 'voiceSelect', unit, again: true });
    ticks(match, 2);
    const said = voices().slice(before);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ line: VoiceLine.SelectSpam, unit });
  });

  it('is quiet for a building, a unit that is not there, and another player\'s unit', () => {
    const { match, socket, id, sim, building, voices } = start();
    const foreign = sim.unit.dense.find((u) => sim.unit.f.owner[u] !== id && !sim.stats(u).structure);
    const before = voices().length;
    for (const e of [building, 999_999, ...(foreign !== undefined ? [foreign] : [])]) match.receive(asSocket(socket), { t: 'voiceSelect', unit: e, again: true });
    ticks(match, 3);
    expect(voices().length).toBe(before);
  });
});
