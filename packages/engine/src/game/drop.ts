import type { Blueprint } from './blueprint';
import { BASE_LAYOUT, BASE_UNITS, BUILDER_CLASS, DRONE_PRESETS, HQ_CLASS, PYLON_CLASS, SMALL_STORAGE_CLASS, SOLAR_CLASS, STARTER_CLASSES, WIND_CLASS, type ClassTemplate } from './content';
import { defineClass, flip, nearestResource, type Corner } from './map';
import type { Simulation } from './simulation';
import { TILE } from './parts';

/**
 * The drop-in start: instead of a ready-made base, the HQ is flown in on a cargo pod, and its Builder, Harvesters and
 * Scouts walk out of it. The Builder carries the starting base as a queue of construction sites, and the HQ lands with
 * the matter that base costs (plus a small margin). The pod also lands its battery pack, the Small Energy Storage, already
 * charged as in the old layout: building the rest takes about 2250 energy, far more than the HQ holds, and without a
 * charged store a dark, windless start could stall with a half-built Solar Array. Everything is counted in ticks from the moment the drop is scheduled, so it is the
 * same on every run; the client only draws it (see `DropInfo`).
 */

/** Ticks until the HQ is set down (the client draws the pod's descent over this time). */
export const DROP_LAND_TICKS = 30;
/** Ticks after landing until the hatch opens and the units come out. */
export const DROP_DEPLOY_TICKS = 12;
/** Ticks after landing until the player may give orders again. */
export const DROP_UNLOCK_TICKS = 30;

/** Built first: the generators. Everything else follows from the HQ outwards, so the pylon links the outpost's pad before it is started. */
const POWER_FIRST: readonly ClassTemplate[] = [SOLAR_CLASS, WIND_CLASS];

/** What lands with the pod, ready built, instead of being queued on the Builder. */
const LANDS_WITH_POD: readonly ClassTemplate[] = [HQ_CLASS, SMALL_STORAGE_CLASS];

/** Where a drop is, what it is made of, and when each part happens (server ticks). */
export interface DropPlan {
  readonly owner: number;
  readonly corner: Corner;
  /** Top-left tile of the HQ and its footprint, in tiles (where the pod comes down). */
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly start: number;
  readonly land: number;
  readonly deploy: number;
  readonly unlock: number;
  landed: boolean;
  deployed: boolean;
  readonly classes: ReadonlyMap<ClassTemplate, Blueprint>;
}

const tileOf = (corner: Corner, entry: { x: number; y: number }, size: number, width: number, height: number): [number, number] => [
  flip(corner.flipX, entry.x, size, width) + (corner.offsetX ?? 0),
  flip(corner.flipY, entry.y, size, height) + (corner.offsetY ?? 0),
];

/** The share on top of the base's cost that the HQ lands with, so the last point of a building is never short. */
export const DROP_MATTER_MARGIN = 0.1;

/** The matter the Builder's queue costs, with a small margin: what the HQ lands with. */
export function dropResources(classes: ReadonlyMap<ClassTemplate, Blueprint>): number {
  let sum = 0;
  for (const entry of BASE_LAYOUT) if (!LANDS_WITH_POD.includes(entry.cls)) sum += classes.get(entry.cls)!.stats.cost;
  return Math.ceil((sum * (1 + DROP_MATTER_MARGIN)) / 10) * 10;
}

/**
 * Defines the starter classes for `owner` and schedules the drop of their HQ in `corner`. Nothing is on the map until
 * the pod lands. Returns the classes (like `setUpPlayer`) and the plan.
 */
export function scheduleDrop(sim: Simulation, owner: number, corner: Corner): { classes: Blueprint[]; plan: DropPlan } {
  const { width, height } = sim.config;
  const classes = new Map<ClassTemplate, Blueprint>();
  // A repeat drop (the dev tools) reuses the player's classes instead of defining a second set.
  const mine = sim.blueprints.ownedBy(owner).filter((b) => !b.retired);
  for (const c of STARTER_CLASSES) classes.set(c, mine.find((b) => b.name === c.name) ?? defineClass(sim, owner, c));
  for (const c of DRONE_PRESETS) if (!mine.some((b) => b.name === c.name)) defineClass(sim, owner, c);
  const hq = BASE_LAYOUT.find((e) => e.cls === HQ_CLASS)!;
  const size = classes.get(HQ_CLASS)!.stats.footprint;
  const [x, y] = tileOf(corner, hq, size, width, height);
  const plan: DropPlan = {
    owner,
    corner,
    x,
    y,
    size,
    start: sim.tick,
    land: sim.tick + DROP_LAND_TICKS,
    deploy: sim.tick + DROP_LAND_TICKS + DROP_DEPLOY_TICKS,
    unlock: sim.tick + DROP_LAND_TICKS + DROP_UNLOCK_TICKS,
    landed: false,
    deployed: false,
    classes,
  };
  sim.drops.push(plan);
  return { classes: [...classes.values()], plan };
}

/** Runs the drops in progress: lands the HQ, then deploys the units and gives the Builder its queue. */
export function dropSystem(sim: Simulation): void {
  if (sim.drops.length === 0) return;
  const { width, height } = sim.config;
  for (const plan of sim.drops) {
    if (!plan.landed && sim.tick >= plan.land) {
      plan.landed = true;
      const hq = plan.classes.get(HQ_CLASS)!;
      sim.spawnStructure(hq, plan.x, plan.y, 1);
      for (const entry of BASE_LAYOUT) {
        if (entry.cls === HQ_CLASS || !LANDS_WITH_POD.includes(entry.cls)) continue;
        const bp = plan.classes.get(entry.cls)!;
        const [x, y] = tileOf(plan.corner, entry, bp.stats.footprint, width, height);
        try {
          sim.spawnStructure(bp, x, y, entry.energy ?? 1);
        } catch {
          // No room for it on this ground: the player builds one themselves.
        }
      }
      let left = dropResources(plan.classes);
      for (const b of sim.stockpile.dense) if (sim.unit.f.owner[b] === plan.owner) left -= sim.addStock(b, left);
    }
    if (plan.landed && !plan.deployed && sim.tick >= plan.deploy) {
      plan.deployed = true;
      let builder = -1;
      for (const group of BASE_UNITS) {
        const bp = plan.classes.get(group.cls)!;
        for (let i = 0; i < group.count; i++) {
          const [x, y] = tileOf(plan.corner, { x: group.x + i, y: group.y }, 1, width, height);
          const e = sim.spawnUnit(bp, x * TILE + TILE / 2, y * TILE + TILE / 2);
          if (group.cls === BUILDER_CLASS) builder = e;
          else if (bp.stats.cargo > 0) {
            const field = nearestResource(sim, e);
            if (field >= 0) sim.issueOrder(plan.owner, e, 0, 0, field, false, false);
          }
        }
      }
      if (builder >= 0) queueStarterBase(sim, plan, builder);
    }
  }
  // Finished drops are forgotten once the lock is over.
  for (let i = sim.drops.length - 1; i >= 0; i--) if (sim.drops[i].deployed && sim.tick >= sim.drops[i].unlock) sim.drops.splice(i, 1);
}

/** Places every starting building (but the HQ) as a construction site and queues them all on the Builder. */
function queueStarterBase(sim: Simulation, plan: DropPlan, builder: number): void {
  const { width, height } = sim.config;
  const hq = BASE_LAYOUT.find((e) => e.cls === HQ_CLASS)!;
  const rank = (e: { cls: ClassTemplate; x: number; y: number }) => (POWER_FIRST.includes(e.cls) ? 0 : 1000) + Math.hypot(e.x - hq.x, e.y - hq.y);
  const entries = BASE_LAYOUT.filter((e) => !LANDS_WITH_POD.includes(e.cls)).sort((a, b) => rank(a) - rank(b));
  let first = true;
  // The pod's planners have surveyed the whole site, so unexplored ground is no reason to refuse a placement here.
  const vision = sim.requirePlacementVision;
  sim.requirePlacementVision = false;
  for (const entry of entries) {
    const bp = plan.classes.get(entry.cls)!;
    const [x, y] = tileOf(plan.corner, entry, bp.stats.footprint, width, height);
    try {
      sim.starterSites.add(sim.placeBlueprint(plan.owner, bp.id, x, y, [builder], !first));
      first = false;
    } catch {
      // Ground that turned out to be blocked: that building is left for the player to place.
    }
  }
  sim.requirePlacementVision = vision;
}

/** The drop `owner` is waiting on, if any: orders are locked from its scheduling until `unlock`. */
export function dropOf(sim: Simulation, owner: number): DropPlan | undefined {
  return sim.drops.find((p) => p.owner === owner);
}

/** Schedules a drop whose HQ has its top-left tile at (x, y) (the dev tools); the rest of the base follows the usual layout round it. */
export function scheduleDropAt(sim: Simulation, owner: number, x: number, y: number): { classes: Blueprint[]; plan: DropPlan } {
  const hq = BASE_LAYOUT.find((e) => e.cls === HQ_CLASS)!;
  return scheduleDrop(sim, owner, { flipX: false, flipY: false, offsetX: x - hq.x, offsetY: y - hq.y });
}

/** Stops the drops of `owners` that have not finished (they left before the pod landed). */
export function cancelDrops(sim: Simulation, ...owners: (number | undefined)[]): void {
  for (let i = sim.drops.length - 1; i >= 0; i--) if (owners.includes(sim.drops[i].owner)) sim.drops.splice(i, 1);
}
