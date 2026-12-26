import { generateTerrain, HQ_CLASS, Rng, SCOUT_CLASS, TANK_CLASS, type Terrain } from '@wst/engine';
import { describe, expect, it } from 'vitest';
import { IdleQueue } from '../src/gfx/idle';
import { Budget } from '../src/gfx/lod/budget';
import { LodUnits } from '../src/gfx/lod/pick';
import { buildSimpleModel } from '../src/gfx/lod/simple';
import type { Mesh } from '../src/gfx/scene';
import { buildCrystalField } from '../src/gfx/terrain/crystalGround';
import { TerrainLayer } from '../src/gfx/terrain';
import { buildTerrainModel, TerrainBuilder, type TerrainDetail } from '../src/gfx/terrain/model';
import { buildUnitModel } from '../src/gfx/units/index';

/** A clock that each build moves on, so that a budget runs out after a known number. */
function timed(ms: number, each = 2) {
  const clock = { at: 0 };
  return { budget: new Budget(ms, () => clock.at), spend: () => (clock.at += each) };
}

describe('work that waits for a quiet moment', () => {
  it('is done in order, a few at a time, and never none', async () => {
    let now = 0;
    const slots: (() => void)[] = [], done: number[] = [];
    const queue = new IdleQueue(4, (run) => slots.push(run), () => now);
    const all = [1, 2, 3, 4, 5].map((n) => queue.add(() => ((now += n === 3 ? 10 : 2), done.push(n), n)));
    expect(done).toEqual([]);
    slots.shift()!();
    expect(done).toEqual([1, 2]);
    slots.shift()!();
    expect(done).toEqual([1, 2, 3]);
    slots.shift()!();
    expect(done).toEqual([1, 2, 3, 4, 5]);
    expect(slots).toEqual([]);
    await expect(Promise.all(all)).resolves.toEqual([1, 2, 3, 4, 5]);
  });

  it('goes on after a job that fails', async () => {
    const slots: (() => void)[] = [];
    const queue = new IdleQueue(4, (run) => slots.push(run), () => 0);
    const bad = queue.add(() => {
      throw new Error('no');
    });
    const good = queue.add(() => 1);
    slots.shift()!();
    await expect(bad).rejects.toThrow('no');
    await expect(good).resolves.toBe(1);
  });
});

describe('a budget', () => {
  it('always allows one thing, however long', () => {
    const { budget, spend } = timed(3, 50);
    expect(budget.affords()).toBe(true);
    budget.run(spend);
    expect(budget.affords()).toBe(false);
    budget.begin();
    expect(budget.affords()).toBe(true);
  });
});

describe('models built a few a frame', () => {
  const scene = () => {
    let next = 0;
    const meshes = new Map<number, Mesh>();
    return { meshes, add: (m: Mesh) => (meshes.set(next, m), next++), remove: (id: number) => void meshes.delete(id) };
  };
  /** One build fills a frame. */
  const lodWith = () => {
    const { budget, spend } = timed(3, 5);
    const built: string[] = [], s = scene();
    const lod = new LodUnits(s, {
      budget,
      full: (parts, wear) => (spend(), built.push(`full ${parts.length} ${wear?.level ?? 0}`), buildUnitModel(parts, wear)),
      simple: (parts, wreck, broken) => (spend(), built.push(`simple ${parts.length}`), buildSimpleModel(parts, wreck, broken)),
    });
    return { lod, built, s };
  };
  const hull = (lod: LodUnits) => lod.instances[0].model;

  it('builds in the order asked for, one a frame, with an icon until then', () => {
    const { lod, built } = lodWith();
    const frame = () => {
      lod.begin(20, 0.35);
      lod.unit(TANK_CLASS.parts, 0, 0, 0, 0, 'simple');
      lod.unit(SCOUT_CLASS.parts, 1, 0, 0, 0, 'simple');
      lod.work();
    };
    frame();
    expect(built).toEqual([`simple ${TANK_CLASS.parts.length}`]);
    frame();
    expect(built).toEqual([`simple ${TANK_CLASS.parts.length}`, `simple ${SCOUT_CLASS.parts.length}`]);
  });

  it('stands the simple model in for a full one, and the whole one for a damaged one', () => {
    const { lod, built, s } = lodWith();
    lod.begin(20, 0.35);
    lod.unit(TANK_CLASS.parts, 0, 0, 0, 0, 'simple');
    const simple = hull(lod);
    lod.begin(48, 0.35);
    lod.unit(SCOUT_CLASS.parts, 0, 0, 0, 0, 'full'); // takes the frame
    const before = lod.count;
    lod.unit(TANK_CLASS.parts, 0, 0, 0, 0, 'full');
    expect(lod.instances[before].model).toBe(simple);
    lod.begin(48, 0.35);
    lod.unit(TANK_CLASS.parts, 0, 0, 0, 0, 'full');
    const whole = hull(lod);
    expect(whole).not.toBe(simple);
    lod.begin(48, 0.35);
    lod.unit(SCOUT_CLASS.parts, 0, 0, 0, 0, 'full', 0, 0, { damage: 0.5 });
    lod.unit(TANK_CLASS.parts, 0, 0, 0, 0, 'full', 0, 0, { damage: 0.5 });
    expect(lod.instances.slice(0, lod.count).map((i) => i.model)).toContain(whole);
    expect(built.filter((b) => b.endsWith(' 1'))).toHaveLength(1);
    expect(s.meshes.size).toBeGreaterThan(0);
  });

  it('builds what was asked for ahead in frames with nothing else to build, and measures on the full model', () => {
    const { lod, built } = lodWith();
    const rough = lod.anchors(HQ_CLASS.parts);
    lod.prepare(HQ_CLASS.parts);
    expect(lod.waiting).toBe(2);
    lod.begin(48, 0.35);
    lod.work();
    lod.begin(48, 0.35);
    lod.work();
    expect(built).toEqual([`full ${HQ_CLASS.parts.length} 0`, `simple ${HQ_CLASS.parts.length}`]);
    expect(lod.waiting).toBe(0);
    expect(lod.anchors(HQ_CLASS.parts).height).toBe(buildUnitModel(HQ_CLASS.parts).height / 100);
    expect(lod.anchors(HQ_CLASS.parts)).not.toBe(rough);
  });
});

const map = (): Terrain => generateTerrain(96, 80, new Rng(5), [{ x: 12, y: 12, r: 8 }], 'standard', 2.5, false, { lakes: 2, lava: 1, chasms: 1 });

describe('terrain built a chunk at a time', () => {
  for (const detail of ['full', 'coarse'] as TerrainDetail[]) {
    it(`rebuilds only the chunks a change reaches, and ends the same as a fresh build (${detail})`, () => {
      const terrain = map();
      const builder = new TerrainBuilder(terrain, 5, { detail });
      const chunks = builder.update().map((i) => builder.chunk(i));
      expect(builder.update()).toEqual([]);
      // In the middle of a chunk, on a corner of four, and at the map's edge.
      for (const [x, y, to, count] of [[48, 48, 4, 1], [63, 32, -4, 4], [0, 79, -9, 1], [33, 10, 0, 2]] as const) {
        const before = terrain.shape;
        for (let j = y - 1; j <= y; j++) for (let i = x; i <= x + 1; i++) if (i < 96 && j < 80) terrain.setElevation(i, j, to);
        if (terrain.shape === before) continue;
        const dirty = builder.update();
        expect(dirty.length).toBeLessThanOrEqual(count);
        for (const i of dirty) chunks[i] = builder.chunk(i);
        const fresh = buildTerrainModel(terrain, 5, { detail }).chunks;
        chunks.forEach((c, i) => {
          expect(Buffer.from(c.mesh.vertices).equals(Buffer.from(fresh[i].mesh.vertices)), `chunk ${i} after ${x},${y}`).toBe(true);
          expect(c.glows).toEqual(fresh[i].glows);
        });
      }
    });
  }

  it('takes the nearest first, as far as the budget goes, and keeps the old ones until the new are built', () => {
    const terrain = map();
    let next = 0;
    const live = new Set<number>();
    const scene = { add: () => (live.add(next), next++), remove: (id: number) => void live.delete(id) };
    const layer = new TerrainLayer(scene, terrain, 5, 'full');
    const { budget } = timed(3);
    budget.run = (work) => work();
    let left = 2;
    budget.affords = () => left-- > 0;
    layer.refresh(0);
    layer.work(90, 70, budget);
    expect(layer.instances.map((i) => [i.x, i.y])).toEqual([[64, 64], [64, 32]]);
    expect(layer.complete).toBe(false);
    left = 100;
    layer.work(90, 70, budget);
    expect(layer.complete).toBe(true);
    for (let y = 40; y < 44; y++) for (let x = 40; x < 44; x++) terrain.setElevation(x, y, -9);
    layer.refresh(1);
    expect(layer.waiting).toBeGreaterThan(0);
    expect(layer.instances).toHaveLength(9);
    left = 100;
    layer.work(0, 0, budget);
    expect(layer.instances).toHaveLength(9);
    expect([...live].sort()).toEqual(layer.instances.map((i) => i.model).sort());
  });
});

describe('crystal ground with a budget', () => {
  it('ends the same as all at once', () => {
    const xs = [3, 4, 40, 70], ys = [3, 5, 40, 12], fill = [1, 0.5, 1, 0.2];
    const whole = buildCrystalField(xs, ys, fill, 7);
    let field = buildCrystalField(xs, ys, fill, 7, { budget: timed(1000).budget });
    expect(field.pending).toBe(false); // a build that moves no clock costs half a ms
    const { budget, spend } = timed(1);
    const run = budget.run.bind(budget);
    budget.run = (work) => run(() => (spend(), work()));
    field = buildCrystalField(xs, ys, fill, 7, { budget });
    expect(field.pending).toBe(true);
    for (let i = 0; i < 10 && field.pending; i++) {
      budget.begin();
      field = buildCrystalField(xs, ys, fill, 7, { budget, previous: field });
    }
    expect(field.pending).toBe(false);
    expect(field.chunks.map((c) => c.key)).toEqual(whole.chunks.map((c) => c.key));
  });
});
