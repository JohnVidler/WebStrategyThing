/**
 * A mobile design: running gear, hull, then every module in its own place on the deck. Turrets go first, amidships and out to
 * the shoulders; the cargo takes the stern and the batteries hang off the tail; armour is bolted along the flanks. Everything
 * else takes the free spot nearest the place it likes best, so that modules neither sit in each other nor under a turret.
 */
import { PARTS } from '@wst/engine';
import { lookOf } from '../../art';
import { Surface, type Point } from '../scene';
import { C, bin, block, crate, owner, ownerDim, wedge, type Ctx } from './kit';
import { addDrive, bodyOf, type Body, type Drive, type Size } from './drives';
import { addHull, halfWidthAt } from './hulls';
import { addJet } from './jet';
import { addLauncher, addTurret, muzzleOf, WEAPON_SCALE, type MissileSize } from './weapons';
import { cells, fitting, packs, radarDish, sensorMast, workArm } from './modules';

function driveOf(parts: readonly string[]): Drive {
  const l = lookOf(parts);
  if (l.motor === 'rotor') return 'rotor';
  if (l.motor === 'legs') return 'legs';
  if (l.motor === 'huge') return 'bigTracks';
  if (parts.includes('motor.hover')) return 'hover';
  if (parts.includes('motor.amphibious')) return 'amphibious';
  if (l.motor === 'large') return 'tracks';
  if (parts.includes('motor.turbo')) return 'turbo';
  return l.motor === 'small' ? 'wheels' : 'none';
}

/** Plates bolted along both flanks, in pairs; heavy plate is thicker, darker-capped and taller. Two or more add a bow plate. */
function armour(ctx: Ctx, b: Body, size: Size, light: number, heavy: number): void {
  const { m } = ctx;
  const { r, tier } = size;
  const total = Math.min(light + heavy, 6);
  if (!total) return;
  const thick = r * (heavy ? 0.3 : 0.2), lift = r * (heavy ? 0.5 : 0.3);
  const runs = Math.min(total + 1, 4);
  const from = -0.72, to = tier === 4 ? 0.62 : 0.56;
  for (let i = 0; i < runs; i++) {
    const a = from + ((to - from) * i) / runs, z = from + ((to - from) * (i + 1)) / runs;
    const x0 = a * b.halfL + 1.5, x1 = z * b.halfL - 1.5;
    // On the colossus the plates stand outside the corner towers.
    const w = tier === 5 ? b.halfW * 1.05 : halfWidthAt(b, tier, (a + z) / 2);
    for (const s of [-1, 1]) {
      const y = s * (w + thick * 0.45);
      block(m, (x0 + x1) / 2, y, b.deck - r * 0.3, b.deck + lift, x1 - x0 - 2, thick, { colour: heavy ? C.steel : C.pale, chamfer: thick * 0.35 });
      block(m, (x0 + x1) / 2, y, b.deck + lift - 1, b.deck + lift + r * 0.04, (x1 - x0) * 0.4, thick * 0.34, { colour: C.gold, rim: false });
      for (const f of [0.2, 0.8]) block(m, x0 + (x1 - x0) * f, y, b.deck + lift - 1, b.deck + lift + r * (heavy ? 0.1 : 0.05), r * 0.09, r * 0.09, { colour: C.tyre, rim: false });
      // Inboard brackets, where the plate stands clear of a narrow waist.
      if (tier === 5) block(m, (x0 + x1) / 2, s * b.halfW * 0.86, b.deck - r * 0.28, b.deck - r * 0.14, (x1 - x0) * 0.3, b.halfW * 0.4, { colour: C.dark, rim: false });
    }
  }
  if (total >= 2) {
    const bow = tier === 4 ? 0.66 : 0.9;
    const w = halfWidthAt(b, tier, bow) * (tier === 5 ? 0.7 : 1);
    wedge(m, bow * b.halfL, w + thick * 0.4, bow * b.halfL + thick, w * 0.85, b.floor, b.deck + lift * 0.4, { colour: C.steel, surface: Surface.Plates });
  }
}

/** A place on the deck that something fills: `weight` is how much it matters that nothing else goes there. */
interface Taken {
  readonly x: number;
  readonly y: number;
  readonly rad: number;
  readonly weight: number;
}

/** A turret's place: [along the body as a fraction of half its length, across as a fraction of the radius, size]. */
type Mount = readonly [number, number, number];

function mounts(count: number, main: number): readonly Mount[] {
  if (count <= 1) return [[main, 0, 1]];
  if (count === 2) return [[Math.max(main, 0.3), 0, 1], [-0.55, 0, 0.74]];
  const three: Mount[] = [[0.05, 0, 1], [0.6, -0.58, 0.62], [0.6, 0.58, 0.62]];
  return count === 3 ? three : [...three, [-0.66, 0, 0.7]];
}

/** How big each fitting is on the deck, against the chassis radius. */
function footprint(id: string): number {
  if (id === 'hangar.bay') return 0.48;
  if (id === 'solar.panel' || id === 'shield.emitter') return 0.28;
  if (id.startsWith('radio.') || id === 'cpu.basic') return 0.14;
  return 0.22;
}

/** The most fittings shown, by size tier: beyond this a deck is only clutter. */
const MOST: readonly number[] = [3, 5, 6, 7, 9, 11];

export function addVehicle(ctx: Ctx, parts: readonly string[]): void {
  const look = lookOf(parts);
  const { m } = ctx;
  const size: Size = { r: Math.max(12, look.radius * 100), tier: Math.max(0, Math.min(5, look.size)), long: look.long };
  const { r, tier } = size;
  const drive = driveOf(parts);
  const airframe = parts.includes('chassis.drone');
  if (airframe && drive === 'rotor') return addJet(ctx, parts, r);
  const b = bodyOf(drive, size);
  addDrive(ctx, drive, b, size, look.legs === 'none' ? 'light' : look.legs);
  addHull(m, drive, b, size, airframe);
  const flying = drive === 'rotor';
  const deck = b.deck;
  const widthAt = (fx: number): number => halfWidthAt(b, tier, fx, airframe);

  const mods = parts.filter((id) => PARTS[id] && PARTS[id].slot !== 'chassis' && PARTS[id].slot !== 'motor');
  const of = (...slots: string[]): string[] => mods.filter((id) => slots.includes(PARTS[id].slot));
  const weapons = of('weapon').slice(0, 4);
  const arms = of('builder', 'repair').slice(0, 3);
  const batteries = of('battery');
  const cargo = look.cargo;
  const taken: Taken[] = [];

  // The cargo takes the stern; the more bays, the longer and deeper. A hold is a second tier on top.
  const binFront = cargo ? Math.min(0.3, -0.3 + cargo * 0.18) : -1;
  const hold = mods.includes('cargo.hold');
  const high = cargo ? r * (0.34 + 0.08 * Math.min(cargo, 3)) : 0;
  const binBase = flying ? b.floor - high : deck - 1;
  if (cargo) {
    const w = Math.min(widthAt(-0.5) * (tier === 4 ? 1.1 : 0.96), b.halfW);
    const x0 = -b.halfL * (flying ? 0.95 : 0.9), x1 = binFront * b.halfL;
    (weapons.length || hold ? crate : bin)(m, x0, x1, w, binBase, flying ? high * 0.8 : high);
    if (hold) {
      // A hold: tall ribbed sides, hoops across it and a hatch.
      const top = binBase + (flying ? high * 0.8 : high);
      for (const s of [-1, 1]) block(m, (x0 + x1) / 2, s * w * 0.94, deck - 1, top + r * 0.16, (x1 - x0) * 0.96, r * 0.14, { colour: C.steel, surface: Surface.Ribs, chamfer: 2 });
      for (const f of [0.08, 0.5, 0.92]) block(m, x0 + (x1 - x0) * f, 0, top + r * 0.12, top + r * 0.2, r * 0.12, w * 2, { colour: C.gold, chamfer: 1 });
    }
    // A scoop under the bow: what gathers the ore.
    if (!weapons.length && !flying) {
      const bow = b.halfL * (tier === 4 ? 1.25 : 1);
      wedge(m, bow - 2, b.halfW * 0.5, bow + r * 0.34, b.halfW * 0.92, r * 0.1, r * 0.3, { colour: C.gold, surface: Surface.Hazard });
      for (const s of [-1, 1]) block(m, bow + r * 0.2, s * b.halfW * 0.74, r * 0.08, r * 0.42, r * 0.34, r * 0.1, { colour: C.dark, rim: false });
      block(m, bow - r * 0.02, 0, r * 0.14, b.floor + r * 0.06, r * 0.2, r * 0.34, { colour: C.dark, rim: false });
    }
  }
  const overBin = (x: number): number => (cargo && !flying && x < binFront * b.halfL ? high + (hold ? r * 0.18 : 0) : 0);

  // Turrets.
  const main = cargo ? Math.max(0.36, binFront + 0.34) : arms.length ? 0.22 : tier === 4 ? 0.1 : -0.05;
  const places = mounts(weapons.length, main);
  for (const [i, id] of weapons.entries()) {
    const [fx, fy, k] = places[i];
    const x = fx * b.halfL, y = fy * r;
    const big = tier === 5 ? 0.95 : tier === 4 ? 0.9 : 1;
    const s = r * (WEAPON_SCALE[id] ?? 0.42) * k * big * (cargo && tier < 3 ? 0.9 : 1);
    // A turret astern stands on a taller ring, to fire over the one ahead of it.
    const raise = (tier >= 4 ? r * 0.18 : 0) + (i && fx < 0 ? r * 0.3 : 0) + overBin(x);
    const z = deck + raise;
    if (raise) m.drum(x, y, s * 1.05, deck - 1, z + 1, { colour: C.mid, chamfer: 3 }, 8);
    const missile = id.startsWith('missile.') ? (id.slice(8) as MissileSize) : undefined;
    const half = missile ? s * ({ small: 0.95, medium: 1.1, large: 1.1, huge: 1.2 }[missile] ?? 1.1) : s;
    ctx.piece('turret', [x, y, z], (p, glows) => {
      if (missile) addLauncher(p, half, 3, missile);
      else addTurret(p, glows, id, half);
    }, { muzzles: muzzleOf(id, half) });
    taken.push({ x, y, rad: s * 1.25, weight: 4 });
    // Under the barrel: better not, if there is room elsewhere.
    for (const along of [2, 3]) taken.push({ x: x + s * along, y, rad: s * 0.5, weight: 0.5 });
  }

  // Unarmed: a cab for the driver (or the computer) up front, so it has a face.
  if (!weapons.length && !flying && drive !== 'none') {
    const x = Math.max(binFront + 0.36, 0.34) * b.halfL;
    const w = widthAt(x / b.halfL) * 0.62;
    if (cargo || arms.length) {
      wedge(m, x - r * 0.28, w, x + r * 0.28, w * 0.8, deck - 1, deck + r * 0.38, { colour: C.steel, chamfer: r * 0.09 });
      block(m, x - r * 0.04, 0, deck + r * 0.37, deck + r * 0.46, r * 0.34, w * 1.2, { colour: owner, chamfer: 2 });
      block(m, x + r * 0.27, 0, deck + r * 0.1, deck + r * 0.28, r * 0.05, w * 1.1, { colour: C.lens, glow: 0.45, rim: false });
      taken.push({ x, y: 0, rad: r * 0.38, weight: 4 });
    } else {
      // Bare: just a low hatch over the empty mount.
      block(m, 0, 0, deck - 1, deck + r * 0.04, r * 0.4, r * 0.4, { colour: C.mid, chamfer: 2 });
      taken.push({ x: 0, y: 0, rad: r * 0.26, weight: 4 });
    }
  }
  if (flying) block(m, b.halfL * 0.72, 0, deck - 1, deck + r * 0.12, r * 0.3, b.halfW, { colour: C.lens, glow: 0.4, chamfer: 3 });
  // A stripe of the owner's colour down the spine, where nothing else sits on it.
  if (!cargo) block(m, -b.halfL * 0.62, 0, deck - 1, deck + r * 0.06, b.halfL * 0.42, b.halfW * 0.8, { colour: owner, chamfer: 2 });
  if (flying) block(m, b.halfL * 0.2, 0, deck - 1, deck + r * 0.07, b.halfL * 0.7, b.halfW * 1.2, { colour: owner, chamfer: 2 });

  // Exhaust stacks on the big hulls.
  if (tier >= 3 && !flying) {
    for (const s of [-1, 1]) {
      const x = -b.halfL * 0.86, y = s * widthAt(-0.86) * (tier === 5 ? 0.4 : 0.66);
      m.drum(x, y, r * 0.1, deck - 1, deck + r * 0.45, { colour: C.dark, chamfer: 2 }, 8);
      m.drum(x, y, r * 0.12, deck + r * 0.2, deck + r * 0.3, { colour: ownerDim, rim: false }, 8);
      taken.push({ x, y, rad: r * 0.13, weight: 2 });
    }
  }

  /** The free spot nearest (fx, fy): fractions of the half-length and of the hull's half-width there. */
  const spot = (fx: number, fy: number, rad: number): Point => {
    let best: Point = [0, 0, deck], least = Infinity;
    for (const cx of [0.82, 0.6, 0.38, 0.16, -0.06, -0.28, -0.5, -0.72, -0.9]) {
      for (const cy of [-0.8, -0.45, 0, 0.45, 0.8]) {
        const x = cx * b.halfL * (flying ? 0.75 : 1), y = cy * widthAt(cx);
        let score = Math.hypot((cx - fx) * b.halfL, y - fy * widthAt(cx)) * 0.25 + (overBin(x) ? r * 0.12 : 0);
        for (const t of taken) score += Math.max(0, rad + t.rad - Math.hypot(x - t.x, y - t.y)) * t.weight;
        if (score >= least) continue;
        least = score;
        // The nose drops, and the colossus carries towers at its corners.
        const nose = cx > 0.6 && tier !== 5 ? (deck - b.floor) * 0.3 : 0;
        const tower = tier === 5 && Math.abs(cx) > 0.55 && Math.abs(cy) > 0.5 ? r * 0.38 : 0;
        best = [x, y, deck - nose + Math.max(tower, overBin(x))];
      }
    }
    taken.push({ x: best[0], y: best[1], rad, weight: 2 });
    return best;
  };

  // Everything that is not placed above, the biggest first.
  const fitted = of('cpu', 'memory', 'shield', 'light', 'smoke', 'defence', 'hangar', 'comms', 'generator');
  const counts = new Map<string, number>();
  const rest = fitted
    .filter((id) => {
      const n = (counts.get(id) ?? 0) + 1;
      counts.set(id, n);
      return n <= (id === 'solar.panel' ? 4 : 2);
    })
    // The plain computer is the last to be given room.
    .sort((p, q) => (p === 'cpu.basic' ? 1 : 0) - (q === 'cpu.basic' ? 1 : 0) || footprint(q) - footprint(p))
    .slice(0, MOST[tier]);
  // A crowded deck gets slightly smaller fittings.
  const want = rest.reduce((sum, id) => sum + (2 * footprint(id) * r) ** 2, 0);
  const room = b.halfL * b.halfW * 4 * 0.45;
  const k = Math.max(0.72, Math.min(1, Math.sqrt(room / Math.max(1, want))));
  if (rest.includes('hangar.bay')) {
    const [x, y, z] = spot(-0.45, 0, r * 0.48);
    fitting(ctx, 'hangar.bay', x, y, z, r);
  }
  for (const [i, id] of arms.entries()) {
    const [x, y, z] = spot(i ? -0.55 : -0.2, i === 2 ? -0.75 : 0.75, r * 0.3);
    workArm(ctx, x, y, z, r, PARTS[id].slot === 'repair');
  }
  if (look.radar) {
    const [x, y, z] = spot(-0.7, look.sensor === 'none' ? 0 : 0.6, r * 0.34);
    radarDish(ctx, x, y, z, r);
  }
  if (look.sensor !== 'none') {
    const [x, y, z] = spot(-0.45, -0.8, r * 0.24);
    sensorMast(ctx, x, y, z, flying ? r * 0.65 : r * (tier <= 1 ? 0.85 : 1), look.sensor === 'long', tier >= 4 ? 0.6 : 0.9);
  }
  const likes: readonly (readonly [number, number])[] = [[0.75, 0.7], [0.75, -0.7], [-0.72, 0.7], [-0.72, -0.7], [0.3, 0.8], [0.3, -0.8], [-0.3, 0.8], [-0.3, -0.8]];
  let next = 0;
  for (const id of rest) {
    if (id === 'hangar.bay') continue;
    // Lamps, launchers and shields face the front; the computer and panels sit astern.
    const front = id === 'light.spot' || id === 'shield.emitter' || id === 'smoke.launcher';
    const [fx, fy] = front ? [0.8, next++ % 2 ? -0.6 : 0.6] : id.startsWith('cpu.') ? [-0.6, 0.6] : likes[next++ % likes.length];
    const [x, y, z] = spot(fx, fy, footprint(id) * r * k);
    fitting(ctx, id, x, y, z, r * k);
  }

  if (batteries.length) {
    const big = batteries.filter((id) => id !== 'battery.cell').length;
    const x = -b.halfL * (tier === 4 || flying ? 0.98 : 1) - r * (big ? 0.16 : 0.1);
    const z0 = b.floor + r * 0.04;
    if (big) packs(ctx, x, 0, z0, deck + r * 0.16, Math.min(big + 1, 4), b.halfW * (tier === 4 ? 1.3 : 1.8), r * (tier >= 4 ? 0.3 : 0.38));
    else cells(ctx, x - r * 0.04, 0, z0, deck + r * 0.3, batteries.length * 2, b.halfW * 2.1, r * (tier >= 4 ? 0.13 : 0.18));
    // The shelf is bolted to the stern.
    block(m, -b.halfL * 0.96, 0, z0, z0 + r * 0.12, r * 0.2, b.halfW * 0.7, { colour: C.dark, rim: false });
  }

  armour(ctx, b, size, mods.filter((id) => id === 'armor.plate').length, mods.filter((id) => id === 'armor.heavy').length);
}
