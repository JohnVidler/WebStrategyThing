import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { programFromText, type ClientMessage } from '@wst/engine';
import { readLevel } from '../src/campaign';
import { Match } from '../src/match';

/** M3c, campaign half: what the briefing is told about a level, and that other factions' classes stay out of the player's reach. */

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

const rows = (w: number, h: number) => Array.from({ length: h }, () => '0'.repeat(w));
const PARTS = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];
const SECRET = programFromText('test', 'on(Order, { types: [ATTACK] }, (type, tx, ty) => {\n  goTo(tx, ty);\n});');
const cls = (name: string, extra: Record<string, unknown> = {}) => ({ name, parts: PARTS, program: '', owners: [1], playerMay: true, required: false, lock: 'none', ...extra });

const level = (extra: Record<string, unknown> = {}) => ({
  format: 'wst-level',
  version: 2,
  seed: 7,
  meta: { name: 'Designs', briefing: { title: 'Designs', story: ['Hi.'], objectives: ['Win'] } },
  terrain: { rows: rows(48, 48) },
  factions: [
    { slot: 1, name: 'You', kind: 'player', start: { type: 'base', x: 14, y: 14 }, matter: 500 },
    { slot: 2, name: 'Garrison', kind: 'scripted', start: { type: 'none' } },
    { slot: 3, name: 'Locals', kind: 'bot', start: { type: 'none' } },
  ],
  objects: [{ type: 'unit', owner: 2, class: 'Grunt', x: 30, y: 30 }],
  classes: [cls('Gift', { required: true }), cls('Grunt', { owners: [2], program: SECRET, playerMay: false }), cls('Watcher', { owners: [3], program: SECRET, playerMay: false })],
  ...extra,
});

function room(doc: unknown) {
  const parsed = readLevel('c', 'one', doc as Record<string, unknown>)!;
  const match = new Match({ mode: 'campaign', level: parsed.level });
  const socket = new FakeSocket();
  match.join(asSocket(socket));
  ticks(match, 1);
  const send = (msg: ClientMessage) => {
    match.receive(asSocket(socket), msg);
    ticks(match, 1);
  };
  return { match, socket, send, parsed };
}

describe('what the briefing is told about a level', () => {
  it('lists the part limits, the starters and only the names of the classes the player owns', () => {
    const { parsed } = room(level({ limits: { modules: ['cpu.basic', 'motor.small'], starters: ['Scout'] } }));
    expect(parsed.info.missionClasses).toEqual(['Gift']);
    expect(parsed.info.limits).toEqual({ modules: ['cpu.basic', 'motor.small'], starters: ['Scout'] });
    // Programs never travel in the campaign list.
    expect(JSON.stringify(parsed.info)).not.toContain('wst-flow');
  });

  it('says nothing about limits or classes when the level has none', () => {
    const { parsed } = room(level({ classes: [], limits: undefined }));
    expect(parsed.info.limits).toBeUndefined();
    expect(parsed.info.missionClasses).toBeUndefined();
  });
});

describe('classes of other factions', () => {
  it('never have their program sent to the player, and the player cannot set, read back or retire them', () => {
    const { match, socket, send } = room(level());
    const other = match.sim.blueprints.all().filter((b) => b.owner !== 1 && (b.name === 'Grunt' || b.name === 'Watcher'));
    expect(other).toHaveLength(2);
    for (const bp of other) {
      const before = bp.program;
      send({ t: 'setProgram', blueprint: bp.id, source: programFromText('test', 'on(Order, { types: [MOVE] }, (type, tx, ty) => {\n  goTo(tx, ty);\n});') });
      send({ t: 'retireClass', blueprint: bp.id, retired: true });
      expect(bp.program).toBe(before);
      expect(bp.retired).toBe(false);
    }
    const sent = socket.messages.filter((m) => m.t === 'program').map((m) => m.blueprint as number);
    for (const bp of other) expect(sent).not.toContain(bp.id);
  });

  it('keep the required class in place when a saved set without it loads or one with its name does', () => {
    const { match, send } = room(level());
    const gift = () => match.sim.blueprints.all().find((b) => b.owner === 1 && b.name === 'Gift')!;
    send({ t: 'loadDesigns', classes: [], reason: 'upload', merge: false });
    expect(gift().retired).toBe(false);
    send({ t: 'loadDesigns', classes: [{ name: 'Gift', parts: [...PARTS, 'gun.light'], program: '', retired: false }], reason: 'upload', merge: true });
    expect(gift().parts).toEqual(PARTS);
    send({ t: 'retireClass', blueprint: gift().id, retired: true });
    expect(gift().retired).toBe(false);
  });
});
