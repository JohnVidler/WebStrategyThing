import { makeBlockTable } from '../flow/blocks';
import { makeEventTable, type ConfigField, type EventDef } from '../flow/events';
import type { FlowHost, HostApi } from '../flow/host';
import { Sky } from '../game/power';
import { TaskType } from '../game/tasks';
import { UI_ACTIONS, UI_PARTS } from './cues';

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

export const MissionEvent = { Every: 3, Timer: 4, Start: 20, Entered: 21, Left: 22, Destroyed: 23, Built: 24, Held: 25, Produced: 26, Damaged: 27, ObjectiveDone: 28, PlayerChoice: 29, Landed: 30, Seen: 31, Interface: 32 } as const;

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
    config: [which('region', 'The region (R_...) to watch'), which('faction', 'Only units of this faction (F_...); -1: any'), which('unit', 'Only this named object (U_...); -1: any')],
    doc: 'A unit came into the region. `unit` is its name constant (U_...) or -1 if it has none, `faction` its faction. Units already inside when the match starts do not count. Checked every few ticks.',
  },
  {
    id: MissionEvent.Left, name: 'Left', params: ['unit', 'faction'], multi: true,
    config: [which('region', 'The region (R_...) to watch'), which('faction', 'Only units of this faction (F_...); -1: any'), which('unit', 'Only this named object (U_...); -1: any')],
    doc: 'A unit went out of the region (or died there). Same settings and parameters as Entered.',
  },
  {
    id: MissionEvent.Destroyed, name: 'Destroyed', params: ['unit', 'faction'], multi: true,
    config: [which('unit', 'Only this named object (U_...)'), which('class', 'Only this class (C_...)'), which('faction', 'Only this faction (F_...)')],
    doc: 'A unit or finished building was destroyed. `unit` is its name constant or -1, `faction` its faction. Sites and missiles do not count.',
  },
  {
    id: MissionEvent.Built, name: 'Built', params: ['faction'], multi: true,
    config: [which('class', 'Only this class (C_...)'), which('faction', 'Only this faction (F_...)'), int('starter', 1, 0, 1, '1: the buildings of a drop pod\'s starting base count too; 0: only buildings the player (or a script) placed'), which('region', 'Only a building standing in this region (R_...); -1: anywhere')],
    doc: 'A construction site was finished into a building. Buildings placed ready-made do not count. With `starter: 0` the starting base a drop pod\'s Builder raises does not count either. With a `region` only a building whose centre tile is inside it counts.',
  },
  {
    id: MissionEvent.Held, name: 'Held', params: [], multi: true,
    config: [
      which('faction', 'The faction (F_...) to watch'),
      int('what', 0, 0, 2, 'MATTER (0): matter in its silos. UNITS (1): how many of its units and buildings (of `class`, if given) it has. HARVESTED (2): matter its harvesters have taken from fields since the match began (spending it does not lower the total)'),
      int('atLeast', 1, 0, CONST_MAX, 'Fires when the amount reaches this'),
      which('class', 'UNITS only: count just this class (C_...)'),
    ],
    doc: 'The faction\'s matter, unit count or harvested total rose to the threshold. Raised when it passes the threshold, and again only after it has dropped below and passed it again. Checked every second.',
  },
  {
    id: MissionEvent.Produced, name: 'Produced', params: ['faction', 'class'], multi: true,
    config: [which('class', 'Only this class (C_...)'), which('faction', 'Only this faction (F_...)')],
    doc: 'A factory finished a unit. `faction` is its faction, `class` its class constant (or -2 if the level does not name it). Units placed or spawned by the script do not count. At most 16 a tick are seen.',
  },
  {
    id: MissionEvent.Damaged, name: 'Damaged', params: ['unit', 'faction', 'amount'], multi: true,
    config: [which('unit', 'Only this named object (U_...)'), which('class', 'Only this class (C_...)'), which('faction', 'Only this faction (F_...)'), int('minAmount', 1, 1, CONST_MAX, 'Ignore hits weaker than this')],
    doc: 'A unit or building took a hit. `unit` is its name constant or -1, `faction` its faction, `amount` the damage. Hits that do nothing (immune factions) do not count. Only the first 64 hits of a tick are seen and at most 16 raise the event, so a big battle does not flood the script.',
  },
  {
    id: MissionEvent.ObjectiveDone, name: 'ObjectiveDone', params: ['objective'], multi: true,
    config: [which('objective', 'Only this objective (O_...); -1: any')],
    doc: 'An objective became DONE (by the script or any other way). Raised on the step after.',
  },
  {
    id: MissionEvent.PlayerChoice, name: 'PlayerChoice', params: ['choice'], multi: true,
    config: [int('choice', -1, -1, 99, 'Only this choice number (1 to 99); -1: any')],
    doc: 'The player made a choice, a number from 1 to 99 sent by the game\'s interface (the buttons of an `ask` prompt are 1, 2, ...). At most 4 are taken a step.',
  },
  {
    id: MissionEvent.Landed, name: 'Landed', params: ['faction'], multi: true,
    config: [which('faction', 'Only this faction (F_...); -1: any')],
    doc: 'A faction\'s drop pod has landed and its headquarters stands (a drop start or a `drop` call). Raised once for each drop, on the first step after the landing. A level with no drop never raises it.',
  },
  {
    id: MissionEvent.Seen, name: 'Seen', params: ['id'], multi: true,
    config: [int('poi', -1, -1, 100_000, 'Only this point of interest (the id `poi` returned); -1: any')],
    doc: 'The player\'s side saw a point of interest (a spot marked with `poi` or `poiRegion`), which then goes from the map. Raised once for each point, with its id as the parameter. Checked every half second; a level with no fog never raises it.',
  },
  {
    id: MissionEvent.Interface, name: 'Interface', params: ['action', 'part', 'unit'], multi: true,
    config: [int('action', ANY, -1, UI_ACTIONS.length - 1, 'Only this action (ACT_...); -1: any'), int('part', ANY, -1, UI_PARTS.length - 1, 'Only this part of the screen (UI_...); -1: any'), which('unit', 'Only this named object (U_...)')],
    doc: 'The player used the interface. `action` is an ACT_ constant, `part` the UI_ part opened (with ACT_OPEN) or -1, `unit` the name constant of the unit selected (with ACT_SELECT), or -1 if it has none. The player\'s browser reports it, so treat it as a hint and always give another way on. At most 4 are taken a step and 8 wait.',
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
  ['HARVESTED', 2, 'Held: watch the matter harvested from fields since the match began'],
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
  ['PAUSED', 0, 'Cutscene: the world stands still (the default)'],
  ['RUNNING', 1, 'Cutscene: the world keeps running'],
  ['DEFAULT', -1, 'next: the campaign\'s own order (clears an earlier choice)'],
  ['END', -2, 'next: finish the campaign after this level'],
  ['BOTTOM', 0, 'comms: a box over the bottom of the screen; the game keeps running, and the next line cuts it off'],
  ['MODAL', 1, 'comms: a centred box that dims the screen until the player closes it'],
  ['CRITICAL', 2, 'comms: like BOTTOM, but no later line cuts it off'],
  ...UI_PARTS.map((part, i): [string, number, string] => [`UI_${part.toUpperCase()}`, i, `Screen part (point, Interface): ${part}`]),
  ...UI_ACTIONS.map((action, i): [string, number, string] => [`ACT_${action.replace(/[A-Z]/g, '_$&').toUpperCase()}`, i, `Interface action: ${action}`]),
  ['FX_EXPLOSION', 0, 'Effect: a fireball'],
  ['FX_SPARKS', 1, 'Effect: a burst of sparks'],
  ['FX_SMOKE', 2, 'Effect: a cloud of dust and smoke'],
  ['SND_PING', 0, 'Sound: a short ping'],
  ['SND_ALARM', 1, 'Sound: an alarm'],
  ['SND_BEACON', 2, 'Sound: a beacon'],
  ['SND_RUMBLE', 3, 'Sound: a distant rumble'],
];

export const MISSION_CONSTANTS: ReadonlyMap<string, number> = new Map(MISSION_CONSTANT_DOCS.map(([n, v]) => [n, v]));

/** What the calls do. The director implements it; every method is bounded and returns a whole number. */
export interface MissionCalls {
  spawn(cls: number, faction: number, marker: number, count: number, group: number): number;
  orderGroup(group: number, type: number, marker: number): number;
  holdGroup(group: number, on: number): number;
  removeGroup(group: number): number;
  groupSize(group: number): number;
  groupIn(group: number, region: number): number;
  objectiveState(obj: number): number;
  timeLeft(): number;
  aiNoAttack(faction: number, ticks: number): number;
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
  next(level: number): number;
  enable(trigger: number): number;
  disable(trigger: number): number;
  after(ticks: number, id: number): number;
  wait(ticks: number): number;
  lookup(name: number): number;
  speaking(): number;
  point(part: number): number;
  strEq(a: number, b: number): number;
  strLen(s: number): number;
  substr(s: number, start: number, length: number): number;
  indexOf(s: number, needle: number): number;
  say(str: number, ticks: number): number;
  camera(marker: number, zoom: number, ticks: number): number;
  follow(obj: number, zoom: number, ticks: number): number;
  fade(to: number, ticks: number): number;
  cutscene(mode: number): number;
  endCutscene(): number;
  hint(str: number, ticks: number): number;
  comms(str: number, mode: number, ticks: number, wait: boolean): number;
  choice(prompt: number, options: readonly number[]): number;
  poi(marker: number): number;
  poiRegion(region: number): number;
  movePoi(id: number, marker: number): number;
  clearPoi(id: number): number;
  poiShown(id: number): number;
  highlight(region: number): number;
  arrow(obj: number): number;
  clearOverlay(id: number): number;
  effect(kind: number, marker: number, size: number): number;
  sound(which: number): number;
  music(str: number): number;
  drop(faction: number, marker: number): number;
  terrain(marker: number, radius: number, elevation: number): number;
  explode(marker: number, radius: number, damage: number): number;
  startFires(marker: number, count: number): number;
  stun(obj: number, ticks: number): number;
  breakModule(obj: number, index: number): number;
  repair(obj: number): number;
  setModule(obj: number, index: number, on: number): number;
  patrol(obj: number, a: number, b: number): number;
  aiAttack(faction: number, marker: number): number;
  aiPace(faction: number, percent: number): number;
  aiOn(faction: number): number;
  aiOff(faction: number): number;
}

/** Cycle costs: every call is bounded work, and a scan costs more than a flag. */
export const MISSION_API: HostApi<MissionCalls> = [
  { name: 'spawn', argc: 5, minArgc: 4, kind: 'action', cost: 30, group: 'World', args: ['class', 'faction', 'marker', 'count', 'group'], doc: 'Makes up to `count` (at most 16) of a class for a faction near a marker, finished and charged. Returns how many appeared. With a `group` number (1 to 8) the new units are also kept in that group (at most 32 live units in a group; a call that would overfill it makes fewer), so they can be handled together with `orderGroup`, `holdGroup`, `removeGroup`, `groupSize` and `groupIn`.', fn: (c, a) => c.spawn(a[0], a[1], a[2], a[3], a[4] ?? 0) },
  { name: 'orderGroup', argc: 3, kind: 'action', cost: 40, group: 'Units', args: ['group', 'type', 'marker'], doc: 'Gives every live unit of a spawn group (1 to 8) an order, as `order` does one named unit. Returns how many accepted it.', fn: (c, a) => c.orderGroup(a[0], a[1], a[2]) },
  { name: 'holdGroup', argc: 2, kind: 'action', cost: 20, group: 'Units', args: ['group', 'on'], doc: 'Like `hold`, for every live unit of a spawn group. Returns how many it reached.', fn: (c, a) => c.holdGroup(a[0], a[1]) },
  { name: 'removeGroup', argc: 1, kind: 'action', cost: 30, group: 'World', args: ['group'], doc: 'Removes every unit of a spawn group from the world without a death, and empties the group. Returns how many went.', fn: (c, a) => c.removeGroup(a[0]) },
  { name: 'groupSize', argc: 1, kind: 'query', cost: 10, group: 'Queries', args: ['group'], doc: 'How many units of a spawn group (1 to 8) are still in the world.', fn: (c, a) => c.groupSize(a[0]) },
  { name: 'groupIn', argc: 2, kind: 'query', cost: 15, group: 'Queries', args: ['group', 'region'], doc: 'How many live units of a spawn group stand inside the region.', fn: (c, a) => c.groupIn(a[0], a[1]) },
  { name: 'objectiveState', argc: 1, kind: 'query', cost: 2, group: 'Queries', args: ['objective'], doc: 'The state of an objective as a number: HIDDEN, SHOWN, DONE or FAILED (compare with those constants). -1 if there is no such objective.', fn: (c, a) => c.objectiveState(a[0]) },
  { name: 'timeLeft', argc: 0, kind: 'query', cost: 1, group: 'Queries', args: [], doc: 'Game ticks (10 a second) left on the level\'s `survive` rule (a time limit or a hold-out victory), or -1 when it has none. The player sees the same clock in the objectives panel.', fn: (c) => c.timeLeft() },
  { name: 'aiNoAttack', argc: 2, kind: 'action', cost: 4, group: 'AI', args: ['faction', 'ticks'], doc: 'The computer faction launches no attack wave for this many game ticks (0 to 36000) from now, while it carries on building and gathering. It never brings an attack closer. Returns 1 if the faction has an AI.', fn: (c, a) => c.aiNoAttack(a[0], a[1]) },
  { name: 'remove', argc: 1, kind: 'action', cost: 5, group: 'World', args: ['object'], doc: 'Removes a named object from the world without a death. Returns 1 if it was there.', fn: (c, a) => c.remove(a[0]) },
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
  { name: 'alive', argc: 1, kind: 'query', cost: 2, group: 'Queries', args: ['object'], doc: '1 if the named object is still in the world.', fn: (c, a) => c.alive(a[0]) },
  { name: 'inRegion', argc: 2, kind: 'query', cost: 3, group: 'Queries', args: ['object', 'region'], doc: '1 if the named object stands inside the region.', fn: (c, a) => c.inRegion(a[0], a[1]) },
  { name: 'pool', argc: 1, kind: 'query', cost: 15, group: 'Queries', args: ['faction'], doc: 'Matter in the faction\'s silos.', fn: (c, a) => c.pool(a[0]) },
  { name: 'time', argc: 0, kind: 'query', cost: 1, group: 'Queries', args: [], doc: 'Game ticks since the match began (10 a second).', fn: (c) => c.time() },
  { name: 'objective', argc: 2, kind: 'action', cost: 3, group: 'Mission', args: ['objective', 'state'], doc: 'Sets an objective to HIDDEN, SHOWN, DONE or FAILED.', fn: (c, a) => c.objective(a[0], a[1]) },
  { name: 'win', argc: 0, kind: 'action', cost: 2, group: 'Mission', args: [], doc: 'The player wins the level now.', fn: (c) => c.win() },
  { name: 'lose', argc: 0, kind: 'action', cost: 2, group: 'Mission', args: [], doc: 'The player loses the level now.', fn: (c) => c.lose() },
  { name: 'next', argc: 1, kind: 'action', cost: 3, group: 'Mission', args: ['level'], doc: 'Chooses the level the campaign goes to after this one is won: a level of the campaign (L_...), END to finish the campaign, or DEFAULT for the campaign\'s own order. Call it any time before `win()`; the last call wins. This level itself and unknown levels are refused (logged, returns 0). In a level played outside a campaign it is only logged.', fn: (c, a) => c.next(a[0]) },
  { name: 'enable', argc: 1, kind: 'action', cost: 2, group: 'Mission', args: ['trigger'], doc: 'Arms a trigger (also one that fired as a `once`).', fn: (c, a) => c.enable(a[0]) },
  { name: 'disable', argc: 1, kind: 'action', cost: 2, group: 'Mission', args: ['trigger'], doc: 'Disarms a trigger: its event no longer starts it (a run already under way finishes).', fn: (c, a) => c.disable(a[0]) },
  { name: 'after', argc: 2, kind: 'action', cost: 3, group: 'Mission', args: ['ticks', 'id'], doc: 'Raises Timer with this id after the given ticks (at most 16 pending). Returns 0 when full.', fn: (c, a) => c.after(a[0], a[1]) },
  { name: 'wait', argc: 1, kind: 'action', cost: 2, blocking: true, group: 'Mission', args: ['ticks'], doc: 'Pauses this trigger for the given ticks of the mission clock, then carries on with the next statement. Other triggers keep running.', fn: (c, a) => c.wait(a[0]) },
  { name: 'say', argc: 2, minArgc: 1, kind: 'action', cost: 5, blocking: true, group: 'Scenes', args: ['string', 'ticks'], doc: 'Shows a line of dialogue (a string, S_...: its speaker and text) and waits while it is up. `ticks` is how long, in server ticks (10 a second); left out or 0, the length follows the text. A player may shorten what is shown, never what the script waits.', fn: (c, a) => c.say(a[0], a[1]) },
  { name: 'camera', argc: 3, minArgc: 1, kind: 'action', cost: 5, blocking: true, group: 'Scenes', args: ['marker', 'zoom', 'ticks'], doc: 'Inside a cutscene: moves the camera to a marker over `ticks` (0: a cut) and waits that long. `zoom` is a percent (100 or 0: normal). The camera stays there until the scene ends.', fn: (c, a) => c.camera(a[0], a[1], a[2]) },
  { name: 'follow', argc: 3, minArgc: 1, kind: 'action', cost: 5, blocking: true, group: 'Scenes', args: ['object', 'zoom', 'ticks'], doc: 'Inside a cutscene: like `camera`, onto a named unit. The camera eases onto it over `ticks` (0: a cut), waits that long, and keeps the unit in the middle of the screen until the scene ends or another `camera` or `follow` comes. If the unit dies the camera stays where it fell and the wait ends early.', fn: (c, a) => c.follow(a[0], a[1], a[2]) },
  { name: 'fade', argc: 2, minArgc: 1, kind: 'action', cost: 3, blocking: true, group: 'Scenes', args: ['to', 'ticks'], doc: 'Inside a cutscene: fades the screen to black (ON) or back from black (OFF) over `ticks`, and waits that long.', fn: (c, a) => c.fade(a[0], a[1]) },
  { name: 'hint', argc: 2, minArgc: 1, kind: 'action', cost: 5, group: 'Scenes', args: ['string', 'ticks'], doc: 'Shows a short banner in the objectives area (a string, S_...: its text; the speaker is not shown) and writes it to the mission log. It is not part of a scene and does not wait. `ticks` is how long it stays, in server ticks (10 a second); left out or 0, the length follows the text. At most 8 cues are made in a tick.', fn: (c, a) => c.hint(a[0], a[1]) },
  { name: 'comms', argc: 3, minArgc: 2, kind: 'action', cost: 5, group: 'Scenes', args: ['string', 'mode', 'ticks'], doc: 'Shows a message from an NPC (a string, S_...: its speaker and text; the portrait comes from the string or the level\'s speaker table, else a static-filled screen is shown). `mode` is BOTTOM (a box over the bottom of the screen; the game keeps running), CRITICAL (the same box, but it always plays to its end) or MODAL (a centred box that dims the screen until the player clicks, presses Esc or Enter, or `ticks` run out; it counts as CRITICAL). It does not wait. The newest line wins: it cuts off a BOTTOM line from another trigger run, and the rest of that run\'s lines are not spoken (they are still listed in Comms). Lines from one run play in order, and new lines wait for a CRITICAL or MODAL one. `ticks` is how long it stays at most, in server ticks (10 a second); left out or 0, the length follows the recording if the string has one, else the text. The text may use the briefing tags `[wait 2s]` and `[play sound]`. A modal message does not stop the world: wrap it in `cutscene(PAUSED)` for that. Returns 1 if it will be spoken.', fn: (c, a) => c.comms(a[0], a[1], a[2], false) },
  { name: 'commsWait', argc: 3, minArgc: 2, kind: 'action', cost: 5, blocking: true, group: 'Scenes', args: ['string', 'mode', 'ticks'], doc: 'Like `comms`, but this trigger waits until the message has been spoken for its whole length (waiting its turn first), and carries on at once if it is cut off or not spoken. A player may close it early; the script still waits the server\'s time.', fn: (c, a) => c.comms(a[0], a[1], a[2], true) },
  { name: 'speaking', argc: 0, kind: 'query', cost: 1, group: 'Queries', args: [], doc: '1 while a `comms` message is on show or waiting to be spoken, else 0. Ask it before a line that should not cut anybody off.', fn: (c) => c.speaking() },
  { name: 'point', argc: 1, kind: 'action', cost: 4, group: 'Mission', args: ['part'], doc: 'Points at a part of the player\'s screen (UI_...), until `clearOverlay`. Shares the 8 overlays with `highlight` and `arrow`; pointing at a part already pointed at returns the same id. Returns its id, or 0.', fn: (c, a) => c.point(a[0]) },
  { name: 'ask', argc: 3, kind: 'action', cost: 8, group: 'Scenes', args: ['prompt', 'optionA', 'optionB'], doc: 'Asks the player to choose between two buttons: a prompt and two options, all strings (S_...) shown as their text. It does not wait: the pick comes back as the PlayerChoice event, 1 for the first button and 2 for the second. Works inside a cutscene. A new prompt replaces one still on screen. Returns 1 if it was shown. `ask3` and `ask4` take three and four options.', fn: (c, a) => c.choice(a[0], [a[1], a[2]]) },
  { name: 'ask3', argc: 4, kind: 'action', cost: 8, group: 'Scenes', args: ['prompt', 'optionA', 'optionB', 'optionC'], doc: 'Like `ask` with three buttons.', fn: (c, a) => c.choice(a[0], [a[1], a[2], a[3]]) },
  { name: 'ask4', argc: 5, kind: 'action', cost: 8, group: 'Scenes', args: ['prompt', 'optionA', 'optionB', 'optionC', 'optionD'], doc: 'Like `ask` with four buttons.', fn: (c, a) => c.choice(a[0], [a[1], a[2], a[3], a[4]]) },
  { name: 'cutscene', argc: 1, minArgc: 0, kind: 'action', cost: 3, group: 'Scenes', args: ['mode'], doc: 'Starts a cutscene: the screen gets bars, the interface hides and the player cannot give orders. `cutscene()` stops the world until `endCutscene()`; `cutscene(RUNNING)` lets it run (then use `hold` and `immune` for what must stand still or stay safe). A player may skip a scene: its waits end at once and its cues are not shown, but every other call still runs.', fn: (c, a) => c.cutscene(a[0]) },
  { name: 'endCutscene', argc: 0, kind: 'action', cost: 3, group: 'Scenes', args: [], doc: 'Ends the cutscene: the camera, bars and interface come back. It does not switch immunity off.', fn: (c) => c.endCutscene() },
  { name: 'poi', argc: 1, kind: 'action', cost: 4, group: 'Mission', args: ['marker'], doc: 'Marks a marker as a point of interest: a bouncing triangle that shows on the map even through the fog of war, and goes for good once the player\'s units or buildings can see the spot (with the fog switched off it stays until cleared). At most 16 at once. Returns its id (use it with `movePoi`, `clearPoi` and `poiShown`), or 0 when there are too many or the marker does not exist.', fn: (c, a) => c.poi(a[0]) },
  { name: 'poiRegion', argc: 1, kind: 'action', cost: 4, group: 'Mission', args: ['region'], doc: 'Like `poi`, at the centre of a region.', fn: (c, a) => c.poiRegion(a[0]) },
  { name: 'movePoi', argc: 2, kind: 'action', cost: 4, group: 'Mission', args: ['id', 'marker'], doc: 'Moves a point of interest that is still shown to another marker. Returns 1 if it did.', fn: (c, a) => c.movePoi(a[0], a[1]) },
  { name: 'clearPoi', argc: 1, kind: 'action', cost: 4, group: 'Mission', args: ['id'], doc: 'Removes a point of interest by id, or every one for ANY. Returns how many were removed.', fn: (c, a) => c.clearPoi(a[0]) },
  { name: 'poiShown', argc: 1, kind: 'query', cost: 1, group: 'Queries', args: ['id'], doc: '1 if the point of interest with this id is still on the map, 0 if it was seen, cleared or never made.', fn: (c, a) => c.poiShown(a[0]) },
  { name: 'highlight', argc: 1, kind: 'action', cost: 4, group: 'Mission', args: ['region'], doc: 'Draws a soft pulsing outline round a region on the map (above the fog), until `clearOverlay`. At most 8 overlays at once. Returns its id, or 0 when there are too many or the region does not exist.', fn: (c, a) => c.highlight(a[0]) },
  { name: 'arrow', argc: 1, kind: 'action', cost: 4, group: 'Mission', args: ['object'], doc: 'Puts a bobbing arrow over a named unit or building while the player can see it; it goes when the object is gone or `clearOverlay` is called. Shares the 8 overlays with `highlight`. Returns its id, or 0.', fn: (c, a) => c.arrow(a[0]) },
  { name: 'clearOverlay', argc: 1, kind: 'action', cost: 4, group: 'Mission', args: ['id'], doc: 'Removes a highlight or an arrow by id, or every one for ANY. Returns how many were removed.', fn: (c, a) => c.clearOverlay(a[0]) },
  { name: 'effect', argc: 3, minArgc: 2, kind: 'action', cost: 6, group: 'Scenes', args: ['effect', 'marker', 'size'], doc: 'A visual-only effect at a marker: FX_EXPLOSION, FX_SPARKS or FX_SMOKE, `size` tiles across (1 to 8, default 3). Nothing is hurt. Counts towards the 8 cues a tick and is not shown to a player who skips the scene.', fn: (c, a) => c.effect(a[0], a[1], a[2]) },
  { name: 'sound', argc: 1, kind: 'action', cost: 4, group: 'Scenes', args: ['sound'], doc: 'Plays a sound for the player: SND_PING, SND_ALARM, SND_BEACON or SND_RUMBLE. Counts towards the 8 cues a tick.', fn: (c, a) => c.sound(a[0]) },
  { name: 'music', argc: 1, kind: 'action', cost: 4, group: 'Scenes', args: ['string'], doc: 'Plays the music track named by a string (S_...: its text is the track id) in place of the usual choice; `musicClear()` gives the usual choice back. A track the game does not have is ignored.', fn: (c, a) => c.music(a[0]) },
  { name: 'musicClear', argc: 0, kind: 'action', cost: 4, group: 'Scenes', args: [], doc: 'Gives the usual choice of music back after `music`.', fn: (c) => c.music(-1) },
  { name: 'drop', argc: 2, kind: 'action', cost: 40, group: 'World', args: ['faction', 'marker'], doc: 'Drops a pod for a faction with its starting base round a marker (the marker is where the headquarters goes), as at the start of a match with a drop start. A faction can have one drop under way at a time. Returns 1 if it began.', fn: (c, a) => c.drop(a[0], a[1]) },
  { name: 'terrain', argc: 3, kind: 'action', cost: 40, group: 'World', args: ['marker', 'radius', 'elevation'], doc: 'Reshapes the ground within `radius` (0 to 6) tiles of a marker, except under buildings: an elevation above 0 raises rock of that height (up to 8), 0 makes dry ground, below 0 makes liquid (-1 to -2 shallow water, -3 to -5 deep, -6 to -8 lava, -9 void). Returns how many tiles changed.', fn: (c, a) => c.terrain(a[0], a[1], a[2]) },
  { name: 'explode', argc: 3, kind: 'action', cost: 40, group: 'World', args: ['marker', 'radius', 'damage'], doc: 'A blast at a marker: every unit and building within `radius` (1 to 8) tiles takes `damage` (1 to 1000) hit points, up to 128 of them. Immune factions are not hurt. Returns how many were hit.', fn: (c, a) => c.explode(a[0], a[1], a[2]) },
  { name: 'fire', argc: 2, minArgc: 1, kind: 'action', cost: 30, group: 'World', args: ['marker', 'count'], doc: 'Starts `count` (1 to 8; 1 if left out) fires on the ground round a marker. Returns how many started.', fn: (c, a) => c.startFires(a[0], a[1]) },
  { name: 'stun', argc: 2, kind: 'action', cost: 5, group: 'Units', args: ['object', 'ticks'], doc: 'Stops a named unit\'s program for `ticks` (1 to 600) game ticks, as an ion bolt would. It never shortens a stun or a `hold`. Returns 1 if it did.', fn: (c, a) => c.stun(a[0], a[1]) },
  { name: 'breakModule', argc: 2, kind: 'action', cost: 5, group: 'Units', args: ['object', 'index'], doc: 'Breaks the module at this position (counted from 0 in the class\'s part list) outright, until it is repaired. Returns 1 if it broke.', fn: (c, a) => c.breakModule(a[0], a[1]) },
  { name: 'repair', argc: 1, kind: 'action', cost: 5, group: 'Units', args: ['object'], doc: 'Mends every broken or worn module of a named unit and brings its hit points back to the maximum. Returns 1 if it was there.', fn: (c, a) => c.repair(a[0]) },
  { name: 'setModule', argc: 3, kind: 'action', cost: 5, group: 'Units', args: ['object', 'index', 'on'], doc: 'Switches the module at this position (from 0) of a named unit ON or OFF, if it can be switched (a broken module stays out). Returns 1 if it is now as asked.', fn: (c, a) => c.setModule(a[0], a[1], a[2]) },
  { name: 'patrol', argc: 3, kind: 'action', cost: 8, group: 'Units', args: ['object', 'markerA', 'markerB'], doc: 'The named unit attack-moves back and forth between two markers whenever it is idle, until `patrol(object, ANY, ANY)` or another order. At most 8 patrols at once; checked every second. Returns 1 if it began (or, for ANY, ended).', fn: (c, a) => c.patrol(a[0], a[1], a[2]) },
  { name: 'aiAttack', argc: 2, kind: 'action', cost: 8, group: 'AI', args: ['faction', 'marker'], doc: 'The computer faction sends every idle fighter to attack-move to the marker at its next think. Returns 1 if the faction has an AI.', fn: (c, a) => c.aiAttack(a[0], a[1]) },
  { name: 'aiPace', argc: 2, kind: 'action', cost: 4, group: 'AI', args: ['faction', 'percent'], doc: 'Sets how patient the computer faction is, 25 to 400 (100: normal; higher waits longer between attacks and sends smaller waves). Returns 1 if the faction has an AI.', fn: (c, a) => c.aiPace(a[0], a[1]) },
  { name: 'aiOn', argc: 1, kind: 'action', cost: 3, group: 'AI', args: ['faction'], doc: 'Lets the computer faction think again after `aiOff`. Returns 1 if the faction has an AI.', fn: (c, a) => c.aiOn(a[0]) },
  { name: 'aiOff', argc: 1, kind: 'action', cost: 3, group: 'AI', args: ['faction'], doc: 'Freezes the computer faction\'s thinking: it builds and orders nothing, and its units carry on with what they were doing. Returns 1 if the faction has an AI.', fn: (c, a) => c.aiOff(a[0]) },
  { name: 'lookup', argc: 1, kind: 'query', cost: 8, group: 'Text', args: ['name'], text: [0], doc: 'The number of a thing of the level from its name as text, for when the name is only known while the script runs: `disable(lookup("T_" + n))`. The name is written as its constant is (`T_BOSS`, `R_NORTH_GATE`, `MK_GATE`, `U_CHIEF`, `F_FOES`, `C_GRUNT`, `S_INTRO`, `O_CLEAR`, or a built-in such as `RAIN`), in any case. The prefix picks the table, so a lookup costs the same however many things the level has. Returns NOT_FOUND (-2) if there is no such name.', fn: (c, a) => c.lookup(a[0]) },
  { name: 'strEq', argc: 2, kind: 'query', cost: 3, group: 'Text', args: ['a', 'b'], text: [0, 1], doc: '1 if the two texts are the same. Use this, not `==`, to compare text.', fn: (c, a) => c.strEq(a[0], a[1]) },
  { name: 'strLen', argc: 1, kind: 'query', cost: 2, group: 'Text', args: ['text'], text: [0], doc: 'How many characters a text has (at most 40; longer joined text is cut).', fn: (c, a) => c.strLen(a[0]) },
  { name: 'substr', argc: 3, minArgc: 2, kind: 'query', cost: 5, group: 'Text', args: ['text', 'start', 'length'], text: [0], doc: 'The part of a text that begins at `start` (0 is the first character) and runs `length` characters (to the end if left out). Out-of-range values are trimmed, so the result may be empty. `substr("T_WAVE_3", 7, 1)` is "3". The result is text, like joined text.', fn: (c, a) => c.substr(a[0], a[1], a[2]) },
  { name: 'indexOf', argc: 2, kind: 'query', cost: 5, group: 'Text', args: ['text', 'part'], text: [0, 1], doc: 'Where `part` first appears in `text` (0 is the first character), or -1 if it does not.', fn: (c, a) => c.indexOf(a[0], a[1]) },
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
