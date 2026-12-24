import { gameLog, type LogLevel } from './consoleLog';

/**
 * What the console does with a typed line: it is run as JavaScript, like the browser's own console,
 * and the result is printed. The code runs in its own scope, not the page's: it cannot see or change
 * `window`, `document` or the page's variables by name, and its own variables (`x = 5`, `var y = 1`)
 * live in the scope and stay for the next line. What it can reach is what pages offer with
 * `exposeToConsole` (`game`, `units`, `weather`...) plus the standard built-ins (`Math`, `JSON`...).
 * This keeps typed code from clobbering the page by accident; it is not a security boundary (the
 * objects it is given are the page's own, and it is the player's own browser, as with devtools).
 */

export type Print = (text: string, level?: LogLevel) => void;

const MAX_ITEMS = 20;
const MAX_DEPTH = 2;
const MAX_STRING = 200;

/** A short, single-line, cycle-safe description of any value (not a full dump: long things are cut). */
export function inspect(value: unknown, depth = 0, seen: object[] = []): string {
  switch (typeof value) {
    case 'string':
      return depth === 0 ? value : JSON.stringify(value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value);
    case 'function':
      return `ƒ ${value.name || '(anonymous)'}()`;
    case 'bigint':
      return `${value}n`;
    case 'symbol':
      return value.toString();
    case 'object':
      break;
    default:
      return String(value);
  }
  if (value === null) return 'null';
  const obj = value as object;
  if (seen.includes(obj)) return '[Circular]';
  if (obj instanceof Error) return `${obj.name}: ${obj.message}`;
  if (typeof Node !== 'undefined' && obj instanceof Node) {
    const el = obj as Element;
    return el.nodeType === 1 ? `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}>` : `#${obj.nodeName}`;
  }
  if (obj instanceof Promise) return 'Promise {…}';
  const name = (obj as { constructor?: { name?: string } }).constructor?.name ?? 'Object';
  if (depth >= MAX_DEPTH) return Array.isArray(obj) ? `Array(${obj.length})` : `${name} {…}`;
  const next = [...seen, obj];
  const cut = (parts: string[], total: number): string => (total > parts.length ? [...parts, `… ${total - parts.length} more`].join(', ') : parts.join(', '));
  if (Array.isArray(obj) || ArrayBuffer.isView(obj)) {
    const arr = obj as ArrayLike<unknown>;
    const parts: string[] = [];
    for (let i = 0; i < Math.min(arr.length, MAX_ITEMS); i++) parts.push(inspect(arr[i], depth + 1, next));
    return `${Array.isArray(obj) ? '' : `${name}(${arr.length}) `}[${cut(parts, arr.length)}]`;
  }
  if (obj instanceof Map) return `Map(${obj.size}) {${cut([...obj].slice(0, MAX_ITEMS).map(([k, v]) => `${inspect(k, depth + 1, next)} => ${inspect(v, depth + 1, next)}`), obj.size)}}`;
  if (obj instanceof Set) return `Set(${obj.size}) {${cut([...obj].slice(0, MAX_ITEMS).map((v) => inspect(v, depth + 1, next)), obj.size)}}`;
  const keys = Object.keys(obj);
  const parts = keys.slice(0, MAX_ITEMS).map((k) => {
    // Never run a getter just to print it.
    const d = Object.getOwnPropertyDescriptor(obj, k);
    return `${k}: ${d && 'value' in d ? inspect(d.value, depth + 1, next) : '(getter)'}`;
  });
  return `${name === 'Object' ? '' : `${name} `}{${cut(parts, keys.length)}}`;
}

const errorText = (err: unknown): string => (err instanceof Error ? `${err.name}: ${err.message}` : `Uncaught ${inspect(err)}`);

// ---------------------------------------------------------------- the scope

interface Exposed {
  value: unknown;
  doc: string;
}
const exposed = new Map<string, Exposed>();
/** Variables the typed code made. */
const variables = new Map<string, unknown>();

/** Standard built-ins the typed code may use (looked up on the real global, never anything else of the page's). */
const BUILTINS = [
  'Array', 'ArrayBuffer', 'BigInt', 'Boolean', 'DataView', 'Date', 'Error', 'EvalError', 'Float32Array', 'Float64Array', 'Infinity', 'Int16Array', 'Int32Array', 'Int8Array', 'Intl', 'JSON', 'Map', 'Math', 'NaN', 'Number', 'Object', 'Promise',
  'RangeError', 'ReferenceError', 'RegExp', 'Set', 'String', 'Symbol', 'SyntaxError', 'TypeError', 'Uint16Array', 'Uint32Array', 'Uint8Array', 'Uint8ClampedArray', 'URIError', 'WeakMap', 'WeakSet', 'decodeURIComponent', 'encodeURIComponent', 'isFinite', 'isNaN', 'parseFloat', 'parseInt', 'undefined',
];
const BUILTIN_SET = new Set(BUILTINS);

let currentPrint: Print = (text, level = 'info') => gameLog.add(level, text);

/** The scope's `console`: lines go to this console (and on to the browser's own, so devtools still see them). */
const scopeConsole = Object.fromEntries(
  (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => [
    m,
    (...args: unknown[]) => {
      (console as unknown as Record<string, (...a: unknown[]) => void>)[m](...args);
      currentPrint(args.map((a) => inspect(a)).join(' '), m === 'log' ? 'info' : m);
    },
  ]),
);

/** The value of a name in the scope (typed variables win, then what pages offer, then built-ins), or `found: false`. */
function lookup(name: string): { found: boolean; value?: unknown } {
  if (variables.has(name)) return { found: true, value: variables.get(name) };
  const e = exposed.get(name);
  if (e) return { found: true, value: e.value };
  if (name === 'console') return { found: true, value: scopeConsole };
  if (name === 'eval') return { found: true, value: eval };
  if (BUILTIN_SET.has(name)) return { found: true, value: (globalThis as unknown as Record<string, unknown>)[name] };
  return { found: false };
}

const rootNames = (): string[] => [...new Set([...variables.keys(), ...exposed.keys(), 'console', ...BUILTINS])].sort();

/**
 * Every identifier resolves here (`has` is always true), so nothing falls through to `window`:
 * unknown names throw ReferenceError, and assignments to undeclared names become scope variables.
 */
const scope = new Proxy(Object.create(null) as object, {
  has: (_t, k) => typeof k === 'string' && k !== '__s' && k !== '__c' && k !== 'arguments',
  get: (_t, k) => {
    if (typeof k !== 'string') return undefined; // Symbol.unscopables and friends
    const r = lookup(k);
    if (!r.found) throw new ReferenceError(`${k} is not defined`);
    return r.value;
  },
  set: (_t, k, v) => {
    if (typeof k === 'string') variables.set(k, v);
    return true;
  },
  deleteProperty: (_t, k) => typeof k === 'string' && variables.delete(k),
});

// A sloppy function (`new Function` always is) so `with` is allowed; `this` is the scope too, never `window`.
const runner = new Function('__s', '__c', 'with (__s) { return eval(__c); }') as (this: object, s: object, c: string) => unknown;
const run = (code: string): unknown => runner.call(scope, scope, code);

/** `const x = 1` / `let x = 1` on one line would vanish after the line; keep them as scope variables instead. */
const keepDeclarations = (code: string): string => code.replace(/^(\s*)(?:const|let)\s+([A-Za-z_$][\w$]*\s*=)/, '$1$2');

/**
 * Runs one typed line as JavaScript in the console's scope and prints the value. A promise is printed
 * when it settles. Errors are printed, never thrown.
 */
export function evaluate(code: string, print: Print): void {
  currentPrint = print;
  const src = keepDeclarations(code);
  let result: unknown;
  try {
    // A line starting with { is an object, as in the browser console; if that does not parse, run it as a block.
    const brace = /^\s*\{/.test(src);
    try {
      result = run(brace ? `(${src})` : src);
    } catch (err) {
      if (!brace || !(err instanceof SyntaxError)) throw err;
      result = run(src);
    }
  } catch (err) {
    print(errorText(err), 'error');
    return;
  }
  if (result instanceof Promise) {
    print('Promise pending…', 'debug');
    result.then(
      (v) => print(`Promise resolved: ${inspect(v)}`, 'result'),
      (e) => print(`Promise rejected: ${errorText(e)}`, 'error'),
    );
  } else if (result !== undefined) print(inspect(result), 'result');
}

/** Makes `value` reachable from the console by `name` (replacing an earlier one). `doc` is one line for `help()`. */
export function exposeToConsole(name: string, value: unknown, doc = ''): void {
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) throw new Error(`Bad console name "${name}"`);
  exposed.set(name, { value, doc });
}

/** Takes a name back (a page's objects go when the page tears them down). */
export function hideFromConsole(name: string): void {
  exposed.delete(name);
}

/** Forgets the variables typed code made. */
export function resetConsoleScope(): void {
  variables.clear();
}

/** The listing `help()` prints. */
export function helpText(): string {
  const lines = ['Type JavaScript and press Enter (the console has its own scope; Tab completes names). Available:'];
  for (const [name, e] of [...exposed].sort(([a], [b]) => (a < b ? -1 : 1))) lines.push(`  ${name}${e.doc ? `: ${e.doc}` : ''}`);
  lines.push('Your own variables stay between lines (x = 5, var y = 1, const z = 2 on one line).');
  return lines.join('\n');
}

/** Sets up the always-present names (safe to call again). */
export function initConsoleScope(): void {
  exposeToConsole('help', () => gameLog.add('info', helpText()), 'list what is available here');
  exposeToConsole('clear', () => gameLog.clear(), 'empty the log');
  exposeToConsole('reset', () => resetConsoleScope(), 'forget the variables you made');
}

// ---------------------------------------------------------------- Tab completion

/** Property names reachable on a value (names only: a getter is never run to complete a name). */
function namesOf(target: unknown): string[] {
  if (target === null || target === undefined || (typeof target !== 'object' && typeof target !== 'function')) return [];
  const out = new Set<string>();
  let o: object | null = target as object;
  for (let hops = 0; o && o !== Object.prototype && o !== Function.prototype && hops < 6; hops++, o = Object.getPrototypeOf(o)) for (const k of Object.getOwnPropertyNames(o)) if (k !== 'constructor' && /^[A-Za-z_$][\w$]*$/.test(k)) out.add(k);
  return [...out].sort();
}

/** The value at a dotted path through plain data properties (undefined at the first getter or gap). */
function walk(path: string[]): unknown {
  const first = lookup(path[0]);
  if (!first.found) return undefined;
  let cur = first.value;
  for (const key of path.slice(1)) {
    if (cur === null || cur === undefined || (typeof cur !== 'object' && typeof cur !== 'function')) return undefined;
    let o: object | null = cur as object;
    let d: PropertyDescriptor | undefined;
    for (let hops = 0; o && !d && hops < 6; hops++, o = Object.getPrototypeOf(o)) d = Object.getOwnPropertyDescriptor(o, key);
    if (!d || !('value' in d)) return undefined;
    cur = d.value;
  }
  return cur;
}

/** The completions for the dotted name at the end of `text`: the new full text (the longest shared start) and the candidates. */
export function complete(text: string): { text: string; options: string[] } {
  const m = /[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\.?$|\.$/.exec(text);
  const word = m ? m[0] : '';
  const head = text.slice(0, text.length - word.length);
  if (!m && text.trim() !== '' && !/[\s(,=+\-*/!<>?:;[{&|]$/.test(text)) return { text, options: [] };
  const parts = word.split('.');
  const prefix = parts.pop() ?? '';
  const pool = parts.length ? namesOf(walk(parts)) : rootNames();
  const names = pool.filter((n) => n.startsWith(prefix));
  if (!names.length) return { text, options: [] };
  let common = names[0];
  for (const n of names) while (!n.startsWith(common)) common = common.slice(0, -1);
  return { text: head + [...parts, common].join('.'), options: names };
}
