/** The drone chassis in flight: a small swept-wing jet, with its modules on the spine and in pods on the wings. */
import { PARTS } from '@wst/engine';
import { Surface, type Point } from '../scene';
import { C, block, glow, owner, slabY, tube, wedge, type Ctx } from './kit';
import { addLauncher, addTurret, muzzleOf, type MissileSize } from './weapons';
import { fitting } from './modules';
import { boltScar, cable, fitted as broken, hangingPlate, hole, turned, bent, type Damage } from './damage';

export const jetFittings: readonly string[] = ['gun', 'pod0', 'pod1', 'pod2', 'pod3', 'fin-1', 'fin1'];

export function addJet(ctx: Ctx, parts: readonly string[], r: number, d: Damage): void {
  const { m, glows } = ctx;
  const floor = r * 1.5, deck = r * 1.9, mid = (floor + deck) / 2;
  wedge(m, -r * 1.35, r * 0.24, -r * 0.5, r * 0.34, floor, deck, { colour: C.steel, surface: Surface.Plates, chamfer: r * 0.08 });
  wedge(m, -r * 0.5, r * 0.34, r * 0.8, r * 0.3, floor, deck, { colour: C.white, chamfer: r * 0.09 });
  wedge(m, r * 0.8, r * 0.3, r * 1.75, r * 0.05, floor + r * 0.05, deck - r * 0.08, { colour: C.pale, chamfer: r * 0.05 });
  // The cockpit glass, which holds the computer.
  wedge(m, r * 0.55, r * 0.2, r * 1.15, r * 0.1, deck - r * 0.08, deck + r * 0.1, { colour: C.lens, glow: 0.35, chamfer: r * 0.05 });
  // Badly damaged, one wing has lost its tip and the rest of it is bent down.
  const torn = d.level > 1 ? (d.roll('wing') < 0.5 ? -1 : 1) : 0;
  for (const s of [-1, 1]) {
    if (s === torn) {
      bent(m, (p) => (Math.abs(p[1]) > r * 0.6 ? turned(p, [p[0], s * r * 0.6, mid], 0, -s * 0.45) : p), undefined, () => m.prism([[r * 0.55, s * r * 0.24], [-r * 0.2, s * r * 1.0], [-r * 0.55, s * r * 0.82], [-r * 0.7, s * r * 1.15], [-r * 0.45, s * r * 0.24]], mid - r * 0.06, mid + r * 0.08, { colour: owner }));
      cable(m, [-r * 0.5, s * r * 0.9, mid], [-r * 1.1, s * r * 1.3, mid - r * 0.5], r);
    } else {
    // Swept wings in the owner's colour, with a lamp at each tip, and tail planes.
    m.prism([[r * 0.55, s * r * 0.24], [-r * 0.6, s * r * 1.75], [-r * 1.0, s * r * 1.75], [-r * 0.45, s * r * 0.24]], mid - r * 0.06, mid + r * 0.08, { colour: owner, chamfer: r * 0.04 });
    block(m, -r * 0.8, s * r * 1.76, mid - r * 0.1, mid + r * 0.12, r * 0.5, r * 0.1, { colour: C.dark, rim: false });
    glow(glows, -r * 0.6, s * r * 1.8, mid + r * 0.1, s > 0 ? C.green : C.red, r * 0.3, 0.9);
    }
    m.prism([[-r * 0.85, s * r * 0.2], [-r * 1.45, s * r * 0.85], [-r * 1.7, s * r * 0.85], [-r * 1.35, s * r * 0.2]], mid, mid + r * 0.1, { colour: owner });
    const fin = (): void => slabY(m, [[-r * 1.35, deck - 2], [-r * 0.8, deck - 2], [-r * 1.3, deck + r * 0.6], [-r * 1.55, deck + r * 0.6]], s * r * 0.16, s * r * 0.24, { colour: C.gold });
    if (d.hit(`fin${s}`)) bent(m, (p) => turned(p, [p[0], s * r * 0.2, deck - 2], 0, -s * 1.25), undefined, fin);
    else fin();
  }
  if (d.level) {
    // A panel sprung from the fuselage.
    const s = d.roll('flank') < 0.5 ? -1 : 1;
    boltScar(m, -r * 0.15, s * r * 0.18, deck, r * 0.6, r * 0.22);
    hangingPlate(m, -r * 0.15, s * r * 0.25, deck, r * 0.6, s * r * 0.65, r * 0.4, { colour: C.white }, r * 0.15);
  }
  if (d.level > 1) hole(m, r * 0.15, -torn * r * 0.45, mid + r * 0.14, r * 0.3, r * 0.25, d.roll('hole'));
  tube(m, -r * 1.65, -r * 1.3, 0, mid, r * 0.2, { colour: C.dark });
  glow(glows, -r * 1.75, 0, mid, C.amber, r * 0.55, 1);

  const mods = parts.filter((id) => PARTS[id] && !['chassis', 'motor', 'cpu', 'armor'].includes(PARTS[id].slot));
  const weapons = mods.filter((id) => PARTS[id].slot === 'weapon').slice(0, 1);
  for (const id of weapons) {
    const hit = d.hit('gun');
    const s = r * 0.32, pivot: Point = [r * 0.05, 0, deck - 1];
    const missile = id.startsWith('missile.') ? (id.slice(8) as MissileSize) : undefined;
    ctx.piece('turret', pivot, (p, g) => {
      const make = (): void => (missile ? addLauncher(p, s, 3, missile) : addTurret(p, hit ? [] : g, id, s));
      if (hit) bent(p, (at) => (at[0] > s ? turned(turned(at, [s, 0, s * 0.7], 2, 0.4), [s, 0, s * 0.7], 1, 0.25) : at), undefined, make);
      else make();
    }, { muzzles: muzzleOf(id, s) });
  }
  // Heavier cpus than the plain one show behind the cockpit; everything else rides on the wings.
  const cpu = parts.find((id) => id === 'cpu.fast' || id === 'cpu.quantum');
  if (cpu) fitting(ctx, cpu, -r * 0.6, 0, deck, r * 0.8);
  const pods: readonly (readonly [number, number])[] = [[-0.45, 0.75], [-0.45, -0.75], [-0.75, 1.3], [-0.75, -1.3]];
  for (const [i, id] of mods.filter((id) => PARTS[id].slot !== 'weapon').slice(0, pods.length).entries()) {
    const x = pods[i][0] * r, y = pods[i][1] * r;
    broken(ctx, d, `pod${i}`, [x, y, mid], r * 0.75, () => pod(id, x, y));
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
