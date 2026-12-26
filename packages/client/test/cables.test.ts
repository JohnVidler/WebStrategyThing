import { describe, expect, it } from 'vitest';
import { Terrain } from '@wst/engine';
import { cableKey, layCable, pointAt, type Cable, type CableEnd } from '../src/cables';
import { CableWorks, LAY_PER_FRAME, straightAt, straightLength, type LinkWish } from '../src/cableWorks';
import { Budget } from '../src/gfx/lod/budget';
import { CableLayer, cableMesh, poleMesh } from '../src/gfx/match/cables';
import { pickLevel, SIMPLE_FROM } from '../src/gfx/lod/pick';

const end = (x: number, y: number, size = 1, mast?: number): CableEnd => ({ x, y, size, mast });
/** Open ground with the buildings given on it. */
function ground(ends: CableEnd[], others: CableEnd[] = [], w = 40, h = 40): Terrain {
  const t = new Terrain(w, h);
  for (const e of [...ends, ...others]) t.occupy(e.x, e.y, e.size, 1);
  return t;
}
const tiles = (c: Cable): [number, number][] => Array.from({ length: c.points.length / 3 }, (_, i) => [Math.floor(c.points[i * 3]), Math.floor(c.points[i * 3 + 1])]);
const within = (e: CableEnd, x: number, y: number): boolean => x >= e.x && y >= e.y && x < e.x + e.size && y < e.y + e.size;
/** Tiles the cable lies on that are neither free nor one of its own two buildings. */
const trespass = (t: Terrain, c: Cable, a: CableEnd, b: CableEnd) => tiles(c).filter(([x, y]) => !t.walkable(x, y) && !within(a, x, y) && !within(b, x, y));

describe('power cables', () => {
  it('lies on the ground from one building to the other, in loose bends', () => {
    const a = end(5, 10, 2), b = end(15, 10, 1);
    const t = ground([a, b]);
    const c = layCable(t, a, b);
    expect(c.raised).toBe(false);
    expect(within(a, ...tiles(c)[0])).toBe(true);
    expect(within(b, ...tiles(c).at(-1)!)).toBe(true);
    expect(trespass(t, c, a, b)).toEqual([]);
    const ys = [...c.points].filter((_, i) => i % 3 === 1);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.2);
    // Never a kink: neighbouring points stay close.
    for (let i = 1; i < c.along.length; i++) expect(c.along[i] - c.along[i - 1]).toBeLessThan(0.35);
  });

  it('is the same every time', () => {
    const a = end(5, 10), b = end(12, 14);
    const t = ground([a, b]);
    expect(layCable(t, a, b)).toEqual(layCable(t, a, b));
  });

  it('goes round other buildings, wherever they stand', () => {
    for (let k = 0; k < 40; k++) {
      const a = end(8, 15, 1 + (k % 3)), b = end(18, 12 + (k % 7), 1);
      const others = [end(12 + (k % 3), 12 + (k % 5), 3), end(15, 17 - (k % 4), 1)].filter((o) => !within(o, b.x, b.y));
      const t = ground([a, b], others);
      const c = layCable(t, a, b);
      expect(c.raised, `case ${k}`).toBe(false);
      expect(trespass(t, c, a, b), `case ${k}`).toEqual([]);
    }
  });

  it('starts from a building that is walled in on most sides', () => {
    const a = end(10, 10, 3), b = end(18, 10, 1);
    const t = ground([a, b], [end(13, 10, 1), end(13, 11, 1), end(13, 9, 1), end(13, 12, 1)]);
    const c = layCable(t, a, b);
    expect(c.raised).toBe(false);
    expect(trespass(t, c, a, b)).toEqual([]);
  });

  it('is strung on poles over water, rock and a drop, clear of the ground', () => {
    for (const elevation of [-1, -4, -9, 9]) {
      const a = end(10, 20, 1, 1.6), b = end(20, 20, 2);
      const t = ground([a, b]);
      for (let y = 0; y < 40; y++) for (let x = 13; x < 17; x++) t.setElevation(x, y, elevation);
      const c = layCable(t, a, b);
      expect(c.raised).toBe(true);
      expect(c.poles.length).toBeGreaterThan(0);
      expect(c.points[2]).toBeCloseTo(1.6);
      if (elevation === -9) for (const p of c.poles) expect(t.depthAt(Math.floor(p.x), Math.floor(p.y))).toBe(0);
      for (let i = 0; i < c.points.length; i += 3) {
        expect(Number.isFinite(c.points[i + 2])).toBe(true);
        if (elevation === 9 && c.points[i] > 13 && c.points[i] < 17) expect(c.points[i + 2]).toBeGreaterThan(1.2);
      }
      expect(c.along.every((v, i) => i === 0 || v > c.along[i - 1])).toBe(true);
    }
  });

  it('joins touching buildings with a short jumper over the seam', () => {
    for (const b of [end(12, 11, 1), end(9, 10, 1), end(10, 12, 2), end(12, 12, 1), end(9, 9, 1)]) {
      const a = end(10, 10, 2);
      const c = layCable(ground([a, b]), a, b);
      expect(c.length).toBeCloseTo(0.8);
      expect(within(a, ...tiles(c)[0])).toBe(true);
      expect(within(b, ...tiles(c).at(-1)!)).toBe(true);
    }
  });

  it('need only be laid again when something near it changes', () => {
    const a = end(5, 10), b = end(12, 10);
    const t = ground([a, b]);
    const key = cableKey(t, a, b);
    t.occupy(30, 30, 2, 1);
    expect(cableKey(t, a, b)).toBe(key);
    t.occupy(8, 10, 1, 1);
    expect(cableKey(t, a, b)).not.toBe(key);
    t.occupy(8, 10, 1, -1);
    t.setElevation(8, 9, -1);
    expect(cableKey(t, a, b)).not.toBe(key);
  });

  it('copes with the edge of the map', () => {
    const a = end(0, 0), b = end(0, 5);
    const t = ground([a, b], [], 6, 6);
    expect(trespass(t, layCable(t, a, b), a, b)).toEqual([]);
  });

  it('gives points along it, for the dots', () => {
    const a = end(5, 10), b = end(12, 14);
    const c = layCable(ground([a, b]), a, b);
    const at = { x: 0, y: 0, z: 0 };
    pointAt(c, 0, at);
    expect(at.x).toBeCloseTo(c.points[0]);
    pointAt(c, c.length, at);
    expect(at.y).toBeCloseTo(c.points.at(-2)!);
    pointAt(c, c.length / 2, at);
    const { x, y } = at;
    pointAt(c, c.length / 2 + 0.1, at);
    expect(Math.hypot(at.x - x, at.y - y)).toBeGreaterThan(0.08);
  });

  it('makes small models', () => {
    const a = end(5, 10), b = end(12, 14);
    const made = cableMesh([layCable(ground([a, b]), a, b)], 8, 8);
    expect(made.count / 3).toBeGreaterThan(50);
    expect(made.count / 3).toBeLessThan(500);
    expect(poleMesh().count / 3).toBeLessThan(500);
  });
});

/** Three links between four buildings, and a stand-in for the scene that knows what it holds. */
function net() {
  const ends = [end(5, 10), end(12, 10), end(5, 18), end(12, 18)];
  const t = ground(ends);
  const wish = (id: number, a: number, b: number): LinkWish => ({ id, owner: 1, key: cableKey(t, ends[a], ends[b]), a: ends[a], b: ends[b] });
  const wishes = [wish(1, 0, 1), wish(2, 2, 3), wish(3, 0, 2)];
  const models = new Map<number, number>();
  let next = 0;
  const scene = {
    add: (m: { count: number }) => (models.set(++next, m.count), next),
    remove: (id: number) => void models.delete(id),
  };
  const works = new CableWorks(new Budget());
  const layer = new CableLayer(scene, new Budget());
  const frame = (still = false) => {
    works.work(t, still);
    layer.update(works);
  };
  /** Triangles' corners on show, cables only. */
  const shown = () => layer.items.reduce((sum, i) => sum + models.get(i.instance.model)!, 0);
  const whole = () => wishes.reduce((sum, w) => sum + cableMesh([layCable(t, w.a, w.b)], 8, 8).count, 0);
  return { t, works, layer, frame, wishes, models, shown, whole };
}

describe('laying cables', () => {
  it('lays a new cable over several frames and leaves the others as they are', () => {
    const { works, layer, frame, wishes, shown, models, whole } = net();
    works.set(wishes.slice(0, 2), true);
    frame();
    const there = layer.items.map((i) => i.instance.model);
    const before = shown();
    works.set(wishes, false);
    const seen: number[] = [];
    for (let i = 0; i < 200 && !works.links.get(3)!.complete; i++) {
      frame();
      seen.push(shown());
      if (!works.links.get(3)!.complete) expect(layer.items.map((it) => it.instance.model)).toEqual(expect.arrayContaining(there));
    }
    expect(seen.length).toBeGreaterThan(works.links.get(3)!.cable!.length / LAY_PER_FRAME - 2);
    expect(seen.length).toBeGreaterThan(10);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
    expect(seen[1]).toBeGreaterThan(before);
    expect(shown()).toBe(whole());
    // Nothing is left of the meshes it grew by.
    expect(models.size).toBe(layer.items.length);
  });

  it('finds only as many ways a frame as there is time for', () => {
    const { t, wishes } = net();
    let ms = 0, found = 0;
    const works = new CableWorks(new Budget(1, () => ms), (...args) => (found++, (ms += 2), layCable(...args)));
    works.set(wishes, false);
    for (let i = 1; i <= 3; i++) {
      works.work(t, false);
      expect(found).toBe(i);
    }
  });

  it('shows what was there already whole, and a new one whole with reduced motion', () => {
    const a = net();
    a.works.set(a.wishes, true);
    a.frame();
    expect([...a.works.links.values()].every((l) => l.complete)).toBe(true);
    expect(a.shown()).toBe(a.whole());
    const b = net();
    b.works.set(b.wishes, false);
    b.frame(true);
    expect(b.shown()).toBe(b.whole());
  });

  it('takes a removed link away at once, whole or half laid', () => {
    const { works, frame, wishes, shown, layer, models } = net();
    works.set(wishes.slice(0, 2), true);
    frame();
    works.set(wishes, false);
    for (let i = 0; i < 5; i++) frame();
    works.set([], false);
    frame();
    expect(shown()).toBe(0);
    expect(models.size).toBe(0);
    expect(layer.items).toEqual([]);
    expect(works.waiting).toBe(0);
  });

  it('keeps the old course on show until the new one is found, and does not lay it out again', () => {
    const { t, works, frame, wishes, shown } = net();
    works.set(wishes.slice(0, 1), true);
    frame();
    const old = works.links.get(1)!.cable;
    const count = shown();
    works.set([{ ...wishes[0], key: wishes[0].key + 1 }], false);
    expect(works.links.get(1)!.cable).toBe(old);
    expect(shown()).toBe(count);
    works.work(t, false);
    expect(works.links.get(1)!.complete).toBe(true);
    expect(works.links.get(1)!.cable).not.toBe(old);
  });

  it('is one straight line between the middles of the buildings where units are icons', () => {
    expect(pickLevel(SIMPLE_FROM * 0.8, 'simple')).toBe('icon');
    expect(pickLevel(SIMPLE_FROM * 1.2, 'icon')).not.toBe('icon');
    // Asking twice in a frame gives the same, so the links and the units agree.
    for (let ppt = SIMPLE_FROM * 0.85; ppt < SIMPLE_FROM * 1.15; ppt += 0.2) {
      for (const was of ['icon', 'simple'] as const) expect(pickLevel(ppt, pickLevel(ppt, was))).toBe(pickLevel(ppt, was));
    }
    const { works, wishes } = net();
    works.set(wishes, false);
    const link = works.links.get(1)!, at = { x: 0, y: 0, z: 9 };
    straightAt(link, 0, at);
    expect(at).toEqual({ x: 5.5, y: 10.5, z: 0 });
    straightAt(link, 1, at);
    expect(at).toEqual({ x: 12.5, y: 10.5, z: 0 });
    expect(straightLength(link)).toBe(7);
  });
});
