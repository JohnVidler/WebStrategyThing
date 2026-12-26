import { describe, expect, it } from 'vitest';
import { Rng, Terrain, generateTerrain } from '@wst/engine';
import { STRIDE } from '../src/mothership/builder';
import { buildTerrainModel, levelHeight, rockLevel, terrainDetail, type TerrainModel } from '../src/gfx/terrain/model';
import { buildCrystalField } from '../src/gfx/terrain/crystalGround';
import { CRYSTAL_VARIANTS, crystals, hall, ruin, shack, steamVent, tank, type Scenery } from '../src/gfx/terrain/scenery';

const big = (size = 128): Terrain => generateTerrain(size, size, new Rng(11), [{ x: 12, y: 12, r: 8 }, { x: 64, y: 64, r: 6 }], 'standard', 2.5, false, { lakes: 2, lava: 1, chasms: 1 });

/** Every vertex as [x, y, z] in tiles of the map. */
function* vertices(model: TerrainModel): Generator<[number, number, number]> {
  for (const c of model.chunks) {
    const view = new DataView(c.mesh.vertices.buffer, c.mesh.vertices.byteOffset);
    for (let i = 0; i < c.mesh.count; i++) {
      const at = (k: number) => view.getFloat32(i * STRIDE + k * 4, true) / 100;
      yield [c.x + at(0), c.y + at(1), at(2)];
    }
  }
}

describe('gfx terrain', () => {
  it('is finite, on the map and within its triangle budget', () => {
    const model = buildTerrainModel(big(), 11);
    expect(model.chunks).toHaveLength(16);
    expect(model.triangles).toBeGreaterThan(1000);
    expect(model.triangles).toBeLessThan(150_000);
    let bad = 0;
    for (const [x, y, z] of vertices(model)) if (!(x >= -0.5 && x <= 128.5 && y >= -0.5 && y <= 128.5 && z > -1.5 && z < 1.6)) bad++;
    expect(bad).toBe(0);
  });

  it('gives the same bytes for the same input', () => {
    const a = buildTerrainModel(big(), 11), b = buildTerrainModel(big(), 11);
    expect(a.chunks.length).toBe(b.chunks.length);
    expect(a.chunks.every((c, i) => Buffer.from(c.mesh.vertices).equals(Buffer.from(b.chunks[i].mesh.vertices)))).toBe(true);
  });

  it('raises rock and sinks liquid where the grid says', () => {
    const t = new Terrain(12, 6);
    for (let y = 1; y < 5; y++) {
      for (let x = 1; x < 5; x++) t.setElevation(x, y, 1);
      for (let x = 7; x < 11; x++) t.setElevation(x, y, -1);
    }
    // The heights drawn well inside each block of cells.
    const rock: number[] = [], water: number[] = [];
    for (const [x, y, z] of vertices(buildTerrainModel(t, 1))) {
      if (y < 1.9 || y > 4.1) continue;
      if (x > 1.9 && x < 4.1) rock.push(z);
      if (x > 7.9 && x < 10.1) water.push(z);
    }
    expect(Math.min(...rock)).toBeGreaterThan(0);
    expect(Math.max(...water)).toBeCloseTo(levelHeight(-2));
    expect(levelHeight(-2)).toBeLessThan(0);
    expect(levelHeight(rockLevel(9))).toBeLessThanOrEqual(1.2);
  });
});

describe('gfx coarse terrain', () => {
  it('is a fraction of the full one, at 128 and 256 tiles', () => {
    for (const [size, full, coarse] of [[128, 180_000, 45_000], [256, 700_000, 180_000]]) {
      const t = big(size);
      const a = buildTerrainModel(t, 11), b = buildTerrainModel(t, 11, { detail: 'coarse' });
      expect(a.triangles).toBeLessThan(full);
      expect(b.triangles).toBeLessThan(coarse);
      expect(b.triangles).toBeLessThan(a.triangles / 3);
      let bad = 0;
      for (const [x, y, z] of vertices(b)) if (!(x >= -0.5 && x <= size + 0.5 && y >= -0.5 && y <= size + 0.5 && z > -1.5 && z < 1.6)) bad++;
      expect(bad).toBe(0);
    }
  });

  it('gives the same bytes for the same input', () => {
    const a = buildTerrainModel(big(), 11, { detail: 'coarse' }), b = buildTerrainModel(big(), 11, { detail: 'coarse' });
    expect(a.chunks.every((c, i) => Buffer.from(c.mesh.vertices).equals(Buffer.from(b.chunks[i].mesh.vertices)))).toBe(true);
  });

  it('switches with some slack either side of 14 px per tile', () => {
    expect(terrainDetail(14)).toBe('full');
    expect(terrainDetail(13.9)).toBe('coarse');
    expect(terrainDetail(14.5, 'coarse')).toBe('coarse');
    expect(terrainDetail(15, 'coarse')).toBe('full');
    expect(terrainDetail(13.5, 'full')).toBe('full');
    expect(terrainDetail(12.9, 'full')).toBe('coarse');
  });
});

describe('gfx scenery', () => {
  /** The furthest the mesh reaches east, west, north or south, and up, in model units. */
  const extent = (s: Scenery): { side: number; top: number } => {
    const view = new DataView(s.mesh.vertices.buffer, s.mesh.vertices.byteOffset);
    let side = 0, top = 0;
    for (let i = 0; i < s.mesh.count; i++) {
      side = Math.max(side, Math.abs(view.getFloat32(i * STRIDE, true)), Math.abs(view.getFloat32(i * STRIDE + 4, true)));
      top = Math.max(top, view.getFloat32(i * STRIDE + 8, true));
    }
    return { side, top };
  };

  it('stays on its footprint, the same every time', () => {
    for (const [make, size] of [[shack, 1], [tank, 1], [hall, 2], [ruin, 2]] as const) {
      for (let variant = 0; variant < 3; variant++) {
        expect(extent(make(variant)).side).toBeLessThanOrEqual(size * 50);
        expect(Buffer.from(make(variant).mesh.vertices).equals(Buffer.from(make(variant).mesh.vertices))).toBe(true);
      }
    }
  });

  it('keeps the vent low enough to stand on', () => {
    expect(extent(steamVent()).top).toBeLessThanOrEqual(7);
  });

  it('shrinks a crystal cluster as it is mined', () => {
    const [full, half, gone] = [1, 0.5, 0].map((fill) => extent(crystals(fill)).top);
    expect(half).toBeLessThan(full);
    expect(gone).toBeLessThan(half);
  });
});

describe('gfx crystal ground', () => {
  const xs = [10.5, 13.5, 16.5, 40.5], ys = [10.5, 11.5, 10.5, 40.5];
  const top = (m: { vertices: Uint8Array; count: number }): number => {
    const view = new DataView(m.vertices.buffer, m.vertices.byteOffset);
    let z = 0;
    for (let i = 0; i < m.count; i++) z = Math.max(z, view.getFloat32(i * STRIDE + 8, true));
    return z;
  };

  it('is the same for the same input, low enough to drive over, and keeps what has not changed', () => {
    const a = buildCrystalField(xs, ys, [1, 1, 1, 1], 5), b = buildCrystalField(xs, ys, [1, 1, 1, 1], 5);
    expect(a.chunks.map((c) => c.key)).toEqual(b.chunks.map((c) => c.key));
    expect(a.chunks.every((c, i) => Buffer.from(c.ground.vertices).equals(Buffer.from(b.chunks[i].ground.vertices)) && Buffer.from(c.litter.vertices).equals(Buffer.from(b.chunks[i].litter.vertices)))).toBe(true);
    for (const c of a.chunks) {
      expect(top(c.ground)).toBeLessThan(2);
      expect(top(c.litter)).toBeLessThanOrEqual(12);
    }
    // Mining the far crystal leaves the chunks of the field as they were.
    const mined = buildCrystalField(xs, ys, [1, 1, 1, 0.5], 5, { previous: a });
    const kept = mined.chunks.filter((c) => a.chunks.includes(c));
    expect(kept.length).toBeGreaterThan(0);
    expect(mined.chunks.length).toBeGreaterThan(kept.length);
  });

  it('keeps off tiles that are not open, and keeps dead ground when mined out', () => {
    expect(buildCrystalField(xs, ys, [1, 1, 1, 1], 5, { open: () => false }).chunks.every((c) => c.ground.count === 0 && c.litter.count === 0)).toBe(true);
    const dead = buildCrystalField([8], [8], [0], 5);
    expect(dead.chunks.some((c) => c.ground.count > 0)).toBe(true);
    expect(dead.chunks.every((c) => c.glows.length === 0)).toBe(true);
  });

  it('gives six main clusters that differ', () => {
    const all = Array.from({ length: CRYSTAL_VARIANTS }, (_, v) => Buffer.from(crystals(1, v).mesh.vertices).toString('base64'));
    expect(CRYSTAL_VARIANTS).toBeGreaterThanOrEqual(5);
    expect(new Set(all).size).toBe(CRYSTAL_VARIANTS);
    expect(crystals(0).glows).toHaveLength(0);
  });
});
