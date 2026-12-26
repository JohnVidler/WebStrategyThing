/** What the terrain review sheets put on the ground: simple box vehicles for scale. */
import { Surface, mesh, placeChild, team, type GfxScene, type Instance } from '../scene';

export const BLUE = 0x3b82f6, RED = 0xe5484d;

/** Returns a maker of vehicles (hull and turret) at a tile position. */
export function addVehicles(scene: GfxScene): (x: number, y: number, heading: number, colour: number) => Instance[] {
  const hull = scene.add(
    mesh((m) => {
      m.box(-45, -32, 45, 32, 0, 26, { colour: 0x8b95a5, surface: Surface.Plates, chamfer: 6 });
      for (const s of [-1, 1]) m.box(-40, s * 24 - 8, 30, s * 24 + 8, 26, 32, { colour: team(), chamfer: 3 });
      m.box(34, -20, 43, 20, 26, 29, { colour: 0xc9a227, surface: Surface.Hazard });
    }),
    { pattern: 0.6 },
  );
  const turret = scene.add(
    mesh((m) => {
      m.drum(0, 0, 17, 0, 6, { colour: 0x20262e });
      m.box(-18, -14, 14, 14, 6, 22, { colour: team(0.92), chamfer: 5 });
      m.box(12, -4, 62, 4, 10, 18, { colour: 0xaab4c2, chamfer: 2 });
    }),
  );
  return (x, y, heading, colour) => {
    const base: Instance = { model: hull, x, y, z: 0, heading, team: colour, scale: 0.8 };
    return [base, placeChild(base, [-2, 0, 32], { model: turret, x: 0, y: 0, z: 0, heading: 0, team: 0 }, 0.3)];
  };
}
