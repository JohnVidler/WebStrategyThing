/** The drop pod and a few test blocks on plain ground: proves lighting, shadows, owner colour and pieces on pivots. */
import { addPod, POD_LEN, POD_TALL, POD_WID } from '../../mothership/pod';
import type { Sheet } from '../review';
import { Surface, mesh, placeChild, team, type Instance } from '../scene';

const GROUND = 0x161c24;
const sheet: Sheet = ({ scene, ppt, tilt, width, height, view, labelAt }) => {
  const ground = scene.add(
    mesh((m) => {
      const flat = (x0: number, y0: number, x1: number, y1: number, z: number, colour: number): void => m.face([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, 1], { colour, rim: false });
      flat(-3000, -2000, 3000, 2000, 0, GROUND);
      for (let x = -3000; x <= 3000; x += 100) flat(x - 1.5, -2000, x + 1.5, 2000, 0.3, 0x262f3c);
      for (let y = -2000; y <= 2000; y += 100) flat(-3000, y - 1.5, 3000, y + 1.5, 0.3, 0x262f3c);
    }),
    { castShadow: false },
  );
  // Its bells reach 26 below the pod's own floor.
  const pod = scene.add(mesh((m) => addPod(m, 0, 0, 26)), {
    glows: [-1, 1].flatMap((x) => [-1, 1].map((y) => ({ at: [(x * POD_LEN) / 2, (y * POD_WID) / 2, POD_TALL + 42] as const, colour: x < 0 ? 0xff4a3a : 0x4aff7a, radius: 24 }))),
  });
  const hull = scene.add(
    mesh((m) => {
      m.box(-45, -32, 45, 32, 0, 26, { colour: 0x8b95a5, surface: Surface.Plates, chamfer: 6 });
      for (const s of [-1, 1]) m.box(-40, s * 24 - 8, 30, s * 24 + 8, 26, 32, { colour: team(), chamfer: 3 });
      m.box(34, -20, 43, 20, 26, 29, { colour: 0xc9a227, surface: Surface.Hazard });
      m.box(-40, -12, -18, 12, 26, 34, { colour: 0x20262e, surface: Surface.Radiator, chamfer: 2 });
    }),
    { pattern: 0.6 },
  );
  const turret = scene.add(
    mesh((m) => {
      m.drum(0, 0, 17, 0, 6, { colour: 0x20262e });
      m.box(-18, -14, 14, 14, 6, 22, { colour: team(0.92), chamfer: 5 });
      m.box(12, -4, 62, 4, 10, 18, { colour: 0xaab4c2, chamfer: 2 });
      m.drum(-8, 0, 5, 22, 27, { colour: 0x7fd4ff, glow: 0.5 }, 8);
    }),
    { glows: [{ at: [-8, 0, 30], colour: 0x7fd4ff, radius: 16 }] },
  );
  const crate = scene.add(mesh((m) => m.box(-30, -30, 30, 30, 0, 60, { colour: 0xaab4c2, surface: Surface.Ribs, chamfer: 6 })));

  const items: Instance[] = [{ model: ground, x: 0, y: 0, z: 0, heading: 0, team: 0 }];
  const put = (model: number, x: number, y: number, heading: number, colour = 0x3b82f6, scale = 1): Instance => {
    const it = { model, x, y, z: 0, heading, team: colour, scale };
    items.push(it);
    return it;
  };
  const camera = { x: 0, y: 0, ppt, tilt };
  const scale = (2.5 * 100) / POD_LEN;
  for (const [x, y, heading, text] of [[-3.3, -1.7, 0, 'pod, heading 0'], [0, -1.7, 0.6, 'heading 0.6'], [3.3, -1.7, 2.4, 'heading 2.4']] as const) {
    put(pod, x, y, heading, 0, scale);
    labelAt(camera, x, y + 1.25, 0, text);
  }
  const colours = [0x3b82f6, 0xe5484d, 0x46b36b, 0xf2b134];
  const headings = [0, 0.6, 2.4, -1.2];
  colours.forEach((colour, i) => {
    const x = -3.4 + i * 1.6;
    const base = put(hull, x, 1.0, headings[i], colour);
    items.push(placeChild(base, [-2, 0, 34], { model: turret, x: 0, y: 0, z: 0, heading: 0, team: 0 }, i * 0.7 - 0.4));
  });
  put(crate, 3.2, 0.8, 0);
  put(crate, 3.9, 1.5, 0.6);
  put(crate, 3.0, 2.0, 2.4);
  labelAt(camera, -1, 2.3, 0, 'hull + turret, four owners');
  view(0, 0, width, height, camera, items);
};

export default sheet;
