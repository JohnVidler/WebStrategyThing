/**
 * Terrain for the scene renderer: `buildTerrainModel` (pure), then `addTerrain` to put it on a scene. For maps that can be
 * zoomed far out, build it twice (full and `{ detail: 'coarse' }`) and pick with `terrainDetail(ppt, was)`.
 */
import type { Terrain } from '@wst/engine';
import type { Budget } from '../lod/budget';
import type { Camera, GfxScene, Instance } from '../scene';
import { buildCrystalField, type CrystalChunk, type CrystalGround, type CrystalGroundOptions } from './crystalGround';
import { TerrainBuilder, type TerrainDetail, type TerrainModel } from './model';

export { buildTerrainModel, TerrainBuilder, levelHeight, rockLevel, terrainDetail, CHUNK, COLOURS, TerrainSurface, type TerrainChunk, type TerrainDetail, type TerrainModel, type TerrainOptions } from './model';
export { buildCrystalField, CRYSTAL_CHUNK, PATCH_VARIANTS, type CrystalChunk, type CrystalGround, type CrystalGroundOptions } from './crystalGround';
export { crystals, hall, ruin, shack, steamVent, tank, CRYSTAL_VARIANTS, type Scenery } from './scenery';

export interface TerrainInstances {
  readonly all: readonly Instance[];
  /** Those a `width` x `height` picture from `camera` can show. */
  visible(camera: Camera, width: number, height: number): Instance[];
  /** Frees the chunks' graphics memory, for when the map is done with or has changed. */
  remove(): void;
}

/** Takes every chunk into graphics memory. The scene keeps them: call once for each map. */
export function addTerrain(scene: GfxScene, model: TerrainModel): TerrainInstances {
  const all = model.chunks.map((c): Instance => ({ model: scene.add(c.mesh, { glows: c.glows }), x: c.x, y: c.y, z: 0, heading: 0, team: 0 }));
  return {
    all,
    remove() {
      for (const i of all) scene.remove(i.model);
    },
    visible(camera, width, height) {
      // A margin for shadows and for what stands (or lies) off the ground.
      const hw = width / 2 / camera.ppt + 2, hh = height / 2 / camera.ppt + 2;
      return all.filter((_, i) => {
        const c = model.chunks[i];
        return c.x < camera.x + hw && c.x + c.width > camera.x - hw && c.y < camera.y + hh && c.y + c.height > camera.y - hh;
      });
    },
  };
}

/**
 * The terrain of a match: built a chunk at a time, those nearest the middle of the screen first, and after a change only
 * the chunks it reaches are built again (the old ones stand until then).
 */
export class TerrainLayer {
  /** What is built, to draw: the same array throughout, changed as chunks are. */
  readonly instances: Instance[] = [];
  /** `Terrain.shape` as last read, and when that was (ms). */
  shape = -1;
  read = 0;
  private readonly builder: TerrainBuilder;
  private readonly held = new Map<number, Instance>();
  private readonly pending = new Set<number>();

  constructor(private readonly scene: Pick<GfxScene, 'add' | 'remove'>, private readonly terrain: Terrain, seed: number, detail: TerrainDetail) {
    this.builder = new TerrainBuilder(terrain, seed, { detail });
  }

  /** Every chunk is there (perhaps not yet the newest). */
  get complete(): boolean {
    return this.held.size === this.builder.count;
  }

  /** How many chunks wait to be built. */
  get waiting(): number {
    return this.pending.size;
  }

  /** Reads the terrain again. */
  refresh(now: number): void {
    this.shape = this.terrain.shape;
    this.read = now;
    for (const i of this.builder.update()) this.pending.add(i);
  }

  /** Builds what waits, as far as the budget goes: those nearest (x, y), tiles, first. */
  work(x: number, y: number, budget: Budget): void {
    while (this.pending.size && budget.affords()) {
      let next = -1, least = Infinity;
      for (const i of this.pending) {
        const at = this.builder.at(i), dx = at.x + at.width / 2 - x, dy = at.y + at.height / 2 - y;
        if (dx * dx + dy * dy < least) [next, least] = [i, dx * dx + dy * dy];
      }
      this.pending.delete(next);
      budget.run(() => this.put(next));
    }
  }

  private put(i: number): void {
    const c = this.builder.chunk(i);
    const old = this.held.get(i);
    const now: Instance = { model: 0, x: c.x, y: c.y, z: 0, heading: 0, team: 0 };
    if (old) this.scene.remove(old.model);
    now.model = this.scene.add(c.mesh, { glows: c.glows });
    this.held.set(i, now);
    if (old) this.instances[this.instances.indexOf(old)] = now;
    else this.instances.push(now);
  }

  remove(): void {
    for (const it of this.instances) this.scene.remove(it.model);
    this.instances.length = 0;
    this.held.clear();
    this.pending.clear();
  }
}

export interface CrystalLayer {
  /** What to draw (under the units, though the order does not matter): the same array until the next `update`. */
  readonly instances: readonly Instance[];
  /**
   * Brings the ground round the crystals up to date; only what has changed is rebuilt and uploaded again. With a budget,
   * true if some is left to do: call again with the same.
   */
  update(xs: ArrayLike<number>, ys: ArrayLike<number>, fill: ArrayLike<number>, budget?: Budget): boolean;
  remove(): void;
}

/** The crystal ground of one map on a scene. */
export function addCrystalLayer(scene: GfxScene, seed: number, open?: CrystalGroundOptions['open']): CrystalLayer {
  let ground: CrystalGround | undefined;
  const held = new Map<string, Instance[]>();
  const instances: Instance[] = [];
  const drop = (items: Instance[]): void => items.forEach((i) => scene.remove(i.model));
  return {
    instances,
    update(xs, ys, fill, budget) {
      ground = buildCrystalField(xs, ys, fill, seed, { open, previous: ground, budget });
      const name = (c: CrystalChunk): string => `${c.x},${c.y}|${c.key}`;
      const keys = new Set(ground.chunks.map(name));
      for (const [key, items] of held) {
        if (keys.has(key)) continue;
        drop(items);
        held.delete(key);
      }
      instances.length = 0;
      for (const c of ground.chunks) {
        const key = name(c);
        let items = held.get(key);
        if (!items) {
          const at = (model: number): Instance => ({ model, x: c.x, y: c.y, z: 0, heading: 0, team: 0 });
          items = [];
          if (c.ground.count) items.push(at(scene.add(c.ground, { decal: true, glows: c.glows })));
          if (c.litter.count) items.push(at(scene.add(c.litter)));
          held.set(key, items);
        }
        instances.push(...items);
      }
      return ground.pending;
    },
    remove() {
      for (const items of held.values()) drop(items);
      held.clear();
      instances.length = 0;
    },
  };
}
