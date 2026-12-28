import { CombatLog } from './combatFocus';
import type { DropState } from './dropPod';
import type { OverlayInfo, UnitName } from '@wst/engine';
import type { Poi } from './poi';
import type { UnitRoute } from './prediction';
import {
  BlueprintRegistry,
  Caps,
  compileUnitProgram,
  Construction,
  Drone,
  Feature,
  FEATURES,
  FeatureKind,
  featureTile,
  GAME_COMPONENTS,
  MAX_UNITS_PER_PLAYER,
  gap,
  Health,
  Modules,
  NEUTRAL,
  Position,
  powerLinks,
  statsFor,
  Terrain,
  TICK_RATE,
  TILE,
  Unit,
  VisionGrid,
  inSight,
  viewersOf,
  wind,
  Weather,
  World,
  type BlueprintStats,
  type Climate,
  type CpuProfile,
  type NetworkInfo,
  type PowerNode,
  type ProgramButton,
  type ProgramControl,
} from '@wst/engine';

/** How a steam vent is covered: bare and venting, a building site over it, a building without a steam turbine over it, or one with a turbine. */
export const VentCover = { Open: 0, Site: 1, Plugged: 2, Tapped: 3 } as const;

/** A power link oriented from the network's sources towards its consumers (for the flow animation). */
export interface PowerFlow {
  readonly from: number;
  readonly to: number;
  /** Energy per tick over the link, from the owner's network reports; null when unknown (other players). */
  readonly amount: number | null;
}

/**
 * Everything the client knows: the replicated mirror world, class registry,
 * terrain, and owner-only task queues. Derived data (building footprints,
 * power links and their flow direction) is recomputed locally with the same
 * engine code the server uses.
 */
/** How long a radar pulse's ring takes to expand and vanish. */
const RADAR_RING_TICKS = 12;

export class ClientState {
  /** Records a radar pulse report; blips from an earlier pulse at the same spot are replaced. */
  addRadar(x: number, y: number, range: number, contacts: readonly number[][]): void {
    const born = this.tick;
    const key = (b: { x: number; y: number }) => `${b.x},${b.y}`;
    const fresh = new Set(contacts.map((c) => `${c[0]},${c[1]}`));
    this.radarBlips = this.radarBlips.filter((b) => !fresh.has(key(b)));
    for (const [cx, cy, owner, structure, blueprint] of contacts) this.radarBlips.push({ x: cx, y: cy, owner, structure: structure === 1, blueprint, born });
    this.radarRings.push({ x, y, range, born });
  }

  /** Drops contacts and rings that have fully faded. */
  pruneRadar(fadeTicks: number): void {
    this.radarBlips = this.radarBlips.filter((b) => this.tick - b.born < fadeTicks);
    this.radarRings = this.radarRings.filter((r) => this.tick - r.born < RADAR_RING_TICKS);
  }

  readonly world = new World(GAME_COMPONENTS);
  readonly blueprints = new BlueprintRegistry();
  terrain = new Terrain(1, 1);
  myId = -1;
  seed = 0;
  tick = 0;
  tickRate = 10;
  /** The common pool (all own silos) and its capacity. */
  pool = 0;
  poolCapacity = 0;
  /** Program source per own class (sent only to the owner). */
  readonly programs = new Map<number, string>();
  /** The HQ pod coming down at the start (or a dev drop); orders are held until the server tick passes its `unlock`. Null otherwise. */
  drop: DropState | null = null;
  /** The pod is still landing and unloading: the player cannot select, order or place yet. */
  get inputLocked(): boolean {
    return this.sceneOn || (this.drop !== null && this.tick < this.drop.unlock);
  }
  /** A mission cutscene is on (`sceneView.ts` sets it from `missionState`): orders and the interface are locked. */
  sceneOn = false;
  /** The level's part limits for the player (a campaign mission); undefined means every part. Set from `welcome`. */
  partLimits: { readonly chassis?: ReadonlySet<string>; readonly modules?: ReadonlySet<string>; readonly counts?: Readonly<Record<string, number>>; readonly designs?: number } | undefined;
  /** Points of interest the mission marked (`missionState`): drawn above the fog until the server says they are gone. */
  pois: readonly Poi[] = [];
  /** Highlights and arrows the mission put on the map (`missionState`). */
  overlays: readonly OverlayInfo[] = [];
  /** Units and buildings that matter in the mission, with the name shown under each (`missionState`). */
  unitNames: readonly UnitName[] = [];
  /** Own units' task queues: entity -> [type, x, y, targetEntity, ...]. */
  readonly tasks = new Map<number, number[]>();
  /** The next waypoints of own units on the move (sent by the server as they change), for drawing them while a tick is late. */
  private readonly routes = new Map<number, UnitRoute>();
  /** The last two CPU profile answers per own unit (cumulative counters at a server tick), so the panel can show rates. */
  readonly cpuProfiles = new Map<number, { readonly now: { tick: number; profile: CpuProfile | null }; readonly before?: { tick: number; profile: CpuProfile | null } }>();
  /** Power links as entity pairs. */
  links: [number, number][] = [];
  /** Links with a known flow direction (networks with a generator or storage). */
  flows: PowerFlow[] = [];
  /** Every known building as a power node (footprint and link reach). */
  powerNodes: PowerNode[] = [];
  /** Bumped when buildings (footprints, links) change, so the renderer can redraw. */
  structureVersion = 0;
  /** Radar contacts (sub-tile units) and the tick each was found; the renderer fades them out. */
  radarBlips: { x: number; y: number; owner: number; structure: boolean; blueprint: number; born: number }[] = [];
  /** The expanding ring of each recent pulse. */
  radarRings: { x: number; y: number; range: number; born: number }[] = [];
  /** Own power networks (owner-only reports from the server). */
  networks: NetworkInfo[] = [];
  /** True while the Power meter is hovered: the renderer labels own buildings with their supply/load. */
  showPowerLabels = false;
  /** Whether the server filters by vision (fog of war). */
  fog = false;
  /** Watching the whole map without playing (after defeat or resigning). */
  spectating = false;
  /** Spectator vision: the player whose sight (and team's) is shown, or -1 for every player's at once. */
  watching = -1;
  /** Spectator camera: 'free' is the player's own panning, 'combat' follows the fighting. */
  spectatorCamera: 'free' | 'combat' = 'free';
  /** Recent damage seen anywhere, for the follow-combat camera. */
  readonly combat = new CombatLog();
  /** The match has not started: the waiting room is up and nothing can be ordered. */
  inLobby = false;
  /** Out of forces while the match goes on, until they spectate or leave. */
  defeated = false;
  /** Per tile: 2 = in view now, 1 = seen before, 0 = never seen. Updated by updateVision(). */
  vision = new Uint8Array(0);
  visionVersion = 0;
  /** Tick of the last health loss seen on any visible unit or building (-Infinity: none yet). */
  lastCombatTick = -Infinity;
  private readonly lastHp = new Map<number, number>();

  private readonly unit = this.world.store(Unit);
  private readonly modules = this.world.store(Modules);
  private readonly health = this.world.store(Health);
  private readonly position = this.world.store(Position);
  private readonly construction = this.world.store(Construction);
  private readonly drone = this.world.store(Drone);
  private readonly features = this.world.store(Feature);
  /** Per steam vent: how it is covered (VentCover), kept up to date with the buildings. */
  readonly ventCover = new Map<number, number>();
  private readonly buttonCache = new Map<number, { source: string; buttons: readonly ProgramButton[] }>();

  /** Buttons declared by an own class's program (compiled locally from the source the server sent). */
  buttonsOf(blueprint: number): readonly ProgramButton[] {
    const source = this.programs.get(blueprint);
    if (!source) return [];
    const cached = this.buttonCache.get(blueprint);
    if (cached?.source === source) return cached.buttons;
    let buttons: readonly ProgramButton[] = [];
    try {
      buttons = compileUnitProgram(source).buttons;
    } catch {
      // The server only accepts programs that compile; ignore anything else.
    }
    this.buttonCache.set(blueprint, { source, buttons });
    return buttons;
  }

  private readonly controlCache = new Map<number, { source: string; controls: readonly ProgramControl[] }>();
  /** Last reported value of each control of an own unit's program (by entity, in the order its class declares them). */
  readonly controlValues = new Map<number, number[]>();

  /** Sliders and toggles declared by an own class's program (compiled locally, like its buttons). */
  controlsOf(blueprint: number): readonly ProgramControl[] {
    const source = this.programs.get(blueprint);
    if (!source) return [];
    const cached = this.controlCache.get(blueprint);
    if (cached?.source === source) return cached.controls;
    let controls: readonly ProgramControl[] = [];
    try {
      controls = compileUnitProgram(source).controls;
    } catch {
      // The server only accepts programs that compile; ignore anything else.
    }
    this.controlCache.set(blueprint, { source, controls });
    return controls;
  }

  /** The server's answer to a controlValues request: [entity, value, value, ...] per unit. */
  applyControlValues(values: readonly (readonly number[])[]): void {
    for (const [e, ...v] of values) this.controlValues.set(e, v);
  }

  stats(e: number): BlueprintStats | undefined {
    if (!this.unit.has(e)) return undefined;
    const bp = this.blueprints.get(this.unit.f.blueprint[e]);
    return bp ? statsFor(bp, this.modules.has(e) ? (this.modules.f.off[e] | this.modules.f.broken[e] | this.modules.f.ion[e]) >>> 0 : 0) : undefined;
  }

  isStructure(e: number): boolean {
    return this.stats(e)?.structure ?? false;
  }

  isSite(e: number): boolean {
    return this.construction.has(e);
  }

  /** A drone in flight: not a player unit (cannot be selected or commanded, and is not counted). */
  isDrone(e: number): boolean {
    return this.drone.has(e);
  }

  /** One of the player's own units or buildings (drones are the carrier's ammunition, not units: they are never "mine" to select). */
  isMine(e: number): boolean {
    return this.unit.has(e) && this.unit.f.owner[e] === this.myId && !this.drone.has(e);
  }

  footprint(e: number): { x: number; y: number; size: number } {
    const size = this.stats(e)?.footprint ?? 1;
    const pos = this.world.store(Position);
    return { x: Math.round(pos.f.x[e] / TILE - size / 2), y: Math.round(pos.f.y[e] / TILE - size / 2), size };
  }

  /** How many steam vents lie under building `e` (its footprint, shape included). */
  ventsUnder(e: number): number {
    const s = this.stats(e);
    if (!s?.structure) return 0;
    const f = this.footprint(e);
    const pos = this.world.store(Position);
    let count = 0;
    for (const v of this.features.dense) {
      if (this.features.f.kind[v] !== FeatureKind.Vent) continue;
      const x = Math.floor(pos.f.x[v] / TILE) - f.x;
      const y = Math.floor(pos.f.y[v] / TILE) - f.y;
      if (x >= 0 && y >= 0 && x < f.size && y < f.size && (!s.shape || s.shape[y][x] === 'X')) count++;
    }
    return count;
  }

  /** How a steam vent at tile (x, y) is covered by the buildings in `nodes`. */
  private coverOf(x: number, y: number, nodes: readonly PowerNode[]): number {
    let cover: number = VentCover.Open;
    for (const n of nodes) {
      if (x < n.x || y < n.y || x >= n.x + n.size || y >= n.y + n.size) continue;
      const s = this.stats(n.e);
      if (s?.shape && s.shape[y - n.y][x - n.x] !== 'X') continue;
      if (n.site) cover = Math.max(cover, VentCover.Site);
      else cover = Math.max(cover, s && s.steam > 0 ? VentCover.Tapped : VentCover.Plugged);
    }
    return cover;
  }

  /** Dev tools: sunlight / wind fixed at a level 0..100 (-1: natural). */
  devSun = -1;
  devWind = -1;
  /** The weather (as the server's): the natural mix for the tick, unless the dev tools forced or scaled it (`setSky`). */
  private readonly skies = new Weather();

  /** Most units this player may own: the game's limit, or lower when the level says so (`welcome`, `settings`). */
  unitCap: number = MAX_UNITS_PER_PLAYER;

  /** The tick to read the time of day from (the level's start time, or held when its day cycle is stopped). */
  get dayTick(): number {
    return this.skies.dayTick(this.tick);
  }

  /** The level's limits on weather, wind and sunlight (campaign missions); none for ordinary matches. */
  setClimate(climate?: Climate): void {
    this.skies.setClimate(climate);
  }

  /** Dev tools: force a `Sky` (-1: natural) and scale all weather 0..100 (-1: full); it slides from what is showing. */
  setSky(sky: number, intensity: number, changeSeconds: number): void {
    this.skies.setDev(sky, intensity, this.tick, changeSeconds < 0 ? -1 : changeSeconds * TICK_RATE);
  }

  /** Dev tools: the sky forced to a `Sky` (-1: natural). */
  get devSky(): number {
    return this.skies.forced;
  }

  /** The weather now: the mix of each `Sky` and what it does (see `Weather`). */
  get weather(): Weather {
    this.skies.update(this.seed, this.tick);
    return this.skies;
  }

  get daylight(): number {
    return this.devSun >= 0 ? this.devSun : this.skies.sunAt(this.tick);
  }

  /** Wind 0..100, lifted to the weather's floor and held to its ceiling (as `Simulation.windNow`). */
  get wind(): number {
    return this.devWind >= 0 ? this.devWind : this.weather.windy(wind(this.seed, this.tick));
  }

  /** Sunlight that solar panels get: daylight scaled and capped by the weather (as `Simulation.solarNow`; above 100 in a heatwave). */
  get solar(): number {
    return this.devSun >= 0 ? this.devSun : this.weather.solar(this.skies.sunAt(this.tick));
  }

  /** The `Sky` with the most weight now (Dry if none), and how strongly the weather is felt 0..100. */
  get sky(): number {
    return this.weather.kind;
  }

  get skyStrength(): number {
    return this.weather.strength;
  }

  /** Haze 0..100 (mist, dust and the like), which shrinks sight. */
  get haze(): number {
    return this.weather.haze;
  }

  /** Is this tile in view right now (always, without fog of war)? Used to show things only where the player can see. */
  tileVisible(tx: number, ty: number): boolean {
    if (!this.fog) return true;
    const { width, height } = this.terrain;
    return tx >= 0 && ty >= 0 && tx < width && ty < height && this.vision[ty * width + tx] === 2;
  }

  /** Team of each player seen on the scoreboard (kept when a player drops out, so an away ally's units still lend vision). */
  private readonly teamOf = new Map<number, number>();
  private allySet: ReadonlySet<number> | undefined;

  setTeams(players: readonly { id: number; team?: number }[]): void {
    for (const p of players) if (p.team !== undefined) this.teamOf.set(p.id, p.team);
    this.allySet = undefined;
  }

  /** Me and everyone on my team: the owners whose units lend vision (as on the server). */
  private viewOwners(): ReadonlySet<number> {
    if (this.spectating) return this.spectatorOwners();
    if (!this.allySet) {
      const mine = this.teamOf.get(this.myId);
      const set = new Set<number>([this.myId]);
      if (mine !== undefined) for (const [id, t] of this.teamOf) if (t === mine) set.add(id);
      this.allySet = set;
    }
    return this.allySet;
  }

  private readonly watched = new Set<number>();

  /** Spectator: shows the sight of one player (and their team), or of every player with -1. What was seen through another view is forgotten. */
  setWatching(id: number): void {
    this.watching = id;
    this.vision.fill(0);
    this.updateVision();
  }

  /** A spectator's view: every player's units lend vision (the neutrals do not), or only those of `watching` and their team. */
  private spectatorOwners(): ReadonlySet<number> {
    const set = this.watched;
    set.clear();
    if (this.watching >= 0) {
      set.add(this.watching);
      const team = this.teamOf.get(this.watching);
      if (team !== undefined) for (const [id, t] of this.teamOf) if (t === team) set.add(id);
      return set;
    }
    for (const e of this.unit.dense) if (this.unit.f.owner[e] !== NEUTRAL) set.add(this.unit.f.owner[e]);
    return set;
  }

  /** Frames still to draw before the sight owed for the last tick is worked out (0: none is owed). */
  private visionDue = 0;

  /**
   * The sight for a tick just applied: worked out a frame later, so that it does not land in the frame that draws the
   * tick. At once after a snapshot or when there is none yet, as there would be a frame of the wrong fog otherwise.
   */
  deferVision(snapshot: boolean): void {
    if (snapshot || this.vision.length !== this.terrain.width * this.terrain.height) this.updateVision();
    else this.visionDue = 2;
  }

  /** Called at the start of every frame drawn. */
  visionFrame(): void {
    if (this.visionDue > 0 && --this.visionDue === 0) this.updateVision();
  }

  /**
   * Before the next tick is applied: works out any sight still owed, from the world it belongs to. A hidden tab draws
   * no frames, and what was seen in each tick must still be remembered.
   */
  flushVision(): void {
    if (this.visionDue > 0) this.updateVision();
  }

  /** Recomputes which tiles own units and buildings can see (same rule the server uses). */
  updateVision(): void {
    this.visionDue = 0;
    const { width, height } = this.terrain;
    if (this.vision.length !== width * height) this.vision = new Uint8Array(width * height);
    const v = this.vision;
    for (let i = 0; i < v.length; i++) if (v[i] === 2) v[i] = 1;
    // Rock and buildings block sight, the same rule the server filters by.
    const grid = VisionGrid.of(this.terrain);
    grid.begin();
    grid.add(this.terrain, viewersOf(this.world, this.viewOwners(), (e) => this.stats(e), undefined, this.daylight, this.haze));
    for (let i = 0; i < v.length; i++) if (grid.stamp[i] === grid.gen) v[i] = 2;
    this.visionVersion++;
    // A ghost of a radar contact vanishes once the fog is pushed back over its tile: the real thing is shown there now.
    if (this.fog && this.radarBlips.length > 0) {
      let kept = 0;
      for (const b of this.radarBlips) {
        const tx = Math.floor(b.x / TILE);
        const ty = Math.floor(b.y / TILE);
        if (tx >= 0 && ty >= 0 && tx < width && ty < height && v[ty * width + tx] === 2) continue;
        this.radarBlips[kept++] = b;
      }
      this.radarBlips.length = kept;
    }
  }

  /** Own mobile units (buildings and construction sites don't count towards the unit cap). */
  ownUnitCount(): number {
    let n = 0;
    for (const e of this.unit.dense) if (this.unit.f.owner[e] === this.myId && !this.stats(e)?.structure && !this.drone.has(e)) n++;
    return n;
  }

  /** Own construction sites in progress (the server caps them at `MAX_SITES_PER_PLAYER`). */
  ownSiteCount(): number {
    let n = 0;
    for (const e of this.construction.dense) if (this.unit.f.owner[e] === this.myId) n++;
    return n;
  }

  /** Whether a building with its top-left on tile (x, y) is on explored ground, or in own vision now (the server's placement rule). */
  canPlaceInVision(x: number, y: number, size: number): boolean {
    if (!this.fog) return true;
    const { width, height } = this.terrain;
    const cx = Math.floor(x + size / 2);
    const cy = Math.floor(y + size / 2);
    if (cx >= 0 && cy >= 0 && cx < width && cy < height && this.vision[cy * width + cx] > 0) return true;
    const viewers = viewersOf(this.world, this.viewOwners(), (e) => this.stats(e), (e) => this.isSite(e), this.daylight, this.haze);
    return inSight(this.terrain, viewers, (x + size / 2) * TILE, (y + size / 2) * TILE);
  }

  /**
   * The own buildings a building placed at (x, y) would link to: the same rule
   * (`gap` within either side's reach) the server uses for power networks.
   */
  linksFor(x: number, y: number, size: number, reach: number): number[] {
    const node: PowerNode = { e: -1, owner: this.myId, x, y, size, reach };
    return this.powerNodes.filter((n) => n.owner === this.myId && gap(node, n) <= Math.max(reach, n.reach)).map((n) => n.e);
  }

  /** The own power network a building belongs to. */
  networkOf(e: number): NetworkInfo | undefined {
    return this.networks.find((n) => n.members.includes(e));
  }

  /** Called on every (re)welcome: owner-only data is about to be resent. */
  resetSession(): void {
    this.drop = null;
    this.sceneOn = false;
    this.tasks.clear();
    this.routes.clear();
    this.cpuProfiles.clear();
    this.controlValues.clear();
    this.lastHp.clear();
    this.combat.clear();
    this.watching = -1;
    this.spectatorCamera = 'free';
    this.programs.clear();
    this.allySet = undefined;
    this.setNetworks([]);
  }

  applyTasks(updates: number[][]): void {
    for (const [e, ...queue] of updates) this.tasks.set(e, queue);
  }

  applyRoutes(updates: number[][]): void {
    for (const [e, more, ...points] of updates) {
      if (points.length >= 2) this.routes.set(e, { points, more: more === 1 });
      else this.routes.delete(e);
    }
  }

  /** An own ground unit's route, null when it has none; undefined for units whose routes the server does not tell. */
  routeOf(e: number): UnitRoute | null | undefined {
    if (this.spectating || this.unit.f.owner[e] !== this.myId) return undefined;
    return this.routes.get(e) ?? null;
  }

  applyCpuProfile(unit: number, tick: number, profile: CpuProfile | null): void {
    const have = this.cpuProfiles.get(unit);
    // A new program (or a unit that reused the slot) starts its counters again: forget the old answer.
    const same = have?.now.profile && profile && have.now.profile.handlers.length === profile.handlers.length && have.now.tick < tick;
    this.cpuProfiles.set(unit, { now: { tick, profile }, before: same ? have!.now : undefined });
  }

  /** Call after applying a tick, before world.flush(): updates occupancy and links if buildings changed. */
  afterTick(): void {
    for (const e of this.world.despawned) {
      this.tasks.delete(e);
      this.routes.delete(e);
      this.cpuProfiles.delete(e);
      this.lastHp.delete(e);
    }
    // Anything in view losing health means a fight is going on (repairs and growth are not).
    for (const e of this.health.changed) {
      const hp = this.health.f.hp[e];
      const before = this.lastHp.get(e);
      if (before !== undefined && hp < before) {
        this.lastCombatTick = this.tick;
        if (this.spectating && this.position.has(e)) this.combat.record(this.position.f.x[e] / TILE, this.position.f.y[e] / TILE, before - hp, this.tick);
      }
      this.lastHp.set(e, hp);
    }
    const changed =
      this.world.despawned.length > 0 ||
      this.construction.removed.length > 0 ||
      this.unit.changed.some((e) => this.isStructure(e)) ||
      this.modules.changed.some((e) => this.isStructure(e)) ||
      this.features.changed.length > 0;
    if (changed) this.refreshStructures();
  }

  /** Blueprint info can arrive after the buildings themselves. */
  refreshStructures(): void {
    this.terrain.clearOccupancy();
    const nodes: PowerNode[] = [];
    for (const e of [...this.unit.dense].sort((a, b) => a - b)) {
      const s = this.stats(e);
      if (!s?.structure) continue;
      const f = this.footprint(e);
      this.terrain.occupy(f.x, f.y, f.size, 1, s.shape);
      nodes.push({ e, owner: this.unit.f.owner[e], x: f.x, y: f.y, size: f.size, reach: s.linkRange, site: this.isSite(e) });
    }
    this.ventCover.clear();
    const pos = this.world.store(Position);
    for (const v of this.features.dense) {
      const kind = this.features.f.kind[v];
      const at = featureTile(kind, pos.f.x[v], pos.f.y[v]);
      if (FEATURES[kind]?.solid) this.terrain.occupy(at.x, at.y, at.size, 1);
      else if (kind === FeatureKind.Vent) this.ventCover.set(v, this.coverOf(at.x, at.y, nodes));
    }
    this.powerNodes = nodes;
    this.links = powerLinks(nodes).map(([i, j]) => [nodes[i].e, nodes[j].e]);
    this.flows = this.orientFlows(nodes.map((n) => n.e));
    this.structureVersion++;
  }

  /** New owner-only network reports: they carry the energy each building moved. */
  setNetworks(list: NetworkInfo[]): void {
    this.networks = list;
    this.flows = this.orientFlows(this.powerNodes.map((n) => n.e));
  }

  /**
   * Orients each link away from the nearest source: generators, or (in networks
   * without generators) storage. Breadth-first distance from the sources decides
   * which end is "upstream"; links between equally distant buildings get no dots.
   */
  private orientFlows(buildings: number[]): PowerFlow[] {
    const neighbours = new Map<number, number[]>();
    for (const e of buildings) neighbours.set(e, []);
    for (const [a, b] of this.links) {
      neighbours.get(a)!.push(b);
      neighbours.get(b)!.push(a);
    }
    const working = (e: number) => !this.isSite(e);
    const isGenerator = (e: number) => working(e) && (this.stats(e)!.caps & Caps.Generator) !== 0;
    const isStorage = (e: number) => working(e) && (this.stats(e)!.caps & Caps.Storage) !== 0;

    // Group into networks, then pick each network's sources.
    const distance = new Map<number, number>();
    const seen = new Set<number>();
    for (const start of buildings) {
      if (seen.has(start)) continue;
      const members: number[] = [];
      const stack = [start];
      seen.add(start);
      while (stack.length) {
        const e = stack.pop()!;
        members.push(e);
        for (const n of neighbours.get(e)!) if (!seen.has(n)) (seen.add(n), stack.push(n));
      }
      let sources = members.filter(isGenerator);
      if (!sources.length) sources = members.filter(isStorage);
      const queue = [...sources];
      for (const s of sources) distance.set(s, 0);
      while (queue.length) {
        const e = queue.shift()!;
        for (const n of neighbours.get(e)!) {
          if (distance.has(n)) continue;
          distance.set(n, distance.get(e)! + 1);
          queue.push(n);
        }
      }
    }

    const flows: PowerFlow[] = [];
    const measured = new Set<number>();
    for (const net of this.networks) {
      if (net.members.every((e) => neighbours.has(e))) {
        flows.push(...measureFlows(net, neighbours));
        for (const e of net.members) measured.add(e);
      }
    }
    for (const [a, b] of this.links) {
      if (measured.has(a)) continue;
      const da = distance.get(a);
      const db = distance.get(b);
      if (da === undefined || db === undefined || da === db) continue;
      flows.push(da < db ? { from: a, to: b, amount: null } : { from: b, to: a, amount: null });
    }
    return flows;
  }
}

/**
 * Energy over each link of an own network, from what each member took (positive)
 * or gave (negative) last tick. Power is routed back towards the givers along
 * shortest paths: each building's draw, plus whatever it passes on, is split
 * evenly between its neighbours one step closer to a giver.
 */
export function measureFlows(net: Pick<NetworkInfo, 'members' | 'flow'>, neighbours: ReadonlyMap<number, readonly number[]>): PowerFlow[] {
  const inNet = new Set(net.members);
  const sources = net.members.filter((_, i) => (net.flow[i] ?? 0) < 0);
  if (!sources.length) return [];
  const distance = new Map<number, number>(sources.map((e) => [e, 0]));
  const order = [...sources];
  for (let k = 0; k < order.length; k++) {
    const e = order[k];
    for (const n of neighbours.get(e) ?? []) {
      if (!inNet.has(n) || distance.has(n)) continue;
      distance.set(n, distance.get(e)! + 1);
      order.push(n);
    }
  }
  const carry = new Map<number, number>(net.members.map((e, i) => [e, Math.max(0, net.flow[i] ?? 0)]));
  const flows: PowerFlow[] = [];
  // Furthest first, so each building knows everything it passes on before splitting it.
  for (let k = order.length - 1; k >= 0; k--) {
    const e = order[k];
    const d = distance.get(e)!;
    if (d === 0) continue;
    const amount = carry.get(e)!;
    const parents = (neighbours.get(e) ?? []).filter((n) => distance.get(n) === d - 1);
    for (const p of parents) {
      flows.push({ from: p, to: e, amount: amount / parents.length });
      carry.set(p, carry.get(p)! + amount / parents.length);
    }
  }
  return flows;
}
