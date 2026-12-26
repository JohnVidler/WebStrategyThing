/** The plain ground of the review sheets, with a line every tile, and the designs they show. */
import { COLOSSUS_CLASS, HARVESTER_CLASS, HAWK_CLASS, HQ_CLASS, LASER_TURRET_CLASS, LIGHT_FACTORY_CLASS, SCOUT_CLASS, SKIMMER_CLASS, SOLAR_CLASS, TANK_CLASS, WALKER_CLASS } from '@wst/engine';
import { mesh, type GfxScene, type Instance } from '../scene';

export const BLUE = 0x3b82f6;
export const RED = 0xe5484d;

export const UNIT_CLASSES = [SCOUT_CLASS, HARVESTER_CLASS, TANK_CLASS, WALKER_CLASS, HAWK_CLASS, SKIMMER_CLASS, COLOSSUS_CLASS];
export const BUILDING_CLASSES = [HQ_CLASS, LIGHT_FACTORY_CLASS, LASER_TURRET_CLASS, SOLAR_CLASS];
export { SCOUT_CLASS, HARVESTER_CLASS, TANK_CLASS, WALKER_CLASS, HAWK_CLASS, SKIMMER_CLASS };

export function ground(scene: GfxScene): Instance {
  const model = scene.add(
    mesh((m) => {
      const flat = (x0: number, y0: number, x1: number, y1: number, z: number, colour: number): void => m.face([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, 1], { colour, rim: false });
      flat(-4000, -3000, 4000, 3000, 0, 0x2a313b);
      for (let x = -4000; x <= 4000; x += 100) flat(x - 1, -3000, x + 1, 3000, 0.3, 0x343d49);
      for (let y = -3000; y <= 3000; y += 100) flat(-4000, y - 1, 4000, y + 1, 0.3, 0x343d49);
    }),
    { castShadow: false },
  );
  return { model, x: 0, y: 0, z: 0, heading: 0, team: 0 };
}
