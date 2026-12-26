/** The pieces that make and store things: factory bays, the command tower, silos, batteries and gun bunkers. */
import { Surface } from '../../scene';
import { C, beam, block, glow, owner, ownerDim, slabY, tube, type Ctx } from '../kit';
import { sensorMast } from '../modules';
import { WEAPON_SCALE, addLauncher, addTurret } from '../weapons';
import type { Rect } from './layout';

/** The top of a building's pad: what every piece stands on. */
export const BASE = 9;

/** How tall a factory of each size class (micro to colossal) stands. */
const BAY_HEIGHT = [32, 46, 60, 74, 90, 108];

/** A factory bay, its door on the front. The class gives its height, door and roof. */
export function factory(ctx: Ctx, at: Rect, tier: number): void {
  const { m } = ctx;
  const { x, w, d } = at;
  const h = Math.min(BAY_HEIGHT[tier], 22 + Math.min(w, d) * 0.85);
  const y0 = at.y - d / 2, front = at.y + d / 2 - Math.min(12, d * 0.16);
  const cy = (y0 + front) / 2, deep = front - y0;
  m.box(x - w / 2, y0, x + w / 2, front, BASE - 1, h, { colour: C.steel, surface: Surface.Plates, chamfer: 4 });
  // The door: taller and wider the bigger what comes out of it.
  const dw = Math.max(w * (0.38 + tier * 0.08), Math.min(w * 0.62, 24)), dh = Math.min(h - 8, 16 + tier * 11);
  block(m, x, front + 1, BASE, dh, dw, 3, { colour: C.tyre, rim: false });
  const jammed = (ctx.wear?.level ?? 0) >= 2;
  if (!jammed) block(m, x, front + 2, BASE, BASE + (dh - BASE) * 0.4, dw * 0.82, 2, { colour: C.amber, glow: 0.55, rim: false });
  for (const s of [-1, 1]) block(m, x + s * (dw / 2 + w * 0.04), front + 1.5, BASE - 1, dh + 3, w * 0.08, 6, { colour: C.gold, surface: Surface.Hazard });
  block(m, x, front + 1.5, dh, dh + 6, dw + w * 0.18, 7, { colour: C.white, chamfer: 1.5 });
  block(m, x, (front + at.y + d / 2) / 2 + 1, BASE - 1, BASE + 2, dw, at.y + d / 2 - front, { colour: C.gold, surface: Surface.Hazard, rim: false });
  if (!jammed) glow(ctx.glows, x, front + 6, BASE + 10, C.amber, dw * 0.45, 0.7);
  else {
    // The shutter has come half down, crooked, and one post has given way.
    m.face([[x - dw / 2, front + 4, dh], [x + dw / 2, front + 4, dh], [x + dw / 2, front + 7, dh * 0.62], [x - dw / 2, front + 9, dh * 0.3]], [0, 1, 0], { colour: C.pale, surface: Surface.Ribs });
    beam(m, [x - dw / 2, front + 9, dh * 0.3], [x + dw / 2, front + 7, dh * 0.62], 4, 4, { colour: C.gold });
    beam(m, [x + dw * 0.1, front + 9, BASE + 3], [x - dw * 0.45, front + Math.min(12, d * 0.14), BASE + 6], 6, 6, { colour: C.gold });
  }

  const roof = h - 1;
  if (tier === 0) {
    // A flat lid with one vent.
    block(m, x, cy, roof, h + 5, w * 0.8, deep * 0.7, { colour: owner, chamfer: 3 });
    m.drum(x + w * 0.18, cy - deep * 0.1, Math.min(w, deep) * 0.14, h + 4, h + 12, { colour: C.dark, chamfer: 2 }, 8);
  } else if (tier === 1) {
    // A ridged slab with two pale straps.
    block(m, x, cy, roof, h + 9, w * 0.84, deep * 0.8, { colour: owner, chamfer: 7 });
    for (const f of [-0.24, 0.24]) block(m, x + f * w, cy, h + 8, h + 12, w * 0.08, deep * 0.82, { colour: C.pale, rim: false });
  } else if (tier === 2) {
    // A saw-tooth roof: skylights facing the front.
    const n = deep > 90 ? 3 : 2;
    const step = (deep * 0.9) / n;
    for (let i = 0; i < n; i++) {
      const a = cy - deep * 0.45 + i * step, b = a + step * 0.92, top = h + 6 + Math.min(20, step * 0.45);
      const xl = x - w * 0.44, xr = x + w * 0.44;
      m.face([[xl, a, h], [xr, a, h], [xr, b, top], [xl, b, top]], [0, -0.4, 1], { colour: owner });
      m.face([[xl, b, h], [xr, b, h], [xr, b, top], [xl, b, top]], [0, 1, 0], { colour: C.lens, glow: 0.3 });
      for (const [px, way] of [[xl, -1], [xr, 1]] as const) m.face([[px, a, h], [px, b, h], [px, b, top]], [way, 0, 0], { colour: C.white });
    }
  } else {
    // Vaulted halls, ridges running front to back: one for heavy, two for super-heavy and colossus.
    const n = tier === 3 ? 1 : 2;
    const bw = (w * 0.92) / n, rise = Math.min(34, bw * 0.34);
    for (let i = 0; i < n; i++) {
      const c = x - w * 0.46 + bw * (i + 0.5), r = bw * 0.48;
      slabY(m, [[c - r, roof], [c + r, roof], [c + r * 0.62, h + rise * 0.72], [c + r * 0.22, h + rise], [c - r * 0.22, h + rise], [c - r * 0.62, h + rise * 0.72]], y0 + deep * 0.08, front - deep * 0.06, { colour: owner });
      for (const f of [0.3, 0.68]) block(m, c, y0 + deep * f, h + rise - 1, h + rise + 4, r * 0.5, deep * 0.08, { colour: C.pale });
    }
    if (tier >= 4) {
      // A travelling crane over the halls.
      const top = h + rise + 14;
      for (const s of [-1, 1]) block(m, x + s * w * 0.47, front - deep * 0.22, roof, top, 7, 9, { colour: C.gold, rim: false });
      block(m, x, front - deep * 0.22, top - 2, top + 9, w * 0.98, 11, { colour: C.gold, surface: Surface.Hazard });
      block(m, x + w * 0.16, front - deep * 0.22, top - 12, top, 14, 14, { colour: C.dark, chamfer: 2 });
    }
    if (tier === 5) {
      for (const s of [-1, 1]) {
        const cx = x + s * w * 0.38, sy = y0 + Math.max(10, deep * 0.12);
        m.drum(cx, sy, 9, roof, h + 68, { colour: C.dark, chamfer: 2 }, 8);
        m.drum(cx, sy, 10.5, h + 48, h + 56, { colour: C.gold, rim: false }, 8);
        glow(ctx.glows, cx, sy, h + 72, C.amber, 18, 0.7);
      }
    }
  }
}

/** The headquarters' tower: three stepped storeys with lit slits, an observation deck, a landing light and a mast. */
export function tower(ctx: Ctx, at: Rect, sensor: 'none' | 'short' | 'long'): void {
  const { m } = ctx;
  const { x, y } = at;
  const s = Math.min(at.w, at.d) / 2;
  const storey = (half: number, z0: number, z1: number, colour: number, chamfer: number): void => {
    m.box(x - half, y - half, x + half, y + half, z0, z1, { colour, surface: Surface.Plates, chamfer });
    // Lit slits down the front and the west and east walls.
    for (const f of [-0.45, 0, 0.45]) block(m, x + f * half, y + half + 0.6, z0 + 8, z1 - chamfer - 4, half * 0.13, 1.6, { colour: C.amber, glow: 0.85, rim: false });
    for (const side of [-1, 1]) block(m, x + side * (half + 0.6), y, z0 + 8, z1 - chamfer - 4, 1.6, half * 0.13, { colour: C.amber, glow: 0.85, rim: false });
  };
  storey(s, BASE - 1, 58, C.steel, 9);
  m.box(x - s * 0.86, y - s * 0.86, x + s * 0.86, y + s * 0.86, 57, 67, { colour: owner, chamfer: 4 });
  storey(s * 0.66, 66, 128, C.white, 7);
  for (const side of [-1, 1]) block(m, x + side * s * 0.74, y, 66, 108, s * 0.18, s * 0.34, { colour: owner, chamfer: 3 });
  // The deck overhangs the shaft, ringed with glass.
  m.drum(x, y, s * 0.82, 127, 138, { colour: C.mid, chamfer: 4 }, 8);
  m.drum(x, y, s * 0.74, 137, 154, { colour: C.lens, glow: 0.55, chamfer: 1 }, 8);
  m.drum(x, y, s * 0.84, 153, 165, { colour: owner, chamfer: 7 }, 8);
  m.drum(x, y, s * 0.4, 164, 171, { colour: C.gold, surface: Surface.Hazard, chamfer: 3 }, 8);
  m.drum(x, y, s * 0.13, 170, 177, { colour: C.red, glow: 1, rim: false }, 6);
  glow(ctx.glows, x, y, 180, C.red, s * 0.7, 1);
  const mx = x - s * 0.5, my = y - s * 0.35;
  block(m, mx, my, 163, 232, 3.5, 3.5, { colour: C.pale, rim: false });
  for (const [z, l] of [[196, 20], [212, 13]]) block(m, mx, my, z, z + 3, l, 3, { colour: C.pale, rim: false });
  block(m, mx, my, 231, 236, 6, 6, { colour: C.amber, glow: 1, rim: false });
  if (sensor !== 'none') sensorMast(ctx, x + s * 0.46, y - s * 0.3, 164, Math.max(30, s * 0.55), sensor === 'long');
}

/** A resource silo: an upright tank on a square lot, a tank on saddles along a long one. */
export function silo(ctx: Ctx, at: Rect): void {
  const { m } = ctx;
  const { x, y, w, d } = at;
  if (Math.max(w, d) > Math.min(w, d) * 1.5) {
    const along = w >= d;
    const r = Math.min(w, d) / 2 - 1, half = Math.max(w, d) / 2 - 2, z = BASE + r + 3;
    for (const f of [-0.6, 0.6]) {
      block(m, x + (along ? f * half : 0), y + (along ? 0 : f * half), BASE - 1, z - r * 0.4, along ? half * 0.22 : r * 1.7, along ? r * 1.7 : half * 0.22, { colour: C.dark, rim: false });
    }
    const body = (from: number, to: number, grow: number, colour: number): void => {
      if (along) tube(m, x + from, x + to, y, z, r * grow, { colour, rim: false }, 10);
      else {
        const sides = 8, rr = r * grow;
        const outline = [...Array(sides).keys()].map((i) => [x + Math.cos(((i + 0.5) / sides) * Math.PI * 2) * rr, z + Math.sin(((i + 0.5) / sides) * Math.PI * 2) * rr] as const);
        slabY(m, outline, y + from, y + to, { colour, rim: false });
      }
    };
    body(-half, half, 1, C.white);
    for (const f of [-0.6, 0.6]) body(f * half - half * 0.12, f * half + half * 0.12, 1.07, owner);
    m.drum(x, y, r * 0.42, z + r - 3, z + r + 6, { colour: C.ore, chamfer: 3 }, 8);
    return;
  }
  const r = Math.min(w, d) / 2 - 1;
  const h = Math.min(100, BASE + r * 1.6);
  m.drum(x, y, r, BASE - 1, h, { colour: C.white, chamfer: r * 0.12 }, 12);
  for (const f of [0.34, 0.66]) m.drum(x, y, r * 1.04, h * f, h * f + Math.max(4, r * 0.14), { colour: owner, rim: false }, 12);
  // A coned lid with the ore hatch, and a ladder up the front.
  m.drum(x, y, r * 0.66, h - 1, h + r * 0.22, { colour: C.pale, chamfer: r * 0.2 }, 12);
  m.drum(x, y, r * 0.3, h + r * 0.2, h + r * 0.36, { colour: C.ore, chamfer: 3 }, 8);
  block(m, x, y + r - 1, BASE, h - 4, r * 0.18, 4, { colour: C.dark, rim: false });
}

/** A battery: cells are gold cylinders in a row, banks a finned cabinet with a charge gauge, large ones two storeys of it. */
export function battery(ctx: Ctx, at: Rect, id: string): void {
  const { m } = ctx;
  const { x, y, w, d } = at;
  const along = w >= d;
  const long = Math.max(w, d), short = Math.min(w, d);
  if (id === 'battery.cell') {
    const count = Math.max(1, Math.min(3, Math.round(long / short + 0.6)));
    const r = Math.min(short * 0.4, (long / count) * 0.45);
    const h = BASE + Math.min(40, r * 2.3);
    block(m, x, y, BASE - 1, BASE + 3, w * 0.96, d * 0.96, { colour: C.dark, rim: false });
    for (let i = 0; i < count; i++) {
      const o = (i - (count - 1) / 2) * (long / count);
      const cx = x + (along ? o : 0), cy = y + (along ? 0 : o);
      m.drum(cx, cy, r, BASE + 2, h, { colour: C.gold, chamfer: r * 0.25 }, 8);
      m.drum(cx, cy, r * 0.45, h - 1, h + r * 0.35, { colour: C.green, glow: 0.45, rim: false }, 6);
    }
    return;
  }
  const big = id === 'battery.large';
  const h = BASE + Math.min(big ? 56 : 34, short * (big ? 1.1 : 0.7));
  block(m, x, y, BASE - 1, h, w * 0.94, d * 0.94, { colour: C.mid, surface: Surface.Ribs, chamfer: 4 });
  block(m, x, y, h - 1, h + 5, w * (along ? 0.34 : 0.8), d * (along ? 0.8 : 0.34), { colour: owner, chamfer: 2 });
  // Terminals at the ends and a lit gauge on the front.
  for (const s of [-1, 1]) m.drum(x + (along ? s * w * 0.33 : 0), y + (along ? 0 : s * d * 0.33), short * 0.16, h - 1, h + 9, { colour: C.gold, chamfer: 2 }, 8);
  block(m, x, y + d * 0.47, BASE + (h - BASE) * 0.35, BASE + (h - BASE) * 0.65, w * 0.6, 2, { colour: C.green, glow: 0.85, rim: false });
  if (big) block(m, x, y, h + 4, h + 12, w * (along ? 0.16 : 0.5), d * (along ? 0.5 : 0.16), { colour: C.pale, surface: Surface.Radiator, chamfer: 2 });
}

/** A gun emplacement: an eight-sided bunker with the weapon turning on top. */
export function bunker(ctx: Ctx, at: Rect, id: string): void {
  const { m } = ctx;
  const { x, y } = at;
  const r = Math.min(at.w, at.d) / 2;
  const h = BASE + Math.max(14, Math.min(46, r * 0.62));
  m.drum(x, y, r, BASE - 1, h, { colour: C.steel, chamfer: r * 0.18 }, 8);
  m.drum(x, y, r * 0.78, h - 1, h + Math.max(5, r * 0.14), { colour: owner, chamfer: 3 }, 8);
  block(m, x, y + r * 0.93, BASE + 3, h * 0.72, r * 0.55, 3, { colour: C.gold, surface: Surface.Hazard });
  const z = h + Math.max(5, r * 0.14);
  const s = Math.min(34, r * 0.64) * ((WEAPON_SCALE[id] ?? 0.45) / 0.45);
  ctx.piece('turret', [x, y, z], (p, glows) => {
    if (id.startsWith('missile.')) addLauncher(p, s * 0.9, { small: 2, medium: 3, large: 3, huge: 4 }[id.slice(8)] ?? 3);
    else addTurret(p, glows, id, s);
  });
}

/** What the command tower's lot looks like once the triangles run short, and what any late piece shrinks to. */
export function compact(ctx: Ctx, at: Rect, colour: number): void {
  block(ctx.m, at.x, at.y, BASE - 1, BASE + 14, at.w * 0.8, at.d * 0.8, { colour, chamfer: 3 });
  block(ctx.m, at.x, at.y, BASE + 13, BASE + 17, at.w * 0.4, at.d * 0.4, { colour: ownerDim, rim: false });
}
