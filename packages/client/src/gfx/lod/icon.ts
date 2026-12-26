/**
 * The far level of detail, and the pictures for menus: a flat symbol of a design. The outer frame (the owner's colour) tells
 * how it moves, or that it is a building; the glyph inside tells what it is for. `iconOf` is a pure description in a unit
 * square (x right, y down, about -1..1); `iconSvg` and `iconMesh` draw it.
 */
import { lookOf, type Look } from '../../art';
import { inset } from '../../mothership/builder';
import { mesh, team, type Flat, type Mesh, type MeshBuilder, type Point } from '../scene';
import { driveOf } from './drive';

export type IconFrame = 'wheeled' | 'turbo' | 'tracked' | 'legged' | 'hover' | 'flyer' | 'drone' | 'building';
export type IconJob =
  | 'gun' | 'cannon' | 'laser' | 'missile' | 'artillery' | 'flak' | 'tesla' | 'flame' | 'rail' | 'ion'
  | 'rotary' | 'siege' | 'cargo' | 'builder' | 'repair' | 'sensor' | 'radar' | 'spot' | 'shield' | 'defence' | 'smoke' | 'carrier' | 'factory' | 'titan' | 'assembler'
  | 'solar' | 'wind' | 'steam' | 'silo' | 'storage' | 'charging' | 'wall' | 'hq' | 'antenna' | 'plain';
export type IconRole = 'owner' | 'light' | 'dark' | 'accent';

export type IconShape =
  | { readonly role: IconRole; readonly points: readonly Flat[] }
  | { readonly role: IconRole; readonly x: number; readonly y: number; readonly r: number };

export interface Icon {
  readonly frameKind: IconFrame;
  readonly job: IconJob;
  readonly frame: readonly IconShape[];
  readonly glyph: readonly IconShape[];
  /** How big it is beside the others: grows with the chassis tier. */
  readonly size: number;
}

const COLOURS: Record<Exclude<IconRole, 'owner'>, number> = { light: 0xffffff, dark: 0x141920, accent: 0xffd83d };
/** The dark outline round the frame, icon units. */
const RIM = 0.19;

export function frameKindOf(parts: readonly string[], look: Look = lookOf(parts)): IconFrame {
  if (look.structure) return 'building';
  const drive = driveOf(parts, look);
  if (drive === 'rotor') return look.drone ? 'drone' : 'flyer';
  if (drive === 'legs') return 'legged';
  if (drive === 'tracks' || drive === 'bigTracks') return 'tracked';
  if (drive === 'hover' || drive === 'amphibious') return 'hover';
  return drive === 'turbo' ? 'turbo' : 'wheeled';
}

/** What a design is besides its gun: what a lightly armed one is for. */
function specialOf(look: Look): IconJob | undefined {
  if (look.smokers > 0) return 'smoke';
  if (look.defenders > 0) return 'defence';
  if (look.shields > 0) return 'shield';
  if (look.hangars > 0) return 'carrier';
  if (look.repairers > 0 && look.builders === 0) return 'repair';
  if (look.builders > 0) return 'builder';
  if (look.radar) return 'radar';
  return undefined;
}

export function jobOf(parts: readonly string[], look: Look = lookOf(parts)): IconJob {
  if (look.weapon !== 'none') {
    // A light gun is a side arm: the special module beside it is what the design is for.
    if (parts.includes('gun.light')) return specialOf(look) ?? 'gun';
    if (parts.includes('gun.rotary')) return 'rotary';
    if (parts.includes('cannon.siege')) return 'siege';
    return look.weapon === 'lob' ? 'artillery' : look.weapon;
  }
  if (look.factories > 0) {
    if (look.structure && look.silos > 0) return 'hq';
    if (look.factories >= 4) return 'assembler';
    return parts.includes('factory.super') || parts.includes('factory.colossal') ? 'titan' : 'factory';
  }
  const special = specialOf(look);
  if (special) return special;
  if (look.silos > 0) return 'silo';
  if (look.cargo > 0) return 'cargo';
  if (look.chargers > 0) return 'charging';
  if (look.steam > 0) return 'steam';
  if (look.wind > 0) return 'wind';
  if (look.solar > 0) return 'solar';
  if (look.lights > 0) return 'spot';
  if (look.sensor !== 'none') return 'sensor';
  if (look.antenna !== 'none') return 'antenna';
  if (look.batteries >= 2) return 'storage';
  return look.structure ? 'wall' : 'plain';
}

// --- Shapes -------------------------------------------------------------------------------------

const poly = (role: IconRole, ...points: Flat[]): IconShape => ({ role, points });
const disc = (role: IconRole, x: number, y: number, r: number): IconShape => ({ role, x, y, r });
const rect = (role: IconRole, x0: number, y0: number, x1: number, y1: number): IconShape => poly(role, [x0, y0], [x1, y0], [x1, y1], [x0, y1]);
/** A straight stroke from one point to another. */
function stroke(role: IconRole, x0: number, y0: number, x1: number, y1: number, width: number): IconShape {
  const l = Math.hypot(x1 - x0, y1 - y0);
  const nx = (-(y1 - y0) / l) * (width / 2), ny = ((x1 - x0) / l) * (width / 2);
  return poly(role, [x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]);
}

/** A thick arc, as convex pieces: angles in radians, 0 to the right, clockwise. */
function arc(role: IconRole, x: number, y: number, r: number, from: number, to: number, width: number): IconShape[] {
  const at = (a: number, d: number): Flat => [x + Math.cos(a) * d, y + Math.sin(a) * d];
  return Array.from({ length: 4 }, (_, i): IconShape => {
    const a = from + ((to - from) * i) / 4, b = from + ((to - from) * (i + 1)) / 4;
    return poly(role, at(a, r - width / 2), at(a, r + width / 2), at(b, r + width / 2), at(b, r - width / 2));
  });
}
/** Evenly round a circle, the first straight up. */
const around = <T>(n: number, make: (x: number, y: number, a: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    return make(Math.cos(a), Math.sin(a), a);
  });

const FRAMES: Record<IconFrame, readonly IconShape[]> = {
  wheeled: [disc('owner', 0, 0, 1)],
  // Swept-back fins behind the disc.
  turbo: [disc('owner', 0, -0.08, 0.96), poly('owner', [-0.9, 0.2], [-1.24, 1.24], [-0.2, 0.84]), poly('owner', [0.9, 0.2], [1.24, 1.24], [0.2, 0.84])],
  tracked: [rect('owner', -0.8, -0.84, 0.8, 0.84), rect('dark', -1.14, -0.98, -0.8, 0.98), rect('dark', 0.8, -0.98, 1.14, 0.98)],
  legged: [
    poly('owner', [-0.42, -0.86], [0.42, -0.86], [0.86, -0.42], [0.86, 0.42], [0.42, 0.86], [-0.42, 0.86], [-0.86, 0.42], [-0.86, -0.42]),
    rect('owner', -1.18, -1.18, -0.66, -0.66), rect('owner', 0.66, -1.18, 1.18, -0.66), rect('owner', -1.18, 0.66, -0.66, 1.18), rect('owner', 0.66, 0.66, 1.18, 1.18),
  ],
  hover: [disc('owner', -0.45, 0, 0.8), disc('owner', 0.45, 0, 0.8), rect('owner', -0.45, -0.8, 0.45, 0.8)],
  flyer: [poly('owner', [0, -1.32], [1.32, 0], [0, 1.32], [-1.32, 0])],
  drone: [poly('owner', [-1.3, -0.82], [1.3, -0.82], [0, 1.3])],
  building: [poly('owner', [0, -1.3], [1.04, -0.62], [1.04, 1.02], [-1.04, 1.02], [-1.04, -0.62])],
};

/** How the glyph sits in each frame: its scale and how far down it moves. */
const INSIDE: Record<IconFrame, { k: number; dy: number }> = {
  wheeled: { k: 1.08, dy: 0 },
  turbo: { k: 1.06, dy: -0.06 },
  tracked: { k: 0.98, dy: 0 },
  legged: { k: 1.06, dy: 0 },
  hover: { k: 1.04, dy: 0 },
  flyer: { k: 1, dy: 0 },
  drone: { k: 0.8, dy: -0.22 },
  building: { k: 1.1, dy: 0.08 },
};

const GLYPHS: Record<IconJob, readonly IconShape[]> = {
  gun: [poly('light', [-0.27, 0.66], [-0.27, -0.24], [0, -0.7], [0.27, -0.24], [0.27, 0.66])],
  // A field gun from the side: a fat barrel over its wheel.
  cannon: [stroke('light', -0.52, 0.14, 0.58, -0.64, 0.46), disc('light', -0.16, 0.3, 0.48), disc('dark', -0.16, 0.3, 0.17)],
  laser: [stroke('light', -0.62, 0.62, 0.25, -0.25, 0.26), poly('accent', [0.32, -0.82], [0.46, -0.46], [0.82, -0.32], [0.46, -0.18], [0.32, 0.18], [0.18, -0.18], [-0.18, -0.32], [0.18, -0.46])],
  missile: [
    poly('light', [-0.21, 0.46], [-0.21, -0.36], [0, -0.78], [0.21, -0.36], [0.21, 0.46]),
    poly('accent', [-0.21, -0.02], [-0.64, 0.66], [-0.21, 0.5]), poly('accent', [0.21, -0.02], [0.64, 0.66], [0.21, 0.5]),
  ],
  artillery: [disc('light', -0.58, 0.46, 0.17), disc('light', -0.32, -0.2, 0.2), disc('light', 0.14, -0.46, 0.22), disc('accent', 0.46, 0.28, 0.37)],
  flak: [stroke('light', -0.08, 0.66, -0.6, -0.26, 0.25), stroke('light', 0.08, 0.66, 0.6, -0.26, 0.25), disc('accent', 0, -0.42, 0.27)],
  tesla: [poly('accent', [0.02, -0.82], [0.48, -0.82], [0.04, 0.1], [-0.46, 0.1]), poly('accent', [0.46, -0.14], [-0.24, 0.84], [-0.02, -0.14])],
  flame: [disc('accent', 0, 0.24, 0.48), poly('accent', [-0.46, 0.12], [0.1, -0.82], [0.44, 0.06]), disc('owner', 0.02, 0.36, 0.2)],
  // Two long rails with the slug leaving between them.
  rail: [rect('light', -0.6, -0.5, -0.32, 0.76), rect('light', 0.32, -0.5, 0.6, 0.76), poly('accent', [0, -0.92], [0.24, -0.4], [0.14, 0.5], [-0.14, 0.5], [-0.24, -0.4])],
  ion: [disc('light', 0, 0, 0.72), disc('owner', 0, 0, 0.46), disc('light', 0, 0, 0.2)],
  cargo: [rect('light', -0.6, -0.08, 0.6, 0.6), poly('accent', [-0.52, -0.08], [-0.14, -0.64], [0.14, -0.64], [0.52, -0.08])],
  builder: [stroke('light', -0.55, 0.62, 0.14, -0.07, 0.28), stroke('accent', -0.12, -0.66, 0.66, 0.12, 0.42)],
  repair: [rect('light', -0.22, -0.7, 0.22, 0.7), rect('light', -0.7, -0.22, 0.7, 0.22)],
  sensor: [poly('light', [-0.82, 0], [-0.36, -0.46], [0.36, -0.46], [0.82, 0], [0.36, 0.46], [-0.36, 0.46]), disc('dark', 0, 0, 0.29)],
  // A dish on its stand, looking up and to the right.
  radar: [
    poly('light', [-0.74, -0.46], [0.46, 0.74], [0.02, 0.8], [-0.4, 0.62], [-0.68, 0.3], [-0.82, -0.08]),
    stroke('light', -0.2, 0.1, 0.34, -0.44, 0.17), disc('accent', 0.42, -0.52, 0.27), rect('light', -0.72, 0.62, -0.08, 0.86),
  ],
  // A lamp and its beam, opening upwards.
  spot: [poly('accent', [-0.2, 0.16], [-0.82, -0.82], [0.82, -0.82], [0.2, 0.16]), poly('light', [-0.34, 0.16], [0.34, 0.16], [0.5, 0.54], [-0.5, 0.54]), rect('light', -0.14, 0.54, 0.14, 0.86)],
  shield: [poly('light', [-0.64, -0.66], [0.64, -0.66], [0.58, 0.12], [0, 0.8], [-0.58, 0.12]), poly('owner', [-0.3, -0.36], [0.3, -0.36], [0.27, 0.04], [0, 0.38], [-0.27, 0.04])],
  carrier: [poly('light', [0, -0.78], [0.34, -0.14], [-0.34, -0.14]), poly('light', [-0.4, 0.04], [-0.06, 0.68], [-0.74, 0.68]), poly('light', [0.4, 0.04], [0.74, 0.68], [0.06, 0.68])],
  factory: [rect('light', -0.68, 0.04, 0.68, 0.62), poly('light', [-0.68, 0.04], [-0.68, -0.62], [0, 0.04]), poly('light', [0, 0.04], [0, -0.62], [0.68, 0.04])],
  solar: [disc('accent', 0, 0, 0.38), ...around(4, (x, y) => poly('accent', [x * 0.48 - y * 0.24, y * 0.48 + x * 0.24], [x * 0.92, y * 0.92], [x * 0.48 + y * 0.24, y * 0.48 - x * 0.24]))],
  // Three broad blades.
  wind: [...around(3, (x, y) => poly('light', [-y * 0.12, x * 0.12], [x * 0.9 - y * 0.08, y * 0.9 + x * 0.08], [x * 0.46 + y * 0.3, y * 0.46 - x * 0.3], [y * 0.12, -x * 0.12])), disc('accent', 0, 0, 0.22)],
  // Two curls of steam over a pipe.
  steam: [
    ...[-0.32, 0.32].flatMap((x) => [stroke('light', x + 0.12, 0.24, x - 0.14, -0.14, 0.26), stroke('light', x - 0.14, -0.14, x + 0.12, -0.52, 0.26), stroke('light', x + 0.12, -0.52, x - 0.04, -0.8, 0.26)]),
    rect('accent', -0.68, 0.38, 0.68, 0.72),
  ],
  // Two silos side by side, banded.
  silo: [
    ...[-0.39, 0.39].flatMap((x) => [disc('light', x, -0.42, 0.29), rect('light', x - 0.29, -0.42, x + 0.29, 0.74)]),
    rect('accent', -0.72, 0.12, 0.72, 0.36),
  ],
  storage: [rect('light', -0.45, -0.52, 0.45, 0.76), rect('light', -0.2, -0.78, 0.2, -0.52), rect('accent', -0.27, 0.04, 0.27, 0.56)],
  // A bolt with waves leaving it on both sides.
  charging: [
    poly('accent', [-0.04, -0.66], [0.28, -0.66], [0.04, 0.08], [-0.28, 0.08]), poly('accent', [0.28, -0.1], [-0.12, 0.68], [-0.04, -0.1]),
    ...arc('light', 0, 0, 0.66, -0.75, 0.75, 0.2), ...arc('light', 0, 0, 0.66, Math.PI - 0.75, Math.PI + 0.75, 0.2),
  ],
  wall: [rect('light', -0.74, -0.54, -0.07, -0.06), rect('light', 0.07, -0.54, 0.74, -0.06), rect('light', -0.4, 0.08, 0.4, 0.56)],
  hq: [rect('accent', -0.7, 0.14, 0.7, 0.58), poly('accent', [-0.7, 0.14], [-0.7, -0.56], [-0.2, 0.14]), poly('accent', [-0.36, 0.14], [0, -0.74], [0.36, 0.14]), poly('accent', [0.2, 0.14], [0.7, -0.56], [0.7, 0.14])],
  smoke: [disc('light', -0.38, 0.18, 0.36), disc('light', 0.02, -0.16, 0.48), disc('light', 0.42, 0.18, 0.34), rect('light', -0.38, 0.18, 0.42, 0.54)],
  // A pylon: two legs and two cross arms.
  antenna: [
    stroke('light', -0.38, 0.82, -0.05, -0.66, 0.18), stroke('light', 0.38, 0.82, 0.05, -0.66, 0.18),
    rect('light', -0.66, -0.42, 0.66, -0.24), rect('light', -0.46, 0.06, 0.46, 0.23), disc('accent', 0, -0.68, 0.2),
  ],
  // Six barrels seen from the front.
  rotary: [disc('light', 0, 0, 0.84), ...around(6, (x, y) => disc('dark', x * 0.53, y * 0.53, 0.19)), disc('accent', 0, 0, 0.22)],
  // One huge barrel, tapering from its mounting to a wide brake, firing.
  siege: [
    poly('accent', [-0.3, -0.68], [0, -1], [0.3, -0.68]), rect('light', -0.52, -0.7, 0.52, -0.36), poly('light', [-0.24, -0.26], [0.24, -0.26], [0.36, 0.36], [-0.36, 0.36]),
    disc('light', 0, 0.48, 0.44), disc('dark', 0, 0.48, 0.17),
  ],
  // A crosshair: point defence.
  defence: [
    disc('light', 0, 0, 0.64), disc('owner', 0, 0, 0.42), ...around(4, (x, y) => stroke('light', x * 0.3, y * 0.3, x * 0.94, y * 0.94, 0.22)), disc('accent', 0, 0, 0.19),
  ],
  // The works with a star over them: the biggest factory.
  titan: [
    rect('light', -0.66, 0.34, 0.66, 0.78), poly('light', [-0.66, 0.34], [-0.66, 0], [-0.22, 0.34]), poly('light', [0.22, 0.34], [0.66, 0], [0.66, 0.34]),
    disc('accent', 0, -0.32, 0.24), ...around(5, (x, y) => poly('accent', [-y * 0.2, x * 0.2 - 0.32], [x * 0.64, y * 0.64 - 0.32], [y * 0.2, -x * 0.2 - 0.32])),
  ],
  // A cog: builds anything.
  assembler: [...around(8, (x, y) => stroke('light', x * 0.4, y * 0.4, x * 0.86, y * 0.86, 0.27)), disc('light', 0, 0, 0.58), disc('dark', 0, 0, 0.25)],
  plain: [disc('light', 0, 0, 0.34)],
};

const moved = (shape: IconShape, k: number, dy: number): IconShape =>
  'points' in shape ? { role: shape.role, points: shape.points.map(([x, y]): Flat => [x * k, y * k + dy]) } : { role: shape.role, x: shape.x * k, y: shape.y * k + dy, r: shape.r * k };

export function iconOf(parts: readonly string[]): Icon {
  const look = lookOf(parts);
  const frameKind = frameKindOf(parts, look);
  const job = jobOf(parts, look);
  const { k, dy } = INSIDE[frameKind];
  const size = look.structure ? 1 + (Math.max(1, look.size) - 1) * 0.12 : 0.94 + Math.max(0, Math.min(5, look.size)) * 0.075;
  return { frameKind, job, frame: FRAMES[frameKind], glyph: GLYPHS[job].map((s) => moved(s, k, dy)), size };
}

// --- SVG ----------------------------------------------------------------------------------------

const hex = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;
const num = (v: number): string => String(Math.round(v * 1000) / 1000);
const element = (s: IconShape, attributes: string): string =>
  'points' in s ? `<polygon points="${s.points.map(([x, y]) => `${num(x)},${num(y)}`).join(' ')}" ${attributes}/>` : `<circle cx="${num(s.x)}" cy="${num(s.y)}" r="${num(s.r)}" ${attributes}/>`;

/** A corner bitten out, amber when damaged and red when badly: laid over an icon. Indexed by wear level less one. */
const NOTCH: readonly (readonly IconShape[])[] = [0xffb020, 0xff3b30, 0xff3b30].map((_, i) => {
  const d = i ? 1.15 : 0.9;
  return [poly('dark', [1.2 - d - 0.16, -1.2], [1.2, -1.2], [1.2, -1.2 + d + 0.16]), poly('accent', [1.2 - d + 0.16, -1.1], [1.1, -1.1], [1.1, -1.1 + d - 0.16])];
});
const NOTCH_COLOURS = [0xffb020, 0xff3b30, 0xff3b30] as const;
/** How bright a wreck's icon is left. */
export const WRECK_DIM = 0.45;

/** A self-contained SVG that fills its box. `colour` is the owner's, `#rrggbb` or a number; `wear` 0..3 marks damage. */
export function iconSvg(parts: readonly string[], colour: string | number, wear: 0 | 1 | 2 | 3 = 0): string {
  const icon = iconOf(parts);
  const own = typeof colour === 'number' ? hex(colour) : colour.replace(/[<>"&]/g, '');
  const fill = (role: IconRole): string => (role === 'owner' ? own : hex(COLOURS[role]));
  const rim = icon.frame.map((s) => element(s, `fill="${hex(COLOURS.dark)}" stroke="${hex(COLOURS.dark)}" stroke-width="${RIM * 2}" stroke-linejoin="round"`)).join('');
  const body = [...icon.frame, ...icon.glyph].map((s) => element(s, `fill="${fill(s.role)}"`)).join('');
  // The biggest (1.3 times a unit's own square) fills the box; smaller tiers leave a margin, so sizes compare.
  const half = 1.72;
  const notch = wear ? NOTCH[wear - 1].map((s) => element(s, `fill="${hex(s.role === 'accent' ? NOTCH_COLOURS[wear - 1] : COLOURS.dark)}"`)).join('') : '';
  const dim = wear === 3 ? ` opacity="${WRECK_DIM}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-half} ${-half} ${half * 2} ${half * 2}" width="100%" height="100%"><g transform="scale(${num(icon.size)})"${dim}>${rim}${body}${notch}</g></svg>`;
}

// --- Meshes -------------------------------------------------------------------------------------

/** Model units per icon unit at size 1: the plain frame is a tile across. */
const UNIT = 50;

const circle = (x: number, y: number, r: number): Flat[] => Array.from({ length: 14 }, (_, i): Flat => [x + Math.cos((i / 14) * Math.PI * 2) * r, y + Math.sin((i / 14) * Math.PI * 2) * r]);

/**
 * A flat face that lights itself: facing down it takes neither sun nor shadow, only a little dim fill, and the glow makes up
 * the rest. So it shows its own colour by day and only a shade darker by night.
 */
function lit(m: MeshBuilder, outline: readonly Flat[], z: number, colour: number): void {
  m.face(outline.map(([x, y]): Point => [x, y, z]), [0, 0, -1], { colour, glow: 0.8, rim: false });
}

function draw(m: MeshBuilder, shape: IconShape, k: number, z: number, grow = 0, colour?: number): void {
  const fill = colour ?? (shape.role === 'owner' ? team(1) : COLOURS[shape.role]);
  if ('points' in shape) lit(m, (grow ? inset(shape.points, -grow) : shape.points).map(([x, y]): Flat => [x * k, y * k]), z, fill);
  else lit(m, circle(shape.x * k, shape.y * k, (shape.r + grow) * k), z, fill);
}

/** The icon as a mesh, centred on the origin and drawn at heading 0. It is added with `castShadow: false`. */
export function iconMesh(parts: readonly string[]): Mesh {
  const icon = iconOf(parts);
  const k = UNIT * icon.size;
  return mesh((m) => {
    for (const s of icon.frame) draw(m, s, k, 0, RIM, COLOURS.dark);
    for (const s of icon.frame) draw(m, s, k, 0.6);
    icon.glyph.forEach((s, i) => draw(m, s, k, 1.2 + i * 0.2));
  });
}

/** The arrow beside a unit's icon that shows its heading: points along +x, turned by the instance. */
export function pointerMesh(size = 1): Mesh {
  const k = UNIT * size;
  const arrow: Flat[] = [[1.22, -0.36], [1.68, 0], [1.22, 0.36]];
  return mesh((m) => {
    lit(m, inset(arrow, -0.15).map(([x, y]): Flat => [x * k, y * k]), 0, COLOURS.dark);
    lit(m, arrow.map(([x, y]): Flat => [x * k, y * k]), 0.6, COLOURS.light);
  });
}

/** The damage mark over an icon of this size, for wear 1 to 3. */
export function notchMesh(wear: 1 | 2 | 3, size = 1): Mesh {
  const k = UNIT * size;
  return mesh((m) => {
    for (const s of NOTCH[wear - 1]) draw(m, s, k, s.role === 'accent' ? 4.5 : 4.2, 0, s.role === 'accent' ? NOTCH_COLOURS[wear - 1] : COLOURS.dark);
  });
}

/** A group of different kinds: two plates stacked, with chevrons. It has no job or heading of its own. */
const MIXED_FRAME: readonly IconShape[] = [poly('owner', [-0.62, -1.24], [1.24, -1.24], [1.24, 0.62], [-0.62, 0.62])];
const MIXED_FRONT: readonly IconShape[] = [rect('owner', -1.1, -0.8, 0.8, 1.1)];
const MIXED_GLYPH: readonly IconShape[] = [-0.3, 0.2, 0.7].flatMap((y) => [stroke('light', -0.76, y, -0.15, y - 0.36, 0.24), stroke('light', -0.15, y - 0.36, 0.46, y, 0.24)]);

export function mixedIconMesh(): Mesh {
  return mesh((m) => {
    for (const s of MIXED_FRAME) draw(m, s, UNIT, 0, RIM, COLOURS.dark);
    for (const s of MIXED_FRAME) draw(m, s, UNIT, 0.6, 0, team(0.72));
    for (const s of MIXED_FRONT) draw(m, s, UNIT, 0.9, RIM, COLOURS.dark);
    for (const s of MIXED_FRONT) draw(m, s, UNIT, 1.1);
    MIXED_GLYPH.forEach((s, i) => draw(m, s, UNIT, 1.4 + i * 0.1));
  });
}
