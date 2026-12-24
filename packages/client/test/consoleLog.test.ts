import { afterEach, describe, expect, it } from 'vitest';
import { Health, Position, TILE, Unit } from '@wst/engine';
import { complete, evaluate, exposeToConsole, helpText, hideFromConsole, initConsoleScope, inspect, resetConsoleScope } from '../src/consoleEval';
import { exposeGameToConsole } from '../src/consoleGame';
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
    exposeGameToConsole({ state, send: (m) => sent.push(m), selection: () => selected, select: (ids) => (selected = ids), view: () => ({ x: 0, y: 0, radius: 1 }), tileToScreen: (x, y) => ({ x, y }), screenToTile: (x, y) => ({ x, y }), internals: {} });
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
