/**
 * Map features and scenery for the terrain: matter crystals, the steam vent and the four kinds of neutral scenery (shack,
 * storage tank, hall and ruin, three variants each, on the footprints `FEATURE_DEFS` gives them). Model units, centred,
 * x east and y south at heading 0. All pure; each call builds a new mesh, so add each one to a scene once and reuse the id.
 */
import { Surface, mesh, type BlockPaint, type Flat, type GlowSpot, type Mesh, type MeshBuilder, type Point } from '../scene';

export interface Scenery {
  readonly mesh: Mesh;
  readonly glows: GlowSpot[];
}

const MATTER = 0x7ee0b5;
// Neutral greys: scenery belongs to nobody.
const ROOF = 0x747b86, ROOF_DARK = 0x4f555e, ROOF_LIGHT = 0x929aa5, WALL = 0x5d636d, DARK = 0x20262e, STONE = 0x4a525f;

export const CRYSTAL_VARIANTS = 6;

/** A six-sided shard leaning from (x, y) by (lx, ly), with a pointed tip. */
function shard(m: MeshBuilder, x: number, y: number, r: number, tall: number, lx: number, ly: number): void {
  const ring = (k: number, z: number, scale: number): Point => {
    const a = (k / 6) * Math.PI * 2 + lx;
    return [x + (lx * z) / tall + Math.cos(a) * r * scale, y + (ly * z) / tall + Math.sin(a) * r * scale, z];
  };
  const tip: Point = [x + lx * 1.15, y + ly * 1.15, tall * 1.3];
  for (let k = 0; k < 6; k++) {
    const a = ((k + 0.5) / 6) * Math.PI * 2 + lx;
    const out: Point = [Math.cos(a), Math.sin(a), 0.3];
    m.face([ring(k, 0, 1), ring(k + 1, 0, 1), ring(k + 1, tall, 0.85), ring(k, tall, 0.85)], out, { colour: MATTER, glow: 0.22 });
    m.face([ring(k, tall, 0.85), ring(k + 1, tall, 0.85), tip], out, { colour: 0xc4f7e0, glow: 0.3 });
  }
}

/** x, y, radius, height, lean; in the order they are lost last to first as the cluster is mined. */
type ShardSpot = readonly [number, number, number, number, number, number];
/** Each variant's shards, how big it is as a whole, and which way it is turned. */
const CLUSTERS: readonly { readonly size: number; readonly turn: number; readonly shards: readonly ShardSpot[] }[] = [
  // A leading shard with smaller ones round it.
  { size: 1, turn: 0, shards: [[-2, -4, 12, 44, -8, -10], [18, 6, 9, 30, 14, 2], [-20, 8, 9, 26, -14, 6], [4, 20, 7, 19, 2, 14], [13, -20, 6, 17, 8, -10], [-17, -18, 5, 13, -9, -7]] },
  // A tall spire.
  { size: 1.25, turn: 1.1, shards: [[0, -2, 13, 66, -5, -7], [15, 9, 7, 24, 11, 6], [-14, 10, 7, 20, -10, 8], [-11, -15, 5, 15, -8, -9], [14, -13, 4, 11, 8, -6]] },
  // Small and tight.
  { size: 0.7, turn: 2.6, shards: [[-6, -4, 11, 30, -6, -6], [10, 4, 10, 26, 9, 3], [-4, 14, 8, 18, -3, 10], [9, -13, 6, 14, 6, -8]] },
  // Twins, leaning apart.
  { size: 1.2, turn: 0.6, shards: [[-14, -3, 11, 40, -16, -5], [13, 3, 11, 36, 17, 4], [-1, 18, 8, 20, 0, 13], [1, -18, 7, 18, 1, -12], [-23, 16, 5, 13, -11, 8], [23, -13, 5, 12, 10, -7], [2, 1, 6, 22, 0, -2]] },
  // A broad bed of short, thick ones.
  { size: 1.5, turn: 3.8, shards: [[-4, -5, 11, 22, -5, -6], [15, -10, 9, 22, 10, -7], [-19, 2, 10, 21, -11, 1], [7, 14, 10, 24, 5, 9], [-10, 18, 7, 15, -6, 10], [22, 9, 7, 16, 12, 5], [-13, -19, 6, 14, -7, -9], [4, -23, 5, 11, 2, -10]] },
  // A crescent fanned to one side.
  { size: 1.05, turn: 5.2, shards: [[-15, -8, 10, 38, -16, -9], [0, -17, 10, 42, -1, -18], [15, -8, 9, 33, 17, -8], [-20, 9, 7, 20, -16, 4], [20, 9, 7, 18, 15, 5], [1, 8, 5, 12, 2, 7]] },
];

/**
 * A crystal cluster, `fill` of its matter left (0 to 1): fewer and smaller shards as it is mined, on a patch that keeps
 * its place; grey stumps and no glow when there is none. The variants differ in shape and size. Draw a few steps of
 * `fill` (say quarters) and pick between them rather than building one for every value.
 */
export function crystals(fill = 1, variant = 0): Scenery {
  const left = Math.max(0, Math.min(1, fill));
  const cluster = CLUSTERS[((variant % CRYSTAL_VARIANTS) + CRYSTAL_VARIANTS) % CRYSTAL_VARIANTS];
  const spots = cluster.shards, whole = cluster.size;
  const count = left > 0 ? 1 + Math.round(left * (spots.length - 1)) : 0, size = (0.55 + 0.45 * left) * whole;
  const c = Math.cos(cluster.turn), s = Math.sin(cluster.turn);
  const at = (x: number, y: number): [number, number] => [x * c - y * s, x * s + y * c];
  const dead = left <= 0;
  return {
    mesh: mesh((m) => {
      m.drum(0, 0, 30 * whole, 0, 3, { colour: dead ? 0x35373a : 0x24433d, rim: false }, 9);
      // Stumps of what has been mined.
      for (let i = count; i < spots.length; i++) {
        const [x, y, r] = spots[i];
        m.drum(...at(x * whole, y * whole), r * 0.7 * whole, 3, 6, { colour: dead ? 0x55585a : 0x3f7565, chamfer: 2 }, 6);
      }
      for (let i = 0; i < count; i++) {
        const [x, y, r, tall, lx, ly] = spots[i];
        shard(m, ...at(x * size, y * size), r * size, tall * size, ...at(lx * size, ly * size));
      }
    }),
    glows: dead ? [] : [{ at: [0, 0, 34 * size], colour: MATTER, radius: (40 + 35 * left) * whole, power: 0.15 + 0.27 * left }],
  };
}

/**
 * A scorched slab, a low crust of pale mineral round the lip and a dark throat with a faint glow. All of it stays under
 * 7 units high, so units and buildings stand on it. The steam is not part of it: the match draws that.
 */
export function steamVent(): Scenery {
  return {
    mesh: mesh((m) => {
      const ragged = (radius: number, spread: number, z: number, colour: number): void => {
        const outline: Flat[] = [];
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2 + radius;
          const r = radius + ((i * 7) % 5) * spread;
          outline.push([Math.cos(a) * r, Math.sin(a) * r]);
        }
        m.face(outline.map(([x, y]): Point => [x, y, z]), [0, 0, 1], { colour, rim: false });
      };
      // Soot, then the scorched slab.
      ragged(58, 3.5, 1, 0x2b2a2e);
      ragged(48, 2, 1.5, 0x393230);
      // The crust: uneven plates of mineral round the throat, with a break where the run-off goes.
      // Where each plate starts and ends round the circle (of 1), and how far out it reaches.
      for (const [i, [from, to, out]] of [[0, 0.12, 44], [0.13, 0.19, 32], [0.2, 0.33, 39], [0.41, 0.47, 34], [0.48, 0.63, 46], [0.65, 0.7, 30], [0.72, 0.86, 41], [0.89, 0.98, 33]].entries()) {
        const a = from * Math.PI * 2, b = to * Math.PI * 2;
        const p = (r: number, t: number): Flat => [Math.cos(t) * r, Math.sin(t) * r];
        const colour = [0xd9cdb0, 0xbfae86, 0xcdbf9c][i % 3];
        m.prism([p(18 + (i % 3), a), p(out, a), p(out - 6 + ((i * 7) % 11), b), p(19, b)], 0, 4 + (i % 3), { colour, chamfer: 3, rim: false, side: { colour: 0x7d715a, rim: false } });
      }
      for (const [x, y, r] of [[-46, 22, 5], [-30, 44, 3], [38, 36, 4], [50, -14, 3], [-8, -52, 4], [22, 50, 3]]) m.drum(x, y, r, 1.5, 4, { colour: 0xb3a582, chamfer: 2, rim: false }, 5);
      m.drum(0, 0, 20, 0, 2.5, { colour: 0x050506, rim: false }, 14);
      m.drum(1, 1, 11, 2.5, 2.8, { colour: 0x4a2414, glow: 0.3, rim: false }, 10);
      m.drum(2, 2, 5, 2.8, 3.1, { colour: 0xd0803f, glow: 0.55, rim: false }, 8);
    }),
    glows: [{ at: [1, 1, 6], colour: 0xff8a3c, radius: 28, power: 0.3 }],
  };
}

/** A pitched-roof hut on one tile. */
export function shack(variant = 0): Scenery {
  const hw = variant === 1 ? 31 : 36, hh = variant === 2 ? 30 : 36;
  const eaves = 26, ridge = 48;
  return {
    mesh: mesh((m) => {
      m.box(-hw, -hh, hw, hh, 0, eaves, { colour: WALL, chamfer: 2, rim: false, side: { colour: WALL, surface: Surface.Plates } });
      const o = 4;
      const across = variant === 1;
      // Ridge west to east (north to south on the narrow one): the slope towards the sun is pale, the other dark.
      const roof = (u: number, v: number, z: number): Point => (across ? [u, v, z] : [v, u, z]);
      const du = (across ? hw : hh) + o, dv = (across ? hh : hw) + o;
      for (const s of [-1, 1]) {
        m.face([roof(s * du, -dv, eaves), roof(0, -dv, ridge), roof(0, dv, ridge), roof(s * du, dv, eaves)], roof(s, 0, 1), { colour: s < 0 ? ROOF_LIGHT : ROOF_DARK });
        m.face([roof(-du + o, s * (dv - o), eaves), roof(0, s * (dv - o), ridge - 2), roof(du - o, s * (dv - o), eaves)], roof(0, s, 0), { colour: WALL });
        // Battens down each slope.
        for (const t of [-0.34, 0.34]) m.bar(roof(s * du, t * dv, eaves + 1), roof(0, t * dv, ridge + 1), 3, { colour: s < 0 ? ROOF : STONE });
      }
      m.bar(roof(0, -dv, ridge + 1), roof(0, dv, ridge + 1), 6, { colour: DARK });
      // Door and a lit window on the south wall.
      const front = hh + 0.6;
      m.face([[-6, front, 0], [8, front, 0], [8, front, 22], [-6, front, 22]], [0, 1, 0], { colour: DARK });
      m.face([[-hw + 8, front, 10], [-hw + 18, front, 10], [-hw + 18, front, 19], [-hw + 8, front, 19]], [0, 1, 0], { colour: 0xffd28a, glow: 0.45 });
      const cx = variant === 2 ? -hw * 0.45 : hw * 0.45;
      m.box(cx - 6, -hh * 0.6, cx + 6, -hh * 0.6 + 12, eaves, ridge + 4, { colour: ROOF_DARK, chamfer: 2 });
      m.box(cx - 3, -hh * 0.6 + 3, cx + 3, -hh * 0.6 + 9, ridge + 4, ridge + 6, { colour: DARK, rim: false });
      if (variant === 1) m.box(-hw - 8, 4, -hw, 24, 0, 16, { colour: ROOF_DARK, surface: Surface.Ribs, chamfer: 3 });
    }),
    glows: [],
  };
}

/** A storage tank on one tile. */
export function tank(variant = 0): Scenery {
  const r = variant === 0 ? 40 : 34, tall = variant === 1 ? 62 : variant === 2 ? 38 : 48;
  return {
    mesh: mesh((m) => {
      m.drum(0, 0, r + 6, 0, 5, { colour: DARK, chamfer: 3 }, 12);
      m.drum(0, 0, r, 5, tall, { colour: ROOF, side: { colour: ROOF, surface: Surface.Tube, rim: false } }, 18);
      m.drum(0, 0, r + 2, tall * 0.55, tall * 0.55 + 4, { colour: ROOF_DARK, rim: false }, 18);
      m.drum(0, 0, r * 0.9, tall, tall + 7, { colour: ROOF_LIGHT, chamfer: 8 }, 18);
      m.drum(0, 0, r * 0.62, tall + 7, tall + 11, { colour: ROOF_LIGHT, chamfer: 6 }, 14);
      // Hatch up and to the left, pipe down and to the right.
      m.drum(-r * 0.22, -r * 0.22, r * 0.2, tall + 11, tall + 15, { colour: ROOF_DARK, chamfer: 2 }, 10);
      const d = variant === 2 ? -1 : 1;
      m.bar([d * r * 0.2, r * 0.12, tall + 13], [d * r * 0.78, r * 0.55, tall + 8], 5, { colour: ROOF_DARK });
      m.bar([d * r * 0.78, r * 0.55, tall + 9], [d * r * 0.86, r * 0.62, 4], 6, { colour: ROOF_DARK });
      m.drum(d * r * 0.86, r * 0.62, 7, 0, 10, { colour: STONE, chamfer: 3 }, 8);
      if (variant === 2) m.drum(r * 0.75, r * 0.75, 12, 0, 22, { colour: ROOF_LIGHT, chamfer: 5 }, 10);
    }),
    glows: [],
  };
}

/** A long shed on two tiles by two. */
export function hall(variant = 0): Scenery {
  const hw = variant === 1 ? 80 : 88, hh = variant === 2 ? 75 : 88;
  const high = 44;
  return {
    mesh: mesh((m) => {
      m.box(-hw, -hh, hw, hh, 0, high, { colour: ROOF, chamfer: 5, side: { colour: WALL, surface: Surface.Plates } });
      // Four roof bays, pitched between ribs.
      const bay = (hw * 2 - 10) / 4;
      for (let i = 0; i < 4; i++) {
        const x0 = -hw + 5 + i * bay, mid = x0 + bay / 2, y0 = -hh + 8, y1 = hh - 8;
        m.face([[x0 + 2, y0, high], [mid, y0, high + 11], [mid, y1, high + 11], [x0 + 2, y1, high]], [-1, 0, 1], { colour: ROOF_LIGHT, surface: Surface.Plates });
        m.face([[x0 + bay - 2, y0, high], [mid, y0, high + 11], [mid, y1, high + 11], [x0 + bay - 2, y1, high]], [1, 0, 1], { colour: ROOF });
        for (const [y, s] of [[y0, -1], [y1, 1]] as const) m.face([[x0 + 2, y, high], [mid, y, high + 11], [x0 + bay - 2, y, high]], [0, s, 0], { colour: ROOF_DARK });
      }
      // Loading door and ramp on the south side.
      const front = hh + 0.6;
      m.face([[-hw * 0.4, front, 0], [hw * 0.4, front, 0], [hw * 0.4, front, 32], [-hw * 0.4, front, 32]], [0, 1, 0], { colour: DARK, surface: Surface.Ribs });
      m.box(-hw * 0.46, hh, hw * 0.46, hh + 7, 33, 38, { colour: ROOF_LIGHT, chamfer: 2 });
      const vx = variant === 1 ? -hw * 0.5 : hw * 0.25, vy = variant === 2 ? hh * 0.2 : -hh * 0.45;
      m.box(vx, vy, vx + 30, vy + 30, high, high + 20, { colour: ROOF_DARK, chamfer: 4, side: { colour: STONE, surface: Surface.Ribs } });
      m.drum(vx + 15, vy + 15, 9, high + 20, high + 23, { colour: DARK }, 10);
      if (variant !== 0) m.drum(-vx * 0.8, hh * 0.45, 11, high, high + 24, { colour: ROOF_LIGHT, chamfer: 5 }, 10);
    }),
    glows: [],
  };
}

/** Broken walls round a rubble floor on two tiles by two; each variant has its gaps elsewhere. */
export function ruin(variant = 0): Scenery {
  const h = 85, t = 18;
  return {
    mesh: mesh((m) => {
      m.box(-h, -h, h, h, 0, 3, { colour: 0x39414e, surface: Surface.Deck, rim: false });
      const paint: BlockPaint = { colour: ROOF, chamfer: 1, side: { colour: WALL, surface: Surface.Plates } };
      /** A wall from `from` to `to` (0 to 1 along a side), in pieces of broken heights. Sides: north, east, south, west. */
      const wall = (side: number, from: number, to: number, seed: number): void => {
        const heights = [56, 34, 46, 22, 50, 28];
        const n = Math.max(1, Math.round((to - from) * 4));
        for (let i = 0; i < n; i++) {
          const a = -h + 2 * h * (from + ((to - from) * i) / n), b = -h + 2 * h * (from + ((to - from) * (i + 1)) / n) + 0.5;
          // The south wall is low, so that the inside shows.
          const z = heights[(seed + i * 5) % 6] * (side === 2 ? 0.55 : 1);
          /** A block of this side's wall from `p` to `q` along it. */
          const piece = (p: number, q: number, low: number, high: number): void => {
            if (side === 0) m.box(p, -h, q, -h + t, low, high, paint);
            else if (side === 1) m.box(h - t, p, h, q, low, high, paint);
            else if (side === 2) m.box(p, h - t, q, h, low, high, paint);
            else m.box(-h, p, -h + t, q, low, high, paint);
          };
          piece(a, b, 3, z);
          // What is left of the course above, at one end or the other.
          const stub = (b - a) * (0.25 + ((seed + i) % 3) * 0.1);
          if ((seed + i) % 2) piece(a, a + stub, z, z * 1.35);
          else piece(b - stub, b, z, z * 1.25);
        }
      };
      wall(0, 0, variant === 0 ? 0.62 : 0.8, variant);
      wall(1, 0.1, variant === 1 ? 0.6 : 0.88, variant + 2);
      wall(2, variant === 2 ? 0.3 : 0.12, variant === 2 ? 0.92 : 0.74, variant + 3);
      wall(3, 0.18, variant === 2 ? 0.68 : 0.78, variant + 1);
      for (let i = 0; i < 12; i++) {
        const x = Math.sin(i * 2.3 + variant * 1.9) * h * 0.6, y = Math.cos(i * 1.7 + variant * 2.7) * h * 0.6;
        const r = 6 + ((i * 5) % 3) * 4;
        m.drum(x, y, r, 3, 3 + r * 0.8, { colour: i % 2 ? STONE : ROOF_DARK, chamfer: r * 0.5 }, 5);
      }
      const s = variant === 1 ? -1 : 1;
      m.prism([[-30 * s, -14], [20 * s, -26], [34 * s, 14], [-18 * s, 28]], 3, 13, { colour: ROOF_LIGHT, chamfer: 3 });
      m.bar([-h * 0.6 * s, -h * 0.7, 36], [30 * s, 20, 9], 8, { colour: DARK });
    }),
    glows: [],
  };
}
