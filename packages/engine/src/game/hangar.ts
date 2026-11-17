import { SimEvent } from './events';
import {
  DRONE_BAY_CAPACITY,
  DRONE_BUILD_PERCENT,
  DRONE_DOCK_RANGE,
  DRONE_IDLE_RECALL_TICKS,
  DRONE_LAUNCH_GAP,
  DRONE_LOCK_HOLD,
  DRONE_LOW_ENERGY_PERCENT,
  DRONE_ORBIT_MAX,
  DRONE_ORBIT_MIN,
  DRONE_RANGE,
  DRONE_RECHARGE,
  DRONE_REPAIR,
  DRONE_SORTIE_TICKS,
  TILE,
} from './rules';
import type { Simulation } from './simulation';
import { isDroneDesign } from './blueprint';

/*
 * Drone bays: a bay is a weapon whose ammunition is drones. Every drone-bay module on a carrier is one bay (numbered from 0 in module order)
 * that holds DRONE_BAY_CAPACITY drones of ONE design, so a carrier can make as many designs as it has bays and hold bays x capacity drones.
 *
 * A script gives the carrier a target with `fire(h)` / `fire(h, n)` (see `engage`): while that lock is fresh (DRONE_LOCK_HOLD ticks) the
 * bays launch docked drones, up to `n` out at once (all of them when `n` is omitted). Drones are not units a player can use: a drone in flight
 * is an internal entity marked `Drone`, with no program, no orders, outside the unit cap and not selectable. It can be shot down (the bay
 * rebuilds it, paying matter from the carrier's cargo and energy from its battery). A docked drone is only a record (design, hit points,
 * energy), so it is invisible and costs the tick nothing.
 *
 * Drones swarm: each one circles the target on its own orbit (radius, phase, direction and rate come from its entity number and the tick, no
 * random numbers) and keeps moving while it shoots, so they scatter round the target instead of hovering. A drone goes home when the lock
 * has been gone for DRONE_IDLE_RECALL_TICKS, its sortie (DRONE_SORTIE_TICKS) is over, its energy is low, or the script recalls it; one
 * within DRONE_DOCK_RANGE of the carrier docks again (hit points and energy go back in the record) and is recharged and mended there.
 * If the carrier dies, docked drones die with it; drones out in the field stay until they are shot down or run dry.
 */

interface DockedDrone {
  bp: number;
  hp: number;
  energy: number;
}

interface OutDrone {
  /** Entity handle. */
  h: number;
  /** Tick it was launched. */
  start: number;
}

/** One drone-bay module. */
export interface BaySlot {
  /** Blueprint id of the design this bay builds, or -1. */
  droneClass: number;
  docked: DockedDrone[];
  out: OutDrone[];
  /** Build time spent in thousandths of a tick on the drone being built (-1 = nothing under way). */
  progress: number;
}

export interface Bay {
  slots: BaySlot[];
  /** Handle of the locked target, or -1. */
  target: number;
  /** Tick the lock was last refreshed (or the tick the carrier last had a lock). */
  lockTick: number;
  /** The most drones the script wants out at once. */
  want: number;
  recalling: boolean;
  nextLaunch: number;
}

export function addHangar(sim: Simulation, e: number): void {
  sim.bays.set(e, { slots: [], target: -1, lockTick: -1000000, want: 0, recalling: false, nextLaunch: 0 });
  sim.hangar.add(e, { docked: 0, capacity: 0, out: 0 });
}

/** How many working bays the unit has. */
export const bayCount = (sim: Simulation, e: number): number => sim.stats(e).hangar?.modules ?? 0;

export const bayCapacity = (sim: Simulation, e: number): number => bayCount(sim, e) * DRONE_BAY_CAPACITY;

/** The bay's slots, grown to the number of working bays (a slot is never dropped while it holds drones). */
function slotsOf(sim: Simulation, e: number, bay: Bay): BaySlot[] {
  const n = bayCount(sim, e);
  while (bay.slots.length < n) bay.slots.push({ droneClass: -1, docked: [], out: [], progress: -1 });
  return bay.slots;
}

/** Drones docked, out and capacity in one bay (`index` -1: all bays together). Zeros for a bay that is not there. */
export function bayCounts(sim: Simulation, e: number, index: number): { docked: number; out: number; capacity: number } {
  const bay = sim.bays.get(e);
  const r = { docked: 0, out: 0, capacity: 0 };
  if (!bay) return r;
  const slots = slotsOf(sim, e, bay);
  const n = bayCount(sim, e);
  for (let i = 0; i < n; i++) {
    if (index >= 0 && i !== index) continue;
    r.docked += slots[i].docked.length;
    r.out += slots[i].out.length;
    r.capacity += DRONE_BAY_CAPACITY;
  }
  return r;
}

/** Chooses the design bay `index` builds; it must be one of the owner's small (micro or light) mobile classes. Returns false if not. */
export function setDroneClass(sim: Simulation, e: number, index: number, name: string): boolean {
  const bay = sim.bays.get(e);
  const bp = sim.blueprints.find(sim.unit.f.owner[e], name);
  if (!bay || !bp || bp.retired || bp.stats.structure || bp.stats.size > 1) return false;
  if (!Number.isInteger(index) || index < 0 || index >= bayCount(sim, e)) return false;
  const slot = slotsOf(sim, e, bay)[index];
  if (slot.droneClass !== bp.id) slot.progress = -1;
  slot.droneClass = bp.id;
  return true;
}

/** Dev tool: fills every free place in every bay with its design (a Wasp where none is chosen), free of charge. Returns false if nothing could be filled. */
export function fillBay(sim: Simulation, e: number): boolean {
  const bay = sim.bays.get(e);
  if (!bay) return false;
  const slots = slotsOf(sim, e, bay);
  let any = false;
  for (let i = 0; i < bayCount(sim, e); i++) {
    const slot = slots[i];
    if (slot.droneClass < 0) setDroneClass(sim, e, i, 'Wasp');
    const bp = slot.droneClass >= 0 ? sim.blueprints.get(slot.droneClass) : undefined;
    if (!bp) continue;
    while (slot.docked.length + slot.out.length < DRONE_BAY_CAPACITY) slot.docked.push({ bp: bp.id, hp: bp.stats.hp, energy: bp.stats.energyCapacity });
    any = true;
  }
  return any;
}

/**
 * Locks target `t` on the carrier's bays (the script's `fire`): drones launch against it, at most `n` out at once. Returns 1 if the target is
 * in the drones' reach, else 0 (it is still locked, so drones are sent anyway when it comes near).
 */
export function engage(sim: Simulation, e: number, t: number, n: number): number {
  const bay = sim.bays.get(e);
  if (!bay || bayCount(sim, e) === 0 || t < 0 || t === e || !sim.health.has(t)) return 0;
  bay.target = sim.world.handle(t);
  bay.lockTick = sim.tick;
  bay.want = n > 0 ? Math.min(n, bayCapacity(sim, e)) : bayCapacity(sim, e);
  bay.recalling = false;
  return Math.hypot(sim.pos.f.x[t] - sim.pos.f.x[e], sim.pos.f.y[t] - sim.pos.f.y[e]) <= DRONE_RANGE ? 1 : 0;
}

/** Dev tool: sends drones at the nearest enemy within reach. Returns how many are docked or out, or 0 when there is no bay or no enemy. */
export function engageNearest(sim: Simulation, e: number): number {
  const bay = sim.bays.get(e);
  if (!bay || bayCount(sim, e) === 0) return 0;
  const owner = sim.unit.f.owner[e];
  let best = -1, bestD = Infinity;
  sim.spatial.forEachInRadius(sim.pos.f.x[e], sim.pos.f.y[e], DRONE_RANGE, (o) => {
    if (o === e || !sim.unit.has(o) || sim.drone.has(o) || sim.allied(sim.unit.f.owner[o], owner) || sim.health.f.hp[o] <= 0) return;
    const d = Math.hypot(sim.pos.f.x[o] - sim.pos.f.x[e], sim.pos.f.y[o] - sim.pos.f.y[e]);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  });
  if (best < 0) return 0;
  engage(sim, e, best, 0);
  const c = bayCounts(sim, e, -1);
  return c.docked + c.out;
}

/** Calls every launched drone home. Returns how many are out, or 0 without a working bay. */
export function recallDrones(sim: Simulation, e: number): number {
  const bay = sim.bays.get(e);
  if (!bay || bayCount(sim, e) === 0) return 0;
  bay.recalling = true;
  bay.target = -1;
  return bayCounts(sim, e, -1).out;
}

export function hangarSystem(sim: Simulation): void {
  if (sim.bays.size === 0) return;
  for (const [e, bay] of sim.bays) {
    if (sim.isSite(e)) continue;
    const n = bayCount(sim, e);
    const slots = slotsOf(sim, e, bay);
    let docked = 0, out = 0;
    // The target of the lock, if it still stands.
    let t = bay.target >= 0 ? sim.world.resolve(bay.target) : -1;
    if (t >= 0 && (!sim.health.has(t) || sim.health.f.hp[t] <= 0)) t = -1;
    if (t < 0) bay.target = -1;
    const locked = t >= 0 && sim.tick - bay.lockTick <= DRONE_LOCK_HOLD;
    const idle = !locked && sim.tick - bay.lockTick > DRONE_IDLE_RECALL_TICKS;
    let outNow = 0;
    for (let i = 0; i < n; i++) outNow += slots[i].out.length;
    for (let i = 0; i < n; i++) {
      const slot = slots[i];
      for (let k = slot.out.length - 1; k >= 0; k--) if (sim.world.resolve(slot.out[k].h) < 0) slot.out.splice(k, 1);
      build(sim, e, slot);
      for (const d of slot.docked) upkeep(sim, e, d);
    }
    if (locked && !bay.recalling && sim.tick >= bay.nextLaunch) {
      outNow = 0;
      for (let i = 0; i < n; i++) outNow += slots[i].out.length;
      if (outNow < bay.want) launchOne(sim, e, bay, slots, n, t);
    }
    for (let i = 0; i < n; i++) {
      const slot = slots[i];
      for (let k = slot.out.length - 1; k >= 0; k--) {
        const o = slot.out[k];
        const u = sim.world.resolve(o.h);
        const home = bay.recalling || idle || t < 0 || sim.tick - o.start > DRONE_SORTIE_TICKS || sim.energy.f.amount[u] * 100 < sim.stats(u).energyCapacity * DRONE_LOW_ENERGY_PERCENT;
        if (home) {
          if (flyHome(sim, e, u)) {
            slot.docked.push({ bp: sim.unit.f.blueprint[u], hp: sim.health.f.hp[u], energy: sim.energy.f.amount[u] });
            slot.out.splice(k, 1);
            sim.destroyEntity(u);
            sim.emit(SimEvent.DroneDock, e, e);
          }
        } else swarm(sim, u, t);
      }
      docked += slot.docked.length;
      out += slot.out.length;
    }
    if (bay.recalling && out === 0) bay.recalling = false;
    const cap = Math.min(255, n * DRONE_BAY_CAPACITY);
    if (sim.hangar.f.docked[e] !== Math.min(255, docked) || sim.hangar.f.capacity[e] !== cap || sim.hangar.f.out[e] !== Math.min(255, out)) {
      sim.hangar.f.docked[e] = Math.min(255, docked);
      sim.hangar.f.capacity[e] = cap;
      sim.hangar.f.out[e] = Math.min(255, out);
      sim.hangar.markChanged(e);
    }
  }
}

function build(sim: Simulation, e: number, slot: BaySlot): void {
  const bp = slot.droneClass >= 0 ? sim.blueprints.get(slot.droneClass) : undefined;
  if (!bp || bp.retired || bp.stats.size > 1 || slot.docked.length + slot.out.length >= DRONE_BAY_CAPACITY) {
    slot.progress = -1;
    return;
  }
  if (slot.progress < 0) {
    // Start a drone: its matter comes from the carrier's cargo and its energy from the battery, all at once.
    if (!sim.canSpendMatter(e, bp.stats.cost) || sim.energy.f.amount[e] < bp.stats.buildEnergy) return;
    sim.spendMatter(e, bp.stats.cost);
    sim.spend(e, bp.stats.buildEnergy);
    slot.progress = 0;
  }
  slot.progress += 1000;
  if (slot.progress >= bp.stats.buildTime * 10 * DRONE_BUILD_PERCENT) {
    slot.docked.push({ bp: bp.id, hp: bp.stats.hp, energy: bp.stats.energyCapacity });
    slot.progress = -1;
  }
}

function upkeep(sim: Simulation, e: number, d: DockedDrone): void {
  const bp = sim.blueprints.get(d.bp);
  if (!bp) return;
  const room = bp.stats.energyCapacity - d.energy;
  if (room > 0) {
    const give = Math.min(room, DRONE_RECHARGE);
    if (sim.spend(e, give)) d.energy += give;
  }
  if (d.hp < bp.stats.hp) d.hp = Math.min(bp.stats.hp, d.hp + DRONE_REPAIR);
}

/** Launches the next docked drone (bays in order, each drone from the fullest bay first), if the target is in reach. */
function launchOne(sim: Simulation, e: number, bay: Bay, slots: BaySlot[], n: number, t: number): void {
  if (Math.hypot(sim.pos.f.x[t] - sim.pos.f.x[e], sim.pos.f.y[t] - sim.pos.f.y[e]) > DRONE_RANGE) return;
  let pick = -1;
  for (let i = 0; i < n; i++) if (slots[i].docked.length > 0 && (pick < 0 || slots[i].docked.length > slots[pick].docked.length)) pick = i;
  if (pick < 0) return;
  const slot = slots[pick];
  const d = slot.docked.shift()!;
  const bp = sim.blueprints.get(d.bp);
  if (!bp) return;
  let outAll = 0;
  for (let i = 0; i < n; i++) outAll += slots[i].out.length;
  const side = outAll % 2 === 0 ? 1 : -1;
  const u = sim.spawnUnit(bp, sim.pos.f.x[e] + side * 0.6 * TILE, sim.pos.f.y[e] + 0.6 * TILE);
  sim.tally(bp.owner).createdUnits--; // drones are not units for the score
  sim.drone.add(u, { bay: pick });
  sim.health.f.hp[u] = d.hp;
  sim.health.markChanged(u);
  sim.energy.f.amount[u] = d.energy;
  slot.out.push({ h: sim.world.handle(u), start: sim.tick });
  sim.emit(SimEvent.DroneLaunch, e, u);
  bay.nextLaunch = sim.tick + DRONE_LAUNCH_GAP;
}

/** Moves a drone one step towards (gx, gy) at its own speed, turning freely (it is a flyer); returns the distance left. */
function step(sim: Simulation, u: number, gx: number, gy: number): number {
  const px = sim.pos.f.x[u], py = sim.pos.f.y[u];
  const dx = gx - px, dy = gy - py;
  const d = Math.hypot(dx, dy);
  const s = sim.stats(u);
  if (d > 0 && s.speed > 0 && sim.spend(u, s.motorUse)) {
    const v = Math.min(s.speed, d);
    sim.pos.f.x[u] = Math.max(0, Math.min(sim.widthSub, Math.round(px + (dx * v) / d)));
    sim.pos.f.y[u] = Math.max(0, Math.min(sim.heightSub, Math.round(py + (dy * v) / d)));
    sim.pos.markChanged(u);
    sim.flyHeading[u] = Math.atan2(dy, dx);
    sim.speedNow[u] = v;
  } else sim.speedNow[u] = 0;
  return d;
}

/** One tick of swarming round target `t`: fly to this drone's moving point on its own orbit, and keep the guns on the target. */
function swarm(sim: Simulation, u: number, t: number): void {
  // Per-drone constants from its entity number: orbit direction, rate, phase, and how wide it ranges.
  const dir = u % 2 === 0 ? 1 : -1;
  const rate = 0.05 + ((u * 7) % 5) * 0.012;
  const phase = u * 2.399;
  const breathe = 0.5 + 0.5 * Math.sin(sim.tick * 0.031 + u * 1.7);
  const radius = DRONE_ORBIT_MIN + (DRONE_ORBIT_MAX - DRONE_ORBIT_MIN) * breathe;
  const a = dir * sim.tick * rate + phase;
  const tx = sim.pos.f.x[t] + Math.cos(a) * radius;
  const ty = sim.pos.f.y[t] + Math.sin(a) * radius;
  step(sim, u, tx, ty);
  const weapons = sim.stats(u).weapons.length;
  for (let k = 0; k < weapons; k++) sim.weaponStores[k].f.target[u] = sim.world.handle(t);
}

/** One tick of flying home; true when the drone is close enough to dock. */
function flyHome(sim: Simulation, e: number, u: number): boolean {
  const range = DRONE_DOCK_RANGE + (sim.stats(e).footprint * TILE) / 2;
  const d = step(sim, u, sim.pos.f.x[e], sim.pos.f.y[e]);
  const weapons = sim.stats(u).weapons.length;
  for (let k = 0; k < weapons; k++) sim.weaponStores[k].f.target[u] = -1;
  return d <= range;
}
