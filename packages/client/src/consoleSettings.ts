/**
 * Console switches that stay set until the player unsets them (`net.graph`, `graphics.graph`, `log.level`): kept in
 * local storage under `wst-console`, like the controls and music settings. A switch at its default
 * (false, 0) is removed rather than stored, and anything unreadable or out of range is ignored.
 */

const KEY = 'wst-console';

export interface ConsoleSettings {
  /** The network graph panel is on. */
  netGraph?: true;
  /** The frame graph panel is on. */
  frameGraph?: true;
  /** Debug logging level, 1 or more (0 is not stored). */
  logLevel?: number;
}

const store = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined; // storage blocked (some private modes)
  }
};

/** The saved switches; a missing, damaged or out-of-range entry reads as unset. */
export function readSettings(storage: Storage | undefined = store()): ConsoleSettings {
  const out: ConsoleSettings = {};
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? '{}') as Record<string, unknown>;
    if (raw.netGraph === true) out.netGraph = true;
    if (raw.frameGraph === true) out.frameGraph = true;
    if (typeof raw.logLevel === 'number' && Number.isInteger(raw.logLevel) && raw.logLevel >= 1 && raw.logLevel <= 99) out.logLevel = raw.logLevel;
  } catch {
    // damaged: start clean
  }
  return out;
}

/** Saves one switch, or removes it when `value` is undefined (its default). */
export function writeSetting<K extends keyof ConsoleSettings>(name: K, value: ConsoleSettings[K] | undefined, storage: Storage | undefined = store()): void {
  if (!storage) return;
  const next: ConsoleSettings = readSettings(storage);
  if (value === undefined) delete next[name];
  else next[name] = value;
  try {
    if (Object.keys(next).length) storage.setItem(KEY, JSON.stringify(next));
    else storage.removeItem(KEY);
  } catch {
    // full or blocked: the switch just will not be remembered
  }
}
