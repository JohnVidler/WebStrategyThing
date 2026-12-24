/**
 * The in-game console's data: a bounded log of game events and debug lines, and the history of typed
 * lines (which `consoleEval.ts` runs as JavaScript). Pure data, no DOM, so it can be tested; `gameConsole.ts` is the
 * panel. Anything on the page may call `logLine`; lines are kept (up to `MAX_LINES`) whether or
 * not the console is open, so opening it shows what already happened.
 */

/** `event`: something that happened in the game. `debug`: developer detail. `input`: a line the player typed. `result`: what it returned. */
export type LogLevel = 'info' | 'event' | 'warn' | 'error' | 'debug' | 'input' | 'result';

export interface LogEntry {
  readonly id: number;
  /** Wall-clock milliseconds when the line was written. */
  readonly time: number;
  readonly level: LogLevel;
  readonly text: string;
}

/** Oldest lines drop off first. */
export const MAX_LINES = 500;
/** A longer line is cut (a runaway message must not eat memory). */
export const MAX_LINE_CHARS = 600;

export class ConsoleLog {
  private lines: LogEntry[] = [];
  private nextId = 1;
  private listeners = new Set<(entry: LogEntry | null) => void>();

  get entries(): readonly LogEntry[] {
    return this.lines;
  }

  add(level: LogLevel, text: string, time = Date.now()): void {
    // Multi-line text becomes one entry per line.
    for (const part of String(text).split(/\r?\n/)) {
      const entry: LogEntry = { id: this.nextId++, time, level, text: part.length > MAX_LINE_CHARS ? `${part.slice(0, MAX_LINE_CHARS)}…` : part };
      this.lines.push(entry);
      if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
      for (const fn of this.listeners) fn(entry);
    }
  }

  clear(): void {
    this.lines = [];
    for (const fn of this.listeners) fn(null);
  }

  /** Called with each new entry, or `null` when the log was cleared. Returns the unsubscribe function. */
  subscribe(fn: (entry: LogEntry | null) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

/** The page's one log. */
export const gameLog = new ConsoleLog();
export const logLine = (level: LogLevel, text: string): void => gameLog.add(level, text);

// ---------------------------------------------------------------- the `log` object

/** What each `log.level` adds (level 0 logs no debug lines at all). */
export const LOG_LEVELS: readonly string[] = [
  '0: off (the default): no debug lines',
  '1: state changes: menu and page changes, rooms, the socket connecting, closing and retrying, match start and end, the Designer',
  '2: adds every message to and from the server (its type), orders and placement, music and sound changes',
  '3: adds detail: message sizes, a line every few seconds of play, menu refreshes',
];

/**
 * The page's debug log switch, also in the console as `log`. Set `log.level` (an integer, 0 to 3) to
 * choose how much debug logging is done; 0 is none. Code calls `log.debug(level, text)`: nothing is
 * built or written unless `log.level` is at least `level`. Pass a function for text that costs
 * something to build, so a disabled line costs one comparison.
 */
let levelValue = 0;
const levelListeners = new Set<(level: number) => void>();

export const log = {
  /** An integer, 0 (off) upwards; anything else typed in the console is turned into one. It is remembered between visits (`consoleSettings.ts`). */
  get level(): number {
    return levelValue;
  },
  set level(value: number) {
    const n = Math.max(0, Math.trunc(Number(value)) || 0);
    if (n === levelValue) return;
    levelValue = n;
    for (const fn of levelListeners) fn(n);
  },
  /** Called when `level` changes. Returns the unsubscribe function. */
  onLevel(fn: (level: number) => void): () => void {
    levelListeners.add(fn);
    return () => levelListeners.delete(fn);
  },
  /** Writes a debug line if `log.level >= level`. */
  debug(level: number, text: string | (() => string)): void {
    if (levelValue >= level) gameLog.add('debug', typeof text === 'function' ? text() : text);
  },
  /** True when debug lines of this level are being written (guard work that would otherwise be wasted). */
  enabled: (level: number): boolean => levelValue >= level,
  /** Lists what each level does. */
  levels: (): void => gameLog.add('info', LOG_LEVELS.join('\n')),
};

// ---------------------------------------------------------------- history

/** Previously typed lines, walked with Up and Down like a shell. */
export class InputHistory {
  private items: string[] = [];
  private pos = 0;
  constructor(private readonly max = 50) {}

  push(line: string): void {
    if (line && this.items[this.items.length - 1] !== line) this.items.push(line);
    if (this.items.length > this.max) this.items.shift();
    this.pos = this.items.length;
  }

  /** The older line, or the oldest again at the top. */
  prev(): string | undefined {
    if (!this.items.length) return undefined;
    this.pos = Math.max(0, this.pos - 1);
    return this.items[this.pos];
  }

  /** The newer line, or `''` (a blank prompt) after the newest. */
  next(): string | undefined {
    if (!this.items.length) return undefined;
    this.pos = Math.min(this.items.length, this.pos + 1);
    return this.items[this.pos] ?? '';
  }

  resetPosition(): void {
    this.pos = this.items.length;
  }
}
