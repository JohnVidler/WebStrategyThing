import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { programFromText } from '@wst/engine';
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

const PROG = programFromText('t', 'let n = 0;\non(Free, () => {\n  n = n + 1;\n});');
const PROG2 = programFromText('t', 'let m = 0;\non(Free, () => {\n  m = m + 1;\n});');
const LIGHT = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'];
const doc = {
  format: 'wst-level',
  version: 2,
  meta: { name: 'Locks' },
  terrain: { rows: Array.from({ length: 48 }, () => '0'.repeat(48)) },
  factions: [
    { slot: 1, name: 'You', kind: 'player', start: { type: 'drop', x: 6, y: 6 } },
    { slot: 2, name: 'Garrison', kind: 'scripted', start: { type: 'none' } },
  ],
  classes: [
    { name: 'Open', parts: LIGHT, owners: [1], playerMay: true, lock: 'none' },
    { name: 'FixedDesign', parts: LIGHT, owners: [1], playerMay: true, lock: 'design' },
    { name: 'FixedScript', parts: LIGHT, owners: [1], playerMay: true, lock: 'script', program: PROG },
    { name: 'Both', parts: LIGHT, owners: [1], playerMay: true, required: true, lock: 'both' },
    { name: 'Secret', parts: LIGHT, owners: [2], program: PROG, lock: 'both' },
  ],
  limits: { chassis: ['chassis.light'] },
};

function room() {
  const parsed = readLevel('c', 'one', doc as unknown as Record<string, unknown>)!;
  const match = new Match({ mode: 'campaign', level: parsed.level });
  const socket = new FakeSocket();
  match.join(asSocket(socket));
  ticks(match, 2);
  return { match, socket };
}

const send = (r: ReturnType<typeof room>, msg: Record<string, unknown>) => {
  r.socket.sent.length = 0;
  r.match.receive(asSocket(r.socket), msg as never);
  ticks(r.match, 1);
  return r.socket.messages;
};
const bp = (r: ReturnType<typeof room>, owner: number, name: string) => r.match.sim.blueprints.find(owner, name)!;

describe('level classes in a campaign room', () => {
  it('tells the client the origin and lock of its own level classes, and never sends the programs of other factions', () => {
    const r = room();
    const list = (r.socket.messages.find((m) => m.t === 'blueprints')?.list ?? []) as { owner: number; name: string; origin?: string; lock?: string }[];
    expect(list.find((b) => b.name === 'FixedDesign')).toMatchObject({ owner: 1, origin: 'level', lock: 'design' });
    expect(list.find((b) => b.name === 'Secret')).toMatchObject({ owner: 2, origin: 'level' });
    expect(list.find((b) => b.name === 'Secret')?.lock).toBeUndefined();
    const programs = r.socket.messages.filter((m) => m.t === 'program').map((m) => m.blueprint);
    expect(programs).toContain(bp(r, 1, 'FixedScript').id);
    expect(programs).not.toContain(bp(r, 2, 'Secret').id);
  });

  it('refuses setProgram for script and both locks, whatever the client sends, and allows it otherwise', () => {
    const r = room();
    for (const name of ['FixedScript', 'Both']) {
      const before = bp(r, 1, name).program?.source;
      const out = send(r, { t: 'setProgram', blueprint: bp(r, 1, name).id, source: PROG2 });
      expect(out.find((m) => m.t === 'programResult')).toMatchObject({ ok: false });
      expect(bp(r, 1, name).program?.source).toBe(before);
    }
    for (const name of ['Open', 'FixedDesign']) {
      const out = send(r, { t: 'setProgram', blueprint: bp(r, 1, name).id, source: PROG2 });
      expect(out.find((m) => m.t === 'programResult')).toMatchObject({ ok: true });
    }
    // Someone else's class is not theirs to program.
    const secret = bp(r, 2, 'Secret');
    send(r, { t: 'setProgram', blueprint: secret.id, source: '' });
    expect(secret.program?.source).toBe(PROG);
  });

  it('refuses retiring a design-locked or required class and redefining a design-locked one', () => {
    const r = room();
    send(r, { t: 'retireClass', blueprint: bp(r, 1, 'FixedDesign').id, retired: true });
    send(r, { t: 'retireClass', blueprint: bp(r, 1, 'Both').id, retired: true });
    expect(bp(r, 1, 'FixedDesign').retired).toBe(false);
    expect(bp(r, 1, 'Both').retired).toBe(false);
    const count = r.match.sim.blueprints.ownedBy(1).length;
    send(r, { t: 'defineBlueprint', name: 'FixedDesign', parts: [...LIGHT, 'battery.cell'] });
    expect(r.match.sim.blueprints.ownedBy(1).length).toBe(count);
    send(r, { t: 'retireClass', blueprint: bp(r, 1, 'Open').id, retired: true });
    expect(bp(r, 1, 'Open').retired).toBe(true);
    // Another faction's class cannot be retired by the player.
    send(r, { t: 'retireClass', blueprint: bp(r, 2, 'Secret').id, retired: true });
    expect(bp(r, 2, 'Secret').retired).toBe(false);
  });

  it('cannot define a design with a forbidden part, but can with an allowed one', () => {
    const r = room();
    const count = r.match.sim.blueprints.ownedBy(1).length;
    send(r, { t: 'defineBlueprint', name: 'Big', parts: ['chassis.heavy', 'cpu.basic', 'motor.small'] });
    expect(r.match.sim.blueprints.ownedBy(1).length).toBe(count);
    send(r, { t: 'defineBlueprint', name: 'Small', parts: LIGHT });
    expect(r.match.sim.blueprints.ownedBy(1).length).toBe(count + 1);
  });

  it('a saved set sent to the room leaves the level classes alone and reports a forbidden design', () => {
    const r = room();
    const out = send(r, {
      t: 'loadDesigns',
      reason: 'session',
      classes: [
        { name: 'Both', parts: LIGHT, program: '', retired: true },
        { name: 'Big', parts: ['chassis.heavy', 'cpu.basic', 'motor.small'], program: '' },
      ],
    });
    expect(bp(r, 1, 'Both').retired).toBe(false);
    expect(bp(r, 1, 'Open').retired).toBe(false);
    expect((out.find((m) => m.t === 'designsLoaded')?.errors as string[])[0]).toMatch(/^Big: Not available in this mission/);
  });
});
