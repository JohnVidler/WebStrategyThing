/** Map features and scenery for the terrain: a matter crystal cluster, a steam vent, a storage tank and a ruin. Model units, centred. */
import { Surface, mesh, type GlowSpot, type Mesh, type MeshBuilder, type Point } from '../scene';

export interface Scenery {
  readonly mesh: Mesh;
  readonly glows: GlowSpot[];
}

const MATTER = 0x7ee0b5;
const GREY = 0x8b95a5, PALE = 0xaab4c2, DARK = 0x20262e, STONE = 0x3d4552;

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

export function crystals(): Scenery {
  return {
    mesh: mesh((m) => {
      m.drum(0, 0, 36, 0, 4, { colour: 0x1f3a35 }, 9);
      shard(m, -2, -4, 12, 44, -8, -10);
      shard(m, 18, 6, 9, 28, 14, 2);
      shard(m, -20, 8, 8, 24, -14, 6);
      shard(m, 4, 19, 7, 18, 2, 14);
      shard(m, 12, -20, 5, 14, 8, -10);
    }),
    glows: [{ at: [0, 0, 34], colour: MATTER, radius: 75, power: 0.4 }],
  };
}

export function steamVent(): Scenery {
  return {
    mesh: mesh((m) => {
      m.drum(0, 0, 44, 0, 3, { colour: 0x2b2a2c }, 11);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + 0.2;
        const far = 28 + ((i * 7) % 5) * 2;
        m.drum(Math.cos(a) * far, Math.sin(a) * far, 10 + ((i * 5) % 4) * 3, 0, 8 + ((i * 3) % 5) * 4, { colour: i % 3 ? 0x4d5767 : 0x6a6157, chamfer: 6, rim: false }, 5);
      }
      m.drum(0, 0, 23, 0, 5, { colour: 0x07090c }, 12);
      m.drum(0, 0, 10, 5, 5.5, { colour: 0x8d5a35, glow: 0.5, rim: false }, 8);
    }),
    glows: [
      { at: [0, 0, 16], colour: 0x9fb4c8, radius: 30, power: 0.35 },
      { at: [8, -6, 44], colour: 0x9fb4c8, radius: 38, power: 0.22 },
      { at: [20, -12, 74], colour: 0x9fb4c8, radius: 46, power: 0.13 },
    ],
  };
}

/** A 2 x 2 storage tank. */
export function tank(): Scenery {
  return {
    mesh: mesh((m) => {
      m.box(-92, -92, 92, 92, 0, 8, { colour: DARK, surface: Surface.Deck, chamfer: 5 });
      m.drum(-12, -12, 68, 8, 62, { colour: GREY, side: { colour: GREY, surface: Surface.Tube, rim: false } }, 20);
      m.drum(-12, -12, 56, 62, 70, { colour: PALE, chamfer: 9 }, 20);
      m.drum(-12, -12, 18, 70, 78, { colour: GREY, chamfer: 4 }, 10);
      m.box(-80, -18, 56, -6, 70, 75, { colour: DARK });
      for (const x of [30, 70]) m.drum(x, 62, 17, 8, 34, { colour: PALE, chamfer: 6 }, 12);
      m.bar([40, 20, 42], [70, 60, 30], 9, { colour: STONE });
      m.box(-88, 62, -44, 88, 8, 26, { colour: GREY, surface: Surface.Ribs, chamfer: 3 });
    }),
    glows: [{ at: [-78, 76, 30], colour: 0xffd28a, radius: 14 }],
  };
}

/** A 3 x 2 broken building: walls of different heights round a cracked floor. */
export function ruin(): Scenery {
  return {
    mesh: mesh((m) => {
      m.box(-135, -85, 135, 85, 0, 6, { colour: 0x2b323d, surface: Surface.Deck, chamfer: 4 });
      const wall = (x0: number, y0: number, x1: number, y1: number, z: number): void => m.box(x0, y0, x1, y1, 6, z, { colour: GREY, chamfer: 3, side: { colour: 0x788291, surface: Surface.Plates } });
      wall(-130, -80, -60, -62, 70);
      wall(-60, -80, -20, -62, 46);
      wall(25, -80, 70, -62, 30);
      wall(70, -80, 130, -62, 58);
      wall(-130, -62, -112, 0, 56);
      wall(-130, 0, -112, 40, 26);
      wall(112, -62, 130, 20, 40);
      wall(-130, 62, -70, 80, 24);
      wall(20, 62, 90, 80, 18);
      m.prism([[-50, -10], [10, -30], [40, 20], [-30, 34]], 6, 15, { colour: PALE, chamfer: 3 });
      m.bar([-20, -68, 40], [50, 30, 12], 8, { colour: DARK });
      for (const [x, y, r] of [[55, -40, 14], [68, -25, 9], [-75, 45, 16], [-58, 55, 8], [100, 55, 12], [20, 50, 7]]) m.drum(x, y, r, 6, 6 + r, { colour: STONE, chamfer: r * 0.5 }, 5);
    }),
    glows: [],
  };
}
