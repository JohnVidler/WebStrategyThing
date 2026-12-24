import { afterEach, describe, expect, it } from 'vitest';
import { Health, Position, TILE, Unit } from '@wst/engine';
import { complete, evaluate, exposeToConsole, helpText, hideFromConsole, initConsoleScope, inspect, resetConsoleScope } from '../src/consoleEval';
import { exposeGameToConsole } from '../src/consoleGame';
import { NetStats } from '../src/netStats';
import { readSettings, writeSetting } from '../src/consoleSettings';
import { ConsoleLog, gameLog, InputHistory, log, MAX_LINES } from '../src/consoleLog';
import { ACTIONS } from '../src/controls';
import { ClientState } from '../src/state';

const run = (code: string) => {
  const lines: string[] = [];
  evaluate(code, (t, l = 'info') => lines.push(`${l}:${t}`));
  return lines;
};

describe('console log', () => {
  it('keeps the newest lines, splits multi-line text and notifies', () => {
    const log = new ConsoleLog();
    const seen: unknown[] = [];
    log.subscribe((e) => seen.push(e));
    log.add('info', 'a\nb');
    expect(log.entries.map((e) => e.text)).toEqual(['a', 'b']);
    for (let i = 0; i < MAX_LINES + 5; i++) log.add('debug', `l${i}`);
    expect(log.entries).toHaveLength(MAX_LINES);
    log.clear();
    expect(log.entries).toHaveLength(0);
    expect(seen.at(-1)).toBeNull();
  });
});

describe('debug log switch', () => {
  afterEach(() => (log.level = 0));
  const texts = () => gameLog.entries.filter((e) => e.level === 'debug').map((e) => e.text);

  it('writes nothing at level 0 and never builds the text', () => {
    gameLog.clear();
    expect(log.level).toBe(0);
    let built = 0;
    log.debug(1, () => `x${++built}`);
    log.debug(1, 'plain');
    expect(texts()).toEqual([]);
    expect(built).toBe(0);
  });
  it('writes lines up to the chosen level', () => {
    gameLog.clear();
    log.level = 2;
    log.debug(1, 'one');
    log.debug(2, () => 'two');
    log.debug(3, 'three');
    expect(texts()).toEqual(['one', 'two']);
    expect(log.enabled(3)).toBe(false);
  });
  it('is settable from the console, even as a string', () => {
    gameLog.clear();
    initConsoleScope();
    exposeToConsole('log', log);
    run('log.level = "1"');
    log.debug(1, 'via console');
    expect(texts()).toEqual(['via console']);
  });
});

describe('console JavaScript', () => {
  afterEach(() => {
    hideFromConsole('probe');
    resetConsoleScope();
  });

  it('prints results, errors and nothing for undefined', () => {
    expect(run('1 + 2')).toEqual(['result:3']);
    expect(run('"hi"')).toEqual(['result:hi']);
    expect(run('undefined')).toEqual([]);
    expect(run('nope.x')[0]).toBe('error:ReferenceError: nope is not defined');
    expect(run('throw 5')[0]).toBe('error:Uncaught 5');
    expect(run('{a: 1}')).toEqual(['result:{a: 1}']);
    expect(run('Math.max(1, 4)')).toEqual(['result:4']);
  });
  it('calls exposed functions; variables stay in the scope between lines, not on the page', () => {
    exposeToConsole('probe', { add: (a: number, b: number) => a + b });
    expect(run('probe.add(2, 3)')).toEqual(['result:5']);
    run('var wstTestVar = 7');
    run('other = 1');
    run('const third = 3');
    expect(run('wstTestVar * 2 + other + third')).toEqual(['result:18']);
    const page = globalThis as Record<string, unknown>;
    expect(page.wstTestVar).toBeUndefined();
    expect(page.other).toBeUndefined();
    resetConsoleScope();
    expect(run('other')[0]).toContain('ReferenceError');
  });
  it('cannot reach the page by name', () => {
    (globalThis as Record<string, unknown>).pageSecret = 1;
    expect(run('pageSecret')[0]).toContain('ReferenceError');
    expect(run('globalThis')[0]).toContain('ReferenceError');
    expect(run('process')[0]).toContain('ReferenceError');
    expect(run('this === undefined || typeof this.pageSecret')).not.toContain('result:number');
    delete (globalThis as Record<string, unknown>).pageSecret;
  });
  it('sends console calls to the log', () => {
    expect(run('console.warn("careful", 1)')).toEqual(['warn:careful 1']);
    expect(run('console.log("hi")')).toEqual(['info:hi']);
  });
  it('reports promises when they settle', async () => {
    const lines: string[] = [];
    evaluate('Promise.resolve(4)', (t, l = 'info') => lines.push(`${l}:${t}`));
    await Promise.resolve();
    expect(lines).toEqual(['debug:Promise pending…', 'result:Promise resolved: 4']);
  });
  it('inspects safely', () => {
    const a: Record<string, unknown> = { n: 1, list: [1, 'x'], m: new Map([[1, 2]]) };
    a.self = a;
    expect(inspect(a)).toBe('{n: 1, list: [1, "x"], m: Map(1) {1 => 2}, self: [Circular]}');
    expect(inspect({ get g() { throw new Error('ran'); } })).toBe('{g: (getter)}');
    expect(inspect(Array.from({ length: 30 }, (_, i) => i))).toContain('… 10 more');
    expect(inspect(() => 1)).toBe('ƒ (anonymous)()');
  });
  it('lists what is exposed and completes dotted names', () => {
    initConsoleScope();
    exposeToConsole('probe', { alpha: 1, alpine: 2 }, 'a test value');
    expect(helpText()).toContain('probe: a test value');
    expect(complete('pro')).toEqual({ text: 'probe', options: ['probe'] });
    expect(complete('1 + probe.al')).toEqual({ text: '1 + probe.alp', options: ['alpha', 'alpine'] });
    expect(complete('probe.alph').text).toBe('probe.alpha');
    expect(complete('zzz.q').options).toEqual([]);
  });
});

describe('game objects in the console', () => {
  it('describe the match from the client mirror', () => {
    const state = new ClientState();
    state.myId = 1;
    state.tick = 50;
    state.blueprints.register({ id: 0, owner: 1, name: 'Scout', parts: ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'] });
    const e = state.world.create();
    state.world.store(Unit).add(e, { blueprint: 0, owner: 1 });
    state.world.store(Position).add(e, { x: 3 * TILE, y: 5 * TILE });
    state.world.store(Health).add(e, { hp: 40 });
    const sent: unknown[] = [];
    let selected: readonly number[] = [];
    exposeGameToConsole({ state, send: (m) => sent.push(m), selection: () => selected, select: (ids) => (selected = ids), view: () => ({ x: 0, y: 0, radius: 1 }), tileToScreen: (x, y) => ({ x, y }), screenToTile: (x, y) => ({ x, y }), internals: {}, dev: true });
    expect(run('game.tick')).toEqual(['result:50']);
    expect(run('units.mine().length')).toEqual(['result:1']);
    expect(run('units.mine()[0].name + units.mine()[0].x')).toEqual(['result:Scout3']);
    expect(run('weather.sky')).toEqual(['result:Dry']);
    run(`units.select([${e}])`);
    expect(selected).toEqual([e]);
    run(`game.move([${e}], 4, 6)`);
    expect(sent).toEqual([{ t: 'order', units: [e], x: 4, y: 6, target: -1, queue: false }]);
    expect(complete('units.mi').text).toBe('units.mine');
  });
  it('offers only the read-only objects in a production build', () => {
    const state = new ClientState();
    const sent: unknown[] = [];
    exposeGameToConsole({ state, send: (m) => sent.push(m), selection: () => [], select: () => undefined, view: () => ({ x: 0, y: 0, radius: 1 }), tileToScreen: (x, y) => ({ x, y }), screenToTile: (x, y) => ({ x, y }), internals: { secret: 1 }, dev: false });
    expect(run('game.tick')).toEqual(['result:0']);
    expect(run('weather.sky')).toEqual(['result:Dry']);
    expect(run('map.width')).toEqual(['result:1']);
    expect(run('typeof game.send')).toEqual(['result:undefined']);
    expect(run('game.internals')).toEqual([]);
    expect(run('units')[0]).toContain('ReferenceError');
    expect(run('blueprints')[0]).toContain('ReferenceError');
    expect(helpText()).not.toContain('units:');
    expect(sent).toEqual([]);
  });
});

describe('net stats', () => {
  it('counts bytes and rates over the last second', () => {
    const n = new NetStats();
    n.recvText(100, 1000);
    n.recvTick(300, 1050);
    n.sent(40, 1060);
    expect(n.bytesIn).toBe(400);
    expect(n.bytesOut).toBe(40);
    expect(n.messagesIn).toBe(1);
    expect(n.ticksIn).toBe(1);
    // Read the same window the samples were written in.
    const r = (n as unknown as { inRate: { read(t: number): { bytes: number; messages: number } } }).inRate;
    expect(r.read(1090)).toEqual({ bytes: 400, messages: 2 });
    expect(r.read(2200)).toEqual({ bytes: 0, messages: 0 });
  });
  it('measures tick gaps, ignores stalls, counts missed ticks and drops', () => {
    const n = new NetStats();
    for (let i = 0; i <= 10; i++) n.recvTick(10, i * 100 + (i % 2 ? 10 : 0));
    const t = n.tickMs;
    expect(t.samples).toBe(10);
    expect(t.mean).toBeCloseTo(100);
    expect(t.variance).toBeGreaterThan(0);
    expect(t.min).toBe(90);
    expect(t.max).toBe(110);
    n.recvTick(10, 5000);
    expect(n.stalls).toBe(1);
    expect(n.tickMs.samples).toBe(10);
    n.tickNumber(1);
    n.tickNumber(5);
    expect(n.missedTicks).toBe(3);
    n.opened(0);
    n.closed(true);
    n.opened(1);
    n.sendDropped();
    n.closed(false);
    n.failed();
    expect([n.drops, n.reconnects, n.refused, n.errors, n.droppedSends]).toEqual([1, 1, 1, 1, 1]);
    n.reset();
    expect(n.summary().bytesIn).toBe(0);
  });
  it('tells listeners when the graph is switched, once per change', () => {
    const n = new NetStats();
    const seen: boolean[] = [];
    n.onGraph((on) => seen.push(on));
    n.graph = true;
    n.graph = true;
    n.graph = false;
    expect(seen).toEqual([true, false]);
  });
});

describe('remembered console switches', () => {
  const memory = (): Storage => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
  };
  it('keeps a switch until it is unset', () => {
    const s = memory();
    expect(readSettings(s)).toEqual({});
    writeSetting('netGraph', true, s);
    writeSetting('logLevel', 2, s);
    expect(readSettings(s)).toEqual({ netGraph: true, logLevel: 2 });
    writeSetting('netGraph', undefined, s);
    expect(readSettings(s)).toEqual({ logLevel: 2 });
    writeSetting('logLevel', undefined, s);
    expect(s.getItem('wst-console')).toBeNull();
  });
  it('ignores damaged or out-of-range data and missing storage', () => {
    const s = memory();
    s.setItem('wst-console', '{"netGraph":"yes","logLevel":-3}');
    expect(readSettings(s)).toEqual({});
    s.setItem('wst-console', 'not json');
    expect(readSettings(s)).toEqual({});
    expect(() => writeSetting('netGraph', true, undefined)).not.toThrow();
  });
  it('log.level turns anything into an integer and tells listeners once per change', () => {
    const seen: number[] = [];
    const off = log.onLevel((n) => seen.push(n));
    log.level = '2' as unknown as number;
    log.level = 2;
    log.level = 'x' as unknown as number;
    log.level = 1.9;
    off();
    log.level = 0;
    expect(seen).toEqual([2, 0, 1]);
  });
});

describe('console input', () => {
  it('walks input history', () => {
    const h = new InputHistory();
    h.push('a');
    h.push('b');
    expect([h.prev(), h.prev(), h.prev(), h.next(), h.next(), h.next()]).toEqual(['b', 'a', 'a', 'b', '', '']);
  });
  it('the key is a rebindable control defaulting to the Backquote key', () => {
    expect(ACTIONS.find((a) => a.id === 'console')?.defaults).toEqual(['key:Backquote']);
  });
});
