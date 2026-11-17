import { describe, expect, it } from 'vitest';
import {
  compileDoc,
  compileProgram,
  createFlow,
  FLOW_HOST,
  makeBlockTable,
  makeEventTable,
  parseText,
  printText,
  raise,
  runFlow,
  serialize,
  UNIT_EVENTS,
  cancelBlocked,
  COST,
  Fault,
  reboot,
  resumeBlocked,
  type EventDef,
  type FlowHost,
  type FlowState,
  type HostApi,
} from '../src';

/**
 * A second, completely separate kind of script (a "toy host"): its own event, its own calls, its own constants and
 * no blocks. It proves the compiler, checker and printer read events and blocks from the host they are given.
 */

interface Ctx {
  log: string[];
  /** The tick being run, the flow state of the program, and the blocking calls waiting to be resumed. */
  now: number;
  fs: FlowState;
  waits: { token: number; due: number; result: number }[];
}

const START = 20;
const START_EVENT: EventDef = { id: START, name: 'Start', params: [], config: [], multi: true, doc: 'The scene begins.' };

const api: HostApi<Ctx> = [
  { name: 'say', argc: 1, kind: 'action', cost: 1, fn: (c, a) => (c.log.push(`say ${a[0]}`), 0) },
  { name: 'spawn', argc: 1, kind: 'action', cost: 1, fn: (c, a) => (c.log.push(`spawn ${a[0]}`), 0) },
];

/** The same calls plus blocking ones: `wait(ticks)`, `recv()` (resumed with the value 42), and a plain `val(n)` that doubles. */
const blockingApi: HostApi<Ctx> = [
  ...api,
  { name: 'wait', argc: 1, kind: 'action', cost: 1, blocking: true, fn: (c, a) => (c.waits.push({ token: c.fs.blockToken, due: c.now + a[0], result: 0 }), 0) },
  { name: 'recv', argc: 0, kind: 'action', cost: 1, blocking: true, fn: (c) => (c.waits.push({ token: c.fs.blockToken, due: c.now + 1, result: 42 }), 0) },
  { name: 'val', argc: 1, kind: 'action', cost: 1, fn: (_c, a) => a[0] * 2 },
];

const toy: FlowHost = {
  api,
  constants: new Map([['GO', 3]]),
  events: makeEventTable([START_EVENT], false),
  blocks: makeBlockTable([]),
};

const parse = (src: string, host: FlowHost = toy) => parseText(src, host);
const compile = (src: string, host: FlowHost = toy) => {
  const parsed = parse(src, host);
  expect(parsed.errors.map((e) => e.message)).toEqual([]);
  return compileProgram(serialize(parsed.doc), host);
};

describe('a second host with its own events and calls', () => {
  it('parses, checks, compiles, prints and runs a program of its own', () => {
    const src = 'on(Start, () => {\n  say(GO);\n  spawn(2);\n});\n';
    const parsed = parse(src);
    expect(parsed.errors).toEqual([]);
    expect(printText(parsed.doc, toy)).toBe(src);
    const p = compileProgram(serialize(parsed.doc), toy);
    expect(p.handlers.map((h) => [h.event.name, h.event.id])).toEqual([['Start', START]]);
    expect(p.byEvent[START]).toEqual([0]);
    const fs = createFlow(p, 8, 8, 0);
    const ctx: Ctx = { log: [], now: 0, fs, waits: [] };
    expect(raise(fs, START)).toBe(1);
    runFlow(fs, api, ctx, 1000, 0);
    expect(ctx.log).toEqual(['say 3', 'spawn 2']);
  });

  it('rejects a unit event, a unit call and a unit block with a clear error', () => {
    expect(parse('on(Detected, () => {});').errors.map((e) => e.message)[0]).toMatch(/Unknown event 'Detected' \(events: Start\)/);
    expect(parse('on(Idle, () => {});').errors.map((e) => e.message)[0]).toMatch(/Unknown event 'Idle'/);
    expect(parse('on(Start, () => {\n  fire(1);\n});').errors.map((e) => e.message).join('|')).toMatch(/fire/);
    expect(parse('use(HarvestLoop);').errors.map((e) => e.message)[0]).toMatch(/Unknown block 'HarvestLoop' \(this kind of script has no built-in blocks\)/);
    // A unit constant is not there either.
    expect(parse('on(Start, () => {\n  say(ENEMY);\n});').errors.length).toBeGreaterThan(0);
    // The same holds for a document that never went through the text form.
    const unitDoc = parseText('on(Detected, () => {});', FLOW_HOST).doc;
    expect(() => compileDoc(unitDoc, toy, '')).toThrow(/Unknown event 'Detected'/);
    const blockDoc = parseText('use(HarvestLoop);', FLOW_HOST).doc;
    expect(() => compileDoc(blockDoc, toy, '')).toThrow(/Unknown block 'HarvestLoop'/);
  });

  it('does not let a program make up events when its host says no', () => {
    expect(parse('on(Whatever, () => {});').errors.length).toBeGreaterThan(0);
    expect(parse('on(Start, () => {\n  emit(Whatever);\n});').errors.length).toBeGreaterThan(0);
  });

  it('keeps the toy event and calls out of the unit host', () => {
    expect(UNIT_EVENTS.byName.has('Start')).toBe(false);
    expect(FLOW_HOST.api.some((b) => b.name === 'say' || b.name === 'spawn')).toBe(false);
    const calls = parseText('on(Idle, () => {\n  say(1);\n});', FLOW_HOST);
    expect(calls.errors.map((e) => e.message).join('|')).toMatch(/say/);
    expect(parseText('on(Idle, () => {\n  spawn(1);\n});', FLOW_HOST).errors.length).toBeGreaterThan(0);
    // `Start` is not a unit event: the unit host can only read it as an event the program made up, with a custom id.
    const p = compileProgram(serialize(parseText('on(Start, () => {});', FLOW_HOST).doc), FLOW_HOST);
    expect(p.handlers[0].event.id).toBeGreaterThanOrEqual(64);
  });

  it('a host without its own tables gets the unit events and blocks', () => {
    const bare: FlowHost = { api: FLOW_HOST.api, constants: FLOW_HOST.constants, moduleAliases: FLOW_HOST.moduleAliases, reservedKeys: FLOW_HOST.reservedKeys };
    expect(parseText('on(Detected, () => {});', bare).errors).toEqual([]);
    expect(parseText('use(HarvestLoop);', bare).errors).toEqual([]);
  });
});

// --- Blocking calls (Spike A) ------------------------------------------------------------------

const blockingHost: FlowHost = { ...toy, api: blockingApi };

/** A program on the blocking toy host, run tick by tick; the host resumes each `wait` when it is due. */
function play(src: string, opts: { starts?: number; capacity?: number } = {}) {
  const p = compile(src, blockingHost);
  const fs = createFlow(p, 16, opts.capacity ?? 16, 0);
  const ctx: Ctx = { log: [], now: 0, fs, waits: [] };
  for (let i = 0; i < (opts.starts ?? 1); i++) raise(fs, START);
  /** One tick: resume every wait that is due, then run the program. */
  const step = (t: number): void => {
    ctx.now = t;
    for (let i = 0; i < ctx.waits.length; i++) {
      const w = ctx.waits[i];
      if (w.due > t) continue;
      if (resumeBlocked(fs, w.token, w.result)) ctx.waits.splice(i--, 1);
    }
    runFlow(fs, blockingApi, ctx, 100000, t);
  };
  /** Runs ticks 0 .. `ticks` - 1 and returns what the program did, each line stamped with its tick. */
  const run = (ticks: number): string[] => {
    const out: string[] = [];
    for (let t = 0; t < ticks; t++) {
      step(t);
      for (const l of ctx.log.splice(0)) out.push(`${t}:${l}`);
    }
    return out;
  };
  return { p, fs, ctx, step, run };
}

describe('blocking calls', () => {
  it('the unit host has none', () => {
    expect(FLOW_HOST.api.some((b) => b.blocking)).toBe(false);
  });

  it('suspend the handler and resume it at the next statement, so a scene reads top to bottom', () => {
    const t = play('on(Start, () => {\n  say(1);\n  wait(30);\n  spawn(2);\n  wait(5);\n  say(3);\n});');
    expect(t.run(50)).toEqual(['0:say 1', '30:spawn 2', '35:say 3']);
    expect(t.fs.parked.length).toBe(0);
    expect(t.fs.fault).toBe(Fault.None);
  });

  it('work inside if and else', () => {
    const src = (v: number) => `let x = ${v};\non(Start, () => {\n  if (x === 0) {\n    say(1);\n    wait(10);\n    say(2);\n  } else {\n    say(3);\n    wait(20);\n    say(4);\n  }\n  spawn(9);\n});`;
    expect(play(src(0)).run(40)).toEqual(['0:say 1', '10:say 2', '10:spawn 9']);
    expect(play(src(1)).run(40)).toEqual(['0:say 3', '20:say 4', '20:spawn 9']);
  });

  it('work inside a while loop: three rounds with a wait in the body', () => {
    const t = play('let i = 0;\non(Start, () => {\n  while (i < 3) {\n    say(i);\n    wait(5);\n    i = i + 1;\n  }\n  spawn(9);\n});');
    expect(t.run(40)).toEqual(['0:say 0', '5:say 1', '10:say 2', '15:spawn 9']);
    expect(t.fs.mem[0]).toBe(3);
  });

  it('keep other handlers running, and several suspended at once', () => {
    const t = play(
      [
        'on(Start, () => {',
        '  wait(10);',
        '  say(100);',
        '});',
        'on(Start, () => {',
        '  wait(5);',
        '  say(200);',
        '  wait(10);',
        '  say(201);',
        '});',
        'on(Start, () => {',
        '  say(300);',
        '});',
      ].join('\n'),
    );
    t.step(0);
    // The third handler finished while the other two sat suspended.
    expect(t.ctx.log.splice(0)).toEqual(['say 300']);
    expect(t.fs.parked.length).toBe(2);
    expect(t.fs.running).toBe(-1);
    const out: string[] = [];
    for (let tick = 1; tick <= 20; tick++) {
      t.step(tick);
      for (const l of t.ctx.log.splice(0)) out.push(`${tick}:${l}`);
    }
    expect(out).toEqual(['5:say 200', '10:say 100', '15:say 201']);
  });

  it('let a handler run again while an earlier run of it waits, each with its own locals', () => {
    const t = play('on(Start, () => {\n  const a = val(4);\n  wait(3);\n  say(a);\n});', { starts: 3 });
    expect(t.run(10)).toEqual(['3:say 8', '3:say 8', '3:say 8']);
  });

  it('keep locals across the wait, and hand the resumed call its result', () => {
    const t = play('on(Start, () => {\n  const a = val(4);\n  const b = val(a);\n  wait(3);\n  const got = recv();\n  say(a);\n  say(b);\n  say(got);\n});');
    expect(t.run(10)).toEqual(['4:say 8', '4:say 16', '4:say 42']);
  });

  it('give every stretch its own cycle limit, but still stop a stretch that runs too long', () => {
    // Cost of one lap of a loop, measured, so the test does not depend on the exact numbers.
    const lap = (n: number) => {
      const t = play(`let i = 0;\non(Start, () => {\n  while (i < ${n}) {\n    i = i + 1;\n  }\n});`);
      t.step(0);
      return t.fs.cycles[0];
    };
    const perLap = (lap(40) - lap(20)) / 20;
    const n = Math.floor((COST.HANDLER_LIMIT * 0.6) / perLap);
    // Alone, one stretch is well under the limit; two of them with a wait between would be over it if they counted together.
    expect(lap(n)).toBeLessThan(COST.HANDLER_LIMIT);
    expect(lap(n) * 2).toBeGreaterThan(COST.HANDLER_LIMIT);
    const ok = play(`let i = 0;\nlet j = 0;\non(Start, () => {\n  while (i < ${n}) {\n    i = i + 1;\n  }\n  wait(2);\n  while (j < ${n}) {\n    j = j + 1;\n  }\n  say(1);\n});`);
    expect(ok.run(10)).toEqual(['2:say 1']);
    expect(ok.fs.fault).toBe(Fault.None);
    // A stretch after the wait that is too long on its own still faults.
    const bad = play(`let j = 0;\non(Start, () => {\n  wait(2);\n  while (j < ${n * 3}) {\n    j = j + 1;\n  }\n  say(1);\n});`);
    expect(bad.run(10)).toEqual([]);
    expect(bad.fs.fault).toBe(Fault.TooLong);
  });

  it('report a continuation the queue could not take, and keep the handler suspended for another try', () => {
    const t = play('on(Start, () => {\n  wait(1);\n  say(1);\n});', { starts: 2, capacity: 2 });
    t.step(0);
    t.step(0);
    expect(t.fs.parked.length).toBe(2);
    const [a, b] = t.fs.parked.map((p) => p.token);
    expect(resumeBlocked(t.fs, 9999)).toBe(false);
    // The queue of this unit holds one entry: the first resume fills it, the second is refused, not silent.
    const small = createFlow(t.p, 16, 1, 0);
    small.parked.push(...t.fs.parked);
    expect(resumeBlocked(small, a)).toBe(true);
    expect(resumeBlocked(small, b)).toBe(false);
    expect(small.dropped).toBeGreaterThan(0);
    expect(small.parked.map((p) => p.token)).toEqual([b]);
    // Once the queue has room it goes through.
    runFlow(small, blockingApi, { log: [], now: 0, fs: small, waits: [] }, 100000, 1);
    expect(resumeBlocked(small, b)).toBe(true);
  });

  it('can be cancelled, are cleared by a reboot, and are capped', () => {
    const t = play('on(Start, () => {\n  wait(100);\n  say(1);\n});');
    t.step(0);
    const token = t.fs.parked[0].token;
    expect(cancelBlocked(t.fs, token)).toBe(true);
    expect(cancelBlocked(t.fs, token)).toBe(false);
    expect(resumeBlocked(t.fs, token)).toBe(false);
    const r = play('on(Start, () => {\n  wait(100);\n  say(1);\n});');
    r.step(0);
    const tk = r.fs.parked[0].token;
    reboot(r.fs, 1);
    expect(r.fs.parked.length).toBe(0);
    expect(resumeBlocked(r.fs, tk)).toBe(false);
    // Never resumed: the 33rd suspension is a fault, not unbounded memory.
    const cap = play('on(Start, () => {\n  wait(100000);\n});', { starts: 0, capacity: 64 });
    for (let i = 0; i < 40; i++) raise(cap.fs, START);
    cap.step(0);
    expect(cap.fs.fault).toBe(Fault.TooManySuspended);
    expect(cap.fs.parked.length).toBe(32);
  });

  it('are only allowed as plain actions', () => {
    const bad: FlowHost = {
      ...toy,
      api: [
        { name: 'ask', argc: 0, kind: 'query', cost: 0, blocking: true },
        { name: 'go', argc: 0, kind: 'action', cost: 0, blocking: true, outcomes: ['done'] },
      ],
    };
    expect(parseText('on(Start, () => {\n  ask();\n});', bad).errors.map((e) => e.message).join('|')).toMatch(/blocking/);
    expect(parseText('on(Start, () => {\n  go();\n});', bad).errors.map((e) => e.message).join('|')).toMatch(/blocking/);
  });
});

