/**
 * Event sources: the only entry points of a program. Each event has a fixed id (append
 * only), parameters that become data outputs of its block, and a configuration schema:
 * the settings of whatever raises it (sensor sweep, filters, timers, button label).
 * Configuration is constants only and costs nothing to run; hardware limits clamp it.
 */

import { TaskFlag } from '../game/tasks';

export type ConfigType = 'int' | 'ints' | 'string';

export interface ConfigField {
  readonly name: string;
  readonly type: ConfigType;
  /** Default for `int` / `string`; for `ints` the default list. */
  readonly default: number | string | readonly number[];
  readonly min?: number;
  readonly max?: number;
  readonly doc: string;
}

export interface EventDef {
  readonly id: number;
  readonly name: string;
  readonly params: readonly string[];
  readonly config: readonly ConfigField[];
  /** A class may have several blocks of this event, each with its own configuration. */
  readonly multi: boolean;
  readonly doc: string;
}

/** Sensor kinds a `Detected` block can watch, in constants form. */
export const DetectKind = { Enemy: 1, Resource: 2, DamagedAlly: 3, Missile: 4, Flier: 5, Air: 6 } as const;
/** Order policy constants. */
export const OrderPolicy = { Queue: 0, Replace: 1 } as const;
/** Which kind of link carried a Message. */
export const CommsLink = { Radio: 1, Laser: 2 } as const;
/** Which senders an Order block listens to (a mask: the player and a building together are 3). */
export const OrderSource = { Anyone: 0, Player: TaskFlag.Player, Building: TaskFlag.Building } as const;
/** An on/off setting stored as 0 or 1. */
export const Toggle = { Off: 0, On: 1 } as const;
/** The Message block's link setting when it listens to both radio and laser. */
export const CommsAny = 0;
export const DetectSort = { Nearest: 0, Weakest: 1, Strongest: 2, MostDamaged: 3 } as const;

/** Constants usable in programs, besides the game's own (MOVE, ENEMY, ...). */
export const FLOW_CONSTANT_DOCS: readonly (readonly [string, number, string])[] = [
  ['RADIO', CommsLink.Radio, 'Message link: a radio message'],
  ['LASER', CommsLink.Laser, 'Message link: a laser-link message'],
  ['QUEUE', OrderPolicy.Queue, 'Order policy: urgent orders wait their turn'],
  ['REPLACE', OrderPolicy.Replace, 'Order policy: an urgent order replaces the plan'],
  ['ENEMY', DetectKind.Enemy, 'Detected kind: an enemy unit or building'],
  ['RESOURCE', DetectKind.Resource, 'Detected kind: a resource field with matter left'],
  ['DAMAGED_ALLY', DetectKind.DamagedAlly, 'Detected kind: an own unit or building missing hit points'],
  ['MISSILE', DetectKind.Missile, 'Detected kind: an enemy missile in flight (ENEMY reports them too, among everything else)'],
  ['FLIER', DetectKind.Flier, 'Detected kind: an enemy flying unit (ENEMY reports them too, among everything else); flak can shoot these'],
  ['AIR', DetectKind.Air, 'Detected kind: an enemy missile or enemy flying unit, whichever is nearest (what flak shoots; one kind, so even a basic sensor sees both)'],
  ['NEAREST', DetectSort.Nearest, 'Detected sort: closest first'],
  ['WEAKEST', DetectSort.Weakest, 'Detected sort: fewest hit points first (better sensors)'],
  ['STRONGEST', DetectSort.Strongest, 'Detected sort: most hit points first (better sensors)'],
  ['MOST_DAMAGED', DetectSort.MostDamaged, 'Detected sort: lowest health percentage first (better sensors)'],
];

const int = (name: string, def: number, min: number, max: number, doc: string): ConfigField => ({ name, type: 'int', default: def, min, max, doc });
const ints = (name: string, def: readonly number[], doc: string): ConfigField => ({ name, type: 'ints', default: def, doc });

export const EVENTS: readonly EventDef[] = [
  {
    id: 1, name: 'Spawned', params: ['reason'], config: [], multi: true, // several blocks may handle it: a voice greeting beside a program's own start-up
    doc: 'The unit was just built (reason 0) or rebooted after a crash or a new program (reason 1).',
  },
  {
    id: 2, name: 'Idle', params: [], multi: false,
    config: [int('interval', 1, 1, 600, 'Fire at most every this many ticks')],
    doc: 'The CPU was evaluated and nothing else is queued or running. Never fires while there is other work, and a class without an Idle block never pays for idling. `rest(n)` pauses it.',
  },
  {
    id: 3, name: 'Every', params: [], multi: true,
    config: [int('ticks', 10, 1, 6000, 'Period in ticks')],
    doc: 'A repeating timer.',
  },
  {
    id: 4, name: 'Timer', params: ['id'], multi: true,
    config: [ints('ids', [], 'Only these timer ids (empty: any)')],
    doc: 'A one-shot timer set by `after(ticks, id)` went off.',
  },
  {
    id: 5, name: 'Order', params: ['type', 'tx', 'ty', 'target'], multi: true,
    config: [
      ints('types', [], 'Only these task types, such as MOVE (empty: any)'),
      int('from', OrderSource.Anyone, 0, 3, 'Only orders from FROM_PLAYER (1), FROM_BUILDING (2) or both (3); 0 = anyone'),
      int('urgent', OrderPolicy.Queue, 0, 1, 'QUEUE (0): urgent orders wait their turn like any other. REPLACE (1): an urgent order drops every older order and cancels the current activity first'),
    ],
    doc: 'An order reached the front of the unit\'s order list: the player or a building gave it while the unit was free, an urgent order replaced the plan, or nextOrder() moved on to it.',
  },
  { id: 6, name: 'Arrived', params: [], config: [], multi: false, doc: 'Travel finished (or ended near the goal).' },
  {
    id: 7, name: 'Damaged', params: ['amount', 'attacker'], multi: true, // several blocks may handle it: a voice reaction beside a smoke screen
    config: [int('minAmount', 0, 0, 100000, 'Ignore hits smaller than this')],
    doc: 'The unit took damage. `attacker` is the owner id of the weapon that hit.',
  },
  {
    id: 8, name: 'Detected', params: ['kind', 'handle'], multi: true,
    config: [
      ints('watch', [DetectKind.Enemy], 'Kinds to look for, in priority order (better sensors allow more)'),
      int('range', 255, 1, 255, 'Sweep radius in tiles (capped by the sensor)'),
      int('interval', 5, 1, 600, 'Ticks between sweeps (at least the sensor minimum)'),
      int('sort', DetectSort.Nearest, 0, 3, 'Which candidate is reported first (better sensors allow more modes)'),
      int('limit', 1, 1, 8, 'Most reports per sweep (better sensors allow more)'),
    ],
    doc: 'The sensor swept and found something. Raised once per report, in priority order, only when something is found; each sweep costs the sensor its energy.',
  },
  {
    id: 9, name: 'Visitor', params: ['reason', 'visitor'], multi: true,
    config: [ints('reasons', [], 'Only these reasons, PRODUCED or DOCKED (empty: any)')],
    doc: 'Building: a unit was just produced here or docked here. While the handler runs, order() and the visitor queries apply to that unit.',
  },
  {
    id: 10, name: 'Button', params: ['tx', 'ty', 'target'], multi: true,
    config: [
      { name: 'label', type: 'string', default: 'Button', doc: 'Text on the button' },
      { name: 'key', type: 'string', default: '', doc: 'Hotkey: one upper-case letter' },
      int('aim', Toggle.Off, 0, 1, '1: the player picks a point or unit on the map after pressing it'),
      { name: 'name', type: 'string', default: '', doc: 'Identifier (defaults to the label)' },
    ],
    doc: 'The player pressed this button. Aimed buttons carry the picked tile and target handle (-1 if none); others the unit\'s own tile.',
  },
  {
    id: 11, name: 'EnergyLow', params: [], multi: false,
    config: [int('below', 25, 1, 99, 'Percent')],
    doc: 'Stored energy fell below the threshold.',
  },
  {
    id: 13, name: 'Free', params: [], multi: false,
    config: [int('repeat', 0, 0, 6000, 'Ask again every this many ticks while the unit stays free (0: only once)')],
    doc: 'The unit has nothing left to do: a job ended with no chain attached, or there is no next order, or it was just built. Raised once when that happens, and again every `repeat` ticks while the unit stays free, so a free unit can look for work without polling.',
  },
  {
    id: 14, name: 'Message', params: ['channel', 'value', 'sender', 'link'], multi: true,
    config: [
      ints('channels', [], 'Only these channels (empty: any)'),
      int('link', CommsAny, 0, 2, 'Only RADIO (1) or LASER (2) messages; 0 = either'),
    ],
    doc: 'A radio or laser message from an allied unit or building reached this one. `channel` and `value` are what the sender passed to radioSend / laserSend, `sender` is its handle and `link` is RADIO or LASER. Needs a radio or laser module of the same kind.',
  },
  {
    id: 15, name: 'Died', params: [], config: [], multi: true,
    doc: 'The unit was destroyed. The handler gets one last turn, in the tick it dies (within the CPU\'s cycles for a tick), so it can say a last word with `voice()`; what it orders or starts goes nowhere, and a unit with no working CPU says nothing.',
  },
  {
    id: 16, name: 'Flat', params: [], config: [], multi: true,
    doc: 'The unit just ran out of energy. It has no power to run on, so the handler gets one last turn in that tick (within the CPU\'s cycles for a tick), as with Died: it can say a line with `voice()`; what it orders or starts goes nowhere.',
  },
  {
    id: 17, name: 'Revived', params: [], config: [], multi: true,
    doc: 'The unit has energy again after going flat (somebody supplied it).',
  },
  {
    id: 18, name: 'Bored', params: [], config: [
      int('after', 600, 10, 36000, 'Ticks the unit must have had nothing to do (no order, no job) before it fires'),
      int('repeat', 0, 0, 36000, 'Fire again every this many ticks while it stays free (0: only once)'),
    ], multi: true,
    doc: 'The unit has had nothing to do for a long time: no orders and no job for `after` ticks (a tick is a tenth of a second). A class without a Bored block never pays for the count.',
  },
  {
    id: 19, name: 'Killed', params: ['building'], config: [], multi: true,
    doc: 'The unit destroyed an enemy with a weapon of its own (`building` is 1 if it was a building, 0 for a unit). Guns, cannons, missiles, mortars and railguns count; flames, lightning and shield bursts do not (they no longer know who fired them).',
  },
  {
    id: 12, name: 'EnergyFull', params: [], multi: false,
    config: [int('above', 95, 2, 100, 'Percent')],
    doc: 'Stored energy rose above the threshold.',
  },
];

/** Events a program makes up itself: a capitalised name, raised with `emit(Name, ...)`, handled with `on(Name, ...)`. */
export const CUSTOM_EVENT_BASE = 64;
export const MAX_CUSTOM_EVENTS = 16;
export const MAX_CUSTOM_PARAMS = 4;
const CUSTOM_NAME = /^[A-Z][A-Za-z0-9_]*$/;

export const customEventDef = (name: string, index = 0): EventDef => ({
  id: CUSTOM_EVENT_BASE + index,
  name,
  params: ['a', 'b', 'c', 'd'],
  config: [],
  multi: true,
  doc: `An event of this program: raised by emit(${name}, ...).`,
});

/** The program's own event names, in order of first use (handlers, then emits). */
export function customEventNames(doc: { readonly handlers: readonly { readonly event: string; readonly body: readonly unknown[] }[] }, table: EventTable = UNIT_EVENTS): string[] {
  const out: string[] = [];
  const add = (n: string) => {
    if (isCustomEventName(n, table) && !out.includes(n)) out.push(n);
  };
  type Walk = { k: string; event?: string; then?: Walk[]; else?: Walk[]; body?: Walk[]; outcomes?: Record<string, Walk[]> };
  const walk = (list: readonly Walk[]): void => {
    for (const s of list) {
      if (s.k === 'emit') add(s.event!);
      else if (s.k === 'if') (walk(s.then!), walk(s.else!));
      else if (s.k === 'while') walk(s.body!);
      else if (s.k === 'call' && s.outcomes) for (const c of Object.values(s.outcomes)) walk(c);
    }
  };
  for (const h of doc.handlers) add(h.event);
  for (const h of doc.handlers) walk(h.body as Walk[]);
  return out;
}

/** The events one kind of script can handle (a host's event table), with the lookups the compiler and the editors use. */
export interface EventTable {
  readonly defs: readonly EventDef[];
  readonly byName: ReadonlyMap<string, EventDef>;
  readonly byId: ReadonlyMap<number, EventDef>;
  /** Whether a program may make up events of its own (a capitalised name, `emit(Name)`, `on(Name)`). */
  readonly custom: boolean;
}

export function makeEventTable(defs: readonly EventDef[], custom = true): EventTable {
  return { defs, byName: new Map(defs.map((e) => [e.name, e])), byId: new Map(defs.map((e) => [e.id, e])), custom };
}

/** The unit script host's events (what `FLOW_HOST` carries). */
export const UNIT_EVENTS: EventTable = makeEventTable(EVENTS);

/** The event table a host compiles with: its own, or the unit one for a host that does not name any. */
export const hostEvents = (host: { readonly events?: EventTable }): EventTable => host.events ?? UNIT_EVENTS;

export const EVENT_BY_NAME: ReadonlyMap<string, EventDef> = UNIT_EVENTS.byName;
export const EVENT_BY_ID: ReadonlyMap<number, EventDef> = UNIT_EVENTS.byId;
export const isCustomEventName = (name: string, table: EventTable = UNIT_EVENTS): boolean => table.custom && CUSTOM_NAME.test(name) && !table.byName.has(name);
export const EventId = Object.fromEntries(EVENTS.map((e) => [e.name, e.id])) as Record<
  'Spawned' | 'Idle' | 'Every' | 'Timer' | 'Order' | 'Arrived' | 'Damaged' | 'Detected' | 'Visitor' | 'Button' | 'EnergyLow' | 'EnergyFull' | 'Free' | 'Message' | 'Died' | 'Flat' | 'Revived' | 'Bored' | 'Killed',
  number
>;
