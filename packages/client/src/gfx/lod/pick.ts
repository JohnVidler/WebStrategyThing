/**
 * Which level of detail to draw, and the models for it: added to the scene the first time a design is seen at that level,
 * and drawn from a pool of instances that is reused frame after frame.
 */
import { mesh, placeChild, type GfxScene, type GlowSpot, type Instance, type Mesh, type Point } from '../scene';
import { siteModel, addWall } from '../units/buildings';
import { buildUnitModel, type UnitModel, type UnitPiece } from '../units/index';
import { WHOLE, type PieceExtra, type PieceKind, type Wear } from '../units/kit';
import { PARTS } from '@wst/engine';
import { lookOf } from '../../art';
import { badgeMesh, badgeText, CLUSTER_BELOW } from './cluster';
import { iconMesh, iconOf, mixedIconMesh, notchMesh, pointerMesh, WRECK_DIM } from './icon';
import { buildSimpleModel } from './simple';

export type Level = 'full' | 'simple' | 'icon';

/** Pixels per tile from which each level is used. */
export const FULL_FROM = 36;
export const SIMPLE_FROM = 22;
/** How far past a threshold the zoom must go to switch back and forth: a part of the threshold. */
export const HYSTERESIS = 0.07;

export function pickLevel(ppt: number, previous?: Level): Level {
  // The threshold below the current level is lowered and the one above it raised.
  const full = FULL_FROM * (previous === undefined ? 1 : previous === 'full' ? 1 - HYSTERESIS : 1 + HYSTERESIS);
  const simple = SIMPLE_FROM * (previous === undefined ? 1 : previous === 'icon' ? 1 + HYSTERESIS : 1 - HYSTERESIS);
  return ppt >= full ? 'full' : ppt >= simple ? 'simple' : 'icon';
}

/** Zoom below which icons lose their heading arrows: in a crowd that small they are only noise. */
export const POINTERS_FROM = CLUSTER_BELOW;
/** The smallest a unit's and a building's icon gets on screen, CSS px (the plain frame; small tiers are a little less). */
export const ICON_PX = 13.5;
export const BUILDING_ICON_PX = 15;

/**
 * The scale of an icon instance at this zoom: no smaller than it can be read, and otherwise about the size of the thing
 * (`span`: a building's footprint or a unit's chassis radius, tiles), so that it does not jump when the model gives way.
 */
export function iconScale(ppt: number, structure: boolean, span: number): number {
  return structure ? Math.max(BUILDING_ICON_PX / ppt, span * 0.7) : Math.max(ICON_PX / ppt, 0.8, span * 1.6);
}

/** How high icons float, tiles: over anything that stands. Each sits a step apart, so that overlapping ones do not mix. */
export const ICON_Z = 4;
const ICON_STEPS = 64;
const ICON_STEP = 0.05;

/** The wear level for a unit that has lost this much of its health (`Instance.damage`, 0 to 1): 3 only when dead. */
export function wearOf(damage: number): Wear['level'] {
  return damage >= 1 ? 3 : damage > 2 / 3 ? 2 : damage > 1 / 3 ? 1 : 0;
}

/** How much of a vehicle's damage its surface shows. */
export const VEHICLE_WEAR = 0.35;
/** A wrecked vehicle is darker, but its shape must still be made out. */
export const WRECK_SHADE = 0.75;

const wearFor = (level: Wear['level'], seed: number, broken: number): Wear | undefined =>
  broken ? { level, seed: level ? seed : 0, broken } : level ? { level, seed } : undefined;

/** `wallModel`, with the turrets it leaves out kept as pieces. */
function wallOf(parts: readonly string[], joined: number, tower: boolean | undefined, variant: number, wear: Wear): UnitModel {
  const glows: GlowSpot[] = [];
  const pieces: UnitPiece[] = [];
  const piece = (kind: PieceKind, pivot: Point, build: (m: Parameters<Parameters<typeof mesh>[0]>[0], g: GlowSpot[]) => void, extra?: PieceExtra): void => {
    const own: GlowSpot[] = [];
    pieces.push({ ...extra, kind, pivot, glows: own, mesh: mesh((m) => build(m, own)) });
  };
  const hull = mesh((m) => addWall({ m, glows, wear, piece }, parts, joined, tower, variant));
  return { hull, glows, pieces, height: 0, pattern: 0.6, structure: true, flying: false };
}

/** How much bigger than a single icon a group's is: clearly, and a little more with the count. */
export function groupScale(count: number): number {
  return count < 2 ? 1 : Math.min(2, 1.35 + 0.13 * Math.log2(count));
}

/** How a unit stands this frame. Keep one and change it, rather than making one for every unit. */
export interface UnitState {
  /** The stride of walking legs, radians (one stride each 2π); left out, they stand. */
  walk?: number;
  /** 0 whole to 1 dead. */
  damage?: number;
  /** Which of the four ways it breaks: any whole number that stays with the unit, such as its id. */
  seed?: number;
  /** Its rotors are not turning: blades, not a blur. */
  stopped?: boolean;
  /** Bit `i` set: `parts[i]` is broken (`Modules.broken`). Vehicles only: buildings show their damage by `damage`. */
  broken?: number;
  /** The share of a building's height that is built, 0 to 1; left out when it is finished. */
  built?: number;
}
const STILL: UnitState = {};

/** How far a stepping leg swings about its hip (radians) and how high it lifts (model units): as in `units/place.ts`. */
const SWING = 0.3;
const LIFT = 9;

/** Vertex data kept for models before the least lately drawn are freed, bytes. */
export const CACHE_BYTES = 64 * 1024 * 1024;

/** One design at one level and wear, in graphics memory. */
interface Built {
  readonly hull: number;
  readonly pieces: readonly { readonly id: number; readonly kind: PieceKind; readonly pivot: Point; readonly group: number }[];
  readonly height: number;
  /** It has blur discs to stand in for its blades. */
  readonly blurred: boolean;
  readonly bytes: number;
  /** The last frame it was drawn in. */
  used: number;
  /** The map that holds it, and under which number. */
  readonly slots: Map<number, Built>;
  readonly slot: number;
}

interface Entry {
  readonly parts: readonly string[];
  readonly structure: boolean;
  /** The bits of `broken` that are weapons: all the simple level shows of it. */
  readonly guns: number;
  /** By `broken * 16 + level * 4 + seed`. */
  readonly full: Map<number, Built>;
  /** By `guns broken * 2 + wreck`. */
  readonly simple: Map<number, Built>;
  /** By joins, tower, variant and wear (`wall`). */
  readonly walls: Map<number, Built>;
  /** The construction site, under 0. */
  readonly sites: Map<number, Built>;
  icon?: { id: number; structure: boolean; footprint: number; size: number };
}

export interface LodOptions {
  /** See `CACHE_BYTES`. */
  readonly limit?: number;
  /** The model builders, for tests. */
  readonly full?: (parts: readonly string[], wear?: Wear) => UnitModel;
  readonly simple?: (parts: readonly string[], wreck?: boolean, broken?: number) => UnitModel;
}

export class LodUnits {
  /** Pass to `scene.draw` with `{ count }`: only the first `count` are this frame's. */
  readonly instances: Instance[] = [];
  count = 0;
  /** Vertex data now held for full and simple models, bytes. */
  bytes = 0;

  private readonly byList = new WeakMap<readonly string[], Entry>();
  private readonly byKey = new Map<string, Entry>();
  private readonly built = new Set<Built>();
  private readonly pointers = new Map<number, number>();
  private readonly notches = new Map<number, number>();
  private readonly badges = new Map<string, number>();
  private mixed: number | undefined;
  private readonly child: Instance = { model: 0, x: 0, y: 0, z: 0, heading: 0, team: 0 };
  private readonly hip: [number, number, number] = [0, 0, 0];
  private ppt = 48;
  private tilt = 0;
  private icons = 0;
  private frame = 0;

  constructor(private readonly scene: Pick<GfxScene, 'add' | 'remove'>, private readonly options: LodOptions = {}) {}

  /** Starts a frame. Models are only ever freed here and in `forget`, when no instance names them. */
  begin(ppt: number, tilt: number): void {
    this.ppt = ppt;
    this.tilt = tilt;
    this.count = 0;
    this.icons = 0;
    const limit = this.options.limit ?? CACHE_BYTES;
    if (this.bytes > limit) {
      // Down to a little under the limit, so that this is not done every frame. What was just on screen stays.
      for (const b of [...this.built].sort((a, c) => a.used - c.used)) {
        if (this.bytes <= limit * 0.8 || b.used >= this.frame) break;
        this.free(b);
      }
    }
    this.frame++;
  }

  /** Frees a design's models, for when a player has changed or deleted it. Call between frames. */
  forget(parts: readonly string[]): void {
    const entry = this.byKey.get(parts.join(','));
    if (!entry) return;
    for (const map of [entry.full, entry.simple, entry.walls, entry.sites]) for (const b of map.values()) this.free(b);
    if (entry.icon) this.scene.remove(entry.icon.id);
    entry.icon = undefined;
  }

  private free(b: Built): void {
    this.scene.remove(b.hull);
    for (const p of b.pieces) this.scene.remove(p.id);
    b.slots.delete(b.slot);
    this.built.delete(b);
    this.bytes -= b.bytes;
  }

  /**
   * The design's cached models. Looked up by the list itself first, so that a list kept from frame to frame costs nothing;
   * a list must not be changed in place.
   */
  private entry(parts: readonly string[]): Entry {
    let entry = this.byList.get(parts);
    if (entry) return entry;
    const key = parts.join(',');
    entry = this.byKey.get(key);
    if (!entry) {
      let guns = 0;
      for (let i = 0; i < parts.length && i < 32; i++) if (PARTS[parts[i]]?.slot === 'weapon') guns |= 1 << i;
      entry = { parts: [...parts], structure: lookOf(parts).structure, guns, full: new Map(), simple: new Map(), walls: new Map(), sites: new Map() };
      this.byKey.set(key, entry);
    }
    this.byList.set(parts, entry);
    return entry;
  }

  private add(model: UnitModel, slots: Map<number, Built>, slot: number): Built {
    const pattern = model.pattern;
    let bytes = model.hull.vertices.byteLength;
    const pieces = model.pieces.map((p) => {
      bytes += p.mesh.vertices.byteLength;
      const blur = p.kind === 'blur';
      const id = this.scene.add(p.mesh as Mesh, { pattern, glows: p.glows, blur, castShadow: !blur });
      return { id, kind: p.kind, pivot: p.pivot, group: p.group ?? 0 };
    });
    const built: Built = {
      hull: this.scene.add(model.hull, { pattern, glows: model.glows }),
      pieces,
      height: model.height,
      blurred: pieces.some((p) => p.kind === 'blur'),
      bytes,
      used: this.frame,
      slots,
      slot,
    };
    slots.set(slot, built);
    this.built.add(built);
    this.bytes += bytes;
    return built;
  }

  private next(model: number, x: number, y: number, z: number, heading: number, team: number, scale: number): Instance {
    let it = this.instances[this.count];
    if (!it) this.instances[this.count] = it = { model, x, y, z, heading, team, scale, brightness: 1, lights: 1, damage: 0 };
    this.count++;
    it.model = model;
    it.x = x;
    it.y = y;
    it.z = z;
    it.heading = heading;
    it.team = team;
    it.scale = scale;
    it.brightness = 1;
    it.lights = 1;
    it.damage = 0;
    it.built = undefined;
    return it;
  }

  /** An instance that draws nothing but takes its place as given, for the pool: e.g. the ground. */
  place(model: number, x: number, y: number, z: number, heading: number, team: number, scale = 1): Instance {
    return this.next(model, x, y, z, heading, team, scale);
  }

  /** Adds one unit or building. `aim` turns turrets (and arms) from the heading; `spin` turns dishes and rotors. */
  unit(parts: readonly string[], x: number, y: number, heading: number, team: number, level: Level, aim = 0, spin = 0.5, state: UnitState = STILL): void {
    const entry = this.entry(parts);
    const damage = state.damage ?? 0;
    const wear = wearOf(damage);
    if (level === 'icon') return this.icon(entry, x, y, heading, team, wear, 1);
    const dead = wear === 3;
    // A wreck has nothing left to be broken; a building shows its damage in its own way.
    const broken = entry.structure || dead ? 0 : (state.broken ?? 0) >>> 0;
    let built: Built;
    if (level === 'full') {
      // Every wrecked vehicle of a design is the same bare hull.
      const seed = dead && !entry.structure ? 0 : (state.seed ?? 0) & 3;
      const slot = broken * 16 + (wear ? wear * 4 + seed : 0);
      built = entry.full.get(slot) ?? this.add((this.options.full ?? buildUnitModel)(entry.parts, wearFor(wear, seed, broken)), entry.full, slot);
    } else {
      const guns = (broken & entry.guns) >>> 0;
      const slot = guns * 2 + (dead ? 1 : 0);
      built = entry.simple.get(slot) ?? this.add((this.options.simple ?? buildSimpleModel)(entry.parts, dead, guns), entry.simple, slot);
    }
    // Vehicles are marked more lightly than buildings, so that the owner's colour stays clean; a wreck is darker besides.
    const marks = entry.structure ? damage : damage * VEHICLE_WEAR;
    const shade = !dead ? 1 : !entry.structure ? WRECK_SHADE : level === 'simple' ? WRECK_DIM + 0.2 : 1;
    this.stand(built, x, y, heading, team, marks, shade, state, dead, aim, spin);
  }

  /** The instances of a cached model: its hull and, unless it is dead, its pieces as they are this frame. */
  private stand(built: Built, x: number, y: number, heading: number, team: number, damage: number, brightness: number, state: UnitState, dead: boolean, aim: number, spin: number): void {
    built.used = this.frame;
    const base = this.next(built.hull, x, y, 0, heading, team, 1);
    base.damage = damage;
    base.brightness = brightness;
    base.built = state.built;
    const turning = !dead && !state.stopped;
    for (let i = 0; i < built.pieces.length; i++) {
      const p = built.pieces[i];
      // Turning rotors are a blur; still ones, and those with no blur to show, are blades.
      if (p.kind === 'blur' ? !turning : p.kind === 'rotor' && turning && built.blurred) continue;
      let turn = 0, pivot = p.pivot;
      if (p.kind === 'leg') {
        if (state.walk !== undefined && !dead) {
          const phase = state.walk + p.group * Math.PI;
          turn = -Math.sign(pivot[1]) * SWING * Math.sin(phase);
          this.hip[0] = pivot[0];
          this.hip[1] = pivot[1];
          this.hip[2] = pivot[2] + Math.max(0, Math.cos(phase)) * LIFT * Math.min(2.5, built.height / 80);
          pivot = this.hip;
        }
      } else {
        // A dead building's gun, at the simple level, is knocked round.
        const at = dead ? (brightness < 1 ? 1.9 : 0) : aim;
        turn = p.kind === 'turret' ? at : p.kind === 'arm' ? at * 0.4 : (dead ? 0.5 : spin) + i * 0.8;
      }
      placeChild(base, pivot, this.child, turn);
      const it = this.next(p.id, this.child.x, this.child.y, this.child.z, this.child.heading, team, 1);
      it.damage = damage;
      it.brightness = brightness;
      it.built = state.built;
    }
  }

  /**
   * One tile of wall, drawn as `wallModel` has it (`joined` is its neighbour mask; `tower` and `variant` come from
   * `wallTower` and `wallVariant`), with whatever turrets it carries turned by `aim`.
   */
  wall(parts: readonly string[], joined: number, tower: boolean | undefined, variant: number, x: number, y: number, team: number, level: Level, state: UnitState = STILL, aim = 0): void {
    const entry = this.entry(parts);
    const damage = state.damage ?? 0;
    const wear = wearOf(damage);
    if (level === 'icon') return this.icon(entry, x, y, 0, team, wear, 1);
    const seed = wear ? (state.seed ?? 0) & 3 : 0;
    const slot = (joined & 255) + 256 * ((tower === undefined ? 0 : tower ? 1 : 2) + 3 * ((wear * 4 + seed) + 16 * (variant & 255)));
    const built = entry.walls.get(slot) ?? this.add(wallOf(entry.parts, joined, tower, variant, wear ? { level: wear, seed } : WHOLE), entry.walls, slot);
    this.stand(built, x, y, 0, team, damage, 1, state, wear === 3, aim, 0);
  }

  /** The building site that goes under a building still going up (`siteModel`). */
  site(parts: readonly string[], x: number, y: number, team: number, level: Level): void {
    const entry = this.entry(parts);
    if (level === 'icon') return this.icon(entry, x, y, 0, team, 0, 1);
    const built = entry.sites.get(0) ?? this.add({ hull: siteModel(entry.parts), glows: [], pieces: [], height: 0, pattern: 0.6, structure: true, flying: false }, entry.sites, 0);
    this.stand(built, x, y, 0, team, 0, 1, STILL, false, 0, 0);
  }

  /**
   * A group far off, after `Clusters.finish`: the icon of `parts` (its `lead`), or the mixed one if `parts` is left out,
   * bigger than a single icon and with its count.
   */
  group(parts: readonly string[] | undefined, x: number, y: number, heading: number, team: number, count: number): void {
    const grow = groupScale(count);
    if (parts) this.icon(this.entry(parts), x, y, heading, team, 0, grow);
    else {
      const z = this.iconHeight();
      this.mixed ??= this.scene.add(mixedIconMesh(), { castShadow: false });
      this.next(this.mixed, x, y + z * this.tilt, z, 0, team, iconScale(this.ppt, false, 0) * grow);
    }
    if (count < 2) return;
    const under = this.instances[this.count - 1];
    const text = badgeText(count);
    let model = this.badges.get(text);
    if (model === undefined) this.badges.set(text, (model = this.scene.add(badgeMesh(count), { castShadow: false })));
    // Badges float over every icon.
    const z = under.z + ICON_STEPS * ICON_STEP;
    // The count keeps its size while the icon grows: it only moves out to the bigger corner.
    const grown = under.scale ?? 1, plain = grown / grow, out = (grown - plain) * 0.4;
    this.next(model, under.x + out, under.y + (z - under.z) * this.tilt + out, z, 0, under.team, plain * 1.15);
  }

  /** Where the next icon floats. Its `y` must be moved by `z * tilt` to show over its ground point. */
  iconHeight(): number {
    return ICON_Z + (this.icons++ % ICON_STEPS) * ICON_STEP;
  }

  private icon(entry: Entry, x: number, y: number, heading: number, team: number, wear: Wear['level'], grow: number): void {
    let icon = entry.icon;
    if (!icon) {
      const of = iconOf(entry.parts);
      const structure = of.frameKind === 'building';
      const footprint = structure ? (entry.parts.includes('frame.small') ? 1 : entry.parts.includes('frame.medium') ? 2 : 3) : lookOf(entry.parts).radius;
      icon = entry.icon = { id: this.scene.add(iconMesh(entry.parts), { castShadow: false }), structure, footprint, size: of.size };
    }
    const scale = iconScale(this.ppt, icon.structure, icon.footprint) * grow;
    const z = this.iconHeight();
    const up = y + z * this.tilt;
    const it = this.next(icon.id, x, up, z, 0, team, scale);
    if (wear === 3) it.brightness = WRECK_DIM;
    if (wear) {
      const key = icon.size * 4 + wear;
      let notch = this.notches.get(key);
      if (notch === undefined) this.notches.set(key, (notch = this.scene.add(notchMesh(wear, icon.size), { castShadow: false })));
      this.next(notch, x, up, z, 0, team, scale);
    }
    // The arrow goes last only for singles: a group's badge is placed from its icon.
    if (grow > 1 || wear === 3 || icon.structure || this.ppt < POINTERS_FROM) return;
    let pointer = this.pointers.get(icon.size);
    if (pointer === undefined) this.pointers.set(icon.size, (pointer = this.scene.add(pointerMesh(icon.size), { castShadow: false })));
    this.next(pointer, x, up, z, heading, team, scale);
  }
}
