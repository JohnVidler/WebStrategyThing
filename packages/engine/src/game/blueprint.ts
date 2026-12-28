import type { FlowProgram } from '../flow/compile';
import { PARTS, SLOT_CODES, SWITCHABLE, TIER_NAMES, type PartDef, type WeaponKind } from './parts';
import { DEFAULT_WADE, HARVEST_REFERENCE_RADIUS,ANTENNA_THROUGHPUT_PER_TILE, BASE_LINK_RANGE, BASE_STACK, MAX_CLASSES_EVER_PER_PLAYER, MOBILE_SOLAR_INTEGRITY_PERCENT, MOBILE_SOLAR_MASS_FACTOR, MODULE_HP_BASE, MODULE_HP_PER_MASS, BUILD_TIME_BASE, BUILD_TIME_PER_MASS, COST_PER_MASS, CYCLE_COST, factoryTierBit, PRODUCTION_ENERGY_BY_SLOT, PRODUCTION_ENERGY_PER_MODULE, REPAIR_ARMOR_MULTIPLIER, REPAIR_MATTER_PER_HP, sizeCostMultiplier, SPEED_FACTOR, TILE } from './rules';
import { TESLA_COOLDOWN, TESLA_RANGE, type MissileTuning } from './rules';

/** Converts total thrust / mass into sub-tile units per tick. */
/** Module on/off state is a 32-bit mask, one bit per part. */
export const MAX_PARTS = 32;

/** Most weapons any class can carry. */
export const MAX_WEAPONS = 4;
/** Most weapons a mobile chassis of each size tier (micro to colossus) can carry; a building carries up to its footprint. */
export const WEAPONS_BY_SIZE: readonly number[] = [1, 2, 2, 3, 4, 4];

/** How many weapons a frame may carry. */
export function maxWeapons(frame: PartDef): number {
  return frame.structure ? Math.min(MAX_WEAPONS, frame.footprint ?? 1) : (WEAPONS_BY_SIZE[frame.size ?? 0] ?? 1);
}
/** Buildings without an antenna link to others within this many tiles (edge to edge). */

/** Capability bits, also exposed to scripts (CAN_MOVE, CAN_FIGHT, ...). */
export const Caps = {
  Move: 1,
  Fight: 2,
  Harvest: 4,
  Structure: 8,
  Factory: 16,
  Depot: 32,
  Fly: 64,
  Charger: 128,
  Generator: 256,
  Storage: 512,
  Build: 1024,
  Radar: 2048,
  Repair: 4096,
  Radio: 8192,
  Laser: 16384,
  Shield: 32768,
  Light: 65536,
  Smoke: 131072,
  Defence: 262144,
  Hangar: 524288,
} as const;

/**
 * Calls that are harvesting: gathering from a field and unloading at a depot. Each ends `blocked` at once on a unit without cargo (see activity.ts).
 * Not here: ordering other units to harvest (`order(HARVEST, ...)`, DispatchHarvesters: a depot sends harvesters it does not own), and
 * `take`, which the BuildJobs, RepairJobs and Resupply blocks keep as a fallback that a cargo-less builder or repairer never reaches.
 */
export const HARVEST_CALLS: readonly string[] = ['harvest', 'dock'];

/** Why a program that makes `calls` (FlowProgram.calls) cannot run on a class with this much cargo capacity; an empty list when it can. */
export function harvestingProblems(calls: readonly string[], cargo: number): string[] {
  if (cargo > 0) return [];
  const used = HARVEST_CALLS.filter((c) => calls.includes(c));
  if (used.length === 0) return [];
  return [`This program harvests (it calls ${used.map((c) => `${c}()`).join(', ')}), but the class has no cargo bay or cargo hold. Add a cargo module, or remove the harvesting.`];
}

export class BlueprintError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlueprintError';
  }
}

/**
 * Derived once per (blueprint, module mask), then shared read-only by every
 * unit of that class with those modules switched on.
 */
export interface WeaponStats {
  readonly range: number;
  readonly damage: number;
  readonly cooldown: number;
  readonly use: number;
  readonly kind: WeaponKind;
  readonly matter: number;
  /** Missile launchers only. */
  readonly missile: MissileTuning | null;
  /** Fires on allied sightings (see PartDef.weapon.indirect). */
  readonly indirect: boolean;
}

export interface BlueprintStats {
  readonly hp: number;
  readonly mass: number;
  readonly cyclesPerTick: number;
  readonly memorySlots: number;
  readonly stackDepth: number;
  /** Sub-tile units per tick. */
  readonly speed: number;
  readonly flying: boolean;
  /** Sub-tile units. */
  readonly sensorRange: number;
  /** Sensor tier (0 = no sensor): how much a Detected block may configure. */
  readonly sensorTier: number;
  /** The first weapon that works, or null (what most code means by "the weapon"). */
  readonly weapon: WeaponStats | null;
  /**
   * Every weapon module in the order they were added, null where one is switched off or broken, so an index always
   * means the same module. Entity state for weapon i lives in `sim.weaponStores[i]`.
   */
  readonly weapons: readonly (WeaponStats | null)[];
  /** It has working weapons and none of them (nor a drone bay) can hurt a missile in flight, so it never picks one as a target. */
  readonly ignoresMissiles: boolean;
  readonly cargo: number;
  readonly harvestRate: number;
  readonly structure: boolean;
  /** Tiles per side (0 for mobile units). */
  readonly footprint: number;
  /** Tiles a building covers (footprint squared for a square frame, fewer for a shaped one; 0 for units). */
  readonly area: number;
  /** Rows of the building's layout inside its footprint box ('X' covered, '.' empty); null = full square or unit. */
  readonly shape: readonly string[] | null;
  /** A vehicle chassis twice as long as it is wide. */
  readonly long: boolean;
  readonly factory: boolean;
  /** Working factory modules: a unit with a chassis of size tier s is built at full speed with max(1, s) of them, at a tenth of the speed with one fewer, and not at all with fewer. */
  readonly factoryModules: number;
  /** Bit mask of the chassis size tiers its factory modules build (see factoryCanBuild). */
  readonly factoryTiers: number;
  readonly depot: boolean;
  readonly chargeRate: number;
  /** Resources the building's silos hold. */
  readonly resourceCapacity: number;
  /** Resources per tick invested by build arms. */
  readonly buildRate: number;
  /** Peak generation per tick. */
  readonly solar: number;
  readonly wind: number;
  /** Peak steam generation per tick (only while over a vent), and the number of steam turbines that make it. */
  readonly steam: number;
  readonly steamTurbines: number;
  /** Tiles a power link reaches from this building's edge. */
  readonly linkRange: number;
  /** Energy per tick a long (antenna) link from this building can carry; 0 without an antenna. */
  readonly linkThroughput: number;
  readonly energyCapacity: number;
  /** Energy per 100 CPU cycles / per tick moving / per scan / per tick harvesting / per tick producing. */
  readonly cpuUse: number;
  readonly motorUse: number;
  readonly sensorUse: number;
  /** Most energy one radar pulse may spend; 0 without a working radar. */
  readonly radarMaxEnergy: number;
  /** Radio and laser link reach (sub-tile units; 0 without a working one) and the energy each message costs. */
  readonly radioRange: number;
  readonly radioUse: number;
  readonly laserRange: number;
  readonly laserUse: number;
  readonly cargoUse: number;
  readonly factoryUse: number;
  readonly builderUse: number;
  /** Hit points per tick restored by the repair module, and the energy per tick it uses. */
  readonly repairRate: number;
  /** Matter it costs to mend one hit point of this class (armour plating costs more). */
  readonly repairMatterPerHp: number;
  /** Share (0..1) of the class's hit points that is armour plating: lasers lose damage against it (see LASER_ARMOUR_BLOCK_PERMILLE). */
  readonly armourShare: number;
  readonly repairUse: number;
  /** A working shield emitter: starting and largest arc (radians) and radius (sub-tile units), and the energy per tick at the starting size; null without one. */
  readonly shield: {
    readonly arc: number;
    readonly maxArc: number;
    readonly range: number;
    readonly maxRange: number;
    readonly use: number;
  } | null;
  /** A working spotlight: the energy per tick it starts at and the most a program may set; null without one. */
  readonly light: {
    readonly power: number;
    readonly maxPower: number;
  } | null;
  /** A working smoke launcher: the energy per volley; null without one. */
  readonly smoke: { readonly use: number } | null;
  /** Working point-defence modules and the energy each shot costs; null without one. */
  readonly defence: { readonly modules: number; readonly use: number } | null;
  /** Working drone bays; null without one. */
  readonly hangar: { readonly modules: number } | null;
  readonly caps: number;
  /** Credits to produce one. */
  readonly cost: number;
  /** Ticks to produce one. */
  readonly buildTime: number;
  /** Energy the factory spends producing one (over its build time), from module count and types. */
  readonly buildEnergy: number;
  /** Chassis size tier (TIER_NAMES); 0 for buildings. */
  readonly size: number;
  /** Hull radius (sub-tile units; 0 for buildings). */
  readonly radius: number;
  /** Highest rock (terrain height) the unit can walk onto: 0 on wheels and tracks, more on legs. */
  readonly climb: number;
  /** Cells it needs clear on each side of its centre to fit (0 = squeezes through any one-tile gap). */
  readonly clearance: number;
  /** The deepest liquid it can enter: shallow water for every ground drive, deep water amphibious, lava hover. */
  readonly wade: number;
  /** Skims over liquid at full speed. */
  readonly hover: boolean;
  /** Walks on legs. */
  readonly legs: boolean;
}

/** What goes over the wire: just part ids. Stats are re-derived on the client from the shared catalogue. */
export interface BlueprintInfo {
  readonly id: number;
  readonly owner: number;
  readonly name: string;
  readonly parts: readonly string[];
  /** Retired classes can't be produced or placed; existing units carry on. */
  readonly retired?: boolean;
  /** `level` for a design that belongs to the level (not the player's own). Absent otherwise. */
  readonly origin?: 'level';
  /** What the player may not change of a level class they own: its parts, its program or both. Absent: nothing. */
  readonly lock?: 'design' | 'script' | 'both';
  /** A level class the player owns but may not produce or place. */
  readonly noProduce?: boolean;
  /** A level class that is always available to the player: it cannot be retired. */
  readonly required?: boolean;
  /** Forbidden by the level's limits: cannot be produced, placed or brought back from retirement. */
  readonly barred?: boolean;
}

/** Options of `BlueprintRegistry.define` beyond the parts. */
export interface DefineOptions {
  readonly origin?: 'level';
  readonly lock?: 'design' | 'script' | 'both';
  readonly noProduce?: boolean;
  readonly required?: boolean;
  /** Skips the owner's part limits (starter classes and the level's own designs). */
  readonly exempt?: boolean;
}

/** An owner's allowed parts: a list left out means no limit on that kind. */
export interface PartLimits {
  readonly chassis?: ReadonlySet<string>;
  readonly modules?: ReadonlySet<string>;
  /** Most of a part id one design may carry. */
  readonly counts?: ReadonlyMap<string, number>;
  /** Most distinct (live, non-level, non-starter) designs the owner may have at once. */
  readonly designs?: number;
}

/**
 * A unit class — the flyweight. Units hold only a blueprint id, a module mask
 * and their own mutable state; stats and program are shared through this object.
 */
/** Where hits can land on a class, by part index; see `Simulation.hitModule`. */
export interface HitTable {
  /** Slot code of each part that can break (SLOT_CODES); 0 = soaks hits but never breaks (armour, memory, batteries); 255 = the chassis, never hit. */
  readonly slot: Uint8Array;
  /** Damage each part takes before it breaks. */
  readonly integrity: Uint16Array;
}

export const CHASSIS_HIT = 255;

/** Damage a module takes before it breaks. */
export const moduleIntegrity = (d: PartDef): number => d.integrity ?? MODULE_HP_BASE + MODULE_HP_PER_MASS * d.mass;

export function hitTableOf(parts: readonly string[]): HitTable {
  const slot = new Uint8Array(parts.length);
  const integrity = new Uint16Array(parts.length);
  const mobile = !parts.some((id) => PARTS[id]?.slot === 'chassis' && PARTS[id].structure === true);
  parts.forEach((id, i) => {
    const d = PARTS[id];
    if (!d) return;
    slot[i] = d.slot === 'chassis' ? CHASSIS_HIT : SWITCHABLE.has(d.slot) ? SLOT_CODES[d.slot] : 0;
    const soft = mobile && d.generator === 'solar' ? MOBILE_SOLAR_INTEGRITY_PERCENT / 100 : 1;
    integrity[i] = Math.max(1, Math.min(0xffff, Math.floor(moduleIntegrity(d) * soft)));
  });
  return { slot, integrity };
}

export interface Blueprint extends BlueprintInfo {
  /** Stats with every module switched on. */
  readonly stats: BlueprintStats;
  readonly hit: HitTable;
  /** Memoised stats per module-off mask. */
  readonly variants: Map<number, BlueprintStats>;
  /** Server-only. Swapping it hot-reloads every unit of the class. */
  program: FlowProgram | null;
  retired: boolean;
  /** Set by the level's limits (see `BlueprintInfo.barred`). */
  barred: boolean;
}

/** The airframe of drone designs: a drone design has no CPU (validation never requires one; a CPU-less unit of another chassis simply never runs a program). */
export const DRONE_CHASSIS = 'chassis.drone';

/** The parts a drone design may use: airframe, rotor, one light weapon or repair beam, batteries. */
export const DRONE_PARTS: readonly string[] = [DRONE_CHASSIS, 'rotor', 'gun.light', 'repair.beam', 'battery.cell'];

/** A drone design: the drone airframe with no CPU (so no program), for a carrier's bay to launch. A factory never builds one. */
export const isDroneDesign = (parts: readonly string[]): boolean => parts.includes(DRONE_CHASSIS) && !parts.some((id) => PARTS[id]?.slot === 'cpu');

function validate(defs: PartDef[]): PartDef {
  if (defs.length > MAX_PARTS) throw new BlueprintError(`At most ${MAX_PARTS} parts`);
  const chassis = defs.filter((d) => d.slot === 'chassis');
  if (chassis.length !== 1) throw new BlueprintError('A class needs exactly one chassis or frame');
  const frame = chassis[0];
  const slots = frame.slots ?? 0;
  if (defs.length - 1 > slots) throw new BlueprintError(`${frame.name} holds ${slots} modules, got ${defs.length - 1}`);
  const weaponCap = maxWeapons(frame);
  if (defs.filter((d) => d.weapon).length > weaponCap) {
    throw new BlueprintError(`${frame.name} carries at most ${weaponCap} weapon${weaponCap === 1 ? '' : 's'}`);
  }
  if (defs.filter((d) => d.shield).length > 1) throw new BlueprintError('Only one shield emitter per class');
  if (defs.filter((d) => d.light).length > 1) throw new BlueprintError('Only one spotlight per class');
  if (defs.filter((d) => d.slot === 'smoke').length > 1) throw new BlueprintError('Only one smoke launcher per class');
  const structure = frame.structure === true;
  for (const d of defs) {
    if (structure && d.mobileOnly) throw new BlueprintError(`${d.name} only fits mobile units`);
    if (!structure && d.structureOnly) throw new BlueprintError(`${d.name} only fits buildings`);
  }
  const motors = defs.filter((d) => d.slot === 'motor');
  if (motors.some((d) => d.flight) && motors.some((d) => !d.flight)) {
    throw new BlueprintError('Rotors and ground motors cannot be mixed');
  }
  if (motors.some((d) => d.climb) && motors.some((d) => !d.climb)) {
    throw new BlueprintError('Legs cannot be mixed with wheels or rotors');
  }
  if (!structure) {
    const size = frame.size ?? 0;
    for (const d of defs) {
      if ((d.minSize ?? 0) > size) throw new BlueprintError(`${d.name} needs a ${TIER_NAMES[d.minSize!]} chassis or bigger`);
    }
  }
  return frame;
}

/**
 * `off` has bit i set when parts[i] is switched off. Switched-off modules still
 * weigh something and still hold memory/stack/battery capacity, but contribute
 * no capability and use no energy.
 */
export function deriveStats(parts: readonly string[], off = 0): BlueprintStats {
  const defs = parts.map((id) => {
    const def = PARTS[id];
    if (!def) throw new BlueprintError(`Unknown part '${id}'`);
    return def;
  });
  const frame = validate(defs);
  const structure = frame.structure === true;

  let hp = 0, mass = 0, memory = 0, stack = BASE_STACK, energy = 0, fullCycles = 0;
  let cycles = 0, cpuUse = 0, thrust = 0, motorUse = 0, flying = false, climb = 0, legs = false, wade = DEFAULT_WADE, hover = false;
  let sensor = 0, sensorUse = 0, sensorTier = 0, cargo = 0, rate = 0, cargoUse = 0;
  let factory = false, factoryModules = 0, factoryTiers = 0, factoryUse = 0, silo = 0, charge = 0, solar = 0, wind = 0, steam = 0, steamTurbines = 0, antenna = 0, antennas = 0, banks = 0;
  let radioRange = 0, radioUse = 0, laserRange = 0, laserUse = 0, buildRate = 0, builderUse = 0, radarMax = 0, buildEnergy = 0, repairRate = 0, repairUse = 0, armorHp = 0;
  let weapon: WeaponStats | null = null;
  const weapons: (WeaponStats | null)[] = [];
  let shield: BlueprintStats['shield'] = null;
  let light: BlueprintStats['light'] = null;
  let smoke: BlueprintStats['smoke'] = null, defence: BlueprintStats['defence'] = null, hangar: BlueprintStats['hangar'] = null;

  defs.forEach((d, i) => {
    // Passive properties: always present.
    hp += d.hp ?? 0;
    if (d.slot === 'armor') armorHp += d.hp ?? 0;
    mass += !structure && d.generator === 'solar' ? d.mass * MOBILE_SOLAR_MASS_FACTOR : d.mass;
    memory += d.memory ?? 0;
    stack += d.stack ?? 0;
    energy += d.energy ?? 0;
    fullCycles += d.cycles ?? 0;
    if (d.slot !== 'chassis') buildEnergy += PRODUCTION_ENERGY_PER_MODULE + (PRODUCTION_ENERGY_BY_SLOT[d.slot] ?? 0);
    if (d.slot === 'battery' && d.structureOnly) banks++;
    silo += d.storage ?? 0;
    const on = !(SWITCHABLE.has(d.slot) && (off >>> i) & 1);
    if (d.slot === 'weapon') weapons.push(null);
    if (!on) return;
    switch (d.slot) {
      case 'cpu':
        cycles += d.cycles ?? 0;
        cpuUse = Math.max(cpuUse, d.use ?? 0);
        break;
      case 'motor':
        thrust += d.thrust ?? 0;
        motorUse += d.use ?? 0;
        flying ||= d.flight === true;
        if (d.climb) {
          legs = true;
          climb = Math.max(climb, d.climb);
        }
        wade = Math.max(wade, d.wade ?? 0);
        hover ||= d.hover === true;
        break;
      case 'sensor':
        if ((d.sensorRange ?? 0) > sensor) {
          sensor = d.sensorRange ?? 0;
          sensorUse = d.use ?? 0;
          sensorTier = d.sensorTier ?? 1;
        }
        break;
      case 'weapon': {
        const made: WeaponStats = Object.freeze({
          range: d.weapon!.kind === 'tesla' ? TESLA_RANGE : d.weapon!.range * TILE,
          damage: d.weapon!.damage,
          cooldown: d.weapon!.kind === 'tesla' ? TESLA_COOLDOWN : d.weapon!.cooldown,
          use: d.use ?? 0,
          kind: d.weapon!.kind ?? 'gun',
          matter: d.weapon!.matter ?? 0,
          missile: d.weapon!.missile ?? null,
          indirect: d.weapon!.indirect ?? false,
        });
        weapons[weapons.length - 1] = made;
        weapon ??= made;
        break;
      }
      case 'cargo':
        cargo += d.cargo ?? 0;
        rate += d.harvestRate ?? 0;
        cargoUse += d.use ?? 0;
        break;
      case 'factory':
        factory = true;
        factoryModules++;
        factoryTiers |= factoryTierBit(d.factoryTier ?? 1);
        factoryUse += d.use ?? 0;
        break;
      case 'charger':
        charge += d.chargeRate ?? 0;
        break;
      case 'generator':
        if (d.generator === 'solar') solar += d.output ?? 0;
        else if (d.generator === 'steam') {
          steam += d.output ?? 0;
          steamTurbines++;
        } else wind += d.output ?? 0;
        break;
      case 'antenna':
        antenna = Math.max(antenna, d.antennaRange ?? 0);
        antennas++;
        break;
      case 'radar':
        radarMax = Math.max(radarMax, d.radarMaxEnergy ?? 0);
        break;
      case 'comms':
        if (d.link === 'laser') {
          laserRange = Math.max(laserRange, (d.commsRange ?? 0) * TILE);
          laserUse = Math.max(laserUse, d.use ?? 0);
        } else {
          radioRange = Math.max(radioRange, (d.commsRange ?? 0) * TILE);
          radioUse = Math.max(radioUse, d.use ?? 0);
        }
        break;
      case 'repair':
        repairRate += d.repairRate ?? 0;
        repairUse += d.use ?? 0;
        break;
      case 'builder':
        buildRate += d.buildRate ?? 0;
        builderUse += d.use ?? 0;
        break;
      case 'shield':
        shield = Object.freeze({
          arc: (d.shield!.arc * Math.PI) / 180,
          maxArc: (d.shield!.maxArc * Math.PI) / 180,
          range: d.shield!.range * TILE,
          maxRange: d.shield!.maxRange * TILE,
          use: d.use ?? 0,
        });
        break;
      case 'light':
        light = Object.freeze({ power: d.light!.power, maxPower: d.light!.maxPower });
        break;
      case 'smoke':
        smoke = Object.freeze({ use: d.use ?? 0 });
        break;
      case 'defence':
        defence = Object.freeze({ modules: (defence?.modules ?? 0) + 1, use: d.use ?? 0 });
        break;
      case 'hangar':
        hangar = Object.freeze({ modules: (hangar?.modules ?? 0) + 1 });
        break;
    }
  });

  const speed = structure ? 0 : Math.floor((thrust * SPEED_FACTOR) / mass);
  const depot = silo > 0;
  const caps =
    (speed > 0 ? Caps.Move : 0) |
    (weapon ? Caps.Fight : 0) |
    (cargo > 0 ? Caps.Harvest : 0) |
    (structure ? Caps.Structure : 0) |
    (factory ? Caps.Factory : 0) |
    (depot ? Caps.Depot : 0) |
    (flying && speed > 0 ? Caps.Fly : 0) |
    (charge > 0 ? Caps.Charger : 0) |
    (solar + wind + steam > 0 ? Caps.Generator : 0) |
    (banks > 0 ? Caps.Storage : 0) |
    (buildRate > 0 ? Caps.Build : 0) |
    (radarMax > 0 ? Caps.Radar : 0) |
    (repairRate > 0 ? Caps.Repair : 0) |
    (radioRange > 0 ? Caps.Radio : 0) |
    (laserRange > 0 ? Caps.Laser : 0) |
    (shield ? Caps.Shield : 0) |
    (light ? Caps.Light : 0) |
    (smoke ? Caps.Smoke : 0) |
    (defence ? Caps.Defence : 0) |
    (hangar ? Caps.Hangar : 0);

  // Big hulls (heavy and up) cost exponentially more matter and production energy; buildings are not scaled.
  const sizeScale = structure ? 1 : sizeCostMultiplier(frame.size ?? 0);

  return Object.freeze({
    hp,
    mass,
    cyclesPerTick: cycles,
    memorySlots: memory,
    stackDepth: stack,
    speed,
    flying: flying && speed > 0,
    sensorRange: sensor * TILE,
    sensorTier,
    weapon,
    weapons: Object.freeze(weapons),
    // A missile's or lobbed shell's burst only hurts units and buildings.
    ignoresMissiles: weapon !== null && hangar === null && weapons.every((w) => w === null || w.kind === 'missile' || w.kind === 'lob'),
    cargo,
    harvestRate: rate > 0 && !structure ? Math.max(1, Math.round((rate * (frame.radius ?? HARVEST_REFERENCE_RADIUS)) / HARVEST_REFERENCE_RADIUS)) : rate,
    structure,
    footprint: structure ? (frame.footprint ?? 1) : 0,
    area: structure ? (frame.shape ? frame.shape.join('').split('X').length - 1 : (frame.footprint ?? 1) ** 2) : 0,
    shape: structure ? (frame.shape ?? null) : null,
    long: frame.long === true,
    factory,
    factoryModules,
    factoryTiers,
    depot,
    chargeRate: charge,
    resourceCapacity: silo,
    buildRate,
    solar,
    wind,
    steam,
    steamTurbines,
    linkRange: Math.max(BASE_LINK_RANGE, antenna),
    linkThroughput: antennas * (structure ? (frame.shape ? Math.round(Math.sqrt(frame.shape.join('').split('X').length - 1)) : (frame.footprint ?? 1)) : 0) * ANTENNA_THROUGHPUT_PER_TILE,
    energyCapacity: energy,
    cpuUse,
    motorUse,
    sensorUse,
    radarMaxEnergy: radarMax,
    radioRange,
    radioUse,
    laserRange,
    laserUse,
    cargoUse,
    factoryUse,
    builderUse,
    repairRate,
    repairUse,
    shield,
    light,
    smoke,
    defence,
    hangar,
    armourShare: hp > 0 ? Math.min(1, armorHp / hp) : 0,
    repairMatterPerHp: hp > 0 ? (REPAIR_MATTER_PER_HP * (hp - armorHp + armorHp * REPAIR_ARMOR_MULTIPLIER)) / hp : 0,
    caps,
    cost: Math.round((COST_PER_MASS * mass + CYCLE_COST * fullCycles) * sizeScale),
    buildTime: BUILD_TIME_BASE + BUILD_TIME_PER_MASS * mass,
    buildEnergy: Math.round(buildEnergy * sizeScale),
    size: structure ? 0 : (frame.size ?? 0),
    radius: structure ? 0 : Math.round((frame.radius ?? 0.3) * TILE),
    climb: structure ? 0 : climb,
    clearance: structure ? 0 : clearanceFor(frame.radius ?? 0.3),
    wade: structure ? 0 : wade,
    hover: !structure && hover,
    legs,
  });
}

/** Cells a hull of `radius` tiles needs clear on each side of its centre: none up to half a tile, then one per tile. */
export const clearanceFor = (radius: number): number => Math.max(0, Math.ceil(radius - 0.5));

/** Stats for a unit of `bp` with module mask `off` (shared between all units with that mask). */
export function statsFor(bp: Blueprint, off: number): BlueprintStats {
  if (off === 0) return bp.stats;
  let s = bp.variants.get(off);
  if (!s) {
    s = deriveStats(bp.parts, off);
    bp.variants.set(off, s);
  }
  return s;
}

export function toInfo(bp: Blueprint): BlueprintInfo {
  return {
    id: bp.id,
    owner: bp.owner,
    name: bp.name,
    parts: bp.parts,
    retired: bp.retired,
    ...(bp.origin && { origin: bp.origin }),
    ...(bp.lock && { lock: bp.lock }),
    ...(bp.noProduce && { noProduce: true }),
    ...(bp.required && { required: true }),
    ...(bp.barred && { barred: true }),
  };
}

export class BlueprintRegistry {
  /** Index = blueprint id (u16 on the wire). */
  private readonly list: (Blueprint | undefined)[] = [];
  private readonly limits = new Map<number, PartLimits>();
  private readonly exemptIds = new Set<number>();

  get(id: number): Blueprint | undefined {
    return this.list[id];
  }

  all(): Blueprint[] {
    return this.list.filter((b): b is Blueprint => b !== undefined);
  }

  ownedBy(owner: number): Blueprint[] {
    return this.all().filter((b) => b.owner === owner);
  }

  find(owner: number, name: string): Blueprint | undefined {
    return this.list.find((b) => b?.owner === owner && b.name === name);
  }

  /** Sets (or with undefined clears) the parts an owner may use in designs defined from now on. */
  setLimits(owner: number, limits: { chassis?: readonly string[]; modules?: readonly string[]; counts?: Readonly<Record<string, number>>; designs?: number } | undefined): void {
    const counts = limits?.counts && Object.keys(limits.counts).length ? new Map(Object.entries(limits.counts)) : undefined;
    if (!limits || (!limits.chassis && !limits.modules && !counts && limits.designs === undefined)) this.limits.delete(owner);
    else {
      this.limits.set(owner, {
        ...(limits.chassis && { chassis: new Set(limits.chassis) }),
        ...(limits.modules && { modules: new Set(limits.modules) }),
        ...(counts && { counts }),
        ...(limits.designs !== undefined && { designs: limits.designs }),
      });
    }
  }

  /** Why the owner's limits refuse a design with these parts, or undefined: forbidden parts, too many of a part, too many designs. */
  limitProblem(owner: number, name: string, parts: readonly string[]): string | undefined {
    const l = this.limits.get(owner);
    if (!l) return undefined;
    const bad = this.forbiddenParts(owner, parts);
    if (bad.length) return `Not available in this mission: ${bad.map((id) => PARTS[id]?.name ?? id).join(', ')}`;
    if (l.counts) {
      const over: string[] = [];
      for (const [id, max] of l.counts) {
        let n = 0;
        for (const p of parts) if (p === id) n++;
        if (n > max) over.push(`at most ${max} ${PARTS[id]?.name ?? id} per design`);
      }
      if (over.length) return `Not available in this mission: ${over.join(', ')}`;
    }
    if (l.designs !== undefined) {
      let live = 0;
      for (const b of this.list) if (b && b.owner === owner && !b.retired && !b.barred && b.origin !== 'level' && !this.exemptIds.has(b.id) && b.name !== name) live++;
      if (live >= l.designs) return `Not available in this mission: at most ${l.designs} designs of your own at a time`;
    }
    return undefined;
  }

  limitsOf(owner: number): PartLimits | undefined {
    return this.limits.get(owner);
  }

  /** The part ids the owner's limits forbid (empty when there is no limit). */
  forbiddenParts(owner: number, parts: readonly string[]): string[] {
    const l = this.limits.get(owner);
    if (!l) return [];
    return parts.filter((id) => {
      const allowed = PARTS[id]?.slot === 'chassis' ? l.chassis : l.modules;
      return allowed !== undefined && !allowed.has(id);
    });
  }

  /** Authority side: allocate an id. The one place part limits are enforced. */
  define(owner: number, name: string, parts: readonly string[], opts: DefineOptions = {}): Blueprint {
    if (!opts.exempt && opts.origin !== 'level') {
      const problem = this.limitProblem(owner, name, parts);
      if (problem) throw new BlueprintError(problem);
    }
    const id = this.list.length;
    if (id > 0xffff) throw new BlueprintError('Blueprint limit reached');
    if (this.ownedBy(owner).length >= MAX_CLASSES_EVER_PER_PLAYER) {
      throw new BlueprintError(`At most ${MAX_CLASSES_EVER_PER_PLAYER} classes can be made in one match, counting retired ones`);
    }
    if (opts.exempt) this.exemptIds.add(id);
    return this.register({
      id,
      owner,
      name,
      parts,
      ...(opts.origin && { origin: opts.origin }),
      ...(opts.lock && { lock: opts.lock }),
      ...(opts.noProduce && { noProduce: true }),
      ...(opts.required && { required: true }),
    });
  }

  /** Mirror side: adopt a server-assigned id. */
  register(info: BlueprintInfo): Blueprint {
    const bp: Blueprint = {
      id: info.id,
      owner: info.owner,
      name: info.name,
      parts: Object.freeze([...info.parts]),
      stats: deriveStats(info.parts),
      hit: hitTableOf(info.parts),
      variants: new Map(),
      program: null,
      retired: info.retired === true,
      barred: info.barred === true,
      ...(info.origin && { origin: info.origin }),
      ...(info.lock && { lock: info.lock }),
      ...(info.noProduce && { noProduce: true }),
      ...(info.required && { required: true }),
    };
    this.list[info.id] = bp;
    return bp;
  }

  setProgram(id: number, program: FlowProgram): void {
    const bp = this.list[id];
    if (!bp) throw new BlueprintError(`No blueprint ${id}`);
    if (program.slots > bp.stats.memorySlots) {
      throw new BlueprintError(
        `Program needs ${program.slots} memory slots (${program.memory.vars} variables, ${program.memory.literals} numbers, ${program.memory.locals} locals) but '${bp.name}' only has ${bp.stats.memorySlots}`,
      );
    }
    const problem = harvestingProblems(program.calls, bp.stats.cargo)[0];
    if (problem) throw new BlueprintError(problem);
    bp.program = program;
  }
}
