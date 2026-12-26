import { PARTS, PART_LIST, STARTER_CLASSES } from '@wst/engine';
import { describe, expect, it } from 'vitest';
import { STRIDE } from '../src/mothership/builder';
import type { Mesh, Point } from '../src/gfx/scene';
import { buildUnitModel, type UnitModel } from '../src/gfx/units';
import { siteModel, wallModel } from '../src/gfx/units/buildings';

const FRAMES = PART_LIST.filter((p) => p.structure);
const MODULES = PART_LIST.filter((p) => p.slot !== 'chassis' && !p.mobileOnly);

function points(of: Mesh, pivot: Point = [0, 0, 0]): Point[] {
  const view = new DataView(of.vertices.buffer, of.vertices.byteOffset);
  return Array.from({ length: of.count }, (_, i) => [0, 1, 2].map((k) => view.getFloat32(i * STRIDE + k * 4, true) + pivot[k]) as unknown as Point);
}

/** What is wrong with a building's meshes: nothing, we hope. */
function faults(parts: readonly string[], meshes: readonly (readonly [Mesh, Point?])[]): string[] {
  const frame = PARTS[parts[0]];
  const size = frame.footprint!, half = size * 50;
  const tiles: [number, number][] = [];
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) if (!frame.shape || frame.shape[row][col] === 'X') tiles.push([col * 100 - half, row * 100 - half]);
  const out: string[] = [];
  let triangles = 0;
  for (const [of, pivot] of meshes) {
    triangles += of.count / 3;
    for (const [x, y, z] of points(of, pivot)) {
      if (![x, y, z].every(Number.isFinite)) out.push('not finite');
      else if (z < 20 && !tiles.some(([tx, ty]) => x >= tx - 15 && x <= tx + 115 && y >= ty - 15 && y <= ty + 115)) out.push(`outside at ${x.toFixed()},${y.toFixed()},${z.toFixed()}`);
      if (out.length) return out;
    }
  }
  if (triangles > 4000) out.push(`${triangles} triangles`);
  return out;
}

const meshesOf = (model: UnitModel): [Mesh, Point?][] => [[model.hull], ...model.pieces.map((p): [Mesh, Point] => [p.mesh, p.pivot])];
const check = (parts: readonly string[]): string[] => faults(parts, meshesOf(buildUnitModel(parts)));

/** Small seeded generator: the designs are the same every run. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('building models', () => {
  it('builds every stock building cleanly', () => {
    const stock = STARTER_CLASSES.filter((c) => PARTS[c.parts[0]].structure);
    expect(stock.length).toBeGreaterThan(20);
    for (const cls of stock) expect(check(cls.parts), cls.name).toEqual([]);
  });

  it('builds random designs cleanly', () => {
    const next = random(7);
    for (let i = 0; i < 400; i++) {
      const frame = FRAMES[i % FRAMES.length];
      // Half of them full, and some of few kinds, many times over.
      const count = i % 2 ? frame.slots! : Math.floor(next() * (frame.slots! + 1));
      const from = i % 5 ? MODULES : [0, 1, 2].map(() => MODULES[Math.floor(next() * MODULES.length)]);
      const parts = [frame.id, ...Array.from({ length: count }, () => from[Math.floor(next() * from.length)].id)];
      expect(check(parts), parts.join(' ')).toEqual([]);
    }
  });

  it('builds every module alone on the smallest and biggest frames', () => {
    for (const part of MODULES) for (const frame of ['frame.small', 'frame.large']) expect(check([frame, part.id]), `${frame} ${part.id}`).toEqual([]);
  });

  it('builds a wall for every mask of neighbours', () => {
    for (const frame of ['frame.small', 'frame.medium']) {
      const parts = [frame, 'armor.plate', 'armor.plate', 'armor.plate', 'gun.light'];
      for (let joined = 0; joined < 256; joined++) expect(faults(parts, [[wallModel(parts, joined).mesh]]), `${frame} ${joined}`).toEqual([]);
    }
  });

  it('builds a construction site for every frame, open in the middle', () => {
    for (const frame of FRAMES) {
      const site = siteModel([frame.id]);
      expect(faults([frame.id], [[site]]), frame.id).toEqual([]);
    }
    expect(points(siteModel(['frame.small'])).every(([x, y, z]) => z <= 4 || Math.max(Math.abs(x), Math.abs(y)) > 20)).toBe(true);
  });
});
