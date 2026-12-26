/**
 * Terrain for the scene renderer: `buildTerrainModel` (pure), then `addTerrain` to put it on a scene. For maps that can be
 * zoomed far out, build it twice (full and `{ detail: 'coarse' }`) and pick with `terrainDetail(ppt, was)`.
 */
import type { Camera, GfxScene, Instance } from '../scene';
import { buildCrystalField, type CrystalChunk, type CrystalGround, type CrystalGroundOptions } from './crystalGround';
import type { TerrainModel } from './model';

export { buildTerrainModel, levelHeight, rockLevel, terrainDetail, CHUNK, COLOURS, TerrainSurface, type TerrainChunk, type TerrainDetail, type TerrainModel, type TerrainOptions } from './model';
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

export interface CrystalLayer {
  /** What to draw (under the units, though the order does not matter): the same array until the next `update`. */
  readonly instances: readonly Instance[];
  /** Brings the ground round the crystals up to date; only what has changed is rebuilt and uploaded again. */
  update(xs: ArrayLike<number>, ys: ArrayLike<number>, fill: ArrayLike<number>): void;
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
    update(xs, ys, fill) {
      ground = buildCrystalField(xs, ys, fill, seed, { open, previous: ground });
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
    },
    remove() {
      for (const items of held.values()) drop(items);
      held.clear();
      instances.length = 0;
    },
  };
}
