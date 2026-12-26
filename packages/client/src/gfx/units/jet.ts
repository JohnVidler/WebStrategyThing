/** The drone chassis in flight: a small swept-wing jet, with its modules on the spine and in pods on the wings. */
import { PARTS } from '@wst/engine';
import { Surface, type Point } from '../scene';
import { C, block, glow, owner, ownerDim, slabY, tube, wedge, type Ctx } from './kit';
import { addLauncher, addTurret, muzzleOf, turretRing, type MissileSize } from './weapons';
import { fitting } from './modules';
import { mount, type Damage } from './damage';

export function addJet(ctx: Ctx, parts: readonly string[], r: number, d: Damage): void {
  const { m, glows } = ctx;
  const floor = r * 1.5, deck = r * 1.9, mid = (floor + deck) / 2;
  wedge(m, -r * 1.35, r * 0.24, -r * 0.5, r * 0.34, floor, deck, { colour: C.steel, surface: Surface.Plates, chamfer: r * 0.08 });
  wedge(m, -r * 0.5, r * 0.34, r * 0.8, r * 0.3, floor, deck, { colour: C.white, chamfer: r * 0.09 });
  wedge(m, r * 0.8, r * 0.3, r * 1.75, r * 0.05, floor + r * 0.05, deck - r * 0.08, { colour: C.pale, chamfer: r * 0.05 });
  // The cockpit glass, which holds the computer.
  wedge(m, r * 0.55, r * 0.2, r * 1.15, r * 0.1, deck - r * 0.08, deck + r * 0.1, { colour: C.lens, glow: 0.35, chamfer: r * 0.05 });
  // A broken rotor takes one tail plane: the wings stay.
  const missing = d.drive(2);
  for (const s of [-1, 1]) {
    // Swept wings in the owner's colour, with a lamp at each tip, and tail planes.
    m.prism([[r * 0.55, s * r * 0.24], [-r * 0.6, s * r * 1.75], [-r * 1.0, s * r * 1.75], [-r * 0.45, s * r * 0.24]], mid - r * 0.06, mid + r * 0.08, { colour: owner, chamfer: r * 0.04 });
    d.trim(m, `tip${s}`, () => block(m, -r * 0.8, s * r * 1.76, mid - r * 0.1, mid + r * 0.12, r * 0.5, r * 0.1, { colour: C.dark, rim: false }));
    if (!d.wreck) glow(glows, -r * 0.6, s * r * 1.8, mid + r * 0.1, s > 0 ? C.green : C.red, r * 0.3, 0.9);
    if (missing !== (s > 0 ? 1 : 0)) d.trim(m, `tail${s}`, () => m.prism([[-r * 0.85, s * r * 0.2], [-r * 1.45, s * r * 0.85], [-r * 1.7, s * r * 0.85], [-r * 1.35, s * r * 0.2]], mid, mid + r * 0.1, { colour: owner }));
    d.trim(m, `fin${s}`, () => slabY(m, [[-r * 1.35, deck - 2], [-r * 0.8, deck - 2], [-r * 1.3, deck + r * 0.6], [-r * 1.55, deck + r * 0.6]], s * r * 0.16, s * r * 0.24, { colour: C.gold }), [-r * 1.1, s * r * 0.2, deck, r * 0.55, r * 0.14]);
  }
  // Panels on the spine of the wing roots.
  for (const s of [-1, 1]) d.trim(m, `panel${s}`, () => block(m, -r * 0.15, s * r * 0.5, mid + r * 0.06, mid + r * 0.14, r * 0.5, r * 0.3, { colour: ownerDim, chamfer: 2 }), [-r * 0.15, s * r * 0.5, mid + r * 0.08, r * 0.5, r * 0.3]);
  tube(m, -r * 1.65, -r * 1.3, 0, mid, r * 0.2, { colour: C.dark });
  glow(glows, -r * 1.75, 0, mid, C.amber, r * 0.55, 1);

  const listed = parts.map((id, i) => ({ id, i })).filter(({ id }) => PARTS[id] && !['chassis', 'motor', 'cpu', 'armor'].includes(PARTS[id].slot));
  for (const { id, i } of listed.filter(({ id }) => PARTS[id].slot === 'weapon').slice(0, 1)) {
    const s = r * 0.32, pivot: Point = [r * 0.05, 0, deck - 1];
    const missile = id.startsWith('missile.') ? (id.slice(8) as MissileSize) : undefined;
    if (d.wreck) mount(m, pivot[0], 0, deck, s * 2, s * 2);
    else {
      ctx.piece('turret', pivot, (p, g) => {
        if (d.gone(i)) turretRing(p, s, !!missile);
        else if (missile) addLauncher(p, s, 3, missile);
        else addTurret(p, g, id, s);
      }, { muzzles: muzzleOf(id, s) });
    }
  }
  // Heavier cpus than the plain one show behind the cockpit; everything else rides on the wings.
  const cpu = parts.findIndex((id) => id === 'cpu.fast' || id === 'cpu.quantum');
  if (cpu >= 0) {
    if (d.gone(cpu)) mount(m, -r * 0.6, 0, deck, r * 0.4, r * 0.4);
    else fitting(ctx, parts[cpu], -r * 0.6, 0, deck, r * 0.8);
  }
  const pods: readonly (readonly [number, number])[] = [[-0.45, 0.75], [-0.45, -0.75], [-0.75, 1.3], [-0.75, -1.3]];
  for (const [n, { id, i }] of listed.filter(({ id }) => PARTS[id].slot !== 'weapon').slice(0, pods.length).entries()) {
    const x = pods[n][0] * r, y = pods[n][1] * r;
    if (d.gone(i)) mount(m, x, y, mid + r * 0.08, r * 0.6, r * 0.3);
    else pod(id, x, y);
  }

  function pod(id: string, x: number, y: number): void {
    if (PARTS[id].slot === 'battery') {
      tube(m, x - r * 0.5, x + r * 0.45, y, mid + r * 0.14, r * 0.17, { colour: C.gold });
      block(m, x + r * 0.47, y, mid + r * 0.05, mid + r * 0.23, r * 0.08, r * 0.18, { colour: C.green, glow: 0.6, rim: false });
    } else if (PARTS[id].slot === 'sensor' || PARTS[id].slot === 'radar') {
      tube(m, x - r * 0.3, x + r * 0.4, y, mid + r * 0.14, r * 0.15, { colour: C.pale });
      tube(m, x + r * 0.4, x + r * 0.55, y, mid + r * 0.14, r * 0.12, { colour: C.lens, glow: 1 });
    } else {
      fitting(ctx, id, x, y, mid + r * 0.06, r * 0.75);
    }
  }
}
