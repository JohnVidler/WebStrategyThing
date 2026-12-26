/** Small models only the match needs: heaps of scrap left by the dead, and the ore on a harvester's flatbed. */
import { mesh, type Flat, type Mesh } from '../scene';
import { C } from '../units/kit';

function hash(a: number, b: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Wreckage on one tile: dark plates, tube and gold scraps, more of them the more is left. `stage` counts from 0. */
export function scrapHeap(stage: number, variant: number): Mesh {
  return mesh((m) => {
    const pieces = 3 + stage * 2;
    for (let i = 0; i < pieces; i++) {
      const r = (k: number): number => hash(variant * 97 + i, k);
      const way = r(1) * Math.PI * 2, far = Math.sqrt(r(2)) * 36, turn = r(3) * Math.PI;
      const x = Math.cos(way) * far, y = Math.sin(way) * far;
      const l = 7 + r(4) * 13, w = 4 + r(5) * 9, high = 3 + r(6) * (5 + stage * 2);
      const c = Math.cos(turn), s = Math.sin(turn);
      const at = (u: number, v: number): Flat => [x + u * c - v * s, y + u * s + v * c];
      const colour = r(7) < 0.12 ? C.gold : r(7) < 0.55 ? C.dark : r(7) < 0.85 ? 0x4a525f : C.steel;
      m.prism([at(-l, -w), at(l, -w * 0.6), at(l * 0.7, w), at(-l * 0.8, w * 0.7)], 0, high, { colour, chamfer: 2 });
    }
  });
}

/** Ore heaped on a flatbed, about 40 by 40 units, sitting on z = 0; `level` 1 (a little) to 5 (full). */
export function oreHeap(level: number): Mesh {
  return mesh((m) => {
    const lumps = 3 + level * 3;
    for (let i = 0; i < lumps; i++) {
      const r = (k: number): number => hash(i, k + 31);
      const way = r(1) * Math.PI * 2, far = Math.sqrt(r(2)) * 16;
      m.drum(Math.cos(way) * far, Math.sin(way) * far, 4 + r(3) * 4, 0, 3 + r(4) * level * 3 * (1 - far / 24), { colour: r(5) < 0.3 ? 0x3f7565 : 0x7ee0b5, chamfer: 2, glow: r(5) > 0.7 ? 0.4 : 0.1, rim: false }, 5);
    }
  });
}
