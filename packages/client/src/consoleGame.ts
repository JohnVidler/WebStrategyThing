import { Health, Position, Sky, TILE, Unit, type ClientMessage } from '@wst/engine';
import { exposeToConsole, hideFromConsole } from './consoleEval';
import type { ClientState } from './state';

/** What the match page lends the console. */
export interface GameConsoleDeps {
  readonly state: ClientState;
  readonly send: (msg: ClientMessage) => void;
  /** Own selection (entity ids) and a way to change it, with the side panel brought up to date. */
  readonly selection: () => readonly number[];
  readonly select: (ids: readonly number[]) => void;
  readonly view: () => { x: number; y: number; radius: number };
  readonly tileToScreen: (x: number, y: number) => { x: number; y: number };
  readonly screenToTile: (x: number, y: number) => { x: number; y: number };
  /** The page's own objects, for poking around: `game.internals`. */
  readonly internals: Readonly<Record<string, unknown>>;
  /** A developer build (`__WST_DEV_TOOLS__`): everything below is offered. Otherwise only the read-only objects are (see `exposeGameToConsole`). */
  readonly dev: boolean;
}

/** A plain snapshot of one entity (positions in tiles); it does not change after it is made. */
export interface UnitInfo {
  readonly id: number;
  readonly blueprint: number;
  readonly name: string;
  readonly owner: number;
  readonly mine: boolean;
  readonly structure: boolean;
  readonly site: boolean;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly maxHp: number;
}

const SKY_NAMES = Object.fromEntries(Object.entries(Sky).map(([name, id]) => [id, name])) as Record<number, string>;
const round = (n: number, places = 2): number => Math.round(n * 10 ** places) / 10 ** places;

/**
 * Puts the match's objects in the console's scope: `game` (the match as a whole), `units`, `weather`,
 * `blueprints`, `map` and `camera`. A normal (production) build offers only the read-only part: `game`
 * without `send`, `move`, `stop` and `internals`, plus `weather`, `map` and `camera`; `units` and
 * `blueprints` (which list what the player can see, for scripting) and the things that act on the
 * match are for developer builds. (`net`, `log` and the like are offered everywhere, by `consoleHost.ts`.) They read the client's mirror of the match, so
 * they only know what this player is allowed to see; anything that changes the match goes through
 * `game.send`, and the server decides.
 */
export function exposeGameToConsole(d: GameConsoleDeps): void {
  const { state } = d;
  const position = state.world.store(Position);
  const unitStore = state.world.store(Unit);
  const health = state.world.store(Health);

  const info = (e: number): UnitInfo => {
    const stats = state.stats(e);
    return {
      id: e,
      blueprint: unitStore.f.blueprint[e],
      name: state.blueprints.get(unitStore.f.blueprint[e])?.name ?? '?',
      owner: unitStore.f.owner[e],
      mine: state.isMine(e),
      structure: state.isStructure(e),
      site: state.isSite(e),
      x: round(position.f.x[e] / TILE),
      y: round(position.f.y[e] / TILE),
      hp: health.has(e) ? health.f.hp[e] : 0,
      maxHp: stats?.hp ?? 0,
    };
  };
  const everything = (): UnitInfo[] => state.world.query(Unit, Position).map(info);

  const game = {
    /** Current server tick, ticks per second, and seconds of play. */
    get tick() { return state.tick; },
    get tickRate() { return state.tickRate; },
    get seconds() { return round(state.tick / state.tickRate, 1); },
    get playerId() { return state.myId; },
    get seed() { return state.seed; },
    get spectating() { return state.spectating; },
    get defeated() { return state.defeated; },
    get inLobby() { return state.inLobby; },
    get fog() { return state.fog; },
    /** The common matter pool and its capacity. */
    get pool() { return { amount: state.pool, capacity: state.poolCapacity }; },
    get unitCap() { return state.unitCap; },
    get ownUnitCount() { return state.ownUnitCount(); },
    /** A one-line-per-fact summary of the match. */
    summary: () => ({ tick: state.tick, seconds: round(state.tick / state.tickRate, 1), player: state.myId, units: state.ownUnitCount(), unitCap: state.unitCap, pool: state.pool, poolCapacity: state.poolCapacity, fog: state.fog, spectating: state.spectating, sky: SKY_NAMES[state.sky] ?? state.sky }),
  };
  // What acts on the match, or hands over the page's own objects, is for developer builds only.
  const gameDev = {
    /** Sends a client message to the server (the same ones the interface sends; the server checks it). */
    send: (msg: ClientMessage) => d.send(msg),
    /** Orders own units (ids) to a tile, optionally at a target entity; `queue` adds to their orders. */
    move: (ids: readonly number[], x: number, y: number, queue = false) => d.send({ t: 'order', units: [...ids], x, y, target: -1, queue }),
    stop: (ids: readonly number[], queue = false) => d.send({ t: 'stop', units: [...ids], queue }),
    /** The page's own objects (state, input, ui, renderer, designs, connection) for digging deeper. */
    internals: d.internals,
  };
  if (d.dev) Object.defineProperties(game, Object.getOwnPropertyDescriptors(gameDev));

  const units = {
    /** Everything this player can see (snapshots). */
    all: everything,
    mine: () => everything().filter((u) => u.mine),
    enemies: () => everything().filter((u) => !u.mine && u.owner !== 0),
    structures: () => everything().filter((u) => u.structure && !u.site),
    sites: () => everything().filter((u) => u.site),
    /** Units whose class has this name (or id). */
    ofClass: (nameOrId: string | number) => everything().filter((u) => (typeof nameOrId === 'number' ? u.blueprint === nameOrId : u.name === nameOrId)),
    get: (id: number) => (state.world.isAlive(id) && position.has(id) && unitStore.has(id) ? info(id) : undefined),
    count: () => unitStore.dense.length,
    /** The current selection (snapshots), and a way to change it. */
    selected: () => d.selection().map((id) => units.get(id)).filter((u): u is UnitInfo => !!u),
    select: (ids: readonly number[]) => d.select(ids.filter((id) => state.isMine(id))),
    /** Units within `radius` tiles of a tile. */
    near: (x: number, y: number, radius: number) => everything().filter((u) => Math.hypot(u.x - x, u.y - y) <= radius),
  };

  const weather = {
    /** The main kind of sky now (`Dry`, `Rain`, `Storm`, `Heat`, `Dust`, `Mist`) and how strongly it is felt, 0..100. */
    get sky() { return SKY_NAMES[state.sky] ?? state.sky; },
    get strength() { return state.skyStrength; },
    get haze() { return state.haze; },
    /** Wind 0..100, daylight 0..100 and the sunlight solar panels get. */
    get wind() { return round(state.wind, 1); },
    get daylight() { return round(state.daylight, 1); },
    get solar() { return round(state.solar, 1); },
    /** Set when the developer tools force the sky or the sun/wind (otherwise -1 / natural). */
    get forcedSky() { return state.devSky < 0 ? null : SKY_NAMES[state.devSky] ?? state.devSky; },
    /** The sky kinds by name. */
    kinds: { ...Sky },
    summary: () => ({ sky: SKY_NAMES[state.sky] ?? state.sky, strength: state.skyStrength, haze: state.haze, wind: round(state.wind, 1), daylight: round(state.daylight, 1), solar: round(state.solar, 1) }),
  };

  const blueprints = {
    all: () => state.blueprints.all().map((b) => ({ id: b.id, name: b.name, owner: b.owner, structure: b.stats.structure, hp: b.stats.hp, retired: b.retired })),
    mine: () => blueprints.all().filter((b) => b.owner === state.myId),
    get: (nameOrId: string | number) => (typeof nameOrId === 'number' ? state.blueprints.get(nameOrId) : state.blueprints.all().find((b) => b.name === nameOrId && b.owner === state.myId) ?? state.blueprints.all().find((b) => b.name === nameOrId)),
    /** The program source of one of your classes, if it has one. */
    program: (id: number) => state.programs.get(id),
  };

  const map = {
    get width() { return state.terrain.width; },
    get height() { return state.terrain.height; },
    elevation: (x: number, y: number) => state.terrain.elevationAt(x, y),
    passable: (x: number, y: number) => state.terrain.isPassable(x, y),
    /** What this player sees of a tile: 2 in view now, 1 seen before, 0 never seen. */
    visibility: (x: number, y: number) => (state.fog || state.spectating ? state.vision[y * state.terrain.width + x] ?? 0 : 2),
    get pois() { return state.pois; },
    get overlays() { return state.overlays; },
    terrain: state.terrain,
  };

  const camera = {
    /** The middle of the view and its reach, in tiles. */
    view: () => d.view(),
    tileToScreen: (x: number, y: number) => d.tileToScreen(x, y),
    screenToTile: (x: number, y: number) => d.screenToTile(x, y),
  };

  exposeToConsole('game', game, d.dev ? 'the match as a whole: tick, pool, summary(), send(msg), move(ids, x, y), internals' : 'the match as a whole: tick, seconds, pool, unit cap, summary()');
  if (!d.dev) {
    hideFromConsole('units');
    hideFromConsole('blueprints');
  } else {
    exposeToConsole('units', units, 'what you can see: mine(), enemies(), structures(), ofClass(name), get(id), near(x, y, r), selected(), select(ids)');
    exposeToConsole('blueprints', blueprints, 'unit and building classes: mine(), get(name|id), program(id)');
  }
  exposeToConsole('weather', weather, 'sky, strength, haze, wind, daylight, solar, summary()');
  exposeToConsole('map', map, 'width, height, elevation(x, y), passable(x, y), visibility(x, y), pois');
  exposeToConsole('camera', camera, 'view(), tileToScreen(x, y), screenToTile(x, y)');
}
