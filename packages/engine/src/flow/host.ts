import type { BlockTable } from './blocks';
import type { EventTable } from './events';

/** Maximum number of arguments a host builtin may take. */
export const MAX_ARGS = 8;

/**
 * What a call is, which decides where it may appear and how the editor shows it:
 *  - query: reads state (may cost energy, e.g. a scan); usable inside expressions;
 *  - action: a one-shot effect now; a statement (its result can be bound with `const`);
 *  - config: a runtime standing setting of a module or the CPU; a statement, written `config.name(...)`.
 */
export type CallKind = 'query' | 'action' | 'config';

/** The compile-time view of a host builtin: enough to resolve names and check arity. */
export interface BuiltinSig {
  readonly name: string;
  readonly argc: number;
  /**
   * Fewest arguments a call may be written with (default: argc). The arguments after it are optional trailing ones:
   * the compiler pads a short call with 0, so the VM and the builtin always see `argc` arguments.
   */
  readonly minArgc?: number;
  readonly kind: CallKind;
  /** Extra cycles charged when the call runs, on top of its node and arc costs. */
  readonly cost: number;
  readonly doc?: string;
  /**
   * Long-running (latent) calls: the engine carries the job out and reports how it ended. The names are the
   * outcomes a program can attach chains to (`harvest(field, { full: () => { ... } })`), in display order.
   */
  readonly outcomes?: readonly string[];
  /**
   * A blocking call suspends the handler at its statement; the host resumes it later with `resumeBlocked(fs, token)`
   * (the token is `fs.blockToken` while the call runs) and it carries on at the next statement with its locals intact.
   * Must be an action without outcomes. Costs nothing extra to the other calls; the unit host has none.
   */
  readonly blocking?: boolean;
  /** Indices of the arguments that are text in quotes rather than numbers (`alert("hi", 2000)`). */
  readonly text?: readonly number[];
  /** Cycles spent in this builtin are not billed as CPU energy (e.g. rest). */
  readonly free?: boolean;
  /** Returns a list (`findResources(10)`): it can only start a chain (`.filter(...)`, `.first()`), never stand alone. */
  readonly list?: boolean;
  /** Documentation metadata. */
  readonly group?: string;
  readonly args?: readonly string[];
  /**
   * Where the call lives in the object tree programs see, such as `self.hp` or `self.modules.weapon.fire`. The text
   * form reads and writes this; the flat `name(...)` still reads, and is what the graph and the VM use.
   */
  readonly member?: string;
  /** Written without parentheses, as a read-only property (`self.hp`). */
  readonly prop?: boolean;
}

/** How a call is written in the text form: its place in the object tree if it has one, else `config.name` or `name`. */
export function callSyntax(b: Pick<BuiltinSig, 'name' | 'kind' | 'member' | 'prop'>): string {
  return b.member ?? (b.kind === 'config' ? `config.${b.name}` : b.name);
}

/** `callSyntax` with its call brackets (none for a property): `self.hp`, `self.modules.weapon.fire(h)`. */
export function callSignature(b: Pick<BuiltinSig, 'name' | 'kind' | 'member' | 'prop' | 'args' | 'minArgc'>): string {
  const args = (b.args ?? []).map((a, i) => (b.minArgc !== undefined && i >= b.minArgc ? `${a}?` : a));
  return b.prop ? callSyntax(b) : `${callSyntax(b)}(${args.join(', ')})`;
}

/** True if a call written with `n` arguments is the right length for this builtin. */
export const argcOk = (b: Pick<BuiltinSig, 'argc' | 'minArgc'>, n: number): boolean => n <= b.argc && n >= (b.minArgc ?? b.argc);

/** `takes 2 argument(s)` or `takes 1 to 2 argument(s)`. */
export const argcText = (b: Pick<BuiltinSig, 'argc' | 'minArgc'>): string => (b.minArgc !== undefined && b.minArgc < b.argc ? `${b.minArgc} to ${b.argc}` : String(b.argc));

/** A host function exposed to programs. Flow knows nothing about the game; it only calls these. */
export interface Builtin<Ctx> extends BuiltinSig {
  readonly fn: (ctx: Ctx, args: Int32Array) => number;
  /** For a list source: writes up to `out.length` handles into `out`, nearest first, and returns how many. */
  readonly fill?: (ctx: Ctx, args: Int32Array, out: Int32Array) => number;
}

export type HostApi<Ctx> = readonly Builtin<Ctx>[];

/** Everything the compiler needs to know about the host. */
export interface FlowHost {
  readonly api: readonly BuiltinSig[];
  /** Named integer constants (MOVE, ENEMY, ...). */
  readonly constants: ReadonlyMap<string, number>;
  /** Hotkeys that Button blocks may not use, with what uses them. */
  readonly reservedKeys?: ReadonlyMap<string, string>;
  /** Other names a module goes by in `self.modules[...]` (`gun` for `weapon`). The text form always prints the real name. */
  readonly moduleAliases?: ReadonlyMap<string, string>;
  /**
   * The events this kind of script handles. Compiling, checking, printing and parsing read them from here, so a
   * host's programs can only name its own events. A host that names none gets the unit script events.
   */
  readonly events?: EventTable;
  /** The built-in blocks (`use(Name)`) this kind of script has. A host that names none gets the unit blocks; `makeBlockTable([])` means none. */
  readonly blocks?: BlockTable;
  /**
   * Text (`'T_TIMER' + n`) may be used as a value, kept in variables and passed to any argument a call marks as text.
   * The host must give the runtime a `TextPool` (`running.pool`). Unit programs leave this off: text there is only
   * allowed where a call takes it, and lasts one statement.
   */
  readonly textValues?: boolean;
}
