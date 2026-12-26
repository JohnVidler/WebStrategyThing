/**
 * Terrain for the scene renderer: `buildTerrainModel` (pure), then `addTerrain` to put it on a scene. For maps that can be
 * zoomed far out, build it twice (full and `{ detail: 'coarse' }`) and pick with `terrainDetail(ppt, was)`.
 */
import type { Camera, GfxScene, Instance } from '../scene';
import type { TerrainModel } from './model';

export { buildTerrainModel, levelHeight, rockLevel, terrainDetail, CHUNK, COLOURS, TerrainSurface, type TerrainChunk, type TerrainDetail, type TerrainModel, type TerrainOptions } from './model';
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
