/**
 * A mobile design: running gear, hull, then every module in its own place on the deck. From bow to stern: the nose (small
 * fittings), the turret, the mast and arms amidships, the cargo bin, and battery cells hung off the tail. Armour is bolted
 * along the flanks.
 */
import { PARTS } from '@wst/engine';
import { lookOf } from '../../art';
import { Surface } from '../scene';
import { C, bin, block, crate, owner, ownerDim, wedge, type Ctx } from './kit';
import { addDrive, bodyOf, type Body, type Drive, type Size } from './drives';
import { addHull, halfWidthAt } from './hulls';
import { addLauncher, addTurret, WEAPON_SCALE } from './weapons';
import { cells, fitting, radarDish, sensorMast, workArm } from './modules';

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

/** Plates bolted along both flanks, in pairs; heavy plate is thicker and taller. A third one adds a bow plate. */
function armour(ctx: Ctx, b: Body, size: Size, light: number, heavy: number): void {
  const { m } = ctx;
  const { r, tier } = size;
  const total = Math.min(light + heavy, 6);
  if (!total) return;
  const thick = r * (heavy ? 0.28 : 0.22), lift = r * (heavy ? 0.46 : 0.34);
  const runs = Math.min(total + 1, 4);
  const from = -0.72, to = tier === 4 ? 0.62 : 0.56;
  for (let i = 0; i < runs; i++) {
    const a = from + ((to - from) * i) / runs, z = from + ((to - from) * (i + 1)) / runs;
    const x0 = a * b.halfL + 1.5, x1 = z * b.halfL - 1.5;
    const w = halfWidthAt(b, tier, (a + z) / 2);
    for (const s of [-1, 1]) {
      block(m, (x0 + x1) / 2, s * (w + thick * 0.45), b.deck - r * 0.3, b.deck + lift, x1 - x0 - 2, thick, { colour: C.pale, chamfer: thick * 0.35 });
      block(m, (x0 + x1) / 2, s * (w + thick * 0.45), b.deck + lift - 1, b.deck + lift + r * 0.03, (x1 - x0) * 0.4, thick * 0.3, { colour: C.gold, rim: false });
      for (const f of [0.2, 0.8]) block(m, x0 + (x1 - x0) * f, s * (w + thick * 0.45), b.deck + lift - 1, b.deck + lift + r * 0.05, r * 0.08, r * 0.08, { colour: C.tyre, rim: false });
    }
  }
  if (total >= 2) {
    const bow = tier === 4 ? 0.66 : 0.9;
    const w = halfWidthAt(b, tier, bow) * (tier === 5 ? 0.7 : 1);
    wedge(m, bow * b.halfL, w + thick * 0.4, bow * b.halfL + thick, w * 0.85, b.floor, b.deck + lift * 0.4, { colour: C.steel, surface: Surface.Plates });
  }
}

export function addVehicle(ctx: Ctx, parts: readonly string[]): void {
  const look = lookOf(parts);
  const { m } = ctx;
  const size: Size = { r: Math.max(12, look.radius * 100), tier: Math.max(0, Math.min(5, look.size)), long: look.long };
  const { r, tier } = size;
  const drive = driveOf(parts);
  const b = bodyOf(drive, size);
  addDrive(ctx, drive, b, size, look.legs === 'none' ? 'light' : look.legs);
  addHull(m, drive, b, size);
  const flying = drive === 'rotor';
  const deck = b.deck;

  const mods = parts.filter((id) => PARTS[id] && PARTS[id].slot !== 'chassis' && PARTS[id].slot !== 'motor');
  const taken = new Set(['weapon', 'armor', 'cargo', 'battery', 'sensor', 'radar', 'builder', 'repair']);
  const weapons = mods.filter((id) => PARTS[id].slot === 'weapon');
  const arms = mods.filter((id) => PARTS[id].slot === 'builder' || PARTS[id].slot === 'repair');
  const cargo = look.cargo, batteries = mods.filter((id) => PARTS[id].slot === 'battery');

  // The cargo bin takes the stern; the more bays, the longer and deeper.
  const binFront = cargo ? Math.min(0.3, -0.3 + cargo * 0.18) : -1;
  if (cargo) {
    const high = r * (0.34 + 0.08 * Math.min(cargo, 3));
    const w = Math.min(halfWidthAt(b, tier, -0.5) * (tier === 4 ? 1.1 : 0.96), b.halfW);
    (weapons.length ? crate : bin)(m, -b.halfL * (flying ? 0.95 : 0.9), binFront * b.halfL, w, flying ? b.floor - high : deck - 1, flying ? high * 0.8 : high);
    // A scoop under the bow: what gathers the ore.
    if (!weapons.length && !flying) {
      const bow = b.halfL * (tier === 4 ? 1.25 : 1);
      wedge(m, bow - 2, b.halfW * 0.5, bow + r * 0.34, b.halfW * 0.92, r * 0.1, r * 0.3, { colour: C.gold, surface: Surface.Hazard });
      for (const s of [-1, 1]) block(m, bow + r * 0.2, s * b.halfW * 0.74, r * 0.08, r * 0.42, r * 0.34, r * 0.1, { colour: C.dark, rim: false });
    }
  }

  // Turrets: the first amidships (forward of the bin), more on the bow and the stern.
  const main = cargo ? Math.max(0.36, binFront + 0.34) : arms.length ? 0.22 : tier === 4 ? 0.1 : -0.05;
  const spots = [main, -0.62, 0.66, 0.3];
  for (const [i, id] of weapons.slice(0, 4).entries()) {
    const x = (weapons.length > 1 && i === 0 ? Math.max(main, 0.14) : spots[i]) * b.halfL;
    const scale = (WEAPON_SCALE[id] ?? 0.42) * (i ? 0.75 : 1) * (tier === 5 ? 0.95 : tier === 4 ? 0.9 : 1);
    const s = r * scale * (cargo && tier < 3 ? 0.9 : 1);
    const z = deck + (tier >= 4 ? r * 0.18 : 0);
    if (z > deck) m.drum(x, 0, s * 1.15, deck - 1, z + 1, { colour: C.mid, chamfer: 3 }, 8);
    ctx.piece('turret', [x, 0, z], (p, glows) => {
      if (id.startsWith('missile.')) addLauncher(p, s * (id.endsWith('huge') ? 1.5 : id.endsWith('small') ? 0.85 : 1.1), id.endsWith('huge') ? 2 : id.endsWith('small') ? 2 : 3);
      else addTurret(p, glows, id, s);
    });
  }

  // Unarmed: a cab for the driver (or the computer) up front, so it has a face.
  if (!weapons.length && !flying && drive !== 'none') {
    const x = Math.max(binFront + 0.36, 0.34) * b.halfL;
    const w = halfWidthAt(b, tier, x / b.halfL) * 0.62;
    if (cargo || arms.length) {
      wedge(m, x - r * 0.28, w, x + r * 0.28, w * 0.8, deck - 1, deck + r * 0.38, { colour: C.steel, chamfer: r * 0.09 });
      block(m, x - r * 0.04, 0, deck + r * 0.37, deck + r * 0.46, r * 0.34, w * 1.2, { colour: owner, chamfer: 2 });
      block(m, x + r * 0.27, 0, deck + r * 0.1, deck + r * 0.28, r * 0.05, w * 1.1, { colour: C.lens, glow: 0.45, rim: false });
    } else {
      // Bare: just a hatch over the empty mount.
      m.drum(0, 0, r * 0.3, deck - 1, deck + r * 0.08, { colour: C.dark }, 10);
    }
  }
  if (flying) block(m, b.halfL * 0.72, 0, deck - 1, deck + r * 0.12, r * 0.3, b.halfW, { colour: C.lens, glow: 0.4, chamfer: 3 });
  // A stripe of the owner's colour down the spine, where nothing else sits on it.
  if (!cargo) block(m, -b.halfL * 0.62, 0, deck - 1, deck + r * 0.06, b.halfL * 0.42, b.halfW * 0.8, { colour: owner, chamfer: 2 });
  if (flying) block(m, b.halfL * 0.2, 0, deck - 1, deck + r * 0.07, b.halfL * 0.7, b.halfW * 1.2, { colour: owner, chamfer: 2 });

  // Mast and radar on the port side amidships, arms to starboard.
  const midX = (cargo ? binFront * b.halfL + r * 0.14 : -b.halfL * 0.45) + (tier === 4 ? r * 0.1 : 0);
  const side = halfWidthAt(b, tier, midX / b.halfL) * 0.76;
  if (look.sensor !== 'none') sensorMast(ctx, midX, -side, deck, flying ? r * 0.65 : r, look.sensor === 'long', tier >= 4 ? 0.6 : 0.9);
  if (look.radar) radarDish(ctx, -b.halfL * 0.72, look.sensor === 'none' ? -side * 0.5 : side * 0.3, deck, r);
  for (const [i, id] of arms.slice(0, 3).entries()) {
    const x = [midX, -0.55 * b.halfL, -0.55 * b.halfL][i];
    const y = [side, side * 0.6, -side * 0.6][i];
    workArm(ctx, x, y, deck, r, PARTS[id].slot === 'repair');
  }

  if (batteries.length) {
    const big = batteries.some((id) => id !== 'battery.cell');
    const x = -b.halfL * (tier === 4 || flying ? 0.98 : 1) - r * (big ? 0.16 : 0.1);
    const radius = r * (tier >= 4 ? 0.12 : big ? 0.16 : 0.14);
    cells(ctx, x, 0, b.floor + r * 0.04, deck + r * 0.14, batteries.length * (big ? 2 : 2), b.halfW * 2.1, radius);
  }

  armour(ctx, b, size, mods.filter((id) => id === 'armor.plate').length, mods.filter((id) => id === 'armor.heavy').length);

  // Everything else: a CPU box and the small fittings, along the bow shoulders and then the stern quarters.
  const rest = mods.filter((id) => !taken.has(PARTS[id].slot));
  const places: readonly (readonly [number, number])[] = [[0.74, 0.55], [0.74, -0.55], [-0.72, 0.62], [-0.72, -0.62], [0.5, 0.72], [0.5, -0.72], [-0.38, 0.66], [-0.38, -0.66]];
  for (const [i, id] of rest.slice(0, places.length).entries()) {
    const [fx, fy] = places[i];
    const nose = fx > 0.6 && tier !== 5 ? (deck - b.floor) * 0.3 : 0;
    const overBin = cargo && fx < binFront ? r * (0.34 + 0.08 * Math.min(cargo, 3)) : 0;
    fitting(ctx, id, fx * b.halfL * (flying ? 0.7 : 1), fy * halfWidthAt(b, tier, fx), deck - nose + overBin, r);
  }
  // Exhaust stacks on the big hulls.
  if (tier >= 3 && !flying) {
    for (const s of [-1, 1]) {
      const x = -b.halfL * 0.86, y = s * halfWidthAt(b, tier, -0.86) * 0.66;
      m.drum(x, y, r * 0.1, deck - 1, deck + r * 0.45, { colour: C.dark, chamfer: 2 }, 8);
      m.drum(x, y, r * 0.12, deck + r * 0.2, deck + r * 0.3, { colour: ownerDim, rim: false }, 8);
    }
  }
}
