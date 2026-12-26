/** Modules that are not weapons or drives: each one shows as its own piece of hardware standing on something. */
import { Surface } from '../scene';
import { C, block, glow, owner, tube, type Ctx } from './kit';
import { mount } from './damage';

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
    block(m, x, y, top - 1, top + r * 0.28, r * 0.32, r * 0.46, { colour: C.white, chamfer: r * 0.07 });
    block(m, x + r * 0.17, y, top + r * 0.05, top + r * 0.2, r * 0.05, r * 0.3, { colour: C.lens, glow: 0.8, rim: false });
    glow(ctx.glows, x + r * 0.22, y, top + r * 0.13, C.lens, r * 0.26, 0.6);
  }
}

export function radarDish(ctx: Ctx, x: number, y: number, base: number, r: number): void {
  const top = base + r * 0.65;
  ctx.m.drum(x, y, r * 0.18, base - 1, base + r * 0.2, { colour: C.dark, chamfer: 2 }, 8);
  ctx.m.drum(x, y, r * 0.11, base + r * 0.15, top, { colour: C.steel, rim: false }, 6);
  ctx.piece('dish', [x, y, top], (p) => {
    p.bar([0, 0, 0], [0, 0, r * 0.2], r * 0.12, { colour: C.dark });
    // A dish in three flat leaves, the outer two bent forward, with a feed on a boom.
    block(p, 0, 0, r * 0.14, r * 0.66, r * 0.1, r * 0.8, { colour: C.pale, chamfer: r * 0.04 });
    for (const s of [-1, 1]) {
      p.prism([[-r * 0.05, s * r * 0.38], [r * 0.06, s * r * 0.38], [r * 0.34, s * r * 0.82], [r * 0.23, s * r * 0.82]], r * 0.18, r * 0.62, { colour: C.white });
    }
    block(p, -r * 0.08, 0, r * 0.3, r * 0.42, r * 0.08, r * 0.5, { colour: owner, rim: false });
    p.bar([0, 0, r * 0.36], [r * 0.46, 0, r * 0.4], r * 0.07, { colour: C.gold });
    block(p, r * 0.46, 0, r * 0.32, r * 0.48, r * 0.12, r * 0.12, { colour: C.gold, chamfer: 1 });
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
      block(m, wrist[0], 0, wrist[2] - r * 0.1, wrist[2] + r * 0.1, r * 0.2, r * 0.36, { colour: C.dark, chamfer: 1 });
      for (const s of [-1, 1]) m.bar([wrist[0], s * r * 0.14, wrist[2]], [wrist[0] + r * 0.36, s * r * 0.22, wrist[2] - r * 0.2], r * 0.1, { colour: C.pale });
    }
  });
}

/** A row of upright cells on a shelf, centred on (x, y), with lit caps. */
export function cells(ctx: Ctx, x: number, y: number, z0: number, z1: number, count: number, width: number, radius: number, gone?: (i: number, n: number) => boolean): void {
  const { m } = ctx;
  const n = Math.min(count, Math.max(1, Math.floor(width / (radius * 2.1))));
  block(m, x, y, z0 - radius * 0.4, z0 + 1, radius * 2.3, n * radius * 2.2 + 2, { colour: C.dark, rim: false });
  for (let i = 0; i < n; i++) {
    const cy = y + (i - (n - 1) / 2) * radius * 2.2;
    if (gone?.(i, n)) {
      mount(m, x, cy, z0, radius * 2, radius * 2);
      continue;
    }
    m.drum(x, cy, radius, z0, z1, { colour: C.gold, chamfer: radius * 0.25 }, 8);
    m.drum(x, cy, radius * 0.45, z1 - 1, z1 + radius * 0.4, { colour: C.green, glow: 0.35, rim: false }, 6);
  }
}

/** A large battery: banded blocks with two terminals and a charge strip each, side by side. */
export function packs(ctx: Ctx, x: number, y: number, z0: number, z1: number, count: number, width: number, length: number, gone?: (i: number, n: number) => boolean): void {
  const { m } = ctx;
  const each = width / count;
  block(m, x, y, z0 - length * 0.14, z0 + 1, length * 1.1, width + 2, { colour: C.dark, rim: false });
  for (let i = 0; i < count; i++) {
    const cy = y + (i - (count - 1) / 2) * each;
    if (gone?.(i, count)) {
      mount(m, x, cy, z0, length * 0.86, each * 0.8);
      continue;
    }
    block(m, x, cy, z0, z1, length, each * 0.88, { colour: C.steel, chamfer: Math.min(length, each) * 0.1 });
    block(m, x, cy, z1 - 1, z1 + 1.5, length * 0.34, each * 0.92, { colour: C.gold, surface: Surface.Hazard, rim: false });
    block(m, x - length * 0.34, cy, z1 - 1, z1 + 2, length * 0.14, each * 0.55, { colour: C.green, glow: 0.6, rim: false });
    block(m, x + length * 0.34, cy, z1 - 1, z1 + length * 0.18, length * 0.18, each * 0.2, { colour: C.dark, rim: false });
  }
}

/** The small fittings, each about `r * 0.3` across, standing on `base`. Unknown parts are a plain block. */
export function fitting(ctx: Ctx, id: string, x: number, y: number, base: number, r: number): void {
  const { m } = ctx;
  const s = r * 0.17;
  if (id === 'shield.emitter' || id === 'shield.dome') {
    // Three lit panels in an arc round a core.
    block(m, x, y, base - 1, base + s, s * 2.4, s * 3.6, { colour: C.dark, chamfer: 2 });
    m.drum(x - s * 0.4, y, s * 0.8, base + s * 0.8, base + s * 2.2, { colour: C.white, chamfer: s * 0.4 }, 8);
    for (const [dx, dy, l, w] of [[1.1, 0, 0.45, 1.6], [0.6, -1.5, 0.9, 0.55], [0.6, 1.5, 0.9, 0.55]]) block(m, x + dx * s, y + dy * s, base, base + s * 3, s * l, s * w, { colour: C.lens, glow: 0.7, rim: false });
    glow(ctx.glows, x + s, y, base + s * 2.4, C.lens, s * 3.4, 0.8);
  } else if (id === 'light.spot') {
    // A big drum of a lamp with a wide amber face.
    block(m, x, y, base - 1, base + s * 1.2, s * 0.9, s * 1.6, { colour: C.dark, rim: false });
    tube(m, x - s * 1.2, x + s * 1.1, y, base + s * 2.2, s * 1.5, { colour: C.gold });
    tube(m, x + s * 1.1, x + s * 1.45, y, base + s * 2.2, s * 1.2, { colour: 0xfff0c8, glow: 1 });
    glow(ctx.glows, x + s * 1.8, y, base + s * 2.2, C.amber, s * 4.2, 1.1);
  } else if (id === 'smoke.launcher') {
    block(m, x, y, base - 1, base + s, s * 2.2, s * 3.2, { colour: C.dark, chamfer: 2 });
    for (const dy of [-1, 0, 1]) {
      m.bar([x - s * 0.6, y + dy * s * 0.9, base + s * 0.6], [x + s * 1, y + dy * s * 1.7, base + s * 2.8], s * 0.8, { colour: C.white });
      block(m, x + s * 1.1, y + dy * s * 1.75, base + s * 2.5, base + s * 3.1, s * 0.7, s * 0.7, { colour: C.tyre, rim: false });
    }
  } else if (id === 'defence.point') {
    // A small white dome with a pair of fine barrels and a red eye.
    m.drum(x, y, s * 1.7, base - 1, base + s * 0.7, { colour: C.dark }, 8);
    m.drum(x, y, s * 1.35, base + s * 0.6, base + s * 2.3, { colour: C.bright, chamfer: s * 0.9 }, 8);
    for (const dy of [-0.55, 0.55]) block(m, x + s * 1.9, y + dy * s, base + s * 1.1, base + s * 1.5, s * 2, s * 0.35, { colour: C.dark, rim: false });
    block(m, x + s * 1.1, y, base + s * 1.6, base + s * 2.05, s * 0.3, s * 0.5, { colour: C.red, glow: 1, rim: false });
  } else if (id === 'radio.basic' || id.startsWith('antenna.')) {
    // A whip aerial with a cross bar and an amber lamp.
    block(m, x, y, base - 1, base + s, s * 1.6, s * 1.6, { colour: C.dark, chamfer: 2 });
    block(m, x, y, base, base + r * 1.05, s * 0.3, s * 0.3, { colour: C.pale, rim: false });
    block(m, x, y, base + r * 0.7, base + r * 0.76, s * 0.25, s * 1.9, { colour: C.pale, rim: false });
    block(m, x, y, base + r * 1.02, base + r * 1.12, s * 0.8, s * 0.8, { colour: C.amber, glow: 1, rim: false });
  } else if (id === 'radio.laser') {
    // A squat periscope head with a red lens.
    block(m, x, y, base - 1, base + s * 2, s * 1.1, s * 1.1, { colour: C.steel, rim: false });
    block(m, x, y, base + s * 1.9, base + s * 3.6, s * 2, s * 1.8, { colour: C.white, chamfer: s * 0.5 });
    tube(m, x + s * 0.9, x + s * 1.5, y, base + s * 2.7, s * 0.6, { colour: C.red, glow: 1 });
    glow(ctx.glows, x + s * 1.7, y, base + s * 2.7, C.red, s * 2, 0.9);
  } else if (id.startsWith('cpu.')) {
    if (id === 'cpu.quantum') {
      block(m, x, y, base - 1, base + s * 0.6, s * 2.4, s * 2.4, { colour: C.dark, chamfer: 1 });
      block(m, x, y, base + s * 0.5, base + s * 2, s * 1.4, s * 1.4, { colour: C.violet, glow: 0.8, chamfer: s * 0.4 });
      glow(ctx.glows, x, y, base + s * 2, C.violet, s * 2.4, 0.8);
    } else if (id === 'cpu.fast') {
      block(m, x, y, base - 1, base + s * 0.7, s * 2.4, s * 2.2, { colour: C.dark, chamfer: 1 });
      for (const dx of [-0.75, 0, 0.75]) block(m, x + dx * s, y, base + s * 0.6, base + s * 1.6, s * 0.35, s * 1.9, { colour: C.pale, rim: false });
      block(m, x, y + s * 1.25, base + s * 0.4, base + s * 1, s * 1.6, s * 0.35, { colour: C.amber, glow: 0.8, rim: false });
    } else {
      // Nearly flush: a hatch with one lit slot.
      block(m, x, y, base - 1, base + s * 0.55, s * 1.8, s * 1.6, { colour: C.dark, chamfer: 1.5 });
      block(m, x, y, base + s * 0.5, base + s * 0.75, s * 1.1, s * 0.35, { colour: C.green, glow: 0.5, rim: false });
    }
  } else if (id.startsWith('mem.')) {
    // Cards standing in a tray: three for the small bank, five for the large.
    const n = id === 'mem.large' ? 5 : 3;
    block(m, x, y, base - 1, base + s * 0.5, s * (n * 0.62 + 0.5), s * 2.4, { colour: C.dark, rim: false });
    for (let i = 0; i < n; i++) block(m, x + (i - (n - 1) / 2) * s * 0.62, y, base + s * 0.4, base + s * (n > 3 ? 2 : 1.6), s * 0.34, s * 2, { colour: C.gold, rim: false });
  } else if (id === 'solar.panel') {
    // Dark violet cells in a pale frame.
    block(m, x, y, base - 1, base + s * 0.9, s * 0.8, s * 0.8, { colour: C.dark, rim: false });
    block(m, x, y, base + s * 0.8, base + s * 1.25, s * 3.2, s * 3.6, { colour: C.bright });
    block(m, x, y, base + s * 1.2, base + s * 1.4, s * 2.7, s * 3.1, { colour: C.solar, rim: false });
    block(m, x, y, base + s * 1.4, base + s * 1.5, s * 2.7, s * 0.2, { colour: C.pale, rim: false });
    block(m, x, y, base + s * 1.4, base + s * 1.46, s * 0.14, s * 3.1, { colour: C.solarLine, rim: false });
  } else if (id === 'hangar.bay') {
    // A marked landing pad with a drone standing on it.
    block(m, x, y, base - 1, base + s * 1.2, s * 4.6, s * 4.6, { colour: C.mid, chamfer: s * 0.5 });
    block(m, x, y, base + s * 1.1, base + s * 1.4, s * 3.8, s * 3.8, { colour: C.gold, surface: Surface.Hazard });
    block(m, x, y, base + s * 1.3, base + s * 1.5, s * 3, s * 3, { colour: C.tyre, rim: false });
    block(m, x, y, base + s * 1.4, base + s * 2.1, s * 2.6, s * 0.6, { colour: C.pale, chamfer: 1 });
    for (const dy of [-1, 1]) m.prism([[x + s * 0.5, y + dy * s * 0.2], [x - s * 0.6, y + dy * s * 1.3], [x - s * 1.1, y + dy * s * 1.3], [x - s * 0.5, y + dy * s * 0.2]], base + s * 1.6, base + s * 1.85, { colour: owner });
  } else {
    block(m, x, y, base - 1, base + s * 1.5, s * 2, s * 2, { colour: C.steel, chamfer: 2 });
  }
}
