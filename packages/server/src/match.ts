import {
  BlueprintError,
  CUE_EFFECTS,
  CUE_SOUNDS,
  NEXT_END,
  pickBotName,
  CommandError,
  cpuProfile,
  FlowError,
  type Corner,
  createMatch,
  HordeSpawner,
  mapStarts,
  devClear,
  devDamage,
  devVoice,
  devWeapons,
  devPaintTerrain,
  devFinishSites,
  devGive,
  devHeal,
  devRemove,
  devFire,
  devSpawn,
  NEUTRAL,
  mapById,
  messageAllowed,
  COMMS_MODES,
  UI_PARTS,
  DEFAULT_BOT_LEVEL,
  parseBotLevel,
  parseGameMode,
  parseScenario,
  setUpAi,
  setUpHorde,
  SURROUNDED_BOT_PACE,
  type Scenario,
  type GameMode,
  encodeTick,
  ROUTE_WAYPOINTS,
  Interest,
  MAX_CLASSES_PER_PLAYER,
  MAX_UNITS_PER_PLAYER,
  cancelDrops,
  dropOf,
  scheduleDrop,
  scheduleDropAt,
  type DropPlan,
  TICK_RATE,
  TILE,
  toInfo,
  visibleTo,
  type Blueprint,
  type ClientMessage,
  type ClientPhase,
  type DevCommand,
  type DevOutcome,
  type NetworkInfo,
  type MatchEndReason,
  type ScoreEntry,
  type ServerMessage,
  type CloseReason,
  type MapDefinition,
  type LevelDoc,
  type MissionDirector,
  type ObjectiveState,
} from '@wst/engine';
import type { MatchReport, SideResult } from '@wst/hub/protocol';
import { buildLevelRoom, HUMAN_OWNER, levelOutcome, missionResult, setUpHuman, setUpOpponent, successorOf, type LevelRoom } from './levelMatch';
import { credentialOf } from './hub';
import { SOCKET_OPEN, type MatchSocket } from './socket';
import { payloadBytes, traffic } from './traffic';
import { TickStats } from './tickStats';

/** How long a disconnected player's base is kept for them to come back to. */
const RECONNECT_GRACE_MS = 60_000;
/** A paused single-player match closes after this long with nobody at the keyboard (PAUSE_PLAN.md). */
const HOLD_LIMIT_MS = 30 * 60_000;
/** A decided match (or one whose humans are all out) closes after this, whatever anyone does. */
const ENDED_LIMIT_MS = 5 * 60_000;
/** The longest a disconnected player's paused game is kept. */
const HELD_AWAY_MS = 10 * 60_000;
const LIMITS: Record<CloseReason, number> = { paused: HOLD_LIMIT_MS, ended: ENDED_LIMIT_MS };
/** How often (ticks) power network totals are reported to their owners. */
const NETWORK_REPORT_TICKS = 5;
/** What is remembered of the route last sent for each unit: its length, next waypoint and goal. */
const ROUTE_SIGNATURE = 5;
/** Messages that command units or buildings: ignored until the player's pod has landed and unloaded. */
const DROP_LOCKED = new Set<ClientMessage['t']>(['order', 'stop', 'command', 'button', 'control', 'produce', 'dequeue', 'setModule', 'demolish', 'place']);

/** How many messages one player may have waiting for the next tick; the rest are dropped. */
const MAX_QUEUED_PER_PLAYER = 500;

/** Anything that owns forces and is scored: a connected player or a bot. */
interface Side {
  readonly id: number;
  name: string;
  /** Has owned at least one unit or building (so a side still being set up isn't eliminated). */
  hadForces: boolean;
  /** Who this person is at the hub (`credentialOf`), if they asked for their stats to be kept. */
  credential?: string;
  /** The alliance chosen in the waiting room (see `Match.applyTeam`); absent or 0: on no team. */
  team?: number;
}

/** An opponent run by the server, paired with the human it plays against: a co-op or single-player bot, or the horde. */
interface BotSide extends Side {
  /** The seat it holds, an index into the match's seats (-1: it holds none, as the bots of Surrounded and the horde of a made-for-the-horde map). */
  readonly seat: number;
  /** Where its base goes (the horde: where its units appear, unless the map names the place). */
  readonly start: Corner;
  /** Stepped once per tick before the simulation. */
  controller?: { step(): void };
  /** How well it plays, an index into `BOT_SKILLS` (the waiting room's bots; the rest play at Hard). */
  level?: number;
}

interface Player extends Side {
  /** Lets a dropped connection pick its player back up (see Match.join). */
  token?: string;
  socket: MatchSocket;
  lastCredits: string;
  /** What this client currently holds of the world (fog of war). */
  readonly interest: Interest;
  lastNetworks: string;
  /** Has no forces left while the match goes on; leaving no longer waits for a reconnect. */
  defeated: boolean;
  /** Sees the whole map (fog lifted) and gives no orders. */
  spectating: boolean;
  /** Messages queued for the next tick. */
  queued: number;
  /** Has the Designer open in a single-player room: the game waits (M3d). Cleared when the socket closes. */
  designing?: boolean;
  /** What a defeated player was last told about watching. */
  spectateOffered?: boolean;
}

export interface MatchOptions {
  /** Fog of war: each client only receives what its units and buildings can see. Default on. */
  readonly fog?: boolean;
  /** The selected room map; defaults to Crossroads. */
  readonly mapId?: string;
  /** Default 'versus'. */
  readonly mode?: GameMode;
  /** Single Player and Co-op: how the game is set up. Default 'standard'. A map made for a scenario (`MapDefinition.scenario`) decides it; Free for all ignores it. */
  readonly scenario?: Scenario;
  /** Single Player and Co-op (standard scenario): the opponents, each a name and a level (`BOT_SKILLS` index). Default: one Normal bot. Co-op hosts change them in the waiting room. */
  readonly bots?: readonly { readonly name: string; readonly level: number }[];
  /** Surrounded (alone or co-op): the level all four corner bots play at (`BOT_SKILLS` index). Default Normal. */
  readonly difficulty?: number;
  /**
   * Campaign mode: the level's own map definition and terrain seed (replaces `mapId`). With `doc` (a level document)
   * a campaign room builds its world, starts and opposition from it (see levelMatch.ts); without, only the map is used.
   */
  readonly level?: { readonly map: MapDefinition; readonly seed: number; readonly doc?: LevelDoc; readonly campaign?: { readonly level: string; readonly levels: readonly string[] } };
  /** Accept the developer commands of the client's Dev Options menu (cheats). Default off: the server sets it from WST_DEV_TOOLS=1. */
  readonly devTools?: boolean;
  /** The editor's play-test: run this many game ticks (the world, bots and mission, scenes skipped) before the player sees anything. Dev tools only. */
  readonly fastForwardTicks?: number;
  /** Called once when the match is decided, for the hub. Matches abandoned before then are not reported. */
  readonly onOver?: (result: MatchResult) => void;
}

/** What a match knows about how it ended; the server adds the id, time, instance and level. */
export type MatchResult = Pick<MatchReport, 'mode' | 'scenario' | 'mapId' | 'duration' | 'reason' | 'dev' | 'sides'>;

/**
 * All mutations happen at tick boundaries via this queue, so the simulation
 * stays deterministic: (seed + ordered command log) fully reproduces a match.
 * That log is also what you'd persist for replays.
 */
type Command =
  | { kind: 'join'; player: Player }
  | { kind: 'leave'; player: Player }
  | { kind: 'forfeit'; player: Player }
  | { kind: 'msg'; player: Player; msg: ClientMessage };

/** A player or computer player's name: no control characters or markup, at most 16 characters. */
function cleanName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return name.replace(/[\u0000-\u001f\u007f<>&"]/g, '').trim().slice(0, 16);
}

function ignoreRefused(fn: () => void): void {
  try {
    fn();
  } catch (err) {
    if (!(err instanceof CommandError)) throw err;
  }
}

/** What a room's options make of it before its match exists: the mode, the map actually played and the scenario. */
export function roomShape(options: MatchOptions): { mode: GameMode; map: MapDefinition; scenario: Scenario } {
  const mode = parseGameMode(options.mode);
  const asked = options.level?.map ?? mapById(options.mapId);
  // A map made for a scenario only suits Single Player and Co-op; a Free for all falls back to the default map.
  const map = asked.scenario && mode === 'versus' ? mapById(undefined) : asked;
  const scenario = map.scenario && mode !== 'versus' ? map.scenario : mode === 'solo' ? parseScenario(options.scenario) : 'standard';
  return { mode, map, scenario };
}

export class Match {
  readonly map: MapDefinition;
  readonly sim: ReturnType<typeof createMatch>;
  private readonly players = new Map<MatchSocket, Player>();
  /** Per building: energy taken minus given since the last network report. */
  private readonly flowSums = new Map<number, number>();
  private readonly pending: Command[] = [];
  /** Where the humans' bases go (the four corners, the map centre, or a map's own cluster). */
  private readonly seats: readonly Corner[];
  /** Surrounded: where the bots' bases go. */
  private readonly foes: readonly Corner[];
  /** Seat slots: player id per seat, 0 = free. */
  private readonly corners: number[];
  private nextPlayerId = 1;
  private lastScoreboard = '';
  /** The mission's objective list as last sent (`MissionDirector.revision`). */
  private missionRevision = 0;
  /** The whole seconds of the `survive` clock as last sent (-1: the level has none), so the panel ticks down once a second. */
  private clockSent = -1;
  /** Mission log entries already sent to the clients (dev tools only). */
  private missionLogSent = 0;
  /** Game tick to fast-forward to (the editor's play-test); 0 when not. */
  private fastForwardTo = 0;
  /** The scene state as last sent (`MissionDirector.sceneRevision`). */
  private sceneRevision = 0;
  /** Disconnected players who may still reconnect, by token. */
  private readonly away = new Map<string, { player: Player; until: number }>();
  /** The one human of a single-player room has stopped the game. */
  private pausedByPlayer = false;
  /** A mission with recorded lines stands still until the player presses Start: a browser plays no sound before a click. */
  private awaitingStart = false;
  /** Why this match is counting down to being closed, if it is, and since when. */
  private countWhy: CloseReason | undefined;
  private countSince = 0;
  /** The deadline clients were last told. */
  private deadlineSent: number | undefined;
  /** The count ran out: the room is removed at the next sweep. */
  private closed = false;
  private over = false;
  /** False while players gather in the lobby: no bases exist and time stands still until the host starts. */
  private started: boolean;
  /** Players who have ever had forces: a match only counts once two sides have. */
  private readonly fielded = new Set<number>();
  private timer: NodeJS.Timeout | undefined;
  /** How long ticks take and how late they start, since the last stats line. */
  readonly tickStats = new TickStats();
  /** Called when the match ends itself (its closing count ran out, or its tick threw). */
  onEnded?: () => void;
  /** The tick loop threw: the match is over and its room is removed at the next sweep. */
  private crashed = false;
  private fog: boolean;
  private readonly devTools: boolean;
  private readonly onOver: MatchOptions['onOver'];
  /** A developer command or fast forward has touched this match, so its result is not a fair one. */
  private devUsed = false;
  /** Players who left for good after fielding forces and before the end: they still count as having played. */
  private readonly departed: Side[] = [];
  /** A player has left a running free-for-all since the scores were last looked at. */
  private sideLeft = false;
  /** Set from the Dev Options menu: the simulation stands still, or shows the waiting-for-a-player notice. */
  private devPause: 'off' | 'dev' | 'disconnect' = 'off';
  readonly mode: GameMode;
  readonly scenario: Scenario;
  /** Solo and standard co-op: each human's own opponents (one bot, or the four of Surrounded), by human player id. */
  private readonly bots = new Map<number, BotSide[]>();
  /** Co-op Horde and Surrounded: one set of opponents that every human faces together. */
  private shared: BotSide[] = [];
  /** The computer players chosen by the host (Free for all and standard Single Player and Co-op). They hold a seat each until removed. */
  private readonly lobbyBots: BotSide[] = [];
  /** Surrounded: the level of every corner bot. */
  private readonly difficulty: number;
  /** A campaign room built from a level document: its factions, starts and victory rule (see levelMatch.ts). */
  private readonly levelRoom: LevelRoom | undefined;
  /** The opposition of a level (computer and scripted factions); only the computer ones get a controller. */
  private readonly levelBots: BotSide[] = [];

  constructor(options: MatchOptions = {}) {
    ({ mode: this.mode, map: this.map, scenario: this.scenario } = roomShape(options));
    ({ seats: this.seats, foes: this.foes } = mapStarts(this.map, this.scenario));
    this.corners = this.seats.map(() => 0);
    this.started = this.single;
    this.levelRoom = this.mode === 'campaign' && options.level?.doc ? buildLevelRoom(options.level.doc, options.level.campaign) : undefined;
    this.sim = this.levelRoom?.build.sim ?? createMatch(options.level?.seed ?? 0x5eed, this.map, this.scenario);
    this.fog = (options.fog ?? true) && (this.levelRoom?.doc.fog ?? true);
    this.devTools = options.devTools ?? false;
    if (this.levelRoom) this.levelRoom.director.recording = this.devTools;
    if (this.devTools && this.levelRoom) this.fastForwardTo = Math.max(0, Math.min(18_000, Math.floor(options.fastForwardTicks ?? 0)));
    this.devUsed = this.fastForwardTo > 0;
    this.awaitingStart = this.single && this.fastForwardTo === 0 && this.missionVoices().length > 0;
    this.onOver = options.onOver;
    this.sim.requirePlacementVision = this.fog;
    this.difficulty = parseBotLevel(options.difficulty);
    // A level names its own opposition (their owner ids come from the level); they hold no seat.
    for (const o of this.levelRoom?.opponents ?? []) this.levelBots.push({ id: o.owner, name: cleanName(o.faction.name) || `Faction ${o.faction.slot}`, hadForces: false, seat: -1, start: this.seats[0] });
    if (this.chosenBots && this.botted && !this.levelRoom) {
      for (const bot of (options.bots ?? []).slice(0, this.corners.length - 1)) this.addLobbyBot(bot.name, bot.level);
      if (!this.lobbyBots.length) this.addLobbyBot('', DEFAULT_BOT_LEVEL);
    }
  }

  get playerCount(): number {
    return this.players.size;
  }

  /** Most human players a match holds: one per seat, or two in co-op mode (the other corners hold bots); co-op Horde and Surrounded fill every seat. */
  get capacity(): number {
    return this.single ? 1 : this.mode === 'coop' ? (this.sharedOpposition ? this.seats.length : 2) : this.corners.length - this.lobbyBots.length;
  }

  /** Co-op rooms with a scenario: the humans face one horde or one ring of bots together. */
  private get sharedOpposition(): boolean {
    return this.mode === 'coop' && this.scenario !== 'standard';
  }

  /** Solo and campaign rooms: private, one human, no lobby. */
  private get single(): boolean {
    return this.mode === 'solo' || this.mode === 'campaign';
  }

  /** Solo and co-op rooms give every human a bot of their own and a team with the other humans. */
  private get botted(): boolean {
    return this.mode !== 'versus';
  }

  /** Whether the opponents are a list the host chooses (every game type but the scenarios, which bring their own). */
  private get chosenBots(): boolean {
    return this.mode === 'versus' || this.scenario === 'standard';
  }

  /** Every server-run opponent in the match. */
  private get allBots(): BotSide[] {
    return [...[...this.bots.values()].flat(), ...this.shared, ...this.lobbyBots, ...this.levelBots];
  }

  /** Surrounded starts the human in the middle of the map and gives the four corners to bots. */
  private get surrounded(): boolean {
    return this.scenario === 'surrounded';
  }

  /** The horde has no base and cannot be beaten: the match only ends when the human falls. */
  private get endless(): boolean {
    return this.scenario === 'horde';
  }

  /** The opponents for a human who starts in `corner` (-1: the map centre). */
  private makeOpponents(corner: number): BotSide[] {
    const side = (name: string, seat: number, start: Corner): BotSide => {
      const bot: BotSide = { id: this.nextPlayerId++, name, hadForces: false, seat, start };
      if (seat >= 0) this.corners[seat] = bot.id;
      return bot;
    };
    // Their bases are fixed places of their own and take no seat.
    if (this.surrounded) {
      const taken = this.namesInUse();
      return this.foes.map((start) => {
        const name = pickBotName(taken);
        taken.push(name);
        return side(name, -1, start);
      });
    }
    // The horde walks in from the opposite corner (corners come in opposite pairs: 0/1 and 2/3), or from the place the map names.
    if (this.endless) return this.map.hordeFrom ? [side('The Horde', -1, this.seats[corner])] : [side('The Horde', corner ^ 1, this.seats[corner ^ 1])];
    const seat = this.randomFreeCorner();
    return [side(pickBotName(this.namesInUse()), seat, this.seats[seat])];
  }

  /** Every name a side of this match already has (humans, away humans and computer players), so a new computer player gets a different one. */
  private namesInUse(): string[] {
    return [...this.players.values(), ...[...this.away.values()].map((a) => a.player), ...this.allBots].map((s) => s.name);
  }

  /** A random free start corner, so nobody knows where their enemies begin. -1 if none is free. */
  private randomFreeCorner(): number {
    const free = this.corners.flatMap((id, c) => (id === 0 ? [c] : []));
    return free.length ? free[Math.floor(Math.random() * free.length)] : -1;
  }

  /** Bot modes need a seat for the human and another for their bot, unless the bots' bases are elsewhere. */
  private freeCorner(): number {
    const sides = this.botted && !this.chosenBots && !this.surrounded && !(this.endless && this.map.hordeFrom) ? 2 : 1;
    const free = this.corners.filter((id) => id === 0).length;
    if (free < sides || (this.corners.length - free - this.lobbyBots.length) / sides >= this.capacity) return -1;
    // Seats on a map made for a scenario are all close together: fill them in order.
    return this.map.starts ? this.corners.indexOf(0) : this.randomFreeCorner();
  }

  get isOver(): boolean {
    return this.over;
  }

  /** Players are still gathering; the host has not started the match. */
  get inLobby(): boolean {
    return !this.started;
  }

  /** Fewest humans the host may start with: bot modes run with one, a free-for-all needs two sides (a computer player counts as one). */
  get minPlayers(): number {
    return this.botted || this.lobbyBots.length > 0 ? 1 : 2;
  }

  /** The lobby host: whoever has been present longest. */
  private get host(): Player | undefined {
    let host: Player | undefined;
    for (const p of this.players.values()) if (!host || p.id < host.id) host = p;
    return host;
  }

  start(): void {
    const stepMs = 1000 / TICK_RATE;
    let next = performance.now() + stepMs;
    const loop = () => {
      const now = performance.now();
      let steps = 0;
      while (now >= next && steps < 4) {
        const began = performance.now();
        try {
          this.tick();
        } catch (err) {
          this.crash(err);
          return;
        }
        if (this.started) this.tickStats.record(performance.now() - began, began - next);
        if (this.closed) return;
        next += stepMs;
        steps++;
      }
      // Too far behind: drop time rather than spiral.
      if (now - next > stepMs * 4) {
        if (this.started) this.tickStats.drop(Math.floor((now - next) / stepMs));
        next = now + stepMs;
      }
      this.timer = setTimeout(loop, Math.max(0, next - performance.now()));
    };
    this.timer = setTimeout(loop, stepMs);
  }

  stop(): void {
    clearTimeout(this.timer);
  }

  /** A bug in the simulation ends this match only: log it, tell the players, and close their connections (the room empties and is removed). */
  private crash(err: unknown): void {
    console.error(`Match crashed at tick ${this.sim.tick}:`, err);
    this.crashed = true;
    this.stop();
    for (const p of this.players.values()) {
      this.send(p, { t: 'error', message: 'The match stopped because of a server error. Sorry!' });
      p.socket.close(1011, 'Match crashed');
    }
    this.onEnded?.();
  }

  /** Takes the player in; false when they were refused (and their socket closed). */
  join(socket: MatchSocket, token?: string): boolean {
    if (this.crashed) {
      socket.close(1011, 'Match crashed');
      return false;
    }
    if (this.closed) {
      socket.close(1013, 'Match closed');
      return false;
    }
    const back = token ? this.away.get(token) : undefined;
    if (token && back) {
      this.away.delete(token);
      this.rejoin(socket, back.player);
      return true;
    }
    const corner = this.freeCorner();
    // The level gave the human owner id 1: only the first to arrive can have it.
    if (corner < 0 || (this.levelRoom && this.nextPlayerId !== HUMAN_OWNER)) {
      socket.close(1013, 'Match full');
      return false;
    }
    const player: Player = {
      id: this.nextPlayerId++,
      name: '',
      hadForces: false,
      socket,
      lastCredits: '',
      interest: new Interest(),
      lastNetworks: '',
      defeated: false,
      spectating: false,
      queued: 0,
    };
    player.name = `Player ${player.id}`;
    // A token already held by a connected player (a second tab) can't be used to reconnect.
    if (token && ![...this.players.values()].some((p) => p.token === token)) player.token = token;
    this.corners[corner] = player.id;
    // A level room's opposition is the level's own (and its human has the owner id the level gave them): nothing to make here.
    if (this.botted && !this.levelRoom) {
      this.applyTeam(player, 1);
      if (this.chosenBots) {
        // The opponents already exist (see the constructor and editLobbyBots).
      } else if (!this.sharedOpposition) {
        const opponents = this.makeOpponents(corner);
        this.bots.set(player.id, opponents);
        for (const bot of opponents) this.sim.teams.set(bot.id, 2);
      } else if (!this.shared.length) {
        this.shared = this.makeOpponents(corner);
        for (const bot of this.shared) this.sim.teams.set(bot.id, 2);
      }
    }
    this.players.set(socket, player);
    this.sendWelcome(player);
    // In the lobby nothing is built yet: the host's start sets everyone up together.
    if (this.started) this.pending.push({ kind: 'join', player });
    return true;
  }

  /** Brings the client up to date with the committed state; deltas follow from the next tick. */
  private sendWelcome(player: Player): void {
    const { width, height, seed } = this.sim.config;
    this.send(player, {
      t: 'welcome',
      playerId: player.id,
      tickRate: TICK_RATE,
      width,
      height,
      seed,
      ...(Object.keys(this.sim.weather.climate).length > 0 && { climate: this.sim.weather.climate }),
      ...(this.levelRoom && { colours: Object.fromEntries(this.levelRoom.doc.factions.map((f) => [this.levelRoom!.build.owners.get(f.slot) ?? f.slot, f.colour])) }),
      ...(this.sim.unitCap < MAX_UNITS_PER_PLAYER && { unitCap: this.sim.unitCap }),
      ...(this.levelRoom?.doc.limits && (this.levelRoom.doc.limits.chassis || this.levelRoom.doc.limits.modules || this.levelRoom.doc.limits.counts || this.levelRoom.doc.limits.designs !== undefined) && { limits: { ...(this.levelRoom.doc.limits.chassis && { chassis: this.levelRoom.doc.limits.chassis }), ...(this.levelRoom.doc.limits.modules && { modules: this.levelRoom.doc.limits.modules }), ...(this.levelRoom.doc.limits.counts && { counts: this.levelRoom.doc.limits.counts }), ...(this.levelRoom.doc.limits.designs !== undefined && { designs: this.levelRoom.doc.limits.designs }) } }),
      terrain: this.sim.terrain.encode(),
      fog: this.fog && !player.spectating,
      lobby: !this.started,
      spectating: player.spectating,
    });
    if (!this.started) this.send(player, this.lobbyMessage());
    if (this.levelRoom && (this.levelRoom.director.objectives.length || this.levelRoom.director.scene || this.levelRoom.director.pois.length || this.levelRoom.director.overlays.length || this.levelRoom.director.shownNames().length || (this.devTools && this.levelRoom.director.triggers.length))) {
      // Whole, so a refresh in the middle of a scene recovers it: the scene, then what is on show in it.
      this.send(player, this.missionMessage(this.levelRoom.director));
      if (this.devTools) this.send(player, this.missionLogMessage(this.levelRoom.director, 0));
    }
    if (this.levelRoom) {
      // The messages so far, for the Comms panel, then what is on show now (a mission with no objectives has these too).
      const director = this.levelRoom.director;
      if (director.commsLog.length) this.send(player, { t: 'commsLog', entries: director.commsLog });
      for (const cue of director.activeCues()) this.send(player, { t: 'cue', cue });
    }
    if (this.sim.devSun >= 0 || this.sim.devWind >= 0 || this.sim.devSky >= 0 || this.sim.weather.intensity < 100 || this.sim.weather.changeTicks >= 0) this.send(player, { t: 'weather', sun: this.sim.devSun, wind: this.sim.devWind, sky: this.sim.devSky, intensity: this.sim.weather.intensity, change: this.sim.weather.changeTicks < 0 ? -1 : this.sim.weather.changeTicks / TICK_RATE });
    this.send(player, { t: 'blueprints', list: this.sim.blueprints.all().map(toInfo) });
    this.send(player, this.pauseMessage());
    if (this.countWhy) this.send(player, this.closingMessage());
    const view = this.fog && !player.spectating ? player.interest.reset(this.visibleTo(player)) : undefined;
    const full = encodeTick(this.sim.world, this.sim.tick, [], true, view);
    traffic.out += payloadBytes(full);
    player.socket.send(full);
  }

  /** A returning player gets everything the owner-only channels would have told them. */
  private rejoin(socket: MatchSocket, player: Player): void {
    player.socket = socket;
    player.lastCredits = '';
    player.lastNetworks = '';
    this.players.set(socket, player);
    this.sendWelcome(player);
    for (const bp of this.sim.blueprints.ownedBy(player.id)) {
      if (bp.program) this.send(player, { t: 'program', blueprint: bp.id, source: bp.program.source });
    }
    const updates: number[][] = [];
    for (const e of this.sim.unit.dense) {
      if (this.sim.unit.f.owner[e] !== player.id) continue;
      const q = this.sim.tasks[e];
      if (q) updates.push([e, ...q.toWire((h) => this.sim.world.resolve(h))]);
    }
    if (updates.length) this.send(player, { t: 'tasks', updates });
    // Forget what was sent of this player's routes: the next tick sends them again.
    for (const e of this.sim.unit.dense) if (this.sim.unit.f.owner[e] === player.id) this.routeSent[e * ROUTE_SIGNATURE] = 0;
    this.sendDrop(player);
    this.lastScoreboard = '';
  }

  /** Players with a token keep their base for a while after disconnecting, so they can reconnect. */
  leave(socket: MatchSocket): void {
    const player = this.players.get(socket);
    if (!player) return;
    const until = this.awayUntil(); // before the Designer flag goes: an open Designer holds the game too
    this.players.delete(socket);
    player.designing = false;
    // Nobody is kept waiting for a lobby member or a defeated player: there is no base to hold.
    if (player.token && this.started && !player.defeated) this.away.set(player.token, { player, until });
    else this.pending.push({ kind: 'leave', player });
    this.lastScoreboard = '';
  }

  /** Resigning forfeits while a player has forces and otherwise leaves for good. */
  private resign(player: Player): void {
    if (this.canForfeit(player)) this.forfeit(player);
    else this.leaveForGood(player);
  }

  private canForfeit(player: Player): boolean {
    return this.started && !player.defeated && !this.over;
  }

  /**
   * Gives up the player's forces. They are marked defeated at once (so closing the tab doesn't
   * start a reconnect wait) and offered the spectator view; the forces go at the next tick.
   * In co-op the player's bot is left alone: the bots win once every human is out.
   */
  private forfeit(player: Player): void {
    if (!this.canForfeit(player)) return;
    this.defeat(player);
    this.pending.push({ kind: 'forfeit', player });
  }

  /** Marks the player out of the game and offers them the spectator view. */
  private defeat(player: Player): void {
    if (player.defeated) return;
    player.defeated = true;
    player.hadForces = true;
    // Nothing left to hold still for (and a result is only reached while time runs).
    this.pausedByPlayer = this.awaitingStart = false;
    this.send(player, { t: 'defeated' });
    this.offerSpectating(player);
    this.lastScoreboard = '';
  }

  /** Leaving for good frees the seat at once instead of waiting for a reconnect. */
  private leaveForGood(player: Player): void {
    if (!this.players.delete(player.socket)) return;
    this.pending.push({ kind: 'leave', player });
    this.lastScoreboard = '';
    this.send(player, { t: 'resigned' });
  }

  /** Nobody connected and nobody who could still reconnect. */
  get empty(): boolean {
    return this.crashed || this.closed || (this.players.size === 0 && this.away.size === 0);
  }

  /** How long to keep the base of a player who disconnects now. */
  private awayUntil(): number {
    const now = Date.now();
    const soon = now + RECONNECT_GRACE_MS;
    if (!this.pausedByPlayer && !this.awaitingStart && !this.designPaused) return soon;
    const deadline = (this.countWhy === 'paused' ? this.countSince : now) + HOLD_LIMIT_MS;
    return Math.max(soon, Math.min(deadline, now + HELD_AWAY_MS));
  }

  /** The sound tags of the mission's recorded lines. */
  private missionVoices(): string[] {
    return Object.values(this.levelRoom?.doc.strings ?? {}).flatMap((s) => (s.voice ? [s.voice.tag] : []));
  }

  private setPause(player: Player, on: boolean): void {
    if (this.awaitingStart) {
      if (on) return; // already standing still
      this.awaitingStart = false;
      this.countWhy = undefined;
      this.sendDrop(player); // held back until now: the client flies the pod on its own clock
      return;
    }
    if (!this.single || on === this.pausedByPlayer) return;
    // Not during a drop or a scene: the client runs those on its own clock.
    if (on && (!this.started || this.over || player.defeated || player.spectating || dropOf(this.sim, player.id) || this.levelRoom?.director.scene)) return;
    this.pausedByPlayer = on;
    this.countWhy = undefined; // a new pause counts from now
  }

  /** Why this match should be counting down, if it should. A decided match outranks a paused one. */
  private closingReason(): CloseReason | undefined {
    if (this.over) return 'ended';
    let humans = 0;
    let playing = 0;
    for (const p of this.players.values()) {
      humans++;
      if (!p.defeated) playing++;
    }
    for (const { player } of this.away.values()) {
      humans++;
      if (!player.defeated) playing++;
    }
    if (humans > 0 && playing === 0) return 'ended';
    return this.pausedByPlayer || this.awaitingStart || this.designPaused ? 'paused' : undefined;
  }

  private closingMessage(): Extract<ServerMessage, { t: 'closing' }> {
    const why = this.countWhy;
    return why ? { t: 'closing', why, inMs: Math.max(0, this.countSince + LIMITS[why] - Date.now()) } : { t: 'closing', inMs: null };
  }

  /** Runs the count that closes an idle or finished match; true once it has closed. */
  private checkClosing(): boolean {
    if (this.over) this.pausedByPlayer = this.awaitingStart = false;
    const why = this.closingReason();
    if (why !== this.countWhy) {
      this.countWhy = why;
      this.countSince = Date.now();
    }
    const deadline = why && this.countSince + LIMITS[why];
    if (why && Date.now() >= deadline!) {
      this.close(why);
      return true;
    }
    if (deadline !== this.deadlineSent) {
      this.deadlineSent = deadline;
      this.broadcast(this.closingMessage());
    }
    return false;
  }

  private close(why: CloseReason): void {
    this.closed = true;
    this.stop();
    for (const p of [...this.players.values()]) {
      this.send(p, { t: 'closed', why });
      p.socket.close(1013, 'Match closed');
    }
    this.onEnded?.();
  }

  /** Watching is offered only while there is still a game between other people: two or more of them still in. */
  private canSpectate(player: Player): boolean {
    if (!this.started || this.over || !player.defeated) return false;
    let others = 0;
    for (const p of this.players.values()) if (p !== player && !p.defeated) others++;
    for (const { player: p } of this.away.values()) if (!p.defeated) others++;
    return others >= 2;
  }

  private offerSpectating(player: Player): void {
    const allowed = this.canSpectate(player);
    if (allowed === player.spectateOffered) return;
    player.spectateOffered = allowed;
    this.send(player, { t: 'spectateOffer', allowed });
  }

  private expireAway(): void {
    for (const [token, { player, until }] of this.away) {
      if (Date.now() < until) continue;
      this.away.delete(token);
      this.pending.push({ kind: 'leave', player });
    }
  }

  receive(socket: MatchSocket, msg: ClientMessage): void {
    const player = this.players.get(socket);
    if (!player) return;
    if (msg.t === 'resign') this.resign(player);
    else if (msg.t === 'identify') player.credential = credentialOf(msg.kind, msg.value);
    else if (msg.t === 'forfeit') this.forfeit(player);
    // Quiet pause: only a single-player room honours it, and it takes effect at once.
    else if (msg.t === 'designing') player.designing = this.single && this.players.size === 1 && msg.on;
    else if (msg.t === 'pause') this.setPause(player, msg.on);
    else if (msg.t === 'here') {
      if (this.countWhy === 'paused') this.countSince = Date.now();
    }
    else if (msg.t === 'leave') this.leaveForGood(player);
    else if (player.queued < MAX_QUEUED_PER_PLAYER) {
      player.queued++;
      this.pending.push({ kind: 'msg', player, msg });
    }
  }

  private tick(): void {
    for (const cmd of this.pending.splice(0)) this.apply(cmd);
    if (!this.started) {
      this.reportLobby();
      return;
    }
    if (this.checkClosing()) return;
    for (const p of this.players.values()) if (p.defeated && !p.spectating) this.offerSpectating(p);
    // Commands still apply while paused (a new player's base appears), but time stands still.
    const reasons = this.pauseReasons;
    const paused = reasons.length > 0 || this.designPaused;
    this.reportPause(reasons);
    if (!paused && this.fastForwardTo > this.sim.tick && this.players.size > 0 && !this.over) {
      this.fastForward();
      return;
    }
    if (!paused) {
      // A pausing scene holds the world and the bots still; the mission director still runs, on its own clock.
      if (!this.levelRoom?.director.scenePaused) {
        for (const bot of this.allBots) bot.controller?.step();
        this.sim.step();
      }
      this.stepMission();
    }
    // Without fog: one encode, broadcast to everyone. With fog: one per client, filtered to what it sees.
    const shared = this.fog ? undefined : encodeTick(this.sim.world, this.sim.tick, this.sim.events, false, undefined, this.sim.alerts);
    // Spectators see everything, fog or not.
    let unfiltered = shared;
    const teamSight = new Map<number, Set<number>>();
    const tasks = this.collectTaskUpdates();
    const routes = this.collectRouteUpdates();
    // Energy moved per building, summed over the report window (single ticks are too jumpy to animate).
    for (const net of paused ? [] : this.sim.networks) {
      net.members.forEach((e, i) => this.flowSums.set(e, (this.flowSums.get(e) ?? 0) + (net.flow[i] ?? 0)));
    }
    for (const p of this.players.values()) {
      if (p.socket.readyState !== SOCKET_OPEN) continue;
      if (p.spectating) unfiltered ??= encodeTick(this.sim.world, this.sim.tick, this.sim.events, false, undefined, this.sim.alerts);
      const frame =
        (p.spectating ? unfiltered : shared) ??
        encodeTick(this.sim.world, this.sim.tick, this.sim.events, false, p.interest.update(this.visibleTo(p, teamSight), this.sim.world.despawned), this.sim.alerts);
      traffic.out += payloadBytes(frame);
      p.socket.send(frame);
      const amount = this.sim.pool(p.id);
      const capacity = this.sim.poolCapacity(p.id);
      if (`${amount}/${capacity}` !== p.lastCredits) {
        p.lastCredits = `${amount}/${capacity}`;
        this.send(p, { t: 'credits', amount, capacity });
      }
      for (const pulse of this.sim.radarPulses) {
        if (!this.sim.allied(p.id, pulse.owner)) continue;
        this.send(p, {
          t: 'radar',
          x: pulse.x,
          y: pulse.y,
          range: pulse.range,
          contacts: pulse.contacts.map((c) => [c.x, c.y, c.owner, c.structure ? 1 : 0, c.blueprint]),
        });
      }
      for (const n of this.sim.notices) if (n.owner === p.id) this.send(p, { t: 'notice', kind: n.kind, text: n.text });
      for (const v of this.sim.voices.cues) if (v.owner === p.id) this.send(p, { t: 'voice', line: v.line, speaker: v.speaker, unit: v.unit, x: v.x, y: v.y });
      const updates = tasks.get(p.id);
      if (updates) this.send(p, { t: 'tasks', updates });
      const ways = routes.get(p.id);
      if (ways) this.send(p, { t: 'routes', updates: ways });
      if (this.sim.tick % NETWORK_REPORT_TICKS === 0) this.reportNetworks(p);
    }
    if (this.sim.tick % NETWORK_REPORT_TICKS === 0) this.flowSums.clear();
    // Someone leaving may stop the clock on any tick, and may have decided the match: look at once.
    if (this.sim.tick % NETWORK_REPORT_TICKS === 0 || this.sideLeft) this.reportScoreboard();
    this.expireAway();
    this.sim.commit();
  }

  /** Runs up to 100 game ticks without sending anything (cutscenes are skipped); once the target is reached each player gets the world whole, as when joining. */
  private fastForward(): void {
    const director = this.levelRoom!.director;
    for (let i = 0; i < 100 && this.sim.tick < this.fastForwardTo && !this.over; i++) {
      if (director.scene) director.skipScene();
      if (!director.scenePaused) {
        for (const bot of this.allBots) bot.controller?.step();
        this.sim.step();
      }
      this.stepMission();
      this.sim.commit();
    }
    if (this.sim.tick < this.fastForwardTo && !this.over) return;
    this.fastForwardTo = 0;
    for (const p of this.players.values()) {
      const view = this.fog && !p.spectating ? p.interest.reset(this.visibleTo(p)) : undefined;
      p.socket.send(encodeTick(this.sim.world, this.sim.tick, [], true, view));
      this.send(p, { t: 'weather', sun: this.sim.devSun, wind: this.sim.devWind, sky: this.sim.devSky, intensity: this.sim.weather.intensity, change: -1 });
    }
  }

  /** The mission director's step (campaign levels): after the world, before the changes are committed, then what clients must be told. */
  private stepMission(): void {
    const director = this.levelRoom?.director;
    if (!director) return;
    director.fog = this.fog;
    director.step();
    if (director.created.length) this.broadcast({ t: 'blueprints', list: director.created.splice(0).map(toInfo) });
    for (const plan of director.drops.splice(0)) {
      const target = [...this.players.values()].find((p) => p.id === plan.owner);
      if (target) this.sendDrop(target, plan);
    }
    for (const cells of director.terrainPatches.splice(0)) this.broadcast({ t: 'terrainPatch', cells });
    if (director.weatherChanged) {
      director.weatherChanged = false;
      this.broadcast({ t: 'weather', sun: this.sim.devSun, wind: this.sim.devWind, sky: this.sim.devSky, intensity: this.sim.weather.intensity, change: -1 });
    }
    const clock = director.clockLeft();
    const clockSecond = clock && clock.ticks > 0 ? Math.ceil(clock.ticks / TICK_RATE) : clock ? 0 : -1;
    if (director.revision !== this.missionRevision || director.sceneRevision !== this.sceneRevision || clockSecond !== this.clockSent) {
      this.clockSent = clockSecond;
      this.missionRevision = director.revision;
      this.sceneRevision = director.sceneRevision;
      this.broadcast(this.missionMessage(director));
    }
    for (const cue of director.cues.splice(0)) this.broadcast({ t: 'cue', cue });
    if (this.devTools && director.logSeq !== this.missionLogSent) {
      const m = this.missionLogMessage(director, this.missionLogSent);
      this.missionLogSent = director.logSeq;
      this.broadcast(m);
    }
  }

  /** The mission log entries from number `since` on (older ones that have left the ring are skipped). */
  private missionLogMessage(director: MissionDirector, since: number): ServerMessage {
    const first = director.logSeq - director.log.length;
    const from = Math.max(since, first);
    return { t: 'missionLog', from, entries: director.log.slice(from - first).map((e) => ({ tick: e.tick, text: e.text })) };
  }

  private missionMessage(director: MissionDirector): ServerMessage {
    const objectives = director.objectives.map((o) => ({ key: o.key, text: o.text, state: o.state }));
    const left = director.clockLeft();
    const names = director.shownNames();
    const scene = {
      ...(left ? { clock: { seconds: Math.ceil(left.ticks / TICK_RATE), limit: left.limit } } : {}),
      ...(director.scene ? { scene: director.scene, ...(director.skipping ? { skipping: true } : {}) } : {}),
      ...(director.pois.length ? { pois: director.pois.map((p) => ({ id: p.id, x: p.x, y: p.y })) } : {}),
      ...(director.overlays.length ? { overlays: director.overlays.map((o) => ({ id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, unit: o.unit, ...(o.ui && { ui: o.ui }) })) } : {}),
      ...(names.length ? { names } : {}),
    };
    // Trigger names are for the Dev Options Mission tab: only a server started with dev tools sends them.
    return this.devTools ? { t: 'missionState', objectives, triggers: director.triggers.map((t) => t.name), ...scene } : { t: 'missionState', objectives, ...scene };
  }

  /** Why the game is stopped, if it is: it needs two connected players and nobody missing. */
  get pauseReasons(): string[] {
    if (!this.started) return []; // the lobby has its own panel
    const reasons = [...this.away.values()].map(({ player }) => `${player.name} disconnected — waiting for them to come back`);
    if (this.pausedByPlayer) reasons.push('You paused the game');
    if (this.awaitingStart) reasons.push('Waiting for you to start the mission');
    const needed = this.minPlayers;
    // A decided match waits for nobody.
    if (this.players.size < needed && !this.over) reasons.push(needed === 1 ? 'Waiting for a player' : 'Waiting for another player — a match needs at least two');
    if (this.devPause === 'dev') reasons.push('Paused from the Dev Options menu');
    else if (this.devPause === 'disconnect') reasons.push('A player disconnected — waiting for them to come back (simulated by Dev Options)');
    return reasons;
  }

  /** The one human of a single-player room has the Designer open: time stands still, with no pause notice. */
  get designPaused(): boolean {
    if (!this.started || !this.single) return false;
    for (const p of this.players.values()) if (p.designing) return true;
    return false;
  }

  private pauseMessage(): Extract<ServerMessage, { t: 'pause' }> {
    return {
      t: 'pause',
      reasons: this.pauseReasons,
      ...(this.designPaused ? { designing: true } : {}),
      ...(this.pausedByPlayer ? { byPlayer: true } : {}),
      ...(this.awaitingStart ? { start: this.missionVoices() } : {}),
      away: [...this.away.values()].map(({ player, until }) => ({
        name: player.name,
        remainingMs: Math.max(0, until - Date.now()),
      })),
    };
  }

  /** Game time so far; it doesn't advance while paused. */
  get elapsedSeconds(): number {
    return Math.floor(this.sim.tick / TICK_RATE);
  }

  /** Everyone in the match, connected or not, with their current score (for the room list). */
  roster(): { name: string; score: number; connected: boolean; eliminated: boolean }[] {
    const owning = new Set<number>();
    for (const e of this.sim.unit.dense) if (!this.sim.isSite(e)) owning.add(this.sim.unit.f.owner[e]);
    const entry = (p: Side, connected: boolean) => ({
      name: p.name,
      score: this.sim.score(p.id),
      connected,
      eliminated: p.hadForces && !owning.has(p.id),
    });
    return [
      ...[...this.players.values()].map((p) => entry(p, true)),
      ...this.allBots.map((b) => entry(b, true)),
      ...[...this.away.values()].map(({ player }) => entry(player, false)),
    ];
  }

  private lastPause = '';
  private lastLobby = '';

  private lobbyMessage(): Extract<ServerMessage, { t: 'lobby' }> {
    const players = [...this.players.values()].sort((a, b) => a.id - b.id).map((p) => ({ id: p.id, name: p.name, team: p.team ?? 0 }));
    return {
      t: 'lobby',
      players,
      bots: this.lobbyBots.map((b) => ({ id: b.id, name: b.name, level: b.level ?? DEFAULT_BOT_LEVEL, team: b.team ?? 0 })),
      botsAllowed: this.chosenBots && !this.single,
      canAddBot: this.chosenBots && !this.single && this.freeSeats() > 0,
      teamsAllowed: this.chosenBots && !this.single,
      opposed: !this.chosenBots || this.opposed(),
      minBots: this.botted ? 1 : 0,
      hostId: this.host?.id ?? 0,
      mode: this.mode,
      mapName: this.map.name,
      capacity: this.capacity + this.lobbyBots.length,
      minPlayers: this.minPlayers,
    };
  }

  /** Who is waiting in the lobby, and who may start the match. */
  private reportLobby(): void {
    const message = this.lobbyMessage();
    const key = JSON.stringify(message);
    if (key === this.lastLobby) return;
    this.lastLobby = key;
    this.broadcast(message);
  }

  /** Builds every waiting player's base (and bot) and lets time run. */
  private startMatch(): void {
    this.started = true;
    for (const player of this.players.values()) this.setUpSide(player);
    this.broadcast({ t: 'started' });
    this.lastScoreboard = '';
  }

  /** A level room: the human starts as the level says, and the level's computer factions get their AI now that everything is placed. */
  private setUpLevelSide(room: LevelRoom, player: Player): void {
    const { classes, plan } = setUpHuman(room);
    this.announce(player, classes);
    this.sendDrop(player, plan);
    for (const o of room.opponents) {
      const side = this.levelBots.find((b) => b.id === o.owner);
      if (o.faction.kind !== 'bot' || !side || side.controller) continue;
      const set = setUpOpponent(room, o);
      side.controller = set.bot;
      room.director.registerAi(o.faction.slot, set.bot);
      this.broadcast({ t: 'blueprints', list: set.classes.map(toInfo) });
    }
  }

  private setUpSide(player: Player): void {
    if (this.levelRoom) {
      this.setUpLevelSide(this.levelRoom, player);
      return;
    }
    // The HQ drops in rather than starting on the ground: orders wait until its units are out (see `handle`).
    const { classes, plan } = scheduleDrop(this.sim, player.id, this.seats[this.corners.indexOf(player.id)]);
    this.announce(player, classes);
    this.sendDrop(player, plan);
    for (const bot of this.lobbyBots) {
      if (bot.controller) continue;
      const set = setUpAi(this.sim, bot.id, bot.start, 1, bot.level);
      bot.controller = set.bot;
      this.broadcast({ t: 'blueprints', list: set.classes.map(toInfo) });
    }
    for (const bot of this.sharedOpposition ? this.shared : this.bots.get(player.id) ?? []) {
      let list: Blueprint[];
      if (bot.controller) {
        // A second human joins the siege already under way.
        if (bot.controller instanceof HordeSpawner) bot.controller.addEnemy(player.id);
        continue;
      }
      if (this.endless) {
        const set = setUpHorde(this.sim, bot.id, bot.start, player.id, this.map.hordeFrom);
        bot.controller = set.horde;
        list = set.classes;
        // It owns nothing until its first group arrives, but it is in the game from the start.
        bot.hadForces = true;
        this.fielded.add(bot.id);
      } else {
        const set = setUpAi(this.sim, bot.id, bot.start, this.surrounded ? SURROUNDED_BOT_PACE : 1, this.difficulty);
        bot.controller = set.bot;
        list = set.classes;
      }
      // Everyone needs the bot's class shapes to draw its units; nobody sees its programs.
      this.broadcast({ t: 'blueprints', list: list.map(toInfo) });
    }
  }

  private reportPause(reasons: string[]): void {
    const message = this.pauseMessage();
    const key = JSON.stringify({
      reasons,
      designing: message.designing === true,
      byPlayer: message.byPlayer === true,
      away: message.away.map(({ name, remainingMs }) => [name, Math.ceil(remainingMs / 1000)]),
    });
    if (key === this.lastPause) return;
    this.lastPause = key;
    this.broadcast(message);
  }

  /** Everyone sees everyone's totals, sent when they change. */
  private reportScoreboard(): void {
    const owning = new Set<number>();
    const powered = new Set<number>();
    for (const e of this.sim.unit.dense) {
      if (this.sim.isSite(e)) continue;
      const owner = this.sim.unit.f.owner[e];
      owning.add(owner);
      if (this.sim.motion.has(e) && this.sim.energy.f.amount[e] >= 1) powered.add(owner);
    }
    const bots = this.allBots;
    const everyone: Side[] = [...this.players.values(), ...[...this.away.values()].map((a) => a.player), ...bots];
    for (const p of everyone) {
      if (!owning.has(p.id)) continue;
      p.hadForces = true;
      this.fielded.add(p.id);
    }
    const entry = (p: Side): ScoreEntry => ({
      id: p.id,
      name: p.name,
      // The horde is never "beaten": it only runs out of units between groups.
      eliminated: p.hadForces && !owning.has(p.id) && !(this.endless && bots.includes(p as BotSide)),
      team: this.sim.teams.get(p.id),
      score: this.sim.score(p.id),
      ...this.sim.tally(p.id),
    });
    for (const p of this.players.values()) {
      if (p.hadForces && !owning.has(p.id)) this.defeat(p);
    }
    const players = [...this.players.values(), ...bots].map(entry);
    const text = JSON.stringify({ t: 'scoreboard', players } satisfies ServerMessage);
    if (text !== this.lastScoreboard) {
      this.lastScoreboard = text;
      this.broadcast({ t: 'scoreboard', players });
    }
    // The last one left has won, even if the pods had not landed yet.
    const deserted = this.sideLeft && everyone.length === 1;
    this.sideLeft = false;
    this.checkVictory(everyone.map((p) => ({ p, e: entry(p) })), powered, deserted);
  }

  /** A match needs two sides to have fielded forces and some game time to have passed before anyone can win, unless everyone else has left (`deserted`). */
  private checkVictory(sides: { p: Side; e: ScoreEntry }[], powered: ReadonlySet<number>, deserted: boolean): void {
    if (this.over || (this.sim.tick === 0 && !deserted)) return;
    // The mission is asked first: win() and lose() end a level whatever its victory preset says; the `script` preset ends only that way.
    const missionEnd = this.levelRoom ? missionResult(this.levelRoom) : undefined;
    if (!missionEnd && !this.levelRoom && this.fielded.size < 2 && !deserted) return;
    if (this.levelRoom) {
      const result = missionEnd ?? (levelOutcome(this.levelRoom, sides.map((s) => ({ id: s.e.id, hadForces: s.p.hadForces, eliminated: s.e.eliminated })), (a, b) => this.sim.allied(a, b)));
      if (!result) return;
      this.over = true;
      const standings = sides.map((s) => s.e).sort((a, b) => Number(a.eliminated) - Number(b.eliminated) || b.score - a.score);
      // A win in a campaign also says where the campaign goes next (the script's choice, else the campaign's order).
      const next = result.winners.includes(HUMAN_OWNER) ? successorOf(this.levelRoom) : undefined;
      this.broadcast({ t: 'matchOver', winner: result.winners[0] ?? 0, winners: result.winners, reason: 'eliminated', standings, ...(next !== undefined && { next }) });
      this.report(result.winners, 'eliminated', standings);
      return;
    }
    if (this.botted) {
      this.checkTeamVictory(sides);
      return;
    }
    const standing = sides.filter((s) => !s.e.eliminated);
    let winner: number | undefined;
    let winners: number[] | undefined;
    let reason: MatchEndReason = 'eliminated';
    if (sides.length === 1 && standing.length === 1) {
      winner = standing[0].e.id;
      reason = 'last-player';
    } else if (standing.length <= 1) {
      winner = standing[0]?.e.id ?? 0;
    } else if (standing.every((s) => this.sim.allied(s.e.id, standing[0].e.id))) {
      // Only one alliance is left standing: its members win together.
      winner = standing[0].e.id;
      winners = standing.map((s) => s.e.id);
    } else {
      const active = standing.filter((s) => s.p.hadForces && powered.has(s.e.id));
      if (active.length === 1) {
        winner = active[0].e.id;
        reason = 'no-power';
      }
    }
    if (winner === undefined) return;
    this.over = true;
    const standings = sides.map((s) => s.e).sort((a, b) => Number(a.eliminated) - Number(b.eliminated) || b.score - a.score);
    this.broadcast({ t: 'matchOver', winner, reason, standings, ...(winners ? { winners } : {}) });
    // Winner 0 is nobody (a draw), and no side has that id.
    this.report(winners ?? [winner], reason, standings);
  }

  /**
   * Co-op mode is humans against bots: the humans win together once every bot is
   * destroyed, and the bots win once every human is. (Bots cheat on energy, so the
   * no-power rule doesn't apply.)
   */
  private checkTeamVictory(sides: { p: Side; e: ScoreEntry }[]): void {
    const alliances = new Map<number, { p: Side; e: ScoreEntry }[]>();
    for (const s of sides) {
      const key = this.allianceOf(s.p.id);
      const group = alliances.get(key);
      if (group) group.push(s);
      else alliances.set(key, [s]);
    }
    if (alliances.size < 2) return;
    const standing = [...alliances.values()].filter((group) => !group.every((s) => s.p.hadForces && s.e.eliminated));
    if (standing.length !== 1) return;
    const winners = standing[0].map((s) => s.e.id);
    this.over = true;
    const standings = sides.map((s) => s.e).sort((a, b) => Number(a.eliminated) - Number(b.eliminated) || b.score - a.score);
    this.broadcast({ t: 'matchOver', winner: winners[0], winners, reason: 'eliminated', standings });
    this.report(winners, 'eliminated', standings);
  }

  /** Everyone whose result this match will report: connected, away or gone. */
  private people(): Side[] {
    return [...this.players.values(), ...[...this.away.values()].map((a) => a.player), ...this.departed];
  }

  /** A player asked to be forgotten: this match will report them as a guest. */
  forget(credential: string): void {
    for (const p of this.people()) if (p.credential === credential) p.credential = undefined;
  }

  /** Hands the finished match to `onOver`. A match with no people in it is not worth keeping. */
  private report(winners: readonly number[], reason: MatchEndReason, standings: readonly ScoreEntry[]): void {
    if (!this.onOver) return;
    const humans = new Map(this.people().map((s) => [s.id, s]));
    const gone = new Set(this.departed.map((s) => s.id));
    const side = (id: number, name: string): SideResult => {
      // Field by field: a tally may grow counters the hub does not know.
      const t = this.sim.tally(id);
      const credential = humans.get(id)?.credential;
      return {
        name,
        ...(credential && { credential }),
        human: humans.has(id),
        won: winners.includes(id),
        left: gone.has(id),
        score: this.sim.score(id),
        createdUnits: t.createdUnits,
        createdBuildings: t.createdBuildings,
        lostUnits: t.lostUnits,
        lostBuildings: t.lostBuildings,
        destroyedUnits: t.destroyedUnits,
        destroyedBuildings: t.destroyedBuildings,
      };
    };
    const sides = [...standings.filter((s) => !gone.has(s.id)).map((s) => side(s.id, s.name)), ...this.departed.map((s) => side(s.id, s.name))].slice(0, 16);
    if (!sides.some((s) => s.human)) return;
    this.onOver({ mode: this.mode, scenario: this.scenario, mapId: this.map.id, duration: Math.floor(this.sim.tick / TICK_RATE), reason, dev: this.devUsed, sides });
  }

  /** Owner-only power network totals, sent when they change. */
  private reportNetworks(player: Player): void {
    const list: NetworkInfo[] = this.sim.networks
      .filter((n) => n.members.length > 0 && this.sim.unit.f.owner[n.members[0]] === player.id)
      .map((n) => ({
        members: n.members,
        supply: n.supply,
        demand: n.demand,
        delivered: n.delivered,
        stored: n.stored,
        capacity: n.capacity,
        depot: n.depot,
        // Average per tick over the window, to one decimal place.
        flow: n.members.map((e) => Math.round(((this.flowSums.get(e) ?? 0) * 10) / NETWORK_REPORT_TICKS) / 10),
      }));
    const text = JSON.stringify(list);
    if (text === player.lastNetworks) return;
    player.lastNetworks = text;
    this.send(player, { t: 'networks', list });
  }

  /**
   * What `player` sees. `shared`, kept for one tick's broadcast, lets allies reuse one answer: the shadowcasting
   * behind it is the dearest part of a fogged tick, and a team of N humans would otherwise pay it N times.
   */
  private visibleTo(player: Player, shared?: Map<number, Set<number>>): Set<number> {
    // Allies (a team of humans, or humans and computer players) see what each other sees.
    const team = this.sim.teams.get(player.id);
    const key = team === undefined ? undefined : -1 - team; // a team's answer and a lone player's id never collide
    const have = key === undefined ? undefined : shared?.get(key);
    if (have) return have;
    const mates = team === undefined ? undefined : new Set([...this.players.values(), ...[...this.away.values()].map((a) => a.player), ...this.allBots].filter((s) => this.sim.teams.get(s.id) === team).map((s) => s.id));
    const seen = visibleTo(this.sim.world, mates ?? player.id,(e) => this.sim.stats(e), this.sim.terrain, this.sim.sunNow(), this.sim.hazeNow(), this.sim.teamSight(player.id));
    if (key !== undefined) shared?.set(key, seen);
    return seen;
  }

  /** Full queues of units whose tasks changed, grouped by owner (only the owner sees them). */
  private collectTaskUpdates(): Map<number, number[][]> {
    const byOwner = new Map<number, number[][]>();
    const resolve = (h: number) => this.sim.world.resolve(h);
    for (const e of this.sim.unit.dense) {
      const q = this.sim.tasks[e];
      if (!q?.dirty) continue;
      q.dirty = false;
      const owner = this.sim.unit.f.owner[e];
      let list = byOwner.get(owner);
      if (!list) byOwner.set(owner, (list = []));
      list.push([e, ...q.toWire(resolve)]);
    }
    return byOwner;
  }

  /** The routes last sent (`ROUTE_SIGNATURE` numbers a unit), and this tick's players to send them to. */
  private routeSent = new Int32Array(0);
  private readonly routeOwners = new Set<number>();

  /** The next waypoints of each connected player's own ground units, for the units where they changed (see the `routes` message). */
  private collectRouteUpdates(): Map<number, number[][]> {
    const byOwner = new Map<number, number[][]>();
    const { motion, unit, paths } = this.sim;
    const need = this.sim.world.capacity * ROUTE_SIGNATURE;
    if (this.routeSent.length < need) {
      const more = new Int32Array(need);
      more.set(this.routeSent);
      this.routeSent = more;
    }
    this.routeOwners.clear();
    for (const p of this.players.values()) if (!p.spectating) this.routeOwners.add(p.id);
    const sent = this.routeSent;
    for (const e of motion.dense) {
      if (!unit.has(e) || !this.routeOwners.has(unit.f.owner[e])) continue;
      const path = motion.f.moving[e] ? paths[e] : undefined;
      const n = path ? path.length : 0;
      // A route is told by its length, next waypoint and goal: comparing those spares building the message for every unit every tick.
      const at = e * ROUTE_SIGNATURE;
      const x = n ? path![0] : 0, y = n ? path![1] : 0, gx = n ? path![n - 2] : 0, gy = n ? path![n - 1] : 0;
      if (sent[at] === n && sent[at + 1] === x && sent[at + 2] === y && sent[at + 3] === gx && sent[at + 4] === gy) continue;
      sent[at] = n;
      sent[at + 1] = x;
      sent[at + 2] = y;
      sent[at + 3] = gx;
      sent[at + 4] = gy;
      if (this.sim.stats(e).flying) continue; // drawn straight on
      let list = byOwner.get(unit.f.owner[e]);
      if (!list) byOwner.set(unit.f.owner[e], (list = []));
      const update = [e, n > ROUTE_WAYPOINTS * 2 ? 1 : 0];
      for (let i = 0; i < n && i < ROUTE_WAYPOINTS * 2; i++) update.push(path![i]);
      list.push(update);
    }
    return byOwner;
  }

  /** Destroys every unit and building of the given owners. */
  private removeForces(...owners: (number | undefined)[]): void {
    cancelDrops(this.sim, ...owners);
    for (const e of this.sim.world.query(this.sim.unit.def)) {
      if (owners.includes(this.sim.unit.f.owner[e])) this.sim.destroyEntity(e);
    }
  }

  /** Frees what departed opponents held. */
  private retire(bots: readonly BotSide[]): void {
    for (const bot of bots) {
      if (bot.seat >= 0) this.corners[bot.seat] = 0;
      this.fielded.delete(bot.id);
      this.sim.cheaters.delete(bot.id);
      this.sim.teams.delete(bot.id);
    }
  }

  private apply(cmd: Command): void {
    const { player } = cmd;
    switch (cmd.kind) {
      case 'join':
        this.setUpSide(player);
        return;
      case 'forfeit':
        this.removeForces(player.id);
        return;
      case 'leave': {
        if (this.started && !this.over && !this.botted && !this.levelRoom) {
          // They took part however early they went: also while their pod was still on its way down.
          player.hadForces = true;
          this.sideLeft = true;
        }
        if (!this.over && player.hadForces) this.departed.push(player);
        const opponents = this.bots.get(player.id);
        this.removeForces(player.id, ...(opponents ?? []).map((b) => b.id));
        const seat = this.corners.indexOf(player.id);
        if (seat >= 0) this.corners[seat] = 0;
        if (opponents) {
          this.bots.delete(player.id);
          this.sim.teams.delete(player.id);
          this.retire(opponents);
        } else if (this.shared.length) {
          this.sim.teams.delete(player.id);
          for (const bot of this.shared) if (bot.controller instanceof HordeSpawner) bot.controller.removeEnemy(player.id);
          // The opposition stays while anyone is still playing (or may come back); the last one out takes it down.
          if (this.players.size === 0 && this.away.size === 0) {
            this.removeForces(...this.shared.map((b) => b.id));
            this.retire(this.shared);
            this.shared = [];
          }
        }
        return;
      }
      case 'msg':
        player.queued--;
        try {
          this.handle(player, cmd.msg);
        } catch (err) {
          if (err instanceof BlueprintError || err instanceof FlowError || err instanceof CommandError) {
            this.send(player, { t: 'error', message: err.message });
          } else {
            // A bug reached by one player's message: it ends neither the match nor the server.
            console.error(`Message "${cmd.msg.t}" failed at tick ${this.sim.tick}:`, err);
            this.send(player, { t: 'error', message: 'The server could not process that request.' });
          }
        }
        return;
    }
  }

  /** Tells the player where and when their pod lands, so the client can show it and hold input. */
  private sendDrop(player: Player, plan: DropPlan | undefined = dropOf(this.sim, player.id)): void {
    if (!plan || this.awaitingStart) return;
    const { x, y, size, start, land, deploy, unlock } = plan;
    this.send(player, { t: 'drop', x, y, size, tick: this.sim.tick, start, land, deploy, unlock });
  }

  /** Every client needs class shapes for rendering; only the owner ever sees programs. */
  private announce(player: Player, classes: Blueprint[]): void {
    this.broadcast({ t: 'blueprints', list: classes.map(toInfo) });
    for (const bp of classes) {
      if (bp.program) this.send(player, { t: 'program', blueprint: bp.id, source: bp.program.source });
    }
  }

  private handle(player: Player, msg: ClientMessage): void {
    const phase: ClientPhase = !this.started ? 'lobby' : player.spectating ? 'spectating' : 'playing';
    // Spectators only watch, and nothing can be ordered before the match starts.
    if (!messageAllowed(phase, msg.t)) return;
    // While the pod is coming down and unloading there is nothing to command yet.
    if (phase === 'playing' && DROP_LOCKED.has(msg.t) && (dropOf(this.sim, player.id) || this.levelRoom?.director.scene)) return;
    switch (msg.t) {
      case 'startGame':
        if (!this.started && this.host === player && this.players.size >= this.minPlayers && (!this.chosenBots || this.opposed())) this.startMatch();
        return;
      case 'spectate':
        // Only those who are out, and only while two or more others are still playing.
        if (!player.spectating && this.canSpectate(player)) {
          player.spectating = true;
          this.sendWelcome(player);
        }
        return;
      case 'skipScene':
        this.levelRoom?.director.skipScene();
        return;
      case 'choice':
        this.levelRoom?.director.choose(msg.choice);
        return;
      case 'uiUsed':
        this.levelRoom?.director.uiUsed(player.id, msg.action, msg.part, msg.unit);
        return;
      case 'setName':
        player.name = cleanName(msg.name) || `Player ${player.id}`;
        this.lastScoreboard = '';
        return;
      case 'addBot':
      case 'editBot':
      case 'removeBot':
        this.editLobbyBots(player, msg);
        return;
      case 'setTeam':
        this.setLobbyTeam(player, msg.id, msg.team);
        return;
      case 'defineBlueprint': {
        if (this.sim.blueprints.ownedBy(player.id).filter((b) => !b.retired).length >= MAX_CLASSES_PER_PLAYER) {
          throw new CommandError(`At most ${MAX_CLASSES_PER_PLAYER} classes per player`);
        }
        // A class the level locked the design of cannot be replaced by a design of the same name.
        if (this.sim.blueprints.ownedBy(player.id).some((b) => b.origin === 'level' && !b.retired && b.name === msg.name && (b.lock === 'design' || b.lock === 'both'))) {
          throw new CommandError(`${msg.name} is locked in this mission`);
        }
        this.announce(player, [this.sim.blueprints.define(player.id, msg.name, msg.parts)]);
        return;
      }
      case 'loadDesigns': {
        if (phase !== 'playing') {
          // The classes don't exist yet (or the player is only watching): say so, so the client's store recovers.
          this.send(player, { t: 'designsLoaded', reason: msg.reason, defined: 0, updated: 0, retired: 0, errors: ['Designs can only be changed during a match you are playing in.'] });
          return;
        }
        const report = this.sim.loadDesigns(player.id, msg.classes, MAX_CLASSES_PER_PLAYER, msg.merge === true);
        if (report.changed.length) this.broadcast({ t: 'blueprints', list: report.changed.map(toInfo) });
        for (const bp of report.programs) this.send(player, { t: 'program', blueprint: bp.id, source: bp.program?.source ?? '' });
        const { defined, updated, retired, errors } = report;
        this.send(player, { t: 'designsLoaded', reason: msg.reason, defined, updated, retired, errors });
        return;
      }
      case 'retireClass': {
        if (!msg.retired && this.sim.blueprints.ownedBy(player.id).filter((b) => !b.retired).length >= MAX_CLASSES_PER_PLAYER) {
          throw new CommandError(`At most ${MAX_CLASSES_PER_PLAYER} classes per player`);
        }
        const bp = this.sim.retireClass(player.id, msg.blueprint, msg.retired);
        this.broadcast({ t: 'blueprints', list: [toInfo(bp)] });
        return;
      }
      case 'setProgram': {
        const bp = this.sim.blueprints.get(msg.blueprint);
        if (!bp || bp.owner !== player.id) throw new CommandError('Not your class');
        if (bp.lock === 'script' || bp.lock === 'both') {
          this.send(player, { t: 'programResult', blueprint: msg.blueprint, ok: false, error: `The program of ${bp.name} is locked in this mission` });
          return;
        }
        try {
          this.sim.setProgram(msg.blueprint, msg.source);
          this.send(player, { t: 'programResult', blueprint: msg.blueprint, ok: true });
          this.send(player, { t: 'program', blueprint: msg.blueprint, source: msg.source });
        } catch (err) {
          if (!(err instanceof FlowError || err instanceof BlueprintError)) throw err;
          this.send(player, { t: 'programResult', blueprint: msg.blueprint, ok: false, error: err.message });
        }
        return;
      }
      case 'order':
        // Selections can go stale between click and tick (units die): skip those quietly.
        this.sim.orderGroup(() => {
          for (const e of msg.units) ignoreRefused(() => this.sim.issueOrder(player.id, e, msg.x, msg.y, msg.target, msg.queue));
        });
        return;
      case 'stop':
        this.sim.orderGroup(() => {
          for (const e of msg.units) ignoreRefused(() => this.sim.issueStop(player.id, e, msg.queue));
        });
        return;
      case 'command':
        this.sim.orderGroup(() => {
          for (const e of msg.units) ignoreRefused(() => this.sim.issueCommand(player.id, e, msg.task, msg.x, msg.y, msg.target, msg.queue));
        });
        return;
      case 'button':
        // Mixed selections: units whose class lacks the button refuse quietly.
        this.sim.orderGroup(() => {
          for (const e of msg.units) ignoreRefused(() => this.sim.issueButton(player.id, e, msg.name, msg.x, msg.y, msg.target, msg.queue));
        });
        return;
      case 'control':
        for (const e of msg.units) ignoreRefused(() => this.sim.issueControl(player.id, e, msg.name, msg.value));
        return;
      case 'controlValues': {
        // Own living units only: another player's variables are never shown.
        const values: number[][] = [];
        for (const e of msg.units) {
          if (!this.sim.world.isAlive(e) || !this.sim.unit.has(e) || this.sim.unit.f.owner[e] !== player.id) continue;
          const v = this.sim.controlValues(e);
          if (v.length) values.push([e, ...v]);
        }
        this.send(player, { t: 'controlValues', values });
        return;
      }
      case 'demolish':
        for (const e of msg.units) ignoreRefused(() => this.sim.demolish(player.id, e));
        return;
      case 'place':
        this.sim.orderGroup(() => this.sim.placeBlueprint(player.id, msg.blueprint, msg.x, msg.y, msg.builders, msg.queue));
        return;
      case 'setModule':
        for (const e of msg.units) ignoreRefused(() => this.sim.issueModule(player.id, e, msg.index, msg.on));
        return;
      case 'cpuProfile': {
        // Only for the player's own living units: program internals are never shown to anyone else.
        const e = msg.unit;
        if (!this.sim.world.isAlive(e) || !this.sim.unit.has(e) || this.sim.unit.f.owner[e] !== player.id) return;
        const flow = this.sim.flows[e];
        this.send(player, { t: 'cpuProfile', unit: e, tick: this.sim.tick, profile: flow ? cpuProfile(flow) : null });
        return;
      }
      case 'voiceSelect':
        this.sim.selectVoice(player.id, msg.unit, msg.again);
        return;
      case 'produce': {
        const owned = this.sim.unit.dense.filter((e) => this.sim.unit.f.owner[e] === player.id && !this.sim.stats(e).structure && !this.sim.drone.has(e)).length;
        if (owned >= this.sim.unitCap) throw new CommandError(`Unit cap (${this.sim.unitCap}) reached`);
        this.sim.enqueueProduction(player.id, msg.building, msg.blueprint);
        return;
      }
      case 'dequeue':
        this.sim.dequeueProduction(player.id, msg.building, msg.index);
        return;
      case 'dev':
        this.dev(player, msg.cmd);
        return;
    }
  }

  /** Free seats a computer player may still take: Co-op keeps a seat free for each human it still has room for. */
  private freeSeats(): number {
    const free = this.corners.filter((id) => id === 0).length;
    return free - (this.mode === 'coop' ? Math.max(0, this.capacity - this.players.size) : 0);
  }

  /** Seats a computer player at once; returns it, or undefined when no seat is free. */
  private addLobbyBot(name: string, level: number): BotSide | undefined {
    const seat = this.map.starts ? this.corners.indexOf(0) : this.randomFreeCorner();
    if (seat < 0) return undefined;
    const bot: BotSide = {
      id: this.nextPlayerId++,
      name: cleanName(name) || pickBotName(this.namesInUse()),
      hadForces: false,
      seat,
      start: this.seats[seat],
      level: parseBotLevel(level),
    };
    this.corners[seat] = bot.id;
    this.lobbyBots.push(bot);
    // Chosen bots start on no team: they fight each other as well as the humans, until the lobby puts them on one.
    return bot;
  }

  /** Puts a side on `team` (0: none, allied to nobody); the simulation's alliances follow. */
  private applyTeam(side: Side, team: number): void {
    side.team = team;
    if (team > 0) this.sim.teams.set(side.id, team);
    else this.sim.teams.delete(side.id);
  }

  /** The key of the alliance a side belongs to: its team, or a key of its own. */
  private allianceOf(id: number): number {
    return this.sim.teams.get(id) ?? -id;
  }

  /** Whether at least two alliances are seated, so there is somebody to fight. */
  private opposed(): boolean {
    const sides = [...this.players.values(), ...this.allBots];
    return new Set(sides.map((s) => this.allianceOf(s.id))).size >= 2;
  }

  /** The host puts anyone on a team; everyone else only themselves. Only before the start, and only where teams are chosen. */
  private setLobbyTeam(player: Player, id: number, team: number): void {
    if (this.started || !this.chosenBots) return;
    const side: Side | undefined = [...this.players.values()].find((p) => p.id === id) ?? this.lobbyBots.find((b) => b.id === id);
    if (!side || (side !== player && this.host !== player)) return;
    this.applyTeam(side, team);
  }

  /** The host's changes to the computer players before the match starts. Others' requests are ignored. */
  private editLobbyBots(player: Player, msg: Extract<ClientMessage, { t: 'addBot' | 'editBot' | 'removeBot' }>): void {
    if (this.started || !this.chosenBots || this.host !== player) return;
    if (msg.t === 'addBot') {
      if (this.freeSeats() <= 0 || !this.addLobbyBot(msg.name, msg.level)) throw new CommandError('No free seat for a computer player');
      return;
    }
    const at = this.lobbyBots.findIndex((b) => b.id === msg.id);
    if (at < 0) return;
    const bot = this.lobbyBots[at];
    if (msg.t === 'removeBot') {
      // A bot match needs an opponent.
      if (this.botted && this.lobbyBots.length <= 1) return;
      this.lobbyBots.splice(at, 1);
      this.sim.teams.delete(bot.id);
      this.retire([bot]);
    } else {
      bot.name = cleanName(msg.name) || bot.name;
      bot.level = parseBotLevel(msg.level, bot.level);
    }
  }

  /** Whether `id` is neutral or a side of this match. */
  private knownOwner(id: number): boolean {
    return id === NEUTRAL || this.sim.neutralOwners.has(id) || [...this.players.values(), ...[...this.away.values()].map((a) => a.player), ...this.allBots].some((s) => s.id === id);
  }

  /** Developer commands (cheats for playtesting); a server only obeys them when started with WST_DEV_TOOLS=1. */
  private dev(player: Player, cmd: DevCommand): void {
    const note = (text: string, ok = true) => this.send(player, { t: 'devNote', text, ok });
    if (!this.devTools) {
      note('Dev tools are off on this server: start it with WST_DEV_TOOLS=1 (npm run dev does).', false);
      return;
    }
    if ('owner' in cmd && cmd.owner >= 0 && !this.knownOwner(cmd.owner)) {
      note('No such player.', false);
      return;
    }
    this.devUsed = true;
    switch (cmd.kind) {
      case 'fog':
        this.fog = cmd.on;
        this.sim.requirePlacementVision = cmd.on;
        // A fresh welcome per client resets what it holds of the world (and re-sends its programs and orders).
        for (const p of this.players.values()) this.rejoin(p.socket, p);
        note(cmd.on ? 'Fog of war on.' : 'Fog of war off: everything is visible.');
        return;
      case 'spawn': {
        const made = devSpawn(this.sim, cmd.owner, cmd.template, cmd.x, cmd.y, cmd.count);
        if (!made) note(`Unknown class "${cmd.template}".`, false);
        else {
          if (made.created) this.broadcast({ t: 'blueprints', list: [toInfo(made.bp)] });
          note(made.entities.length ? `Spawned ${made.entities.length} × ${cmd.template}.` : 'No room near there.', made.entities.length > 0);
        }
        return;
      }
      case 'field':
        this.sim.spawnResourcePatch(cmd.x * TILE + TILE / 2, cmd.y * TILE + TILE / 2, cmd.amount);
        note(`Added a field of ${cmd.amount} matter.`);
        return;
      case 'drop': {
        const { classes, plan } = scheduleDropAt(this.sim, cmd.owner, cmd.x, cmd.y);
        const target = [...this.players.values()].find((p) => p.id === cmd.owner);
        if (target) {
          this.announce(target, classes);
          this.sendDrop(target, plan);
        } else this.broadcast({ t: 'blueprints', list: classes.map(toInfo) });
        note('A pod is on its way down.');
        return;
      }
      case 'give':
        note(`Added ${devGive(this.sim, cmd.owner, cmd.amount)} matter to the silos.`);
        return;
      case 'remove':
        note(`Removed ${devRemove(this.sim, cmd.x, cmd.y, cmd.r, cmd.owner, cmd.scope)} things.`);
        return;
      case 'clear':
        note(`Destroyed ${devClear(this.sim, cmd.owner)} units and buildings.`);
        return;
      case 'fire':
        note(`Started ${devFire(this.sim, cmd.x, cmd.y, cmd.mode, cmd.count)} ${cmd.mode === 'burst' ? 'fireballs' : 'fires'}.`);
        return;
      case 'terrain': {
        const cells = devPaintTerrain(this.sim, cmd.x, cmd.y, cmd.r, cmd.elevation);
        if (cells.length) this.broadcast({ t: 'terrainPatch', cells });
        note(cells.length ? `Painted ${cells.length / 2} tiles.` : 'Nothing to paint there (already that, or under a building).', cells.length > 0);
        return;
      }
      case 'damage':
        note(`Hurt ${devDamage(this.sim, cmd.ids, cmd.amount)} of ${cmd.ids.length} selected things by ${cmd.amount}.`, cmd.ids.length > 0);
        return;
      case 'voice':
        note(devVoice(this.sim, cmd.ids, cmd.line, cmd.speaker) ? 'Said the line.' : 'Select one of your units first (and pick a line that exists).', cmd.ids.length > 0);
        return;
      case 'weapons': {
        const n = devWeapons(this.sim, cmd.action, cmd.ids, cmd.x, cmd.y);
        note(cmd.action === 'smoke' ? `Dropped ${n} smoke clouds.` : n > 0 ? `Done on ${n} of ${cmd.ids.length} selected things.` : 'Nothing selected could do that (a railgun needs a target; drone bays need a carrier).', n > 0);
        return;
      }
      case 'heal':
        note(`Restored ${devHeal(this.sim, cmd.owner)} units and buildings.`);
        return;
      case 'finish':
        note(`Finished ${devFinishSites(this.sim, cmd.owner)} construction sites.`);
        return;
      case 'weather':
        this.sim.devSun = cmd.sun;
        this.sim.devWind = cmd.wind;
        this.sim.weather.setDev(cmd.sky, cmd.intensity, this.sim.tick, cmd.change < 0 ? -1 : cmd.change * TICK_RATE);
        this.broadcast({ t: 'weather', sun: cmd.sun, wind: cmd.wind, sky: cmd.sky, intensity: this.sim.weather.intensity, change: cmd.change });
        note(`Sunlight ${cmd.sun < 0 ? 'natural' : cmd.sun}, wind ${cmd.wind < 0 ? 'natural' : cmd.wind}, sky ${['dry', 'rain', 'storm', 'heatwave', 'dust', 'mist'][cmd.sky] ?? 'natural'}, intensity ${this.sim.weather.intensity}, changes ${cmd.change < 0 ? 'natural' : `${cmd.change}s`}.`);
        return;
      case 'levelSettings': {
        const { startTick: _t, fixedDay: _f, lightMin: _a, lightMax: _b, ...rest } = this.sim.weather.climate;
        const climate = {
          ...rest,
          ...(cmd.time >= 0 && { startTick: cmd.time * TICK_RATE }),
          ...(!cmd.cycle && { fixedDay: true }),
          ...(cmd.lightMin > 0 && { lightMin: Math.min(cmd.lightMin, cmd.lightMax) }),
          ...(cmd.lightMax < 100 && { lightMax: Math.max(cmd.lightMin, cmd.lightMax) }),
        };
        this.sim.weather.setClimate(climate);
        this.sim.unitCap = cmd.unitCap;
        this.broadcast({ t: 'settings', climate, unitCap: cmd.unitCap });
        note(`Time ${cmd.time < 0 ? 'natural' : `${cmd.time}s`}, day cycle ${cmd.cycle ? 'running' : 'stopped'}, light ${cmd.lightMin}..${cmd.lightMax}, unit cap ${cmd.unitCap}.`);
        return;
      }
      case 'pause':
        this.devPause = cmd.mode;
        note(cmd.mode === 'off' ? 'Simulation running.' : 'Simulation stopped.');
        return;
      case 'defeat':
        this.defeat(player);
        return;
      case 'missionScene': {
        const director = this.levelRoom?.director;
        const done = director ? (cmd.action === 'skip' ? director.skipScene() : director.forceEndScene()) : false;
        note(done ? (cmd.action === 'skip' ? 'The scene is being skipped.' : 'The scene was ended.') : director ? 'No scene is on.' : 'This match has no mission script (only campaign levels do).', done);
        return;
      }
      case 'missionFollow': {
        const director = this.levelRoom?.director;
        const done = director ? director.devFollow(cmd.x, cmd.y, cmd.zoom, cmd.ticks) : false;
        note(done ? 'The camera follows the unit (End the scene to let go).' : director ? 'No unit within 4 tiles of the target.' : 'This match has no mission script (only campaign levels do).', done);
        return;
      }
      case 'missionAi': {
        const director = this.levelRoom?.director;
        if (!director) {
          note('This match has no mission script (only campaign levels do).', false);
          return;
        }
        const done =
          cmd.action === 'attack' ? director.aiAttackAt(cmd.slot, cmd.x, cmd.y) : cmd.action === 'quiet' ? director.aiNoAttack(cmd.slot, cmd.ticks) === 1 : cmd.action === 'on' ? director.aiOn(cmd.slot) === 1 : director.aiOff(cmd.slot) === 1;
        note(done ? `AI of faction ${cmd.slot}: ${cmd.action}.` : `Faction ${cmd.slot} has no computer player.`, done);
        return;
      }
      case 'missionGroup': {
        const director = this.levelRoom?.director;
        if (!director) {
          note('This match has no mission script (only campaign levels do).', false);
          return;
        }
        const n = director.devGroup(cmd.action, cmd.group, cmd.slot, cmd.x, cmd.y);
        note(n > 0 ? `Group ${cmd.group}: ${cmd.action}, ${n} unit${n === 1 ? '' : 's'}.` : `Group ${cmd.group}: ${cmd.action} reached no unit (is the group empty, or the faction slot wrong?).`, n > 0);
        return;
      }
      case 'missionNext': {
        const director = this.levelRoom?.director;
        if (!director) {
          note('This match has no mission script (only campaign levels do).', false);
          return;
        }
        const done = director.setSuccessor(cmd.mode === 'level' ? cmd.level : cmd.mode === 'end' ? NEXT_END : undefined);
        note(done ? (cmd.mode === 'level' ? `After a win the campaign goes to ${cmd.level}.` : cmd.mode === 'end' ? 'After a win the campaign ends.' : 'After a win the campaign follows its own order.') : 'That is not another level of this campaign (a level played outside a campaign has no next level).', done);
        return;
      }
      case 'missionChoice': {
        const director = this.levelRoom?.director;
        const done = director ? director.choose(cmd.choice) : false;
        note(done ? `Choice ${cmd.choice} made.` : director ? 'The script has no PlayerChoice trigger (or too many choices are waiting).' : 'This match has no mission script (only campaign levels do).', done);
        return;
      }
      case 'missionHint':
      case 'missionAsk': {
        const director = this.levelRoom?.director;
        if (!director) {
          note('This match has no mission script (only campaign levels do).', false);
          return;
        }
        const done = cmd.kind === 'missionHint' ? director.devHint(cmd.text, cmd.ticks) === 1 : director.devAsk(cmd.prompt, cmd.options) === 1;
        note(done ? (cmd.kind === 'missionHint' ? 'Hint raised.' : 'Prompt raised.') : 'Too many cues this tick; try again.', done);
        return;
      }
      case 'missionComms': {
        const director = this.levelRoom?.director;
        if (!director) {
          note('This match has no mission script (only campaign levels do).', false);
          return;
        }
        const done = director.devComms(cmd.speaker, cmd.text, cmd.portrait || undefined, COMMS_MODES.indexOf(cmd.mode), cmd.ticks) === 1;
        note(done ? `Comms message raised (${cmd.mode}).` : 'Too many messages waiting; try again.', done);
        return;
      }
      case 'missionPoint': {
        const director = this.levelRoom?.director;
        if (!director) {
          note('This match has no mission script (only campaign levels do).', false);
          return;
        }
        const id = director.point(UI_PARTS.indexOf(cmd.part));
        note(id ? `Pointing at ${cmd.part}.` : 'Too many overlays (8).', id > 0);
        return;
      }
      case 'missionPoi': {
        const director = this.levelRoom?.director;
        if (!director) {
          note('This match has no mission script (only campaign levels do).', false);
          return;
        }
        if (cmd.action === 'clear') {
          const n = director.clearPoi(-1);
          note(`Cleared ${n} point${n === 1 ? '' : 's'} of interest.`);
        } else {
          const id = director.addPoiAt(cmd.x, cmd.y);
          note(id ? 'Point of interest placed.' : 'Too many points of interest (16).', id > 0);
        }
        return;
      }
      case 'missionOverlay': {
        const director = this.levelRoom?.director;
        if (!director) {
          note('This match has no mission script (only campaign levels do).', false);
          return;
        }
        if (cmd.action === 'clear') {
          const n = director.clearOverlay(-1);
          note(`Cleared ${n} overlay${n === 1 ? '' : 's'}.`);
        } else {
          const id = director.addOverlayAt(cmd.action, cmd.x, cmd.y);
          note(id ? 'Overlay placed.' : 'Too many overlays (8).', id > 0);
        }
        return;
      }
      case 'missionCue': {
        const director = this.levelRoom?.director;
        if (!director) {
          note('This match has no mission script (only campaign levels do).', false);
          return;
        }
        if (cmd.cue === 'effect') director.devCue({ kind: 'effect', id: 0, ticks: 0, effect: CUE_EFFECTS[cmd.effect], x: cmd.x, y: cmd.y, size: 3 });
        else if (cmd.cue === 'sound') director.devCue({ kind: 'sound', id: 0, ticks: 0, tag: CUE_SOUNDS[cmd.sound] });
        else director.devCue({ kind: 'music', id: 0, ticks: 0, track: cmd.track });
        note('Cue sent.');
        return;
      }
      case 'missionFire':
      case 'missionObjective':
      case 'missionImmune': {
        const director = this.levelRoom?.director;
        if (!director) {
          note('This match has no mission script (only campaign levels do).', false);
          return;
        }
        const done =
          cmd.kind === 'missionFire' ? director.fire(cmd.trigger) : cmd.kind === 'missionObjective' ? director.setObjective(cmd.key, cmd.state as ObjectiveState) : director.setImmune(cmd.slot, cmd.on);
        if (cmd.kind === 'missionFire') note(done ? `Trigger ${cmd.trigger} started.` : `No trigger called ${cmd.trigger} (or the script did not compile).`, done);
        else if (cmd.kind === 'missionObjective') note(done ? `Objective ${cmd.key} is ${cmd.state}.` : `No objective called ${cmd.key}.`, done);
        else note(done ? `Immunity ${cmd.on ? 'on' : 'off'} for ${cmd.slot < 0 ? 'every faction' : `faction ${cmd.slot}`}.` : `No faction in slot ${cmd.slot}.`, done);
        return;
      }
      case 'closeSoon':
        if (!this.countWhy) note('Nothing is counting down: pause, or end the match first.', false);
        else {
          this.countSince = Date.now() - LIMITS[this.countWhy] + 10_000;
          note('The match closes in 10 seconds.');
        }
        return;
      case 'reopen':
        this.over = false;
        note('The match can end normally again.');
        return;
      case 'end':
        this.devEnd(player, cmd.outcome);
        note('Match ended.');
        return;
    }
  }

  /** Ends the match now, for testing the victory and loss screens: the sender's side wins, loses or draws. */
  private devEnd(player: Player, outcome: DevOutcome): void {
    const humans = [...this.players.values()];
    const bots = this.allBots;
    const sides: Side[] = [...humans, ...bots];
    const owning = new Set<number>();
    for (const e of this.sim.unit.dense) if (!this.sim.isSite(e)) owning.add(this.sim.unit.f.owner[e]);
    const mine = this.botted ? humans.map((p) => p.id) : [player.id];
    const theirs = sides.map((s) => s.id).filter((id) => !mine.includes(id));
    const wins = outcome.startsWith('win');
    const winners = outcome === 'draw' ? [] : wins ? mine : this.botted ? theirs : theirs.slice(0, 1);
    const reason: MatchEndReason = outcome.endsWith('last-player') ? 'last-player' : outcome.endsWith('no-power') ? 'no-power' : 'eliminated';
    const standings: ScoreEntry[] = sides
      .map((s) => ({
        id: s.id,
        name: s.name,
        eliminated: reason === 'eliminated' && winners.length > 0 ? !winners.includes(s.id) : s.hadForces && !owning.has(s.id),
        score: this.sim.score(s.id),
        ...this.sim.tally(s.id),
      }))
      .sort((a, b) => Number(a.eliminated) - Number(b.eliminated) || b.score - a.score);
    this.over = true;
    const next = this.levelRoom && winners.includes(HUMAN_OWNER) ? successorOf(this.levelRoom) : undefined;
    this.broadcast({ t: 'matchOver', winner: winners[0] ?? 0, winners, reason, standings, ...(next !== undefined && { next }) });
    this.report(winners, reason, standings);
  }

  private send(player: Player, msg: ServerMessage): void {
    if (player.socket.readyState !== SOCKET_OPEN) return;
    const text = JSON.stringify(msg);
    traffic.out += payloadBytes(text);
    player.socket.send(text);
  }

  private broadcast(msg: ServerMessage): void {
    const text = JSON.stringify(msg);
    const size = payloadBytes(text);
    for (const p of this.players.values()) {
      if (p.socket.readyState !== SOCKET_OPEN) continue;
      traffic.out += size;
      p.socket.send(text);
    }
  }
}
