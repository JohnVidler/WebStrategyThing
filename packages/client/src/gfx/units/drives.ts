/** The running gear, and the body's size that goes with it. The drive changes a unit's shape most. */
import { Surface, type MeshBuilder } from '../scene';
import { C, beam, block, glow, owner, slabY, tube, wedge, wheel, type Ctx } from './kit';
import { bent, cable, hangingPlate, scar, scorched, turned, type Damage } from './damage';

export type Drive = 'wheels' | 'turbo' | 'tracks' | 'bigTracks' | 'hover' | 'amphibious' | 'legs' | 'rotor' | 'none';

/** Where the hull goes on the running gear. */
export interface Body {
  /** Underside and top of the hull. */
  readonly floor: number;
  readonly deck: number;
  /** Half-width and half-length of the hull. */
  readonly halfW: number;
  readonly halfL: number;
}

export interface Size {
  /** The chassis radius, model units. */
  readonly r: number;
  readonly tier: number;
  readonly long: boolean;
}

export function bodyOf(drive: Drive, { r, long }: Size): Body {
  const halfL = r * (long ? 2.1 : 1.2);
  switch (drive) {
    case 'wheels':
    case 'turbo':
      return { floor: r * 0.34, deck: r * 0.82, halfW: r * 0.66, halfL };
    case 'tracks':
      return { floor: r * 0.22, deck: r * 0.78, halfW: r * 0.66, halfL };
    case 'bigTracks':
      return { floor: r * 0.3, deck: r * 0.95, halfW: r * 0.64, halfL };
    case 'hover':
      return { floor: r * 0.45, deck: r * 0.86, halfW: r * 0.8, halfL };
    case 'amphibious':
      return { floor: r * 0.28, deck: r * 0.82, halfW: r * 0.68, halfL };
    case 'legs':
      return { floor: r * 0.82, deck: r * 1.32, halfW: r * 0.68, halfL: halfL * 0.92 };
    case 'rotor':
      // Hovers: its shadow falls well clear of it.
      return { floor: r * 1.5, deck: r * 1.95, halfW: r * 0.56, halfL: r * 0.98 };
    default:
      return { floor: r * 0.2, deck: r * 0.7, halfW: r * 0.78, halfL: halfL * 0.85 };
  }
}

/** Wheel positions along the body, as fractions of its half-length. */
const axles = (tier: number, long: boolean): number[] => {
  const n = (tier >= 4 ? 4 : tier === 3 ? 3 : 2) + (long ? 1 : 0);
  return [...Array(n).keys()].map((i) => -0.68 + (1.36 * i) / (n - 1));
};

function wheels(m: MeshBuilder, b: Body, size: Size, turbo: boolean, d: Damage): void {
  const { r } = size;
  const xs = axles(size.tier, size.long);
  const spacing = xs.length > 1 ? (xs[1] - xs[0]) * b.halfL : b.halfL;
  for (const side of [-1, 1]) {
    for (const [i, fx] of xs.entries()) {
      const broke = d.drive(i * 2 + (side > 0 ? 1 : 0), xs.length * 2);
      const rear = turbo && i === 0;
      const wr = Math.min(r * (rear ? 0.46 : 0.36), spacing * 0.47);
      const x = fx * b.halfL;
      if (broke) {
        // The wheel knocked crooked on its stub, its guard torn up.
        const way = i < xs.length / 2 ? 1 : -1;
        bent(m, (p) => turned(turned(p, [x, side * r * 0.9, wr], 2, side * way * 0.55), [x, side * r * 0.75, wr], 0, side * 0.45), undefined, () => wheel(m, x, side * r * 1.02, wr, r * 0.34, side));
        hangingPlate(m, x, side * r * 0.62, wr * 2, wr * 1.6, side * r * 0.4, r * 0.6, { colour: owner }, -way * r * 0.2);
        block(m, x, side * r * 0.6, Math.min(wr * 0.8, b.floor), wr * 2, wr * 0.7, r * 0.36, { colour: C.dark, rim: false });
        continue;
      }
      wheel(m, x, side * r * 0.9, wr, r * 0.34, side);
      // The mudguard: an arched plate over the wheel, inboard half only so that the tyre still shows.
      block(m, x, side * r * 0.76, wr * 2 - 1, wr * 2 + r * 0.1, wr * 1.7, r * 0.3, { colour: owner, chamfer: 2 });
      // The stub axle and its strut, from the hull to the wheel.
      block(m, x, side * r * 0.6, Math.min(wr * 0.8, b.floor), wr * 2, wr * 0.7, r * 0.36, { colour: C.dark, rim: false });
    }
  }
  if (turbo) {
    for (const side of [-1, 1]) tube(m, -b.halfL - r * 0.28, -b.halfL * 0.6, side * r * 0.32, b.deck + r * 0.05, r * 0.11, { colour: C.pale });
  }
}

/** A track unit: a dark belt with its links showing on top and at both ends, and the drive wheels on the side. */
function track(m: MeshBuilder, x0: number, x1: number, y: number, width: number, height: number, side: number): void {
  const k = height * 0.45;
  slabY(m, [[x0 + k, 0], [x1 - k, 0], [x1, k], [x1, height - k], [x1 - k, height], [x0 + k, height], [x0, height - k], [x0, k]], y - width / 2, y + width / 2, { colour: C.tyre });
  const pitch = Math.max(7, (x1 - x0) / 9);
  for (let x = x0 + k + pitch / 2; x <= x1 - k; x += pitch) block(m, x, y, height - 0.5, height + 2.5, pitch * 0.55, width * 1.04, { colour: C.steel, rim: false });
  // Links over the two ends, on the slopes.
  for (const [end, dir] of [[x0, 1], [x1, -1]]) block(m, end + dir * k * 0.45, y, height - k * 0.55, height - k * 0.3, pitch * 0.45, width * 1.04, { colour: C.mid, rim: false });
  const face = y + (side * width) / 2;
  for (const x of [x0 + height * 0.55, (x0 + x1) / 2, x1 - height * 0.55]) {
    const q = height * 0.24;
    slabY(m, [[x - q, height * 0.45 - q * 0.5], [x - q * 0.5, height * 0.45 - q], [x + q * 0.5, height * 0.45 - q], [x + q, height * 0.45 - q * 0.5], [x + q, height * 0.45 + q * 0.5], [x + q * 0.5, height * 0.45 + q], [x - q * 0.5, height * 0.45 + q], [x - q, height * 0.45 + q * 0.5]], face - side, face + side * 1.5, { colour: C.steel, rim: false });
  }
}

/** A thrown length of track, trailing from the end of its run at `x` to the ground beyond. */
function thrown(m: MeshBuilder, x: number, y: number, z: number, way: number, side: number, r: number): void {
  const end: [number, number, number] = [x + way * r * 0.85, y + side * r * 0.35, r * 0.05];
  beam(m, [x, y, z], end, r * 0.32, r * 0.1, { colour: C.tyre });
  for (const f of [0.3, 0.6, 0.92]) block(m, x + (end[0] - x) * f, y + (end[1] - y) * f, Math.max(0, z + (end[2] - z) * f - r * 0.02), z + (end[2] - z) * f + r * 0.1, r * 0.1, r * 0.34, { colour: C.steel, rim: false });
}

function tracks(m: MeshBuilder, b: Body, size: Size, big: boolean, d: Damage): void {
  const { r } = size;
  const h = r * (big ? 0.72 : 0.56);
  const l = b.halfL * 1.04;
  for (const side of [-1, 1]) {
    if (big) {
      // Two track units a side, with a gap between them.
      for (const [j, [x0, x1]] of [[-l, -l * 0.08], [l * 0.08, l]].entries()) {
        track(m, x0, x1, side * r * 0.86, r * 0.42, h, side);
        if (d.drive(j * 2 + (side > 0 ? 1 : 0), 4)) {
          hangingPlate(m, (x0 + x1) / 2, side * r * 0.62, h + r * 0.1, (x1 - x0) * 0.66, side * r * 0.55, r * 0.55, { colour: owner }, r * 0.18);
          thrown(m, j ? x1 - h * 0.4 : x0 + h * 0.4, side * r * 0.88, h, j ? 1 : -1, side, r);
        } else block(m, (x0 + x1) / 2, side * r * 0.82, h + 1, h + r * 0.13, (x1 - x0) * 0.66, r * 0.46, { colour: owner, chamfer: 3 });
        block(m, (x0 + x1) / 2, side * r * 0.62, b.floor, h + 2, (x1 - x0) * 0.4, r * 0.14, { colour: C.dark, rim: false });
      }
    } else {
      track(m, -l, l, side * r * 0.84, r * 0.34, h, side);
      // The guard: covers the middle of the run and leaves both ends showing.
      if (d.drive(side > 0 ? 1 : 0, 2)) {
        // Half the guard torn up and out, and the belt broken and trailing.
        block(m, l * 0.24, side * r * 0.82, h + 2, h + r * 0.17, l * 0.48, r * 0.42, { colour: owner, chamfer: 3 });
        hangingPlate(m, -l * 0.34, side * r * 0.62, h + r * 0.12, l * 0.6, side * r * 0.62, r * 0.65, { colour: owner }, -r * 0.3);
        thrown(m, -l + h * 0.4, side * r * 0.86, h, -1, side, r);
      } else block(m, -l * 0.06, side * r * 0.82, h + 2, h + r * 0.17, l * 1.08, r * 0.42, { colour: owner, chamfer: 3 });
      block(m, -l * 0.06, side * r * 0.65, b.floor, h + 3, l * 0.9, r * 0.08, { colour: C.dark, rim: false });
    }
  }
}

/** An eight-sided ring of the plan view, `grow` past the body. */
const octagon = (halfL: number, halfW: number, cut: number): [number, number][] => [[-halfL + cut, -halfW], [halfL - cut, -halfW], [halfL, -halfW + cut], [halfL, halfW - cut], [halfL - cut, halfW], [-halfL + cut, halfW], [-halfL, halfW - cut], [-halfL, -halfW + cut]];

function hover(ctx: Ctx, b: Body, { r }: Size, d: Damage): void {
  const { m } = ctx;
  const l = b.halfL * 1.08, w = r * 1.05;
  m.prism(octagon(l, w, r * 0.45), r * 0.06, r * 0.26, { colour: C.tyre, chamfer: r * 0.04 });
  m.prism(octagon(l * 0.96, w * 0.95, r * 0.45), r * 0.26, r * 0.45, { colour: C.dark, chamfer: r * 0.1 });
  for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) block(m, i * l * 0.24, s * w * 0.99, r * 0.08, r * 0.27, l * 0.04, r * 0.08, { colour: C.gold, rim: false });
  // Two ducted fans on the stern quarters, seen from above: an owner-coloured ring with its blades inside.
  for (const s of [-1, 1]) {
    const x = -l * 0.74, y = s * r * 0.55, z = b.deck + r * 0.2, outer = r * 0.45;
    const broke = d.drive(s > 0 ? 1 : 0, 2);
    // A wrecked fan's duct is broken open and tipped over, and the skirt beside it is torn away.
    const fan = (build: () => void): void => (broke ? bent(m, (p) => turned(turned(p, [x, y, z - r * 0.14], 0, s * 0.55), [x, y, z - r * 0.14], 1, -0.35), scorched(0.3), build) : build());
    if (broke) {
      scar(m, x + r * 0.3, s * r * 0.6, b.deck, r * 0.4, d.roll('fan'));
      hangingPlate(m, -l * 0.2, s * w * 0.85, r * 0.42, l * 0.5, s * r * 0.55, r * 0.2, { colour: C.gold }, -r * 0.3);
    }
    block(m, x, y, r * 0.4, z - r * 0.1, r * 0.2, r * 0.2, { colour: C.mid, rim: false });
    m.drum(x, y, outer * 0.8, z - r * 0.14, z - r * 0.08, { colour: C.tyre, rim: false }, 8);
    fan(() => {
      for (let k = 0; k < (broke ? 5 : 8); k++) {
        const a = (k / 8) * Math.PI * 2, c = ((k + 1) / 8) * Math.PI * 2;
        const at = (angle: number, size: number): [number, number] => [x + Math.cos(angle) * size, y + Math.sin(angle) * size];
        m.prism([at(a, outer * 0.72), at(a, outer), at(c, outer), at(c, outer * 0.72)], z - r * 0.14, z + r * 0.08, { colour: owner });
      }
      for (const a of broke ? [0.4] : [0.4, 1.97]) beam(m, [x - Math.cos(a) * outer * 0.75, y - Math.sin(a) * outer * 0.75, z - r * 0.03], [x + Math.cos(a) * outer * 0.75, y + Math.sin(a) * outer * 0.75, z - r * 0.03], r * 0.1, r * 0.04, { colour: C.pale });
    });
    m.drum(x, y, r * 0.09, z - r * 0.08, z + r * 0.05, { colour: C.gold, rim: false }, 6);
    if (broke) continue;
    glow(ctx.glows, -l, y, r * 0.2, C.lens, r * 0.45, 0.9);
    glow(ctx.glows, l * 0.7, s * w * 0.8, r * 0.08, C.lens, r * 0.4, 0.7);
  }
}

function amphibious(m: MeshBuilder, b: Body, { r }: Size, d: Damage): void {
  const l = b.halfL * 1.05, h = r * 0.6;
  for (const side of [-1, 1]) {
    // A boat-like float with a raked bow, and paddle wheels half hidden under it.
    for (const fx of [-0.55, 0.05, 0.6]) wheel(m, fx * l, side * r * 0.9, r * 0.24, r * 0.3, side);
    const float = (): void => {
      slabY(m, [[-l, r * 0.42], [-l * 0.86, r * 0.3], [l * 0.72, r * 0.3], [l * 1.1, h], [l * 0.95, h + r * 0.14], [-l, h + r * 0.14]], side * r * 0.62, side * r * 1.02, { colour: owner });
      block(m, -l * 0.1, side * r * 0.84, h + r * 0.13, h + r * 0.2, l * 1.5, r * 0.12, { colour: C.gold, surface: Surface.Hazard });
    };
    if (d.drive(side > 0 ? 1 : 0, 2)) {
      // The float torn open and swung out at the stern.
      bent(m, (p) => turned(turned(p, [l * 0.5, side * r * 0.75, r * 0.4], 2, side * 0.2), [0, side * r * 0.62, r * 0.4], 0, side * 0.3), scorched(0.25), float);
      scar(m, -l * 0.3, side * r * 0.95, h + r * 0.34, r * 0.38, d.roll('float'));
      hangingPlate(m, -l * 0.45, side * r * 0.9, h, l * 0.45, side * r * 0.6, r * 0.45, { colour: owner }, -r * 0.3);
    } else float();
  }
  tube(m, -l - r * 0.2, -l + r * 0.1, 0, r * 0.4, r * 0.2, { colour: C.gold });
}

function legs(ctx: Ctx, b: Body, size: Size, strength: 'light' | 'heavy' | 'colossus', d: Damage): void {
  const { r } = size;
  const t = r * (strength === 'light' ? 0.13 : strength === 'heavy' ? 0.2 : 0.22);
  // A long body walks on six.
  const stations = size.long ? [-0.72, 0, 0.72] : strength === 'light' ? [-0.62, 0.62] : [-0.66, 0.66];
  const knee = b.deck + r * (strength === 'colossus' ? 0.06 : 0.14);
  for (const side of [-1, 1]) {
    for (const [i, fx] of stations.entries()) {
      const hip = [fx * b.halfL, side * b.halfW * 0.92, (b.floor + b.deck) / 2] as const;
      const reach = Math.sign(fx);
      // Everything outboard of the hip is one piece, built round the hip, so that it can swing and lift.
      const bend = [reach * r * 0.34, side * (r * 1.16 - b.halfW * 0.92), knee - hip[2]] as const;
      const foot = [reach * r * 0.5, side * (r * 1.36 - b.halfW * 0.92), t * 0.8 - hip[2]] as const;
      const ground = -hip[2];
      // The hip bracket reaches well inboard, for hulls that are narrow at this point.
      block(ctx.m, hip[0], side * (b.halfW * 0.7 + t * 0.4), hip[2] - t, hip[2] + t, t * 2.2, b.halfW * 0.6 + t * 0.8, { colour: C.dark, chamfer: 2 });
      // Alternate legs, and diagonally opposite ones, move together.
      const group = (i + (side > 0 ? 1 : 0)) % 2 === 0 ? 0 : 1;
      const broke = d.drive(i * 2 + (side > 0 ? 1 : 0), stations.length * 2);
      ctx.piece('leg', hip, (m) => {
        const root = [0, 0, 0] as const;
        beam(m, root, bend, t * 1.35, t * 1.35, { colour: C.steel });
        beam(m, bend, foot, t * 1.1, t * 1.1, { colour: C.white });
        block(m, bend[0], bend[1], bend[2] - t * 0.7, bend[2] + t * 0.8, t * 1.5, t * 1.5, { colour: strength === 'light' ? C.gold : C.dark, chamfer: t * 0.4 });
        block(m, foot[0], foot[1], ground, ground + t * 1.1, t * 3, t * 2.4, { colour: C.dark, chamfer: t * 0.35 });
        const along = (f: number, up: number): [number, number, number] => [bend[0] * f, bend[1] * f, bend[2] * f + up];
        if (broke) {
          // The guard torn off its thigh and standing up, the actuator's cable hanging out. The leg itself still walks.
          const from = along(0.55, t * 0.6), to: [number, number, number] = [from[0] - reach * r * 0.45, from[1] + side * r * 0.2, from[2] + r * 0.55];
          beam(m, from, to, t * 2.2, t * 0.6, { colour: owner });
          scar(m, bend[0] * 0.45, bend[1] * 0.45, bend[2] * 0.45 + t * 0.9, t, d.roll('leg'));
          cable(m, along(0.2, t * 0.5), [bend[0] * 0.8 + r * 0.25, bend[1] * 0.8, bend[2] - r * 0.3], r);
        }
        if (strength === 'light') {
          if (!broke) beam(m, along(0.3, t * 0.6), along(0.7, t * 0.6), t * 1.7, t * 0.7, { colour: owner });
        } else {
          // A guard plate over the thigh and a piston under it.
          if (!broke) beam(m, along(0.14, t * 0.75), along(0.82, t * 0.75), t * 2, t * 0.8, { colour: owner });
          m.bar([0, 0, -t], [(bend[0] + foot[0]) / 2, (bend[1] + foot[1]) / 2, (bend[2] + foot[2]) / 2], t * 0.45, { colour: C.pale });
        }
        if (strength === 'colossus') {
          // A shin plate, a knee stud and toe claws.
          const shin = (f: number): [number, number, number] => [bend[0] + (foot[0] - bend[0]) * f, bend[1] + (foot[1] - bend[1]) * f + side * t * 0.55, bend[2] + (foot[2] - bend[2]) * f + t * 0.2];
          beam(m, shin(0.18), shin(0.62), t * 1.3, t * 0.45, { colour: C.gold, surface: Surface.Hazard });
          block(m, bend[0], bend[1], bend[2] + t * 0.7, bend[2] + t * 1.05, t * 0.8, t * 0.8, { colour: owner, chamfer: 2 });
          for (const dy of [-0.7, 0.7]) block(m, foot[0] + t * 1.7, foot[1] + dy * t, ground, ground + t * 0.6, t * 0.9, t * 0.6, { colour: C.steel, rim: false });
        }
      }, { group });
    }
  }
}

function rotor(ctx: Ctx, b: Body, { r, tier }: Size, d: Damage): void {
  const { m } = ctx;
  const reach = r * 0.98, z = b.deck - r * 0.08;
  for (const [n, [sx, sy]] of [[1, 1], [1, -1], [-1, 1], [-1, -1]].entries()) {
    const broke = d.drive(n, 4);
    const x = sx * reach, y = sy * reach;
    m.bar([sx * b.halfL * 0.5, sy * b.halfW * 0.6, z - r * 0.1], [x, y, z], r * 0.17, { colour: C.steel });
    beam(m, [x * 0.55, y * 0.55, z - r * 0.02], [x * 0.85, y * 0.85, z + r * 0.02], r * 0.28, r * 0.24, { colour: owner });
    m.drum(x, y, r * 0.19, z - r * 0.16, z + r * 0.14, { colour: owner, chamfer: 2 }, 8);
    // The hub stays put whether the blades are drawn or their blur.
    m.drum(x, y, r * 0.08, z + r * 0.13, z + r * 0.27, { colour: C.pale, rim: false }, 6);
    if (broke) {
      // The arm's cowl ripped up and a cable trailing from the motor.
      hangingPlate(m, x * 0.7, y * 0.7, z + r * 0.12, r * 0.4, sy * r * 0.3, r * 0.45, { colour: owner }, -sx * r * 0.3);
      cable(m, [x * 0.8, y * 0.8, z], [x * 0.95, y * 0.6, z - r * 0.7], r);
    }
    const blades = tier > 1 ? 3 : 2;
    ctx.piece('rotor', [x, y, z + r * 0.17], (p) => {
      for (let k = 0; k < blades; k++) {
        const a = (k / blades) * Math.PI * 2;
        // A wrecked rotor keeps one whole blade and stumps of the rest.
        const long = r * (broke && k ? 0.2 : 0.56);
        p.bar([0, 0, r * 0.06], [Math.cos(a) * long, Math.sin(a) * long, r * (broke && k ? 0.14 : 0.06)], r * 0.1, { colour: broke ? C.steel : C.pale });
      }
    });
    ctx.piece('blur', [x, y, z + r * 0.17], (p) => {
      const disc = (): void => p.drum(0, 0, r * (broke ? 0.4 : 0.58), r * 0.05, r * 0.07, { colour: C.pale, rim: false }, 16);
      // Wrecked, it runs out of true.
      if (broke) bent(p, (at) => turned(at, [0, 0, r * 0.06], 0, sy * 0.3), undefined, disc);
      else disc();
    });
    // Tip marks on the arm ends.
    glow(ctx.glows, x + sx * r * 0.16, y, z, sx > 0 ? C.green : C.red, r * 0.18, 0.8);
  }
  for (const s of [-1, 1]) {
    for (const x of [-0.45, 0.45]) m.bar([x * b.halfL, s * b.halfW * 0.7, b.floor], [x * b.halfL, s * b.halfW * 1.25, b.floor - r * 0.45], r * 0.07, { colour: C.dark });
    block(m, 0, s * b.halfW * 1.25, b.floor - r * 0.52, b.floor - r * 0.42, b.halfL * 1.4, r * 0.1, { colour: C.dark, rim: false });
  }
}

export function addDrive(ctx: Ctx, drive: Drive, b: Body, size: Size, legStrength: 'light' | 'heavy' | 'colossus', d: Damage): void {
  const { m } = ctx;
  const { r } = size;
  if (drive === 'wheels' || drive === 'turbo') wheels(m, b, size, drive === 'turbo', d);
  else if (drive === 'tracks' || drive === 'bigTracks') tracks(m, b, size, drive === 'bigTracks', d);
  else if (drive === 'hover') hover(ctx, b, size, d);
  else if (drive === 'amphibious') amphibious(m, b, size, d);
  else if (drive === 'legs') legs(ctx, b, size, legStrength, d);
  else if (drive === 'rotor') rotor(ctx, b, size, d);
  else {
    // No drive: the chassis sits on blocks.
    for (const x of [-1, 1]) for (const y of [-1, 1]) block(m, x * b.halfL * 0.65, y * b.halfW * 0.7, 0, b.floor, r * 0.3, r * 0.3, { colour: C.dark, chamfer: 2 });
  }
  if (drive === 'bigTracks') {
    wedge(m, b.halfL * 1.08, r * 1.08, b.halfL * 1.2, r * 1.04, r * 0.08, r * 0.55, { colour: C.gold, surface: Surface.Hazard });
    for (const s of [-1, 1]) block(m, b.halfL * 1.02, s * r * 0.45, b.floor, r * 0.5, b.halfL * 0.14, r * 0.14, { colour: C.dark, rim: false });
  }
}
