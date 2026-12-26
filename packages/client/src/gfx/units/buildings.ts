/** A building: a pad filling its footprint, then its modules on the lots of a simple plan. Its front faces +y, towards the viewer. */
import { PARTS } from '@wst/engine';
import { lookOf } from '../../art';
import { Surface } from '../scene';
import { C, block, glow, owner, ownerDim, type Ctx } from './kit';
import { addLauncher, addTurret } from './weapons';
import { cells, fitting, radarDish, sensorMast } from './modules';

/** The pad under one tile of a building, with owner-coloured corner blocks on the outer corners. */
function pad(ctx: Ctx, half: number, shape: readonly string[] | null): void {
  const { m } = ctx;
  if (!shape) {
    m.box(-half + 3, -half + 3, half - 3, half - 3, 0, 9, { colour: C.mid, surface: Surface.Deck, chamfer: 5 });
  } else {
    for (const [row, line] of shape.entries()) for (const [col, c] of [...line].entries()) {
      if (c !== 'X') continue;
      const x = col * 100 - half, y = row * 100 - half;
      m.box(x + 1, y + 1, x + 99, y + 99, 0, 9, { colour: C.mid, surface: Surface.Deck, chamfer: 3 });
    }
    return;
  }
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      block(m, sx * (half - 15), sy * (half - 8), 8, 15, 22, 10, { colour: owner, chamfer: 2 });
      block(m, sx * (half - 8), sy * (half - 18), 8, 15, 10, 14, { colour: owner, chamfer: 2 });
    }
  }
}

/** A factory bay: a shed with a ribbed roof, owner-coloured ridge and a lit doorway on its front. */
function shed(ctx: Ctx, x: number, y: number, w: number, d: number, h: number): void {
  const { m } = ctx;
  m.box(x - w / 2, y - d / 2, x + w / 2, y + d / 2, 8, h, { colour: C.steel, surface: Surface.Plates, chamfer: 5 });
  block(m, x, y - d * 0.06, h - 1, h + 8, w * 0.84, d * 0.66, { colour: owner, chamfer: 6 });
  for (const f of [-0.24, 0.24]) block(m, x + f * w, y - d * 0.06, h + 7, h + 11, w * 0.07, d * 0.68, { colour: C.pale, rim: false });
  const front = y + d / 2;
  block(m, x, front + 1, 8, h * 0.66, w * 0.6, 3, { colour: C.tyre, rim: false });
  block(m, x, front + 2.5, 9, h * 0.3, w * 0.5, 2, { colour: C.amber, glow: 0.55, rim: false });
  for (const s of [-1, 1]) block(m, x + s * w * 0.34, front + 3, 8, h * 0.74, w * 0.1, 8, { colour: C.gold, surface: Surface.Hazard });
  block(m, x, front + 3, h * 0.66, h * 0.82, w * 0.78, 9, { colour: C.white, chamfer: 2 });
  // The apron out of the door.
  block(m, x, front + 13, 8, 10.5, w * 0.58, 22, { colour: C.gold, surface: Surface.Hazard });
  glow(ctx.glows, x, front + 8, h * 0.3, C.amber, w * 0.3, 0.7);
}

/** A storage tank with hoops and a hatch. */
function tank(ctx: Ctx, x: number, y: number, r: number, h: number): void {
  const { m } = ctx;
  m.drum(x, y, r, 8, h, { colour: C.white, chamfer: r * 0.2 }, 12);
  for (const z of [h * 0.35, h * 0.65]) m.drum(x, y, r * 1.07, z, z + 6, { colour: owner, rim: false }, 12);
  m.drum(x, y, r * 0.45, h - 1, h + 7, { colour: C.ore, chamfer: 3 }, 8);
}

/** A raked solar panel on two posts. */
function panel(ctx: Ctx, x: number, y: number, z: number, w: number, d: number): void {
  const { m } = ctx;
  for (const s of [-1, 1]) block(m, x + s * w * 0.32, y, 8, z + d * 0.14, 5, 5, { colour: C.dark, rim: false });
  const low = z, high = z + d * 0.34;
  const at = (fx: number, fy: number, lift: number): [number, number, number] => [x + fx * w / 2, y + fy * d / 2, (fy < 0 ? high : low) + lift];
  const out = [0, 0.4, 1] as const;
  m.face([at(-1, -1, 0), at(1, -1, 0), at(1, 1, 0), at(-1, 1, 0)], out, { colour: C.pale });
  for (const f of [-0.5, 0.5]) m.face([at(f - 0.43, -0.9, 1), at(f + 0.43, -0.9, 1), at(f + 0.43, 0.9, 1), at(f - 0.43, 0.9, 1)], out, { colour: C.solar, surface: Surface.Deck });
  m.face([at(-1, 1, 0), at(1, 1, 0), [x + w / 2, y + d / 2, low - 6], [x - w / 2, y + d / 2, low - 6]], [0, 1, 0], { colour: owner });
}

/** A command tower: stacked storeys with lit windows. */
function tower(ctx: Ctx, x: number, y: number, s: number): number {
  const { m } = ctx;
  m.box(x - s, y - s, x + s, y + s, 8, 92, { colour: C.steel, surface: Surface.Windows, chamfer: 8 });
  m.box(x - s * 1.12, y - s * 1.12, x + s * 1.12, y + s * 1.12, 91, 102, { colour: owner, chamfer: 5 });
  m.box(x - s * 0.66, y - s * 0.66, x + s * 0.66, y + s * 0.66, 101, 154, { colour: C.white, surface: Surface.Windows, chamfer: 7 });
  m.box(x - s * 0.5, y - s * 0.5, x + s * 0.5, y + s * 0.5, 153, 163, { colour: owner, chamfer: 4 });
  return 163;
}

export function addBuilding(ctx: Ctx, parts: readonly string[]): void {
  const look = lookOf(parts);
  const { m } = ctx;
  const size = Math.max(1, Math.min(3, look.size));
  const half = size * 50;
  pad(ctx, half, look.shape);
  const mods = parts.filter((id) => PARTS[id] && PARTS[id].slot !== 'chassis');
  const of = (slot: string): string[] => mods.filter((id) => PARTS[id].slot === slot);
  const factories = of('factory'), weapons = of('weapon'), silos = of('depot'), batteries = of('battery');
  const solars = parts.filter((id) => id === 'solar.panel');
  const sensor = look.sensor, radar = look.radar;

  // A solar farm: nothing but panels.
  if (solars.length >= 4 && !factories.length && !weapons.length) {
    const cols = size >= 2 ? 3 : 2;
    const cell = (half * 2 - 16) / cols;
    let n = solars.length;
    for (let row = 0; row < cols; row++) {
      for (let col = 0; col < cols; col++) {
        const x = -half + 8 + cell * (col + 0.5), y = -half + 8 + cell * (row + 0.5);
        if (n > 0 && !(cols === 3 && row === 1 && col === 1)) {
          panel(ctx, x, y, 24, cell * 0.86, cell * 0.74);
          n--;
        } else {
          block(m, x, y, 8, 34, cell * 0.6, cell * 0.6, { colour: C.white, surface: Surface.Ribs, chamfer: 5 });
          block(m, x, y, 33, 40, cell * 0.4, cell * 0.4, { colour: owner, chamfer: 3 });
          block(m, x, y + cell * 0.31, 16, 26, cell * 0.2, 3, { colour: C.green, glow: 0.8, rim: false });
        }
      }
    }
    return;
  }

  if (weapons.length && !factories.length) {
    // A gun emplacement: an eight-sided bunker with the turret on top.
    const s = half * 0.64;
    m.drum(0, -half * 0.06, s, 8, 36, { colour: C.steel, chamfer: 9 }, 8);
    m.drum(0, -half * 0.06, s * 0.74, 35, 46, { colour: owner, chamfer: 4 }, 8);
    block(m, 0, -half * 0.06 + s - 1, 14, 28, s * 0.5, 4, { colour: C.gold, surface: Surface.Hazard });
    ctx.piece('turret', [0, -half * 0.06, 46], (p, glows) => {
      if (weapons[0].startsWith('missile.')) addLauncher(p, half * 0.34, 3);
      else addTurret(p, glows, weapons[0], half * 0.42);
    });
    if (batteries.length) cells(ctx, -half * 0.55, half * 0.72, 12, 36, batteries.length > 0 ? 3 : 0, half, half * 0.11);
    if (sensor !== 'none') sensorMast(ctx, half * 0.68, -half * 0.68, 9, half * 0.8, sensor === 'long');
    return;
  }

  if (factories.length) {
    const big = size >= 3;
    const bays = Math.min(factories.length, 2);
    if (big) {
      // Factory bays across the front, the tower behind them, tanks and panels at the back.
      const w = bays === 1 ? 150 : 112;
      for (let i = 0; i < bays; i++) shed(ctx, bays === 1 ? 0 : -76 + i * 152, 56, w, 82, 60);
      const top = tower(ctx, 0, -52, 40);
      if (sensor !== 'none') sensorMast(ctx, -12, -64, top, 56, sensor === 'long');
      fitting(ctx, 'radio.basic', 18, -36, top, 44);
      for (const [i] of silos.slice(0, 2).entries()) tank(ctx, -100, i ? -30 : -106, 34, 62);
      for (const [i] of solars.slice(0, 2).entries()) panel(ctx, 100, i ? -40 : -108, 26, 76, 48);
      if (batteries.length) cells(ctx, 58, -58, 12, 40, 3, 60, 9);
    } else {
      // The doors stand on the front, the chimney and stores behind.
      const w = half * 1.55;
      shed(ctx, -half * 0.08, -half * 0.06, w, half * 1.2, half * 0.9);
      const x = half * 0.66, y = -half * 0.62;
      m.drum(x, y, half * 0.15, 8, half * 1.7, { colour: C.dark, chamfer: 3 }, 10);
      m.drum(x, y, half * 0.17, half * 1.35, half * 1.5, { colour: C.gold, rim: false }, 10);
      glow(ctx.glows, x, y, half * 1.74, C.amber, half * 0.24, 0.6);
      if (batteries.length) cells(ctx, half * 0.84, half * 0.25, 12, half * 0.7, 3, half * 0.8, half * 0.11);
      // A gantry over the roof.
      for (const s of [-1, 1]) block(m, -half * 0.84, s * half * 0.5 - half * 0.06, 8, half * 1.3, 6, 6, { colour: C.gold, rim: false });
      block(m, -half * 0.84, -half * 0.06, half * 1.24, half * 1.36, 8, half * 1.14, { colour: C.gold, surface: Surface.Hazard });
    }
    for (const [i, id] of weapons.slice(0, 2).entries()) {
      ctx.piece('turret', [i ? -76 : 76, 56, 69], (p, glows) => addTurret(p, glows, id, 20));
    }
    return;
  }

  // Anything else: a plain block, with whatever it carries around it.
  block(m, 0, 0, 8, half * 0.7, half * 1.1, half * 1.1, { colour: C.steel, surface: Surface.Plates, chamfer: 7 });
  block(m, 0, 0, half * 0.7 - 1, half * 0.7 + 7, half * 0.8, half * 0.8, { colour: owner, chamfer: 4 });
  block(m, 0, half * 0.55, 12, half * 0.4, half * 0.5, 4, { colour: C.amber, glow: 0.4, rim: false });
  if (silos.length) tank(ctx, 0, 0, half * 0.45, half * 1.3);
  if (radar) radarDish(ctx, 0, 0, half * 0.7 + 7, half * 0.8);
  if (sensor !== 'none') sensorMast(ctx, half * 0.7, -half * 0.7, 9, half * 0.7, sensor === 'long');
  if (batteries.length) cells(ctx, -half * 0.76, 0, 12, half * 0.55, batteries.length, half * 1.4, half * 0.11);
  const rest = mods.filter((id) => !['cpu', 'mem', 'sensor', 'radar', 'battery', 'depot'].includes(id.split('.')[0]) && PARTS[id].slot !== 'depot');
  for (const [i, id] of rest.slice(0, 4).entries()) fitting(ctx, id, [1, -1, 1, -1][i] * half * 0.74, [1, 1, -1, -1][i] * half * 0.74, 9, half * 1.2);
  if (solars.length) panel(ctx, 0, -half * 0.55, half * 0.8, half * 1.2, half * 0.7);
  block(m, -half * 0.3, half * 0.82, 8, 16, half * 0.3, 8, { colour: ownerDim, rim: false });
}
