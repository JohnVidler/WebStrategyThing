import type { BlueprintInfo } from '../game/blueprint';
import { MAX_DESIGNS, type DesignEntry } from '../game/designs';
import type { GameMode } from '../game/map';
import type { Climate } from '../game/power';
import type { CpuProfile } from '../flow/run';
import { UI_ACTIONS, UI_PARTS, type CommsEntry, type Cue, type SceneMode, type UiAction, type UiPart } from '../mission/cues';
import { parseDevCommand, type DevCommand } from './dev';

export const TICK_RATE = 10;
export const DEFAULT_PORT = 8080;

/*
 * Two channels over one WebSocket:
 *  - binary frames: per-tick world deltas (see codec.ts), server -> client only
 *  - text frames:   rare, low-volume control messages as JSON (below)
 *
 * Entities are referenced by index on the wire; the server re-validates
 * ownership and liveness when it applies each command at the next tick.
 */

export type ClientMessage =
  /** Display name for the scoreboard (the server trims and shortens it). */
  | { t: 'setName'; name: string }
  /** Sent only by a player who asked for their stats to be kept: proof of who they are (`kind` leaves room for others). The server hashes it at once. */
  | { t: 'identify'; kind: 'key'; value: string }
  /** Give up the match: the player's forces are destroyed and they are offered the spectator view. */
  | { t: 'forfeit' }
  /** Leave the room for good, skipping the reconnect grace period. */
  | { t: 'leave' }
  /** Legacy combination of the two: forfeits while the player has forces, otherwise leaves. */
  | { t: 'resign' }
  /** The lobby host starts the match (needs enough players). */
  | { t: 'startGame' }
  /** The lobby host adds a computer player to a Free for all or standard Co-op (`level` indexes `BOT_SKILLS`; the server trims the name). */
  | { t: 'addBot'; name: string; level: number }
  /** The lobby host renames a computer player or changes its level. */
  | { t: 'editBot'; id: number; name: string; level: number }
  /** The lobby host removes a computer player. */
  | { t: 'removeBot'; id: number }
  /** Before the start of a Free for all or standard Co-op: puts a player (their own id) or, for the host, any player or computer player (`id`) on `team` (1 to `MAX_LOBBY_TEAM`; 0: on no team, allied to nobody). Same team means allied. */
  | { t: 'setTeam'; id: number; team: number }
  /** A defeated player (or anyone once the match is over) switches to the spectator view: fog of war lifted, no orders. */
  | { t: 'spectate' }
  | { t: 'defineBlueprint'; name: string; parts: string[] }
  | { t: 'setProgram'; blueprint: number; source: string }
  /**
   * Make the player's classes match this set (session restore, uploaded file, or
   * reset to defaults). See Simulation.loadDesigns.
   */
  | { t: 'loadDesigns'; classes: DesignEntry[]; reason: 'session' | 'upload' | 'reset'; merge?: boolean }
  /** Retire (or restore) an own class. */
  | { t: 'retireClass'; blueprint: number; retired: boolean }
  /** Right-click: x/y in tiles, target entity index or -1, queue = queue modifier held. */
  | { t: 'order'; units: number[]; x: number; y: number; target: number; queue: boolean }
  | { t: 'stop'; units: number[]; queue: boolean }
  /** A common action button (task = its TaskType); x/y/target as for 'order' when it is aimed. */
  | { t: 'command'; units: number[]; task: number; x: number; y: number; target: number; queue: boolean }
  /** A class-declared button, by name: applies to the units whose class declares it. */
  | { t: 'button'; units: number[]; name: string; x: number; y: number; target: number; queue: boolean }
  /** Move a slider or toggle a class program declares (`slider(...)`, `toggle(...)`): sets the variable it is bound to on each unit whose class has it. */
  | { t: 'control'; units: number[]; name: string; value: number }
  /** Ask for the current values of the controls of own units (the side panel polls this while a unit with controls is selected). */
  | { t: 'controlValues'; units: number[] }
  | { t: 'produce'; building: number; blueprint: number }
  /** Remove the item at `index` (0 = the one being built) from a factory's queue; its matter is refunded. */
  | { t: 'dequeue'; building: number; index: number }
  /** Switch module `index` on or off on each unit. */
  | { t: 'setModule'; units: number[]; index: number; on: boolean }
  /** Demolish own buildings (cancel sites): refunds go to the common pool. */
  | { t: 'demolish'; units: number[] }
  /** Place a building blueprint with its top-left on tile (x, y); `builders` get a BUILD task. */
  | { t: 'place'; blueprint: number; x: number; y: number; builders: number[]; queue: boolean }
  /** Ask where an own unit's CPU goes (the info panel polls this about once a second while one unit is selected). */
  | { t: 'cpuProfile'; unit: number }
  /** The player picked one of their units by clicking it (`again`: the same one a moment ago): it may answer aloud (voice lines Select and SelectSpam). */
  | { t: 'voiceSelect'; unit: number; again: boolean }
  /** The Designer is open (on) or closed (off): a single-player room pauses quietly while it is open. Other rooms ignore it. */
  | { t: 'designing'; on: boolean }
  /** Pause (on) or resume a single-player match, or (off) start a mission that waits for it. Other rooms ignore it. */
  | { t: 'pause'; on: boolean }
  /** Someone is at the keyboard: restarts the count of a paused match (see `closing`). */
  | { t: 'here' }
  /** Skip the cutscene that is playing (a mission only). Applied at a tick like any command; ignored when no scene is on. */
  | { t: 'skipScene' }
  /** The player picked option `choice` (1 to 99) of a mission's prompt: raises the script's PlayerChoice event at the next tick. Ignored by a match with no such trigger. */
  | { t: 'choice'; choice: number }
  /** The player used the interface in a mission: raises the script's Interface event. A hint only, as a client can claim anything. `part` goes with `open`, `unit` (an entity index) with `select`. */
  | { t: 'uiUsed'; action: UiAction; part?: UiPart; unit?: number }
  /** Developer tools (Dev Options menu): refused unless the server runs with WST_DEV_TOOLS=1. */
  | { t: 'dev'; cmd: DevCommand };

/** The level's `survive` clock for the objectives panel: whole seconds left, and whether running out loses the level (a time limit) or wins it (hold out). Sent again each second while it runs. */
export interface MissionClock {
  readonly seconds: number;
  readonly limit: boolean;
}

/** A highlight or arrow the mission put on the map: a region (`w` and `h` above 0, tiles), or an arrow over the unit with entity index `unit` (or, with no unit, over the spot `x`, `y`). */
export interface OverlayInfo {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  unit: number;
  /** Set when it points at a part of the screen (`point`) and not the map; the numbers are then 0, and `unit` is -1. */
  ui?: UiPart;
}

/** Somebody who matters in the mission: the name shown under the unit or building with entity index `unit`. */
export interface UnitName {
  unit: number;
  name: string;
}

export type CloseReason = 'paused' | 'ended';

export type ServerMessage =
  | {
      t: 'welcome';
      playerId: number;
      tickRate: number;
      width: number;
      height: number;
      /** Needed to reproduce wind locally. */
      seed: number;
      /** The level's limits on weather, wind and sunlight (campaign missions); the client applies them to its own weather. */
      climate?: Climate;
      /** The level's faction colours by owner id (0xRRGGBB), when it has any (campaign missions); the client draws those owners in them. */
      colours?: Record<number, number>;
      /** The most units the player may own, when the level sets it below the game's own limit. */
      unitCap?: number;
      /** The level's part limits for the player (campaign missions): the Designer offers only these. A kind left out has no limit. */
      limits?: { chassis?: string[]; modules?: string[]; counts?: Record<string, number>; designs?: number };
      /** Terrain.encode(): one character per cell, row-major: '0' open ground, '1'-'9' rock height, 'a'-'i' liquid depth 1-9. */
      terrain: string;
      /** Fog of war: the client only receives what its units and buildings can see (never for spectators). */
      fog: boolean;
      /** The match is still in its lobby: no bases exist yet. */
      lobby: boolean;
      /** This client is a spectator and sees the whole map. */
      spectating: boolean;
    }
  /** The lobby's occupants; sent whenever it changes while the match has not started. */
  | { t: 'lobby'; players: LobbyPlayer[]; bots: LobbyBot[]; botsAllowed: boolean; canAddBot: boolean; teamsAllowed: boolean; opposed: boolean; minBots: number; hostId: number; mode: GameMode; mapName: string; capacity: number; minPlayers: number }
  /** The host started the match: bases are being created. */
  | { t: 'started' }
  /** Your HQ is dropping in: the pod comes down on tile (x, y) (top-left, `size` tiles wide) at server tick `land`, the units come out at `deploy`, and orders are refused until `unlock`. `tick` is now, `start` when the drop began. */
  | { t: 'drop'; x: number; y: number; size: number; tick: number; start: number; land: number; deploy: number; unlock: number }
  /** The player has no forces left but the match goes on: offer to spectate or leave. */
  | { t: 'defeated' }
  | { t: 'blueprints'; list: BlueprintInfo[] }
  /** Program source is only ever sent to the class owner. */
  | { t: 'program'; blueprint: number; source: string }
  | { t: 'programResult'; blueprint: number; ok: boolean; error?: string }
  /** The common pool: resources in all the player's silos, and their total capacity. */
  | { t: 'credits'; amount: number; capacity: number }
  /**
   * Full task queues of the player's own units whose queues changed:
   * [entity, type, x, y, targetEntity, type, x, y, targetEntity, ...] per unit.
   * Only ever sent to the owner.
   */
  | { t: 'tasks'; updates: number[][] }
  /**
   * The way ahead of the player's own ground units whose next waypoints changed: [entity, more (1: the route goes on past these), x, y, ...]
   * per unit in sub-tile units, at most `ROUTE_WAYPOINTS` waypoints and none for a unit that has stopped. The client draws units along it
   * while a tick is late. Only ever sent to the owner: a route tells where a unit is going.
   */
  | { t: 'routes'; updates: number[][] }
  /** The player's own power networks (sent only to the owner, when they change). */
  | { t: 'networks'; list: NetworkInfo[] }
  /**
   * A radar pulse by the player or an ally: the non-allied units and buildings it
   * found, as [x, y, owner, structure(0/1), blueprint] in sub-tile units. Shown as fading blips.
   */
  | { t: 'radar'; x: number; y: number; range: number; contacts: number[][] }
  /** Every present player's score and tallies (broadcast to all, when they change). */
  | { t: 'scoreboard'; players: ScoreEntry[] }
  /**
   * The game is stopped for these reasons; away players include their reconnect deadline. `start`: a voiced mission that has not
   * begun waits for the player's `pause` off; it lists the sound tags of the mission's recordings, to get ready meanwhile.
   */
  | { t: 'pause'; reasons: string[]; designing?: boolean; byPlayer?: boolean; start?: string[]; away: { name: string; remainingMs: number }[] }
  /** How long until the server closes this match, and why (`inMs` null: no count is running). `paused` counts restart on `here`; `ended` ones do not. */
  | { t: 'closing'; inMs: number | null; why?: CloseReason }
  /** The server has closed this match; the connection closes next. */
  | { t: 'closed'; why: CloseReason }
  /** Whether a defeated player may watch: only while two or more other people are still playing. */
  | { t: 'spectateOffer'; allowed: boolean }
  /** A resignation has been accepted and the player is being removed immediately. */
  | { t: 'resigned' }
  /**
   * Sent once when the match has a winner: `winner` is their player id. In team matches `winners` lists every winning side (the humans, or the bots).
   * A campaign level the human won also carries `next`: the id of the level the campaign goes to (chosen by the level's script, else the campaign's
   * order), or '' when the campaign is finished. The client checks it against the campaign's own level list.
   */
  | { t: 'matchOver'; winner: number; reason: MatchEndReason; standings: ScoreEntry[]; winners?: number[]; next?: string }
  /**
   * Answer to a cpuProfile request: the unit's counters since its program started (cumulative, so the client
   * turns two answers into rates), at server tick `tick`. Null when the unit has no running program.
   */
  | { t: 'cpuProfile'; unit: number; tick: number; profile: CpuProfile | null }
  /** Answer to controlValues: per own unit with controls, [entity, value of each control in the order its class declares them]. */
  | { t: 'controlValues'; values: number[][] }
  /** Result of a loadDesigns request. */
  | { t: 'designsLoaded'; reason: 'session' | 'upload' | 'reset'; defined: number; updated: number; retired: number; errors: string[] }
  | { t: 'error'; message: string }
  /** A pop-up alert raised by one of the player's own programs (`notify()`); `kind` indexes `NOTICE_KINDS`. Only sent to the owner. */
  | { t: 'notice'; kind: number; text: string }
  /** One of the player's own units said a voice line (`voice()` in its program): `line` is a `VoiceLine`, `speaker` a `VoiceSpeaker` (the sound is `voiceTag(speaker, line)`), `unit` its entity index, and (x, y) where it stood, in tiles. Only sent to the owner. */
  | { t: 'voice'; line: number; speaker: number; unit: number; x: number; y: number }
  /**
   * Terrain changed (only a developer command does this today): flat [cell index (row-major), signed elevation, ...] pairs,
   * where elevation is above 0 for rock of that height, 0 for dry ground and below 0 for liquid of that depth.
   * At most `MAX_TERRAIN_PATCH_CELLS` cells; sent to everyone, only when cells change.
   */
  | { t: 'terrainPatch'; cells: number[] }
  /** The outcome of a developer command: shown in the Dev Options menu. */
  | { t: 'devNote'; text: string; ok: boolean }
  /** The level's climate (time of day, light range, weather limits) and unit cap changed while the match runs (a developer command); the client applies both. */
  | { t: 'settings'; climate: Climate; unitCap: number }
  /** Dev tools: sunlight and wind are fixed at these levels the sky forced to a `Sky` (-1: natural), all weather scaled to `intensity` 0..100, and changes taking `change` seconds (-1: natural). Sent to everyone when they change, and on joining. */
  | { t: 'weather'; sun: number; wind: number; sky: number; intensity: number; change: number }
  /** A campaign level's mission objectives and their states (`hidden`, `shown`, `done`, `failed`). Sent to the player when any changes, and on joining a level that has objectives. `triggers` (the trigger names) goes only to a server started with dev tools, for the Dev Options Mission tab. */
  | { t: 'missionState'; objectives: { key: string; text: string; state: string }[]; clock?: MissionClock; triggers?: string[]; scene?: SceneMode; skipping?: boolean; pois?: { id: number; x: number; y: number }[]; overlays?: OverlayInfo[]; names?: UnitName[] }
  /** The mission's messages so far, oldest first, sent once to a client that joins a mission under way (before the cues now on show). */
  | { t: 'commsLog'; entries: CommsEntry[] }
  /** Dev tools only: the mission log. `from` is the number of the first entry (entries are numbered from 0 as they are made); a server sends the entries made since the last message, and the whole log (at most 200) to a client that joins. */
  | { t: 'missionLog'; from: number; entries: { tick: number; text: string }[] }
  /** One presentation cue of a mission (a line of dialogue, a camera move, a fade): it only changes what the player sees. A client that joins mid-scene gets the current ones again, with what is left of their length. */
  | { t: 'cue'; cue: Cue };

/**
 * Why a match ended: every other side was destroyed, every other player left,
 * or only one player still has powered (non-zero energy) units.
 */
export type MatchEndReason = 'eliminated' | 'last-player' | 'no-power';

/** One occupant of the pre-game lobby. */
export interface LobbyPlayer {
  readonly id: number;
  readonly name: string;
  /** Alliance picked in the waiting room: 0 for none, else 1 to `MAX_LOBBY_TEAM`. */
  readonly team: number;
}

/** Highest team number the waiting room offers. */
export const MAX_LOBBY_TEAM = 8;

/** A computer player waiting in the lobby. */
export interface LobbyBot {
  readonly id: number;
  readonly name: string;
  /** Index into `BOT_SKILLS`. */
  readonly level: number;
  /** Alliance picked in the waiting room, as for `LobbyPlayer`. */
  readonly team: number;
}

/** One player's line on the scoreboard. */
export interface ScoreEntry {
  readonly id: number;
  readonly name: string;
  /** No units or buildings left. */
  readonly eliminated: boolean;
  /** Players on the same team share vision (co-op: the humans share one); absent when on no team. */
  readonly team?: number;
  /** Stored resources plus the cost of finished buildings and living units. */
  readonly score: number;
  readonly createdUnits: number;
  readonly createdBuildings: number;
  readonly lostUnits: number;
  readonly lostBuildings: number;
  readonly destroyedUnits: number;
  readonly destroyedBuildings: number;
}

/** Owner-only summary of one power network. */
export interface NetworkInfo {
  /** Member buildings (entity indices). */
  readonly members: number[];
  /** Generated last tick. */
  readonly supply: number;
  /** Wanted by normal consumers last tick. */
  readonly demand: number;
  /** Energy normal consumers actually received last tick (what the Power meter counts as load). */
  readonly delivered: number;
  readonly stored: number;
  readonly capacity: number;
  /** A finished silo is on the network (sites on it draw from the common pool). */
  readonly depot: boolean;
  /** Per member: energy taken from the network last tick minus energy given (sources negative). */
  readonly flow: readonly number[];
}

/** The most cells one `terrainPatch` message carries (a client ignores a longer one). */
export const MAX_TERRAIN_PATCH_CELLS = 4096;

export const LIMITS = {
  nameLength: 24,
  partsPerClass: 32,
  sourceLength: 32000,
  unitsPerOrder: 200,
} as const;

/** A player key as sent and saved: 128 random bits in hex. */
export const PLAYER_KEY = /^[0-9a-f]{32}$/;

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isUnitList = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length > 0 && v.length <= LIMITS.unitsPerOrder && v.every((e) => isInt(e) && e >= 0);

/** Validates untrusted input from a socket. Returns null if malformed. */
/** Where a client stands, which decides what it may send. */
export type ClientPhase = 'lobby' | 'playing' | 'spectating';

const ALWAYS: readonly ClientMessage['t'][] = ['setName', 'identify', 'resign', 'leave'];
// loadDesigns is let through so the server can answer that designs can't change yet.
const BEFORE_START = new Set<ClientMessage['t']>([...ALWAYS, 'startGame', 'addBot', 'editBot', 'removeBot', 'setTeam', 'loadDesigns']);
const WATCHING = new Set<ClientMessage['t']>([...ALWAYS, 'loadDesigns', 'dev']);

/** Whether a client in `phase` may send a message of type `t`: nothing is ordered before the start or while spectating. */
export function messageAllowed(phase: ClientPhase, t: ClientMessage['t']): boolean {
  return phase === 'lobby' ? BEFORE_START.has(t) : phase === 'spectating' ? WATCHING.has(t) : t !== 'startGame';
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  switch (m.t) {
    case 'setName':
      if (typeof m.name !== 'string') return null;
      return { t: m.t, name: m.name.slice(0, 64) };
    case 'identify':
      if (m.kind !== 'key' || typeof m.value !== 'string' || !PLAYER_KEY.test(m.value)) return null;
      return { t: m.t, kind: m.kind, value: m.value };
    case 'resign':
    case 'forfeit':
    case 'leave':
    case 'startGame':
    case 'spectate':
      return { t: m.t };
    case 'addBot':
      if (typeof m.name !== 'string' || !isInt(m.level)) return null;
      return { t: m.t, name: m.name.slice(0, 64), level: m.level };
    case 'editBot':
      if (!isInt(m.id) || typeof m.name !== 'string' || !isInt(m.level)) return null;
      return { t: m.t, id: m.id, name: m.name.slice(0, 64), level: m.level };
    case 'removeBot':
      if (!isInt(m.id)) return null;
      return { t: m.t, id: m.id };
    case 'setTeam':
      if (!isInt(m.id) || !isInt(m.team) || m.team < 0 || m.team > MAX_LOBBY_TEAM) return null;
      return { t: m.t, id: m.id, team: m.team };
    case 'defineBlueprint':
      if (typeof m.name !== 'string' || m.name.length < 1 || m.name.length > LIMITS.nameLength) return null;
      if (!Array.isArray(m.parts) || m.parts.length > LIMITS.partsPerClass) return null;
      if (!m.parts.every((p) => typeof p === 'string')) return null;
      return { t: m.t, name: m.name, parts: m.parts as string[] };
    case 'setProgram':
      if (!isInt(m.blueprint) || typeof m.source !== 'string' || m.source.length > LIMITS.sourceLength) return null;
      return { t: m.t, blueprint: m.blueprint, source: m.source };
    case 'loadDesigns': {
      if (!Array.isArray(m.classes) || m.classes.length > MAX_DESIGNS) return null;
      if (m.reason !== 'session' && m.reason !== 'upload' && m.reason !== 'reset') return null;
      const classes: DesignEntry[] = [];
      for (const c of m.classes as Record<string, unknown>[]) {
        if (typeof c !== 'object' || c === null) return null;
        if (typeof c.name !== 'string' || c.name.length < 1 || c.name.length > LIMITS.nameLength) return null;
        if (!Array.isArray(c.parts) || c.parts.length > LIMITS.partsPerClass || !c.parts.every((p) => typeof p === 'string')) return null;
        if (typeof c.program !== 'string' || c.program.length > LIMITS.sourceLength) return null;
        classes.push({ name: c.name, parts: c.parts as string[], program: c.program, retired: c.retired === true });
      }
      return { t: m.t, classes, reason: m.reason, merge: m.merge === true };
    }
    case 'retireClass':
      if (!isInt(m.blueprint) || typeof m.retired !== 'boolean') return null;
      return { t: m.t, blueprint: m.blueprint, retired: m.retired };
    case 'order':
      if (!isUnitList(m.units) || !isInt(m.x) || !isInt(m.y) || !isInt(m.target)) return null;
      return { t: m.t, units: m.units, x: m.x, y: m.y, target: m.target, queue: m.queue === true };
    case 'command':
      if (!isUnitList(m.units) || !isInt(m.task) || !isInt(m.x) || !isInt(m.y) || !isInt(m.target)) return null;
      return { t: m.t, units: m.units, task: m.task, x: m.x, y: m.y, target: m.target, queue: m.queue === true };
    case 'button':
      if (!isUnitList(m.units) || typeof m.name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(m.name)) return null;
      if (!isInt(m.x) || !isInt(m.y) || !isInt(m.target)) return null;
      return { t: m.t, units: m.units, name: m.name, x: m.x, y: m.y, target: m.target, queue: m.queue === true };
    case 'control':
      if (!isUnitList(m.units) || typeof m.name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(m.name) || !isInt(m.value) || Math.abs(m.value) > 2 ** 30) return null;
      return { t: m.t, units: m.units, name: m.name, value: m.value };
    case 'controlValues':
      if (!isUnitList(m.units)) return null;
      return { t: m.t, units: m.units };
    case 'stop':
      if (!isUnitList(m.units)) return null;
      return { t: m.t, units: m.units, queue: m.queue === true };
    case 'demolish':
      if (!isUnitList(m.units)) return null;
      return { t: m.t, units: m.units };
    case 'produce':
      if (!isInt(m.building) || !isInt(m.blueprint)) return null;
      return { t: m.t, building: m.building, blueprint: m.blueprint };
    case 'dequeue':
      if (!isInt(m.building) || !isInt(m.index)) return null;
      return { t: m.t, building: m.building, index: m.index };
    case 'place':
      if (!isInt(m.blueprint) || !isInt(m.x) || !isInt(m.y)) return null;
      // Builders are optional: a site can be placed and assigned later.
      if (!Array.isArray(m.builders) || (m.builders.length > 0 && !isUnitList(m.builders))) return null;
      return { t: m.t, blueprint: m.blueprint, x: m.x, y: m.y, builders: m.builders as number[], queue: m.queue === true };
    case 'setModule':
      if (!isUnitList(m.units) || !isInt(m.index) || typeof m.on !== 'boolean') return null;
      return { t: m.t, units: m.units, index: m.index, on: m.on };
    case 'skipScene':
      return { t: m.t };
    case 'choice':
      return isInt(m.choice) && m.choice >= 1 && m.choice <= 99 ? { t: m.t, choice: m.choice } : null;
    case 'uiUsed': {
      const action = UI_ACTIONS.find((a) => a === m.action);
      if (!action) return null;
      // `part` goes with `open` and `unit` with `select`; either is left off any other action.
      const part = UI_PARTS.find((p) => p === m.part);
      if (m.part !== undefined && !part) return null;
      if (m.unit !== undefined && !(isInt(m.unit) && m.unit >= 0)) return null;
      return { t: m.t, action, ...(action === 'open' && part && { part }), ...(action === 'select' && m.unit !== undefined && { unit: m.unit as number }) };
    }
    case 'designing':
    case 'pause':
      if (typeof m.on !== 'boolean') return null;
      return { t: m.t, on: m.on };
    case 'here':
      return { t: m.t };
    case 'cpuProfile':
      if (!isInt(m.unit) || m.unit < 0) return null;
      return { t: m.t, unit: m.unit };
    case 'voiceSelect':
      if (!isInt(m.unit) || m.unit < 0 || typeof m.again !== 'boolean') return null;
      return { t: m.t, unit: m.unit, again: m.again };
    case 'dev': {
      const cmd = parseDevCommand(m.cmd);
      return cmd ? { t: m.t, cmd } : null;
    }
    default:
      return null;
  }
}
