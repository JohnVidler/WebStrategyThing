/** Terrain for the scene renderer: `buildTerrainModel` (pure), then `addTerrain` to put it on a scene. */
import type { Camera, GfxScene, Instance } from '../scene';
import type { TerrainModel } from './model';

export { buildTerrainModel, levelHeight, rockLevel, CHUNK, COLOURS, TerrainSurface, type TerrainChunk, type TerrainModel } from './model';
export { crystals, ruin, steamVent, tank, type Scenery } from './scenery';

export interface TerrainInstances {
  readonly all: readonly Instance[];
  /** Those a `width` x `height` picture from `camera` can show. */
  visible(camera: Camera, width: number, height: number): Instance[];
}

/** Takes every chunk into graphics memory. The scene keeps them: call once for each map. */
export function addTerrain(scene: GfxScene, model: TerrainModel): TerrainInstances {
  const all = model.chunks.map((c): Instance => ({ model: scene.add(c.mesh, { glows: c.glows }), x: c.x, y: c.y, z: 0, heading: 0, team: 0 }));
  return {
    all,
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
