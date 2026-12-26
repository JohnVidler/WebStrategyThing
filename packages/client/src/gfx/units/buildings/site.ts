/** A building under construction: a marked pad, corner posts and scaffolding round a footprint, open in the middle for the model. */
import { lookOf } from '../../../art';
import { Surface, mesh, type Mesh } from '../../scene';
import { C, beam, block, owner, type Ctx } from '../kit';

export function addSite(ctx: Ctx, parts: readonly string[]): void {
  const { m } = ctx;
  const look = lookOf(parts);
  const size = Math.max(1, Math.min(3, look.size));
  const half = size * 50;
  const covered = (col: number, row: number): boolean => col >= 0 && row >= 0 && col < size && row < size && (!look.shape || look.shape[row]?.[col] === 'X');
  const high = 46 + size * 14;
  /** Uprights already stood, so that two edges share one. */
  const stood = new Set<string>();
  const upright = (x: number, y: number): void => {
    const key = `${x},${y}`;
    if (stood.has(key)) return;
    stood.add(key);
    block(m, x, y, 0, 8, 14, 14, { colour: C.gold, surface: Surface.Hazard });
    block(m, x, y, 7, high, 5, 5, { colour: C.pale });
    block(m, x, y, high - 1, high + 6, 9, 9, { colour: owner, chamfer: 2 });
  };
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!covered(col, row)) continue;
      const x = col * 100 - half, y = row * 100 - half;
      m.box(x + 2, y + 2, x + 98, y + 98, 0, 4, { colour: 0x3a424f, surface: Surface.Deck, chamfer: 2 });
      // An edge for each side with nothing beyond it: (from, along, inwards).
      const edges: readonly (readonly [number, number, number, number, number, number, number, number])[] = [
        [0, -1, x, y, 1, 0, 0, 1], [0, 1, x, y + 100, 1, 0, 0, -1], [-1, 0, x, y, 0, 1, 1, 0], [1, 0, x + 100, y, 0, 1, -1, 0],
      ];
      for (const [dc, dr, sx, sy, ax, ay, ix, iy] of edges) {
        if (covered(col + dc, row + dr)) continue;
        const at = (t: number, deep = 8): [number, number] => [sx + ax * t + ix * deep, sy + ay * t + iy * deep];
        const [mx, my] = at(50, 3);
        block(m, mx, my, 3, 6, ax ? 92 : 6, ay ? 92 : 6, { colour: C.gold, surface: Surface.Hazard, rim: false });
        // Uprights at the tile's ends, and rails between them at two heights with a brace and a plank walk.
        const a = at(8), b = at(92);
        upright(...a);
        upright(...b);
        for (const z of [high * 0.45, high * 0.86]) beam(m, [a[0], a[1], z], [b[0], b[1], z], 3.5, 3.5, { colour: C.steel });
        beam(m, [a[0], a[1], 8], [b[0], b[1], high * 0.45], 3, 3, { colour: C.steel });
        const [px, py] = at(50, 11);
        if ((col + row + dc + dr) % 2 === 0) block(m, px, py, high * 0.45, high * 0.45 + 3, ax ? 62 : 10, ay ? 62 : 10, { colour: owner });
      }
    }
  }
}

/** The mesh of a construction site for a building's frame. */
export function siteModel(parts: readonly string[]): Mesh {
  const built = mesh((m) => addSite({ m, glows: [], piece: () => {} }, parts));
  return { vertices: built.vertices.slice(), count: built.count };
}
