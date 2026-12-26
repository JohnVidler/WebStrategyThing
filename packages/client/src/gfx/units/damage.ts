/**
 * Battle damage for vehicles: the whole vehicle with things missing, never with anything bent, torn or scattered.
 * - modules broken in the game (`Wear.broken`) are left off, each leaving a neat, dark, empty mount;
 * - trim (guards, covers, deck panels, stacks) goes with lost health, in an order picked by the seed;
 * - a dead wreck is the bare hull and running gear.
 * Every builder lays itself out from the whole design and only skips drawing what is gone, so that nothing else moves.
 */
import { PARTS } from '@wst/engine';
import { lookOf } from '../../art';
import { MeshBuilder, Surface, mesh, team, type GlowSpot, type Mesh, type Paint, type Point } from '../scene';
import { C, beam, block, crate, owner, tube, wheel, type Ctx, type Wear } from './kit';
import { cells, fitting, radarDish, sensorMast, workArm } from './modules';
import { addLauncher, addTurret, turretRing, WEAPON_SCALE, type MissileSize } from './weapons';

/** A number in [0, 1) that depends only on the seed and the name. */
export function roll(seed: number, key: string): number {
  let h = 0x811c9dc5 ^ seed;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

/** A piece of trim the whole design has: its name, and the owner-coloured area it shows from above. */
export interface Trim {
  readonly key: string;
  readonly owner: number;
  /** Big enough to be missed at a glance: light damage takes these first. */
  readonly headline?: boolean;
}

/** What the whole design has to lose: filled while the whole model is built. */
export interface Survey {
  readonly trim: Trim[];
  /** All the owner-coloured area that shows from above. */
  owner: number;
}

/** The part of the owner's colour that trim may take with it: the rest must stay. */
const OWNER_LOSS = 0.42;

/** The trim missing at this level: level 2 loses all that level 1 does, and more. */
export function lostTrim(survey: Survey, level: number, seed: number, design: string): Set<string> {
  if (level === 0) return new Set();
  if (level === 3) return new Set(survey.trim.map((t) => t.key));
  const order = survey.trim.map((t) => ({ ...t, at: roll(seed, `${design}|${t.key}`) })).sort((a, b) => a.at - b.at);
  // The owner's colour going is what is seen from furthest off, so one such cover goes first.
  const first = order.findIndex((t) => t.owner > 0);
  if (first > 0) order.unshift(...order.splice(first, 1));
  // A small hull's trim is mostly specks: whatever is big on it goes before them.
  order.sort((a, b) => Number(b.headline ?? false) - Number(a.headline ?? false));
  let spare = survey.owner * OWNER_LOSS;
  const lost: string[] = [];
  for (const t of order) {
    if (t.owner > spare) continue;
    spare -= t.owner;
    lost.push(t.key);
  }
  // Level 2 always takes something more than level 1, however little there is to lose.
  return new Set(lost.slice(0, level === 1 ? Math.min(lost.length - 1, Math.max(3, Math.round(lost.length * 0.45))) : Math.max(3, Math.ceil(lost.length * 0.85))));
}

/** The colour of an empty mount. Nothing else is painted with it. */
export const MOUNT = 0x11141a;

/** Where something was: a plain dark plate, `length` by `width`, lying just over `z`. */
export function mount(m: MeshBuilder, x: number, y: number, z: number, length: number, width: number): void {
  const l = length / 2, w = width / 2, c = Math.min(l, w) * 0.3, h = z + 1.2;
  m.face([[x - l + c, y - w, h], [x + l - c, y - w, h], [x + l, y - w + c, h], [x + l, y + w - c, h], [x + l - c, y + w, h], [x - l + c, y + w, h], [x - l, y + w - c, h], [x - l, y - w + c, h]], [0, 0, 1], { colour: MOUNT });
}

export interface Damage {
  readonly level: 0 | 1 | 2 | 3;
  /** A dead wreck: no turret, fittings or lights. */
  readonly wreck: boolean;
  /** Whether `parts[i]` is not there to be drawn. The running gear and the hull always are. */
  gone(i: number): boolean;
  /** Which of `n` wheels, tracks, feet or rotors is missing for a broken motor, or -1. */
  drive(n: number): number;
  /** Whether this piece of trim is off. */
  lost(key: string): boolean;
  /** Draws a piece of trim, unless it is off; `at` (x, y, z, length, width) is the mount left on the hull under it. */
  trim(m: MeshBuilder, key: string, build: () => void, at?: readonly [number, number, number, number, number], headline?: boolean): void;
}

const isTeam = (colour: number): boolean => ((colour >> 8) & 0xff) === 0 && colour >> 16 === (colour & 0xff) && colour > 0;

/** A flat face's area. */
function areaOf(points: readonly Point[]): number {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    x += a[1] * b[2] - a[2] * b[1];
    y += a[2] * b[0] - a[0] * b[2];
    z += a[0] * b[1] - a[1] * b[0];
  }
  return Math.hypot(x, y, z) / 2;
}

/** The area of a face as seen from straight above, if it is one that shows the owner's colour there. */
export function ownerArea(points: readonly Point[], out: Point, paint: Paint): number {
  if (!isTeam(paint.colour) || out[2] <= 0) return 0;
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    twice += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(twice) / 2;
}

/**
 * The damage to show on this design. With `survey`, the design is being built whole and its trim is noted there; `from` is
 * that note, which says what a damaged one loses.
 */
export function damageOf(parts: readonly string[], wear: Wear | undefined, survey?: Survey, from?: Survey): Damage {
  const level = wear?.level ?? 0, seed = wear?.seed ?? 0, broken = wear?.broken ?? 0;
  const wreck = level === 3;
  const design = parts.join();
  const off = from ? lostTrim(from, level, seed, design) : new Set<string>();
  const hit = (i: number): boolean => i < 32 && ((broken >>> i) & 1) === 1;
  const motor = !wreck && parts.some((id, i) => PARTS[id]?.slot === 'motor' && hit(i));
  return {
    level,
    wreck,
    gone: (i) => {
      const slot = PARTS[parts[i]]?.slot;
      return slot !== 'chassis' && slot !== 'motor' && (wreck || hit(i));
    },
    drive: (n) => (motor ? Math.floor(roll(seed, `${design}|drive`) * n) : -1),
    lost: (key) => off.has(key),
    trim(m, key, build, at, headline) {
      if (off.has(key)) {
        if (at && !wreck) mount(m, ...at);
        return;
      }
      if (!survey) return build();
      // Noted with what it shows of the owner's colour.
      const face = m.face;
      let area = 0;
      m.face = (points: readonly Point[], out: Point, paint: Paint): void => {
        area += ownerArea(points, out, paint);
        face.call(m, points, out, paint);
      };
      build();
      m.face = face;
      survey.trim.push({ key, owner: area, headline });
    },
  };
}

/** The one thing a loose piece is built with: its moving parts and lights go straight into the still mesh. */
const still = (m: MeshBuilder): Ctx => ({ m, glows: [], piece: (_, pivot, build) => shifted(m, pivot, () => build(m, [])) });

/** Runs `build` with everything it makes moved by `by`. */
export function shifted(m: MeshBuilder, by: Point, build: () => void): void {
  const face = m.face;
  m.face = (points: readonly Point[], out: Point, paint: Paint): void => face.call(m, points.map((p): Point => [p[0] + by[0], p[1] + by[1], p[2] + by[2]]), out, paint);
  build();
  m.face = face;
}

/** The module `id` as it comes off a unit of about size `r`: whole and clean, standing on z = 0 round its own middle. */
function loosened(m: MeshBuilder, id: string, r: number): boolean {
  const slot = PARTS[id]?.slot;
  const glows: GlowSpot[] = [];
  if (!slot || slot === 'chassis') return false;
  if (slot === 'motor') {
    if (id.startsWith('legs.')) {
      beam(m, [-r * 0.45, 0, r * 0.12], [r * 0.3, 0, r * 0.14], r * 0.18, r * 0.16, { colour: C.white });
      block(m, r * 0.42, 0, 0, r * 0.16, r * 0.34, r * 0.3, { colour: C.dark, chamfer: r * 0.04 });
    } else if (id === 'rotor') {
      for (const a of [0, 2.1, 4.2]) m.bar([0, 0, r * 0.08], [Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.08], r * 0.11, { colour: C.pale });
      m.drum(0, 0, r * 0.13, 0, r * 0.18, { colour: C.gold, chamfer: r * 0.03 }, 8);
    } else if (id === 'motor.large' || id === 'motor.huge') {
      block(m, 0, 0, 0, r * 0.14, r * 0.95, r * 0.34, { colour: C.tyre, chamfer: r * 0.05 });
      for (let i = -3; i <= 3; i++) block(m, i * r * 0.13, 0, r * 0.13, r * 0.18, r * 0.07, r * 0.36, { colour: C.steel, rim: false });
    } else {
      // Lying on its side.
      m.drum(0, 0, r * 0.38, 0, r * 0.24, { colour: C.tyre, chamfer: r * 0.07 }, 10);
      m.drum(0, 0, r * 0.2, r * 0.23, r * 0.27, { colour: C.pale }, 10);
    }
  } else if (slot === 'weapon') {
    const s = r * (WEAPON_SCALE[id] ?? 0.42) * 0.55;
    if (id.startsWith('missile.')) addLauncher(m, s * 1.3, 3, id.slice(8) as MissileSize);
    else addTurret(m, glows, id, s);
  } else if (slot === 'armor') {
    block(m, 0, 0, 0, r * 0.16, r * 0.8, r * 0.34, { colour: id === 'armor.heavy' ? C.steel : C.pale, chamfer: r * 0.05 });
    block(m, 0, 0, r * 0.15, r * 0.2, r * 0.32, r * 0.11, { colour: C.gold, rim: false });
  } else if (slot === 'cargo') crate(m, -r * 0.36, r * 0.36, r * 0.27, 0, r * 0.3);
  else if (slot === 'battery') cells(still(m), 0, 0, 1, r * 0.34, 3, r * 0.75, r * 0.13);
  else if (slot === 'sensor') sensorMast(still(m), 0, 0, 1, r * 0.6, id === 'sensor.long');
  else if (slot === 'radar') radarDish(still(m), 0, 0, 1, r * 0.6);
  else if (slot === 'builder' || slot === 'repair') workArm(still(m), 0, 0, 1, r * 0.55, slot === 'repair');
  else fitting(still(m), id, 0, 0, 1, r * 1.1);
  return true;
}

/**
 * Meshes of what comes off this design, each round its own middle and resting on z = 0: with `broken` (bits as in
 * `Wear.broken`), the modules those are; otherwise three to six pieces of its trim and modules, for a dying unit.
 * `trim`: no modules, for one that only loses health (they are still on it).
 */
export function looseParts(parts: readonly string[], seed: number, broken = 0, trim = false): Mesh[] {
  const look = lookOf(parts);
  // A good deal over life size for the small ones, which would otherwise be specks.
  const r = Math.max(62, look.radius * 150);
  // Loose pieces are many and soon gone: one with much to it loses its rims, then its smallest faces.
  const of = (build: (m: MeshBuilder) => void): Mesh => {
    let made = mesh(build);
    for (let least = 0; made.count > 600; least = least ? least * 2 : (r * r) / 1000) {
      made = mesh((m) => {
        const face = m.face;
        m.face = (points: readonly Point[], out: Point, paint: Paint): void => {
          if (!least || areaOf(points) >= least) face.call(m, points, out, { ...paint, rim: false });
        };
        build(m);
      });
    }
    return made;
  };
  const module = (id: string): Mesh => {
    // A gun of too many parts would come out in slivers: a plainer one of its size stands for it.
    if (PARTS[id]?.slot !== 'weapon' || mesh((m) => void loosened(m, id, r)).count <= 1500) return of((m) => void loosened(m, id, r));
    const s = r * (WEAPON_SCALE[id] ?? 0.42) * 0.55;
    return of((m) => {
      turretRing(m, s, false);
      block(m, -s * 0.2, 0, s * 0.28, s * 1.15, s * 1.8, s * 1.6, { colour: owner, chamfer: s * 0.2 });
      for (const y of [-0.36, 0.36]) tube(m, s * 0.6, s * 3.2, y * s, s * 0.72, s * 0.24, { colour: C.bright }, 6);
    });
  };
  if (broken) {
    const ids = parts.filter((id, i) => i < 32 && (broken >>> i) & 1 && PARTS[id] && PARTS[id].slot !== 'chassis');
    if (ids.length) return ids.slice(0, 6).map(module);
  }
  const panel = of((m) => {
    block(m, 0, 0, 0, r * 0.12, r * 0.62, r * 0.36, { colour: owner, chamfer: r * 0.04 });
    block(m, r * 0.14, 0, r * 0.11, r * 0.15, r * 0.14, r * 0.3, { colour: C.gold, surface: Surface.Hazard, rim: false });
  });
  const others: Mesh[] = [
    of((m) => block(m, 0, 0, 0, r * 0.12, r * 0.4, r * 0.34, { colour: C.dark, surface: Surface.Radiator, chamfer: r * 0.03 })),
    of((m) => {
      tube(m, -r * 0.3, r * 0.3, 0, r * 0.13, r * 0.13, { colour: C.dark });
      tube(m, -r * 0.1, r * 0.08, 0, r * 0.13, r * 0.15, { colour: team(0.72) });
    }),
    of((m) => {
      block(m, 0, 0, 0, r * 0.1, r * 0.46, r * 0.42, { colour: C.white, chamfer: r * 0.04 });
      block(m, 0, 0, r * 0.09, r * 0.13, r * 0.3, r * 0.26, { colour: owner, chamfer: r * 0.02 });
    }),
    ...(!trim && look.motor === 'small' ? [of((m) => wheel(m, 0, 0, r * 0.3, r * 0.28, 1))] : []),
    ...[...new Set(parts.filter((id) => !trim && PARTS[id] && !['chassis', 'motor', 'cpu'].includes(PARTS[id].slot)))].map(module),
  ];
  const keep = 3 + Math.floor(roll(seed, 'count') * 4);
  return [panel, ...others.map((part, i) => ({ part, at: roll(seed, `loose${i}`) })).sort((a, b) => a.at - b.at).map(({ part }) => part)].slice(0, keep);
}
