import { makeBlockTable } from '../flow/blocks';
import { makeEventTable, type ConfigField, type EventDef } from '../flow/events';
import type { FlowHost, HostApi } from '../flow/host';
import { Sky } from '../game/power';
import { TaskType } from '../game/tasks';

/*
 * The mission script host: the events, calls and constants of a level's triggers. It shares nothing with the unit
 * script host (`FLOW_HOST`): a unit program cannot name these calls and a trigger cannot name `fire` or `Detected`.
 * Everything is a whole number; things a level names (regions, markers, objects, factions, ...) are constants the
 * level adds when its script is compiled (`levelNames` in script.ts).
 *
 * Event ids: `Every` (3) and `Timer` (4) reuse the ids the unit host gives them, because the flow runtime drops
 * those two kinds first when a queue is full (they come round again); every other mission event is 20 or above. The
 * ids are only ever read through this host's table, so they cannot be confused with the unit events.
 */

export const MissionEvent = { Every: 3, Timer: 4, Start: 20, Entered: 21, Left: 22, Destroyed: 23, Built: 24, Held: 25, ObjectiveDone: 26, Produced: 27, Damaged: 28 } as const;

const int = (name: string, def: number, min: number, max: number, doc: string): ConfigField => ({ name, type: 'int', default: def, min, max, doc });
const ints = (name: string, def: readonly number[], doc: string): ConfigField => ({ name, type: 'ints', default: def, doc });
const ANY = -1;
const CONST_MAX = 1_000_000_000;

/** A setting that names a thing of the level by its constant (-1 = any). */
const which = (name: string, doc: string): ConfigField => int(name, ANY, -1, 100_000, doc);

export const MISSION_EVENTS: readonly EventDef[] = [
  { id: MissionEvent.Every, name: 'Every', params: [], config: [int('ticks', 10, 1, 6000, 'Period in game ticks (10 a second)')], multi: true, doc: 'A repeating timer.' },
  { id: MissionEvent.Timer, name: 'Timer', params: ['id'], config: [ints('ids', [], 'Only these timer ids (empty: any)')], multi: true, doc: 'A one-shot timer set by `after(ticks, id)` went off.' },
  { id: MissionEvent.Start, name: 'Start', params: [], config: [], multi: true, doc: 'The match has begun (raised once, on the first step of the mission).' },
  {
    id: MissionEvent.Entered, name: 'Entered', params: ['unit', 'faction'], multi: true,
    config: [which('region', 'The region (R_...) to watch'), which('faction', 'Only units of this faction (F_...); -1: any')],
    doc: 'A unit came into the region. `unit` is its name constant (U_...) or -1 if it has none, `faction` its faction. Units already inside when the match starts do not count. Checked every few ticks.',
  },
  {
    id: MissionEvent.Left, name: 'Left', params: ['unit', 'faction'], multi: true,
    config: [which('region', 'The region (R_...) to watch'), which('faction', 'Only units of this faction (F_...); -1: any')],
    doc: 'A unit went out of the region (or died there). Same settings and parameters as Entered.',
  },
  {
    id: MissionEvent.Destroyed, name: 'Destroyed', params: ['unit', 'faction'], multi: true,
    config: [which('unit', 'Only this named object (U_...)'), which('class', 'Only this class (C_...)'), which('faction', 'Only this faction (F_...)')],
    doc: 'A unit or finished building was destroyed. `unit` is its name constant or -1, `faction` its faction. Sites and missiles do not count.',
  },
  {
    id: MissionEvent.Built, name: 'Built', params: ['faction'], multi: true,
    config: [which('class', 'Only this class (C_...)'), which('faction', 'Only this faction (F_...)')],
    doc: 'A construction site was finished into a building. Buildings placed ready-made do not count.',
  },
  {
    id: MissionEvent.Held, name: 'Held', params: [], multi: true,
    config: [
      which('faction', 'The faction (F_...) to watch'),
      int('what', 0, 0, 1, 'MATTER (0): matter in its silos. UNITS (1): how many of its units and buildings (of `class`, if given) it has'),
      int('atLeast', 1, 0, CONST_MAX, 'Fires when the amount reaches this'),
      which('class', 'UNITS only: count just this class (C_...)'),
    ],
    doc: 'The faction\'s matter or unit count rose to the threshold. Raised when it passes the threshold, and again only after it has dropped below and passed it again. Checked every second.',
  },
  {
    id: MissionEvent.ObjectiveDone, name: 'ObjectiveDone', params: ['objective', 'state'], multi: true,
    config: [which('objective', 'Only this objective (O_...); -1: any'), int('state', -1, -1, 3, 'Only this end state: DONE (2) or FAILED (3); -1: either')],
    doc: 'An objective became DONE or FAILED, by the script or by the dev tools. `objective` is its constant (O_...), `state` DONE or FAILED. Raised on the next step after the change, so a trigger that sets objectives cannot loop within one step.',
  },
  {
    id: MissionEvent.Produced, name: 'Produced', params: ['unit', 'faction'], multi: true,
    config: [which('class', 'Only this class (C_...)'), which('faction', 'Only this faction (F_...)')],
    doc: 'A factory finished a unit, or a construction site was finished into a building. `unit` is a number to give it orders at once (it is -1 only when the script already holds 256 runtime objects), `faction` its faction. Units spawned by `spawn`, `drop` or the dev tools do not count.',
  },
  {
    id: MissionEvent.Damaged, name: 'Damaged', params: ['unit', 'faction', 'amount'], multi: true,
    config: [which('unit', 'Only this named object (U_...)'), which('class', 'Only this class (C_...)'), which('faction', 'Only this faction (F_...)')],
    doc: 'A unit or building took a hit. `unit` is its name constant or -1, `faction` its faction, `amount` the hit points of the hit. At most 4 events are raised per step and only the first 256 hits of a tick are looked at; the rest are counted in the mission log. Hits to immune factions do not count.',
  },
];

export const MISSION_EVENT_TABLE = makeEventTable(MISSION_EVENTS, false);

/** Constants every level's script has, besides the level's own R_, MK_, P_, U_, F_, T_, C_, S_ and O_ names. */
export const MISSION_CONSTANT_DOCS: readonly (readonly [string, number, string])[] = [
  ['HIDDEN', 0, 'Objective state: not shown to the player'],
  ['SHOWN', 1, 'Objective state: shown, still to do'],
  ['DONE', 2, 'Objective state: completed'],
  ['FAILED', 3, 'Objective state: failed'],
  ['OFF', 0, 'Switch off'],
  ['NOT_FOUND', -2, 'What lookup returns when no such name exists (not ANY, so it can never act on everything by mistake)'],
  ['ON', 1, 'Switch on'],
  ['ALL', -1, 'Every faction (immune)'],
  ['ANY', -1, 'Any faction, class or region (count, event settings)'],
  ['MATTER', 0, 'Held: watch matter in silos'],
  ['UNITS', 1, 'Held: watch the number of units and buildings'],
  ['MOVE', TaskType.Move, 'Order: go to the marker'],
  ['ATTACK', TaskType.Attack, 'Order: attack-move to the marker'],
  ['HARVEST', TaskType.Harvest, 'Order: harvest the nearest field to the marker'],
  ['STOP', TaskType.Stop, 'Order: stop'],
  ['CHARGE', TaskType.Charge, 'Order: recharge at a charging pad'],
  ['DOCK', TaskType.Dock, 'Order: unload at a depot'],
  ['REPAIR', TaskType.Repair, 'Order: repair'],
  ['DRY', Sky.Dry, 'Weather: dry'],
  ['RAIN', Sky.Rain, 'Weather: rain'],
  ['STORM', Sky.Storm, 'Weather: storm'],
  ['HEAT', Sky.Heat, 'Weather: heatwave'],
  ['DUST', Sky.Dust, 'Weather: dust'],
  ['MIST', Sky.Mist, 'Weather: mist'],
  ['NATURAL', -1, 'Weather: the natural cycle'],
  ['PAUSING', 0, 'cutscene: the world is held while the scene plays (the default)'],
  ['RUNNING', 1, 'cutscene: the world keeps running while the scene plays'],
];

export const MISSION_CONSTANTS: ReadonlyMap<string, number> = new Map(MISSION_CONSTANT_DOCS.map(([n, v]) => [n, v]));

/** What the calls do. The director implements it; every method is bounded and returns a whole number. */
export interface MissionCalls {
  spawn(cls: number, faction: number, marker: number, count: number): number;
  find(faction: number, cls: number, region: number): number;
  newList(): number;
  listAdd(list: number, other: number): number;
  listCount(list: number): number;
  listAt(list: number, index: number): number;
  listFree(list: number): number;
  remove(obj: number): number;
  give(faction: number, matter: number): number;
  field(marker: number, amount: number): number;
  weather(sky: number, intensity: number): number;
  order(obj: number, type: number, marker: number): number;
  setOwner(obj: number, faction: number): number;
  setHp(obj: number, percent: number): number;
  setEnergy(obj: number, percent: number): number;
  hold(obj: number, on: number): number;
  immune(faction: number, on: number): number;
  immuneNow(faction: number): number;
  count(faction: number, cls: number, region: number): number;
  alive(obj: number): number;
  inRegion(obj: number, region: number): number;
  pool(faction: number): number;
  time(): number;
  objective(obj: number, state: number): number;
  win(): number;
  lose(): number;
  enable(trigger: number): number;
  disable(trigger: number): number;
  after(ticks: number, id: number): number;
  wait(ticks: number): number;
  cutscene(mode: number): number;
  endCutscene(): number;
  say(text: number): number;
  camera(marker: number, ticks: number, zoom: number): number;
  follow(object: number, ticks: number, zoom: number): number;
  fade(level: number, ticks: number): number;
  ping(marker: number): number;
  highlight(region: number, ticks: number): number;
  arrow(object: number, ticks: number): number;
  lookup(name: number): number;
  strEq(a: number, b: number): number;
  strLen(s: number): number;
  substr(s: number, start: number, length: number): number;
  indexOf(s: number, needle: number): number;
  drop(faction: number, marker: number): number;
  explode(marker: number, radius: number, damage: number): number;
  stun(obj: number, ticks: number): number;
  breakModule(obj: number, index: number): number;
  repair(obj: number): number;
  aiOn(faction: number): number;
  aiOff(faction: number): number;
}

/** Cycle costs: every call is bounded work, and a scan costs more than a flag. */
export const MISSION_API: HostApi<MissionCalls> = [
  { name: 'spawn', argc: 4, kind: 'action', cost: 30, group: 'World', args: ['class', 'faction', 'marker', 'count'], doc: 'Makes up to `count` (at most 16) of a class for a faction near a marker, finished and charged. Returns a list of the new units (-1 if none could be made), to give orders at once: `const squad = spawn(C_GRUNT, F_FOES, MK_GATE, 4); order(squad, ATTACK, MK_BASE);`. Calls that take an object also take a list and act on every member still alive.', fn: (c, a) => c.spawn(a[0], a[1], a[2], a[3]) },
  { name: 'find', argc: 3, kind: 'action', cost: 30, group: 'Lists', args: ['faction', 'class', 'region'], doc: 'A list of the finished units and buildings of a faction and class inside a region (ANY for any of the three), at most 64. The list is a snapshot: units made later are not added.', fn: (c, a) => c.find(a[0], a[1], a[2]) },
  { name: 'newList', argc: 0, kind: 'action', cost: 3, group: 'Lists', args: [], doc: 'A new empty list, to collect units into with `listAdd`. Returns -1 if the script holds too many lists (64; free the ones you are done with).', fn: (c) => c.newList() },
  { name: 'listAdd', argc: 2, kind: 'action', cost: 10, group: 'Lists', args: ['list', 'other'], doc: 'Adds the live members of another list, or one unit, to a list (at most 64, no duplicates). Returns how many were added.', fn: (c, a) => c.listAdd(a[0], a[1]) },
  { name: 'listCount', argc: 1, kind: 'query', cost: 5, group: 'Lists', args: ['list'], doc: 'How many members of the list are still alive.', fn: (c, a) => c.listCount(a[0]) },
  { name: 'listAt', argc: 2, kind: 'query', cost: 5, group: 'Lists', args: ['list', 'index'], doc: 'The unit at a position (0 is the first) among the members still alive, to use wherever a unit goes; -1 if there is none. To visit every member: `let i = 0; while (i < listCount(squad)) { arrow(listAt(squad, i), 50); i = i + 1; }`. At most 256 units can be given a number this way in a match.', fn: (c, a) => c.listAt(a[0], a[1]) },
  { name: 'listFree', argc: 1, kind: 'action', cost: 2, group: 'Lists', args: ['list'], doc: 'Lets go of a list so its place can be used again (the units are not touched). Lists whose members have all died are also reclaimed when the pool is full. Returns 1 if it was a live list.', fn: (c, a) => c.listFree(a[0]) },
  { name: 'remove', argc: 1, kind: 'action', cost: 5, group: 'World', args: ['object'], doc: 'Removes a named object, or every member of a list, from the world without a death. Returns how many were there.', fn: (c, a) => c.remove(a[0]) },
  { name: 'give', argc: 2, kind: 'action', cost: 5, group: 'World', args: ['faction', 'matter'], doc: 'Puts matter into the faction\'s silos, as far as they have room. Returns how much fitted.', fn: (c, a) => c.give(a[0], a[1]) },
  { name: 'field', argc: 2, kind: 'action', cost: 5, group: 'World', args: ['marker', 'amount'], doc: 'A new resource field at a marker (amount 1 to 65535).', fn: (c, a) => c.field(a[0], a[1]) },
  { name: 'weather', argc: 2, kind: 'action', cost: 5, group: 'World', args: ['sky', 'intensity'], doc: 'Forces the weather: DRY, RAIN, STORM, HEAT, DUST, MIST (or NATURAL), at an intensity of 0 to 100 (-1: full).', fn: (c, a) => c.weather(a[0], a[1]) },
  { name: 'order', argc: 3, kind: 'action', cost: 10, group: 'Units', args: ['object', 'type', 'marker'], doc: 'Gives a named unit an order, as if its owner had: MOVE, ATTACK, HARVEST, STOP, CHARGE, DOCK or REPAIR to a marker. Returns 1 if it was accepted.', fn: (c, a) => c.order(a[0], a[1], a[2]) },
  { name: 'setOwner', argc: 2, kind: 'action', cost: 10, group: 'Units', args: ['object', 'faction'], doc: 'Hands a named unit or building to another faction (as a class of the same name; 0 if that faction has none).', fn: (c, a) => c.setOwner(a[0], a[1]) },
  { name: 'setHp', argc: 2, kind: 'action', cost: 3, group: 'Units', args: ['object', 'percent'], doc: 'Sets hit points as a percent of the maximum (1 to 100).', fn: (c, a) => c.setHp(a[0], a[1]) },
  { name: 'setEnergy', argc: 2, kind: 'action', cost: 3, group: 'Units', args: ['object', 'percent'], doc: 'Sets stored energy as a percent of the capacity (0 to 100).', fn: (c, a) => c.setEnergy(a[0], a[1]) },
  { name: 'hold', argc: 2, kind: 'action', cost: 5, group: 'Units', args: ['object', 'on'], doc: 'ON: the unit stops and its own program does not run until released with OFF.', fn: (c, a) => c.hold(a[0], a[1]) },
  { name: 'immune', argc: 2, kind: 'action', cost: 3, group: 'World', args: ['faction', 'on'], doc: 'ON: nothing the faction (or ALL factions) owns loses hit points or modules to hits, until switched OFF. Never switched on or off by anything else.', fn: (c, a) => c.immune(a[0], a[1]) },
  { name: 'immuneNow', argc: 1, kind: 'query', cost: 1, group: 'World', args: ['faction'], doc: '1 if the faction (or, for ALL, every faction) is immune now.', fn: (c, a) => c.immuneNow(a[0]) },
  { name: 'count', argc: 3, kind: 'query', cost: 20, group: 'Queries', args: ['faction', 'class', 'region'], doc: 'Finished units and buildings of a faction and class inside a region; ANY for any of the three.', fn: (c, a) => c.count(a[0], a[1], a[2]) },
  { name: 'alive', argc: 1, kind: 'query', cost: 2, group: 'Queries', args: ['object'], doc: '1 if the named object is still in the world; for a list, how many members are.', fn: (c, a) => c.alive(a[0]) },
  { name: 'inRegion', argc: 2, kind: 'query', cost: 3, group: 'Queries', args: ['object', 'region'], doc: '1 if the named object stands inside the region; for a list, how many members do.', fn: (c, a) => c.inRegion(a[0], a[1]) },
  { name: 'pool', argc: 1, kind: 'query', cost: 15, group: 'Queries', args: ['faction'], doc: 'Matter in the faction\'s silos.', fn: (c, a) => c.pool(a[0]) },
  { name: 'time', argc: 0, kind: 'query', cost: 1, group: 'Queries', args: [], doc: 'Game ticks since the match began (10 a second).', fn: (c) => c.time() },
  { name: 'objective', argc: 2, kind: 'action', cost: 3, group: 'Mission', args: ['objective', 'state'], doc: 'Sets an objective to HIDDEN, SHOWN, DONE or FAILED.', fn: (c, a) => c.objective(a[0], a[1]) },
  { name: 'win', argc: 0, kind: 'action', cost: 2, group: 'Mission', args: [], doc: 'The player wins the level now.', fn: (c) => c.win() },
  { name: 'lose', argc: 0, kind: 'action', cost: 2, group: 'Mission', args: [], doc: 'The player loses the level now.', fn: (c) => c.lose() },
  { name: 'enable', argc: 1, kind: 'action', cost: 2, group: 'Mission', args: ['trigger'], doc: 'Arms a trigger (also one that fired as a `once`).', fn: (c, a) => c.enable(a[0]) },
  { name: 'disable', argc: 1, kind: 'action', cost: 2, group: 'Mission', args: ['trigger'], doc: 'Disarms a trigger: its event no longer starts it (a run already under way finishes).', fn: (c, a) => c.disable(a[0]) },
  { name: 'after', argc: 2, kind: 'action', cost: 3, group: 'Mission', args: ['ticks', 'id'], doc: 'Raises Timer with this id after the given ticks (at most 16 pending). Returns 0 when full.', fn: (c, a) => c.after(a[0], a[1]) },
  { name: 'wait', argc: 1, kind: 'action', cost: 2, blocking: true, group: 'Mission', args: ['ticks'], doc: 'Pauses this trigger for the given ticks of the mission clock, then carries on with the next statement. Other triggers keep running.', fn: (c, a) => c.wait(a[0]) },
  { name: 'cutscene', argc: 1, minArgc: 0, kind: 'action', cost: 3, group: 'Scene', args: ['mode'], doc: 'Starts a scene: the screen is letterboxed and input is locked, and a Skip is offered. By default the world is held (PAUSING) until `endCutscene()`; `cutscene(RUNNING)` lets it run. Blocking calls (`wait`, `say`, `camera`, `follow`, `fade`) count the scene clock, which runs one tick per server tick whether or not the world does. A scene ends at `endCutscene()`, or when the trigger that started it finishes.', fn: (c, a) => c.cutscene(a[0]) },
  { name: 'endCutscene', argc: 0, kind: 'action', cost: 3, group: 'Scene', args: [], doc: 'Ends the scene (paused or running): the world carries on, the bars go, the player has the camera back.', fn: (c) => c.endCutscene() },
  { name: 'say', argc: 1, kind: 'action', cost: 5, blocking: true, group: 'Scene', args: ['string'], doc: 'Shows a dialogue line (an S_ constant: a string of the level with its speaker) and waits until it has been on screen long enough to read, a time fixed by how long the line is. The player may click to read it faster, which changes nothing here.', fn: (c, a) => c.say(a[0]) },
  { name: 'camera', argc: 3, minArgc: 1, kind: 'action', cost: 5, blocking: true, group: 'Scene', args: ['marker', 'ticks', 'zoom'], doc: 'Moves the view to a marker over `ticks` (0: cut) and waits for the move. `zoom` is how many tiles the shorter side of the screen shows (8 to 200; 0 keeps the zoom). The player cannot pan while a scene holds the camera; it goes back to where it was when the scene ends.', fn: (c, a) => c.camera(a[0], a[1], a[2]) },
  { name: 'follow', argc: 3, minArgc: 1, kind: 'action', cost: 5, blocking: true, group: 'Scene', args: ['object', 'ticks', 'zoom'], doc: 'Like `camera`, but the view locks on to a named unit and stays with it until the next camera cue or the end of the scene; the call waits `ticks` for the first move.', fn: (c, a) => c.follow(a[0], a[1], a[2]) },
  { name: 'fade', argc: 2, minArgc: 1, kind: 'action', cost: 5, blocking: true, group: 'Scene', args: ['level', 'ticks'], doc: 'Fades the screen to `level` percent black (100 black, 0 clear) over `ticks` (0: at once) and waits for it. Ending the scene clears it.', fn: (c, a) => c.fade(a[0], a[1]) },
  { name: 'ping', argc: 1, kind: 'action', cost: 5, group: 'Scene', args: ['marker'], doc: 'A pulsing ring on the map at a marker for a few seconds. Does not wait.', fn: (c, a) => c.ping(a[0]) },
  { name: 'highlight', argc: 2, minArgc: 1, kind: 'action', cost: 5, group: 'Scene', args: ['region', 'ticks'], doc: 'Outlines a region on the map for `ticks` (default 8 seconds, at most a minute). Does not wait.', fn: (c, a) => c.highlight(a[0], a[1]) },
  { name: 'arrow', argc: 2, minArgc: 1, kind: 'action', cost: 5, group: 'Scene', args: ['object', 'ticks'], doc: 'An arrow over a named unit (or over each member of a list) for `ticks` (default 8 seconds, at most a minute). Does not wait.', fn: (c, a) => c.arrow(a[0], a[1]) },
  { name: 'lookup', argc: 1, kind: 'query', cost: 8, group: 'Text', args: ['name'], text: [0], doc: 'The number of a thing of the level from its name as text, for when the name is only known while the script runs: `disable(lookup("T_" + n))`. The name is written as its constant is (`T_BOSS`, `R_NORTH_GATE`, `MK_GATE`, `U_CHIEF`, `F_FOES`, `C_GRUNT`, `S_INTRO`, `O_CLEAR`, or a built-in such as `RAIN`), in any case. The prefix picks the table, so a lookup costs the same however many things the level has. Returns NOT_FOUND (-2) if there is no such name.', fn: (c, a) => c.lookup(a[0]) },
  { name: 'strEq', argc: 2, kind: 'query', cost: 3, group: 'Text', args: ['a', 'b'], text: [0, 1], doc: '1 if the two texts are the same. Use this, not `==`, to compare text.', fn: (c, a) => c.strEq(a[0], a[1]) },
  { name: 'strLen', argc: 1, kind: 'query', cost: 2, group: 'Text', args: ['text'], text: [0], doc: 'How many characters a text has (at most 40; longer joined text is cut).', fn: (c, a) => c.strLen(a[0]) },
  { name: 'substr', argc: 3, minArgc: 2, kind: 'query', cost: 5, group: 'Text', args: ['text', 'start', 'length'], text: [0], doc: 'The part of a text that begins at `start` (0 is the first character) and runs `length` characters (to the end if left out). Out-of-range values are trimmed, so the result may be empty. `substr("T_WAVE_3", 7, 1)` is "3". The result is text, like joined text.', fn: (c, a) => c.substr(a[0], a[1], a[2]) },
  { name: 'indexOf', argc: 2, kind: 'query', cost: 5, group: 'Text', args: ['text', 'part'], text: [0, 1], doc: 'Where `part` first appears in `text` (0 is the first character), or -1 if it does not.', fn: (c, a) => c.indexOf(a[0], a[1]) },
  { name: 'drop', argc: 2, kind: 'action', cost: 60, group: 'World', args: ['faction', 'marker'], doc: 'Flies the faction\'s base in on a cargo pod that comes down at a marker (the marker is the top-left tile of its HQ), as at the start of a drop-in match: the HQ, its Builder and its units, and the starting base as a queue of sites. Uses the faction\'s starter classes (made if it has none). Returns 1, or 0 if the faction has a drop still in progress or there is no such faction or marker.', fn: (c, a) => c.drop(a[0], a[1]) },
  { name: 'explode', argc: 3, kind: 'action', cost: 40, group: 'World', args: ['marker', 'radius', 'damage'], doc: 'A blast at a marker: every unit and building within `radius` tiles (1 to 12) takes `damage` hit points (1 to 10000), whoever owns it, as a hit from nobody (enough destroys it). At most 64 things are hit. Returns how many were hit.', fn: (c, a) => c.explode(a[0], a[1], a[2]) },
  { name: 'stun', argc: 2, kind: 'action', cost: 5, group: 'Units', args: ['object', 'ticks'], doc: 'Freezes the unit\'s processor for `ticks` (1 to 6000; never shortens a stun it already has): its program stops and it does nothing meanwhile. Returns how many were stunned.', fn: (c, a) => c.stun(a[0], a[1]) },
  { name: 'breakModule', argc: 2, kind: 'action', cost: 5, group: 'Units', args: ['object', 'index'], doc: 'Breaks one part of the unit outright, as enough hits would: `index` is the part\'s place in its design (0 is the first). A broken part does nothing until `repair`. Returns how many were broken.', fn: (c, a) => c.breakModule(a[0], a[1]) },
  { name: 'repair', argc: 1, kind: 'action', cost: 5, group: 'Units', args: ['object'], doc: 'Restores full hit points and mends every broken or worn part (not energy; see `setEnergy`). Returns how many it acted on.', fn: (c, a) => c.repair(a[0]) },
  { name: 'aiOn', argc: 1, kind: 'action', cost: 3, group: 'World', args: ['faction'], doc: 'Lets the computer player of a `bot` faction play again after `aiOff`. Has no effect on factions that have none. Returns 1 if the faction exists.', fn: (c, a) => c.aiOn(a[0]) },
  { name: 'aiOff', argc: 1, kind: 'action', cost: 3, group: 'World', args: ['faction'], doc: 'Stops the computer player of a `bot` faction from planning, building and attacking (what it already has keeps running its own programs) until `aiOn`. Returns 1 if the faction exists.', fn: (c, a) => c.aiOff(a[0]) },
];

/** The mission script host without the level's own names (`levelNames` adds them as constants). */
export const MISSION_HOST: FlowHost = {
  api: MISSION_API,
  constants: MISSION_CONSTANTS,
  events: MISSION_EVENT_TABLE,
  blocks: makeBlockTable([]),
  textValues: true,
};

/** The host for one level: the mission host with the level's constants. */
export const missionHostFor = (constants: ReadonlyMap<string, number>): FlowHost => ({ ...MISSION_HOST, constants });
