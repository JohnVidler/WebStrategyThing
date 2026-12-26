/**
 * Which level of detail to draw, and the models for it: added to the scene the first time a design is seen at that level,
 * and drawn from a pool of instances that is reused frame after frame.
 */
import { placeChild, type GfxScene, type Instance, type Mesh, type Point } from '../scene';
import { buildUnitModel, type UnitModel } from '../units/index';
import type { PieceKind } from '../units/kit';
import { badgeMesh, badgeText, CLUSTER_BELOW } from './cluster';
import { iconMesh, iconOf, pointerMesh } from './icon';
import { buildSimpleModel } from './simple';

export type Level = 'full' | 'simple' | 'icon';

/** Pixels per tile from which each level is used. */
export const FULL_FROM = 36;
export const SIMPLE_FROM = 14;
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

/** The scale of an icon instance at this zoom: no smaller than it can be read, and otherwise about the size of the thing. */
export function iconScale(ppt: number, structure: boolean, footprint: number): number {
  return structure ? Math.max(BUILDING_ICON_PX / ppt, footprint * 0.82) : Math.max(ICON_PX / ppt, 0.8);
}

/** How high icons float, tiles: over anything that stands. Each sits a step apart, so that overlapping ones do not mix. */
export const ICON_Z = 4;
const ICON_STEPS = 64;
const ICON_STEP = 0.05;

interface Built {
  readonly hull: number;
  readonly pieces: readonly { readonly id: number; readonly kind: PieceKind; readonly pivot: Point }[];
}

interface Entry {
  readonly parts: readonly string[];
  full?: Built;
  simple?: Built;
  icon?: { id: number; structure: boolean; footprint: number; size: number };
}

export class LodUnits {
  /** Pass to `scene.draw` with `{ count }`: only the first `count` are this frame's. */
  readonly instances: Instance[] = [];
  count = 0;

  private readonly byList = new WeakMap<readonly string[], Entry>();
  private readonly byKey = new Map<string, Entry>();
  private readonly pointers = new Map<number, number>();
  private readonly badges = new Map<string, number>();
  private ppt = 48;
  private tilt = 0;
  private icons = 0;

  constructor(private readonly scene: Pick<GfxScene, 'add'>) {}

  /** Starts a frame. */
  begin(ppt: number, tilt: number): void {
    this.ppt = ppt;
    this.tilt = tilt;
    this.count = 0;
    this.icons = 0;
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
    if (!entry) this.byKey.set(key, (entry = { parts: [...parts] }));
    this.byList.set(parts, entry);
    return entry;
  }

  private add(model: UnitModel): Built {
    const options = { pattern: model.pattern };
    return {
      hull: this.scene.add(model.hull, { ...options, glows: model.glows }),
      pieces: model.pieces.map((p) => ({ id: this.scene.add(p.mesh as Mesh, { ...options, glows: p.glows }), kind: p.kind, pivot: p.pivot })),
    };
  }

  private next(model: number, x: number, y: number, z: number, heading: number, team: number, scale: number): Instance {
    let it = this.instances[this.count];
    if (!it) this.instances[this.count] = it = { model, x, y, z, heading, team, scale, brightness: 1, lights: 1 };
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
    return it;
  }

  /** An instance that draws nothing but takes its place as given, for the pool: e.g. the ground, or a cluster's badge. */
  place(model: number, x: number, y: number, z: number, heading: number, team: number, scale = 1): Instance {
    return this.next(model, x, y, z, heading, team, scale);
  }

  /** Adds one unit or building. `aim` turns turrets (and arms) from the heading; `spin` turns dishes and rotors. */
  unit(parts: readonly string[], x: number, y: number, heading: number, team: number, level: Level, aim = 0, spin = 0.5): void {
    const entry = this.entry(parts);
    if (level === 'icon') return this.icon(entry, x, y, heading, team);
    const built = level === 'full' ? (entry.full ??= this.add(buildUnitModel(entry.parts))) : (entry.simple ??= this.add(buildSimpleModel(entry.parts)));
    const base = this.next(built.hull, x, y, 0, heading, team, 1);
    for (let i = 0; i < built.pieces.length; i++) {
      const p = built.pieces[i];
      const child = this.next(p.id, 0, 0, 0, 0, team, 1);
      placeChild(base, p.pivot, child, p.kind === 'turret' ? aim : p.kind === 'arm' ? aim * 0.4 : spin + i * 0.8);
    }
  }

  /** Hangs a count on the icon added last (a group): nothing for one. Badges float over every icon. */
  badge(count: number): void {
    if (count < 2 || !this.count) return;
    const under = this.instances[this.count - 1];
    const text = badgeText(count);
    let model = this.badges.get(text);
    if (model === undefined) this.badges.set(text, (model = this.scene.add(badgeMesh(count), { castShadow: false })));
    const z = under.z + ICON_STEPS * ICON_STEP;
    this.next(model, under.x, under.y + (z - under.z) * this.tilt, z, 0, under.team, under.scale ?? 1);
  }

  /** Where the next icon floats. Its `y` must be moved by `z * tilt` to show over its ground point. */
  iconHeight(): number {
    return ICON_Z + (this.icons++ % ICON_STEPS) * ICON_STEP;
  }

  private icon(entry: Entry, x: number, y: number, heading: number, team: number): void {
    let icon = entry.icon;
    if (!icon) {
      const of = iconOf(entry.parts);
      const structure = of.frameKind === 'building';
      const footprint = structure ? (entry.parts.includes('frame.small') ? 1 : entry.parts.includes('frame.medium') ? 2 : 3) : 0;
      icon = entry.icon = { id: this.scene.add(iconMesh(entry.parts), { castShadow: false }), structure, footprint, size: of.size };
    }
    const scale = iconScale(this.ppt, icon.structure, icon.footprint);
    const z = this.iconHeight();
    const up = y + z * this.tilt;
    this.next(icon.id, x, up, z, 0, team, scale);
    if (icon.structure || this.ppt < POINTERS_FROM) return;
    let pointer = this.pointers.get(icon.size);
    if (pointer === undefined) this.pointers.set(icon.size, (pointer = this.scene.add(pointerMesh(icon.size), { castShadow: false })));
    this.next(pointer, x, up, z, heading, team, scale);
  }
}
