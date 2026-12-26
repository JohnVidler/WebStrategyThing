/** Modules that are not weapons or drives: each one shows as its own piece of hardware standing on something. */
import { Surface } from '../scene';
import { C, block, glow, owner, tube, type Ctx } from './kit';

/** A sensor on a mast. The long one is taller, with a wide array that turns. */
export function sensorMast(ctx: Ctx, x: number, y: number, base: number, r: number, long: boolean, width = 0.9): void {
  const { m } = ctx;
  const top = base + r * (long ? 1.3 : 1.05);
  block(m, x, y, base - 1, base + r * 0.14, r * 0.3, r * 0.3, { colour: C.dark, chamfer: 2 });
  block(m, x, y, base, top, r * 0.12, r * 0.12, { colour: C.pale, rim: false });
  if (long) {
    ctx.piece('dish', [x, y, top], (p, glows) => {
      block(p, 0, 0, 0, r * 0.2, r * 0.22, r * width, { colour: C.white, chamfer: r * 0.05 });
      block(p, r * 0.13, 0, r * 0.04, r * 0.16, r * 0.06, r * (width - 0.16), { colour: C.lens, glow: 0.8, rim: false });
      block(p, -r * 0.04, 0, r * 0.19, r * 0.34, r * 0.1, r * 0.1, { colour: C.gold, rim: false });
      glow(glows, r * 0.1, 0, r * 0.12, C.lens, r * 0.3, 0.7);
    });
  } else {
    block(m, x, y, top - 1, top + r * 0.32, r * 0.36, r * 0.52, { colour: C.white, chamfer: r * 0.08 });
    block(m, x + r * 0.19, y, top + r * 0.06, top + r * 0.24, r * 0.06, r * 0.34, { colour: C.lens, glow: 0.9, rim: false });
    glow(ctx.glows, x + r * 0.24, y, top + r * 0.15, C.lens, r * 0.36, 0.7);
  }
}

export function radarDish(ctx: Ctx, x: number, y: number, base: number, r: number): void {
  const top = base + r * 0.6;
  ctx.m.drum(x, y, r * 0.14, base - 1, top, { colour: C.steel }, 8);
  ctx.piece('dish', [x, y, top], (p) => {
    p.bar([0, 0, 0], [0, 0, r * 0.2], r * 0.12, { colour: C.dark });
    block(p, 0, 0, r * 0.16, r * 0.5, r * 0.14, r * 1, { colour: C.pale, chamfer: r * 0.04 });
    for (const s of [-1, 1]) p.bar([0, s * r * 0.46, r * 0.33], [r * 0.2, s * r * 0.66, r * 0.33], r * 0.14, { colour: C.pale });
    p.bar([0, 0, r * 0.33], [r * 0.42, 0, r * 0.33], r * 0.07, { colour: C.gold });
  });
}

/** A folded working arm: shoulder, two booms and a tool. `repair` has a glowing emitter, else a gripper. */
export function workArm(ctx: Ctx, x: number, y: number, base: number, r: number, repair: boolean): void {
  ctx.m.drum(x, y, r * 0.24, base - 1, base + r * 0.2, { colour: C.dark }, 8);
  ctx.piece('arm', [x, y, base + r * 0.2], (m, glows) => {
    const colour = repair ? C.pale : C.gold;
    block(m, 0, 0, 0, r * 0.2, r * 0.3, r * 0.3, { colour: owner, chamfer: 2 });
    const elbow = [-r * 0.25, 0, r * 0.85] as const, wrist = [r * 0.8, 0, r * 0.65] as const;
    m.bar([0, 0, r * 0.1], elbow, r * 0.2, { colour });
    block(m, elbow[0], 0, elbow[2] - r * 0.13, elbow[2] + r * 0.13, r * 0.26, r * 0.26, { colour: C.dark, chamfer: 2 });
    m.bar(elbow, wrist, r * 0.16, { colour });
    if (repair) {
      block(m, wrist[0] + r * 0.06, 0, wrist[2] - r * 0.14, wrist[2] + r * 0.14, r * 0.26, r * 0.34, { colour: C.white, chamfer: r * 0.06 });
      block(m, wrist[0] + r * 0.22, 0, wrist[2] - r * 0.08, wrist[2] + r * 0.08, r * 0.08, r * 0.2, { colour: C.green, glow: 1, rim: false });
      glow(glows, wrist[0] + r * 0.3, 0, wrist[2], C.green, r * 0.5, 1);
    } else {
      for (const s of [-1, 1]) m.bar([wrist[0], s * r * 0.06, wrist[2]], [wrist[0] + r * 0.32, s * r * 0.2, wrist[2] - r * 0.2], r * 0.1, { colour: C.pale });
    }
  });
}

/** A row of upright cells on a shelf, centred on (x, y), with lit caps. */
export function cells(ctx: Ctx, x: number, y: number, z0: number, z1: number, count: number, width: number, radius: number): void {
  const { m } = ctx;
  const n = Math.min(count, Math.max(1, Math.floor(width / (radius * 2.1))));
  block(m, x, y, z0 - radius * 0.4, z0 + 1, radius * 2.3, n * radius * 2.2 + 2, { colour: C.dark, rim: false });
  for (let i = 0; i < n; i++) {
    const cy = y + (i - (n - 1) / 2) * radius * 2.2;
    m.drum(x, cy, radius, z0, z1, { colour: C.gold, chamfer: radius * 0.25 }, 8);
    m.drum(x, cy, radius * 0.45, z1 - 1, z1 + radius * 0.4, { colour: C.green, glow: 0.35, rim: false }, 6);
  }
}

/** The small fittings, each about `r * 0.3` across, standing on `base`. Unknown parts are a plain block. */
export function fitting(ctx: Ctx, id: string, x: number, y: number, base: number, r: number): void {
  const { m } = ctx;
  const s = r * 0.15;
  if (id === 'shield.emitter') {
    block(m, x, y, base - 1, base + s, s * 2, s * 3, { colour: C.dark, chamfer: 2 });
    for (const [dx, dy] of [[0.6, 0], [0, -1.3], [0, 1.3]]) block(m, x + dx * s, y + dy * s, base, base + s * 2.4, s * 0.6, s * 1.2, { colour: C.lens, glow: 0.7, rim: false });
    glow(ctx.glows, x + s, y, base + s * 2, C.lens, s * 3, 0.8);
  } else if (id === 'light.spot') {
    block(m, x, y, base - 1, base + s, s, s, { colour: C.dark, rim: false });
    tube(m, x - s, x + s, y, base + s * 1.6, s * 1.1, { colour: C.pale });
    block(m, x + s * 1.1, y, base + s, base + s * 2.2, s * 0.3, s * 1.4, { colour: C.amber, glow: 1, rim: false });
    glow(ctx.glows, x + s * 1.3, y, base + s * 1.6, C.amber, s * 3, 1);
  } else if (id === 'smoke.launcher') {
    block(m, x, y, base - 1, base + s, s * 2, s * 2.6, { colour: C.dark, chamfer: 2 });
    for (const dy of [-0.75, 0, 0.75]) m.bar([x - s * 0.4, y + dy * s, base + s * 0.6], [x + s * 0.9, y + dy * s * 1.5, base + s * 2.4], s * 0.65, { colour: C.white });
  } else if (id === 'defence.point') {
    m.drum(x, y, s * 1.3, base - 1, base + s * 1.6, { colour: C.white, chamfer: s * 0.6 }, 8);
    block(m, x + s * 1.4, y, base + s * 0.7, base + s * 1.1, s * 1.6, s * 0.4, { colour: C.dark, rim: false });
  } else if (id.startsWith('radio.') || id.startsWith('antenna.')) {
    block(m, x, y, base - 1, base + s, s * 1.4, s * 1.4, { colour: C.dark, chamfer: 2 });
    block(m, x, y, base, base + r * 0.85, s * 0.35, s * 0.35, { colour: C.pale, rim: false });
    block(m, x, y, base + r * 0.83, base + r * 0.92, s * 0.8, s * 0.8, { colour: id === 'radio.laser' ? C.red : C.amber, glow: 1, rim: false });
  } else if (id.startsWith('cpu.') || id.startsWith('mem.')) {
    block(m, x, y, base - 1, base + s * 1.1, s * 2, s * 1.8, { colour: C.dark, chamfer: 2 });
    block(m, x, y, base + s, base + s * 1.4, s * 1.3, s * 0.5, { colour: C.green, glow: 0.7, rim: false });
  } else if (id === 'solar.panel') {
    block(m, x, y, base - 1, base + s * 0.8, s * 0.7, s * 0.7, { colour: C.dark, rim: false });
    block(m, x, y, base + s * 0.7, base + s * 1.2, s * 3, s * 3.4, { colour: C.pale });
    block(m, x, y, base + s * 1.2, base + s * 1.4, s * 2.6, s * 3, { colour: C.solar, surface: Surface.Deck, rim: false });
  } else if (id === 'hangar.bay') {
    block(m, x, y, base - 1, base + s * 1.4, s * 4.4, s * 4.4, { colour: C.mid, chamfer: s * 0.5 });
    block(m, x, y, base + s * 1.4, base + s * 1.6, s * 3.2, s * 3.2, { colour: C.gold, surface: Surface.Hazard });
    block(m, x, y, base + s * 1.5, base + s * 1.7, s * 2, s * 2, { colour: C.tyre, rim: false });
  } else {
    block(m, x, y, base - 1, base + s * 1.5, s * 2, s * 2, { colour: C.steel, chamfer: 2 });
  }
}
