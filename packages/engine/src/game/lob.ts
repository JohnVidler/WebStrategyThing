import { SimEvent } from './events';
import {
  LOB_EDGE_PERCENT,
  LOB_MIN_TICKS,
  LOB_SCATTER,
  LOB_SPLASH_BASE,
  LOB_SPLASH_PER_DAMAGE,
  LOB_TILES_PER_TICK,
  TILE,
} from './rules';
import type { Simulation } from './simulation';
import type { ShellFlight } from './shell';
import type { BlueprintStats } from './blueprint';
import { inSight, viewersOf, type Viewer } from './vision';

/*
 * Lobbed artillery (mortar, howitzer). A lob is a Shell entity with `arc` above zero: instead of flying flat to the end of its range it
 * climbs and falls along a high arc to the spot the shooter aimed at, takes LOB_TILES_PER_TICK tiles a tick to get there, and bursts on
 * landing, hurting every enemy in the blast (less towards the edge). It flies over rock and straight through enemy shields; point defence
 * can still shoot it down (it is in the shell store), and a fast unit can walk out from under it, because it lands where the target was
 * when it was fired.
 *
 * It only fires at what its side can see: the target must be in the line of sight of the shooter's team now (a scout, a sensor, a building),
 * or have been shown by a radar pulse in the last LOB_RADAR_TICKS (a worse fix: twice the scatter).
 */

export interface LobFlight {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  age: number;
  total: number;
  /** Blast radius, sub-tile units. */
  splash: number;
}

const TAU = Math.PI * 2;
const quantise = (heading: number): number => Math.round((((heading % TAU) + TAU) % TAU) / TAU * 256) & 255;
/** The biggest building is 3x3: look this far past a radius to catch buildings by their edge. */
const REACH_PAD = 1.5 * TILE;

/** How the shooter's side knows where the target is: not at all, by radar pulse, or by sight. */
export const Spot = { None: 0, Radar: 1, Sight: 2 } as const;
export type Spot = (typeof Spot)[keyof typeof Spot];

let viewerSim: Simulation | null = null;
let viewerTick = -1;
const viewerCache = new Map<number, readonly Viewer[]>();

/** The viewers of `owner`'s whole team, worked out once per tick per team however many guns ask. */
function teamViewers(sim: Simulation, owner: number): readonly Viewer[] {
  if (viewerSim !== sim || viewerTick !== sim.tick) {
    viewerCache.clear();
    viewerSim = sim;
    viewerTick = sim.tick;
  }
  const team = sim.teams.get(owner);
  const key = team !== undefined ? -1 - team : owner;
  let viewers = viewerCache.get(key);
  if (!viewers) {
    const owners = new Set([owner]);
    if (team !== undefined) for (const [o, t] of sim.teams) if (t === team) owners.add(o);
    viewers = viewersOf(sim.world, owners, (e) => sim.stats(e), (e) => sim.isSite(e), sim.sunNow(), sim.hazeNow());
    viewerCache.set(key, viewers);
  }
  return viewers;
}

/** Whether shooter `e`'s side can aim at `t` now, and how well. */
export function spotTarget(sim: Simulation, e: number, t: number): Spot {
  const owner = sim.unit.f.owner[e];
  if (inSight(sim.terrain, teamViewers(sim, owner), sim.pos.f.x[t], sim.pos.f.y[t])) return Spot.Sight;
  const mark = sim.radarMarks.get(sim.world.handle(t));
  if (mark && mark.until >= sim.tick && sim.allied(mark.owner, owner)) return Spot.Radar;
  return Spot.None;
}

type LobStats = NonNullable<BlueprintStats['weapon']>;

const halfSize = (sim: Simulation, o: number): number => (sim.unit.has(o) ? (sim.stats(o).footprint * TILE) / 2 : 0);

/** Fires a lobbed shell from `e` at where `target` stands. The caller has already paid for it and checked `spot`. */
export function launchLob(sim: Simulation, e: number, target: number, w: LobStats, spot: Spot): number {
  const x = sim.pos.f.x[e];
  const y = sim.pos.f.y[e];
  const dist = Math.hypot(sim.pos.f.x[target] - x, sim.pos.f.y[target] - y);
  const scatter = dist * LOB_SCATTER * (spot === Spot.Radar ? 2 : 1);
  const angle = (sim.rng.int(3600) / 3600) * TAU;
  const radius = scatter * Math.sqrt(sim.rng.int(1001) / 1000);
  const x1 = Math.min(sim.widthSub - 1, Math.max(0, sim.pos.f.x[target] + Math.cos(angle) * radius));
  const y1 = Math.min(sim.heightSub - 1, Math.max(0, sim.pos.f.y[target] + Math.sin(angle) * radius));
  const owner = sim.unit.f.owner[e];
  const id = sim.world.create();
  sim.pos.add(id, { x: Math.round(x), y: Math.round(y) });
  sim.shell.add(id, { owner, size: Math.min(255, w.damage), heading: quantise(Math.atan2(y1 - y, x1 - x)), state: 0, arc: 1 });
  const flight: LobFlight = {
    x0: x,
    y0: y,
    x1,
    y1,
    age: 0,
    total: Math.max(LOB_MIN_TICKS, Math.ceil(Math.hypot(x1 - x, y1 - y) / TILE / LOB_TILES_PER_TICK)),
    splash: (LOB_SPLASH_BASE + LOB_SPLASH_PER_DAMAGE * w.damage) * TILE,
  };
  sim.shellFlights[id] = {
    x,
    y,
    vx: 0,
    vy: 0,
    left: 1,
    damage: w.damage,
    owner,
    src: sim.world.handle(e),
    aim: sim.firing.f.aim[e],
    height: 0,
    bounces: 0,
    ignore: -1,
    spent: false,
    lob: flight,
  };
  return id;
}

/** Moves a lobbed shell one tick along its arc, and bursts it on arrival. */
export function flyLob(sim: Simulation, e: number, f: ShellFlight & { lob: LobFlight }): void {
  const lob = f.lob;
  lob.age++;
  const t = Math.min(1, lob.age / lob.total);
  f.x = lob.x0 + (lob.x1 - lob.x0) * t;
  f.y = lob.y0 + (lob.y1 - lob.y0) * t;
  sim.pos.f.x[e] = Math.round(f.x);
  sim.pos.f.y[e] = Math.round(f.y);
  sim.pos.markChanged(e);
  if (lob.age < lob.total) {
    sim.shell.f.arc[e] = Math.max(1, Math.round(t * 255));
    sim.shell.markChanged(e);
    return;
  }
  // It lands: every enemy in the blast is hurt, most at the centre.
  sim.shell.f.arc[e] = 255;
  sim.shell.f.state[e] = 1;
  sim.shell.markChanged(e);
  f.spent = true;
  let hit = false;
  sim.spatial.forEachInRadius(f.x, f.y, lob.splash + REACH_PAD, (o) => {
    if (!sim.unit.has(o) || !sim.health.has(o) || sim.health.f.hp[o] <= 0 || sim.allied(sim.unit.f.owner[o], f.owner)) return;
    const reach = Math.max(0, Math.hypot(sim.pos.f.x[o] - f.x, sim.pos.f.y[o] - f.y) - halfSize(sim, o));
    if (reach > lob.splash) return;
    const share = 100 - ((100 - LOB_EDGE_PERCENT) * reach) / lob.splash;
    sim.damage(o, Math.max(1, Math.round((f.damage * share) / 100)), f.owner, f.aim, f.src);
    hit = true;
  });
  sim.emit(hit ? SimEvent.ShellHit : SimEvent.ShellLand, e, e);
}
