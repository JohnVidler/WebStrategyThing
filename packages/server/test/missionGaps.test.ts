import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { TILE } from '@wst/engine';
import { readLevel } from '../src/campaign';
import { Match } from '../src/match';
import { playTutorial, tutorialFile } from './tutorialHarness';

/** Mission calls added after the tutorial rebuild (EDITOR_PLAN.md section 7): U_HQ and U_BUILDER, and the survive clock sent to the player. */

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

describe('U_HQ and U_BUILDER', () => {
  it('name the player\'s headquarters when the pod lands and the Builder when it walks out', () => {
    const t = playTutorial('01-first-steps');
    const hq = t.d.names.hq;
    const builder = t.d.names.builder;
    expect(hq).toBeGreaterThanOrEqual(0);
    expect(builder).toBeGreaterThanOrEqual(0);
    expect(t.d.names.constants.get('U_HQ')).toBe(hq);
    expect(t.d.alive(hq)).toBe(0);
    t.runUntil(() => t.sim.drops[0].landed, 100);
    t.run(2);
    expect(t.d.alive(hq)).toBe(1);
    expect(t.d.alive(builder)).toBe(0);
    // The opening scene stands the world still for a while; skip it so the Builder can walk out.
    t.runUntil(() => {
      t.d.skipScene();
      return t.sim.drops[0]?.deployed ?? true;
    }, 1000);
    t.run(2);
    expect(t.d.alive(builder)).toBe(1);
    // Once it is gone the name no longer resolves.
    const e = t.sim.unit.dense.find((u) => t.sim.blueprintOf(u)?.name === 'HQ' && t.sim.unit.f.owner[u] === 1)!;
    t.sim.destroyEntity(e);
    t.run(1);
    expect(t.d.alive(hq)).toBe(0);
  });
});

describe('reach-region with a hold time', () => {
  it('wins only after the region has been held without a break for that long', () => {
    const t = playTutorial('02a-relay-run');
    const doc = t.doc as { victory: unknown };
    doc.victory = { type: 'reach-region', region: 'Relay', hold: 5 };
    t.runUntil(() => {
      t.d.skipScene();
      return t.sim.drops[0]?.deployed ?? true;
    }, 1000);
    t.run(2);
    t.d.setImmune(-1, true); // the relay's turrets must not end the test
    const unit = t.owned(1).find((e) => !t.sim.isSite(e) && !t.sim.stats(e).structure)!;
    const r = t.doc.regions.find((q) => q.name === 'Relay')!;
    const place = (inside: boolean): void => {
      t.sim.pos.f.x[unit] = (inside ? r.x + r.w / 2 : 2) * TILE;
      t.sim.pos.f.y[unit] = (inside ? r.y + r.h / 2 : 2) * TILE;
      t.sim.stunUntil[unit] = 0x3fffffff;
    };
    place(true);
    expect(t.outcome()).toBeUndefined(); // it has only just got in
    t.run(30);
    place(false); // a break resets the hold
    t.run(1);
    expect(t.outcome()).toBeUndefined();
    place(true);
    expect(t.outcome()).toBeUndefined();
    t.run(30);
    place(true);
    expect(t.outcome()).toBeUndefined();
    t.run(30);
    place(true);
    expect(t.outcome()).toEqual({ winners: [1] });
  });
});

describe('the survive clock', () => {
  it('is sent with the objectives, counts down once a second, and matches timeLeft', () => {
    const parsed = readLevel('tutorial', '02a-relay-run', tutorialFile('02a-relay-run'))!;
    const match = new Match({ mode: 'campaign', level: parsed.level });
    const socket = new FakeSocket();
    match.join(socket as unknown as WebSocket);
    const tick = (n: number) => {
      for (let i = 0; i < n; i++) (match as unknown as { tick(): void }).tick();
    };
    tick(65);
    const state = () => socket.messages.filter((m) => m.t === 'missionState').at(-1) as { clock?: { seconds: number; limit: boolean } } | undefined;
    const first = state()?.clock;
    expect(first).toBeDefined();
    expect(first!.limit).toBe(true);
    expect(first!.seconds).toBeLessThanOrEqual(480);
    expect(first!.seconds).toBeGreaterThan(470);
    const count = socket.messages.filter((m) => m.t === 'missionState').length;
    tick(30);
    expect(state()!.clock!.seconds).toBeLessThan(first!.seconds);
    // One message a second at most, not one a tick.
    expect(socket.messages.filter((m) => m.t === 'missionState').length - count).toBeLessThanOrEqual(4);
    const left = match.levelRoom!.director.timeLeft();
    expect(Math.ceil(left / 10)).toBe(state()!.clock!.seconds);
  });

  it('is left out of a level with no survive rule', () => {
    const parsed = readLevel('tutorial', '01-first-steps', tutorialFile('01-first-steps'))!;
    const match = new Match({ mode: 'campaign', level: parsed.level });
    const socket = new FakeSocket();
    match.join(socket as unknown as WebSocket);
    for (let i = 0; i < 70; i++) (match as unknown as { tick(): void }).tick();
    const m = socket.messages.filter((x) => x.t === 'missionState').at(-1)!;
    expect(m.clock).toBeUndefined();
  });
});
