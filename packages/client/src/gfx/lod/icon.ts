/**
 * The far level of detail, and the pictures for menus: a flat symbol of a design. The outer frame (the owner's colour) tells
 * how it moves, or that it is a building; the glyph inside tells what it is for. `iconOf` is a pure description in a unit
 * square (x right, y down, about -1..1); `iconSvg` and `iconMesh` draw it.
 */
import { lookOf, type Look } from '../../art';
import { inset } from '../../mothership/builder';
import { mesh, team, type Flat, type Mesh, type MeshBuilder, type Point } from '../scene';
import { driveOf } from './drive';

export type IconFrame = 'wheeled' | 'tracked' | 'legged' | 'hover' | 'flyer' | 'drone' | 'building';
export type IconJob =
  | 'gun' | 'cannon' | 'laser' | 'missile' | 'artillery' | 'flak' | 'tesla' | 'flame' | 'rail' | 'ion'
  | 'cargo' | 'builder' | 'repair' | 'sensor' | 'radar' | 'shield' | 'carrier' | 'factory' | 'power' | 'storage' | 'charging' | 'wall' | 'hq' | 'antenna' | 'smoke' | 'plain';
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
  return 'wheeled';
}

export function jobOf(parts: readonly string[], look: Look = lookOf(parts)): IconJob {
  if (look.weapon !== 'none') return look.weapon === 'lob' ? 'artillery' : look.weapon;
  if (look.hangars > 0) return 'carrier';
  if (look.factories > 0) return look.structure && look.silos > 0 ? 'hq' : 'factory';
  if (look.builders > 0) return 'builder';
  if (look.repairers > 0) return 'repair';
  if (look.shields > 0) return 'shield';
  if (look.defenders > 0) return 'flak';
  if (look.radar) return 'radar';
  if (look.smokers > 0) return 'smoke';
  if (look.cargo > 0 || look.silos > 0) return 'cargo';
  if (look.chargers > 0) return 'charging';
  if (look.solar + look.wind + look.steam > 0) return 'power';
  if (look.sensor !== 'none' || look.lights > 0) return 'sensor';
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

const FRAMES: Record<IconFrame, readonly IconShape[]> = {
  wheeled: [disc('owner', 0, 0, 1)],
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
  radar: [poly('light', [-0.55, 0.55], [-0.55, -0.72], [0.0, -0.6], [0.45, -0.24], [0.72, 0.55]), stroke('dark', -0.55, 0.55, 0.2, -0.2, 0.18), disc('accent', -0.5, 0.5, 0.24)],
  shield: [poly('light', [-0.64, -0.66], [0.64, -0.66], [0.58, 0.12], [0, 0.8], [-0.58, 0.12]), poly('owner', [-0.3, -0.36], [0.3, -0.36], [0.27, 0.04], [0, 0.38], [-0.27, 0.04])],
  carrier: [poly('light', [0, -0.78], [0.34, -0.14], [-0.34, -0.14]), poly('light', [-0.4, 0.04], [-0.06, 0.68], [-0.74, 0.68]), poly('light', [0.4, 0.04], [0.74, 0.68], [0.06, 0.68])],
  factory: [rect('light', -0.68, 0.04, 0.68, 0.62), poly('light', [-0.68, 0.04], [-0.68, -0.62], [0, 0.04]), poly('light', [0, 0.04], [0, -0.62], [0.68, 0.04])],
  power: [
    disc('accent', 0, 0, 0.36), poly('accent', [-0.2, -0.46], [0, -0.86], [0.2, -0.46]), poly('accent', [-0.2, 0.46], [0, 0.86], [0.2, 0.46]),
    poly('accent', [-0.46, -0.2], [-0.86, 0], [-0.46, 0.2]), poly('accent', [0.46, -0.2], [0.86, 0], [0.46, 0.2]),
  ],
  storage: [rect('light', -0.45, -0.52, 0.45, 0.76), rect('light', -0.2, -0.78, 0.2, -0.52), rect('accent', -0.27, 0.04, 0.27, 0.56)],
  charging: [rect('light', -0.38, -0.78, -0.14, -0.16), rect('light', 0.14, -0.78, 0.38, -0.16), rect('accent', -0.54, -0.18, 0.54, 0.34), rect('accent', -0.16, 0.34, 0.16, 0.78)],
  wall: [rect('light', -0.74, -0.54, -0.07, -0.06), rect('light', 0.07, -0.54, 0.74, -0.06), rect('light', -0.4, 0.08, 0.4, 0.56)],
  hq: [rect('accent', -0.7, 0.14, 0.7, 0.58), poly('accent', [-0.7, 0.14], [-0.7, -0.56], [-0.2, 0.14]), poly('accent', [-0.36, 0.14], [0, -0.74], [0.36, 0.14]), poly('accent', [0.2, 0.14], [0.7, -0.56], [0.7, 0.14])],
  smoke: [disc('light', -0.38, 0.18, 0.36), disc('light', 0.02, -0.16, 0.48), disc('light', 0.42, 0.18, 0.34), rect('light', -0.38, 0.18, 0.42, 0.54)],
  antenna: [poly('light', [-0.38, 0.76], [0, -0.4], [0.38, 0.76]), disc('accent', 0, -0.46, 0.3)],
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

/** A self-contained SVG that fills its box. `colour` is the owner's, `#rrggbb` or a number. */
export function iconSvg(parts: readonly string[], colour: string | number): string {
  const icon = iconOf(parts);
  const own = typeof colour === 'number' ? hex(colour) : colour.replace(/[<>"&]/g, '');
  const fill = (role: IconRole): string => (role === 'owner' ? own : hex(COLOURS[role]));
  const rim = icon.frame.map((s) => element(s, `fill="${hex(COLOURS.dark)}" stroke="${hex(COLOURS.dark)}" stroke-width="${RIM * 2}" stroke-linejoin="round"`)).join('');
  const body = [...icon.frame, ...icon.glyph].map((s) => element(s, `fill="${fill(s.role)}"`)).join('');
  // The biggest (1.3 times a unit's own square) fills the box; smaller tiers leave a margin, so sizes compare.
  const half = 1.72;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-half} ${-half} ${half * 2} ${half * 2}" width="100%" height="100%"><g transform="scale(${num(icon.size)})">${rim}${body}</g></svg>`;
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
