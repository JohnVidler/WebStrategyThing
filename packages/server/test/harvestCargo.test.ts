import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { compileUnitProgram, createLevelMatch, parseLevel, programFromText, BlueprintRegistry, type ClientMessage } from '@wst/engine';
import { Match } from '../src/match';

/** A program that harvests is refused for a class with no cargo module, and the class stays as it was. */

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

const HARVEST = programFromText('test', 'on(Idle, () => {\n  harvest(0);\n});');
const WALK = programFromText('test', 'on(Idle, () => {\n  goTo(1, 1);\n});');
const BODY = ['chassis.light', 'cpu.basic', 'motor.small', 'battery.cell'];

describe('setProgram and cargo', () => {
  it('refuses a harvesting program without a cargo module, accepts it with one', () => {
    const match = new Match({ mode: 'solo', mapId: 'small-basin' });
    const socket = new FakeSocket();
    match.join(asSocket(socket));
    tick(match);
    const send = (msg: ClientMessage) => {
      match.receive(asSocket(socket), msg);
      tick(match);
    };
    const me = match.sim.blueprints.all().find((b) => b.name === 'Harvester')!.owner;
    const plain = match.sim.blueprints.define(me, 'Plain', BODY);
    const hauler = match.sim.blueprints.define(me, 'Hauler', [...BODY, 'cargo.bay']);
    const result = (id: number) => socket.messages.filter((m) => m.t === 'programResult' && m.blueprint === id).at(-1);

    send({ t: 'setProgram', blueprint: plain.id, source: WALK });
    expect(result(plain.id)).toMatchObject({ ok: true });
    send({ t: 'setProgram', blueprint: plain.id, source: HARVEST });
    expect(result(plain.id)).toMatchObject({ ok: false });
    expect(String(result(plain.id)!.error)).toMatch(/no cargo bay or cargo hold/);
    expect(plain.program!.source).toBe(WALK);
    send({ t: 'setProgram', blueprint: hauler.id, source: HARVEST });
    expect(result(hauler.id)).toMatchObject({ ok: true });
  });
});

describe('shipped campaigns', () => {
  it('every level class passes the cargo rule and every level builds without a cargo problem', () => {
    const root = join(__dirname, '../../../campaigns');
    for (const dir of readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const maps = join(root, dir.name, 'maps');
      for (const file of readdirSync(maps).filter((f) => f.endsWith('.json'))) {
        const parsed = parseLevel(JSON.parse(readFileSync(join(maps, file), 'utf8')));
        expect(parsed.doc, `/: ${parsed.errors.join('; ')}`).toBeTruthy();
        for (const c of parsed.doc!.classes) {
          if (!c.program) continue;
          const reg = new BlueprintRegistry();
          const bp = reg.define(1, c.name, c.parts);
          expect(() => reg.setProgram(bp.id, compileUnitProgram(c.program)), `/: ${c.name}`).not.toThrow();
        }
        expect(createLevelMatch(parsed.doc!).problems.filter((p) => /cargo/.test(p)), `/`).toEqual([]);
      }
    }
  });
});
