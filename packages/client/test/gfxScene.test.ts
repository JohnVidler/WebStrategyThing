import { describe, expect, it } from 'vitest';
import { INSTANCE_FLOATS, SUN, fitShadow, packInstances, placeChild, project, shadowArea, type Instance } from '../src/gfx/math';

const at = (model: number, x: number): Instance => ({ model, x, y: 0, z: 0, heading: 0, team: 0xff8000 });

describe('gfx projection', () => {
  it('keeps the ground square and moves height up the screen', () => {
    const c = { x: 2, y: 3, ppt: 10, tilt: 0.5 };
    expect(project(c, 100, 60, 3, 4, 0)).toEqual([60, 40]);
    expect(project(c, 100, 60, 3, 4, 2)).toEqual([60, 30]);
  });
});

describe('gfx pieces', () => {
  it('turn their pivot with the parent', () => {
    const parent: Instance = { model: 0, x: 1, y: 2, z: 0.5, heading: Math.PI / 2, scale: 2, team: 7 };
    const child = placeChild(parent, [50, 0, 20], at(1, 0), 0.25);
    expect(child.x).toBeCloseTo(1);
    expect(child.y).toBeCloseTo(3);
    expect(child.z).toBeCloseTo(0.9);
    expect(child.heading).toBeCloseTo(Math.PI / 2 + 0.25);
    expect(child.team).toBe(7);
  });
});

describe('gfx instance packing', () => {
  it('groups by model and says when something moved', () => {
    const data = new Float32Array(3 * INSTANCE_FLOATS), counts = new Int32Array(2), starts = new Int32Array(2);
    const list = [at(1, 5), at(0, 6), at(1, 7)];
    expect(packInstances(list, 3, data, counts, starts)).toBe(true);
    expect([...counts]).toEqual([1, 2]);
    expect([...starts]).toEqual([0, 1]);
    expect([data[0], data[INSTANCE_FLOATS], data[2 * INSTANCE_FLOATS]]).toEqual([6, 5, 7]);
    expect(data[6]).toBe(1);
    expect(packInstances(list, 3, data, counts, starts)).toBe(false);
    list[0].team = 1;
    expect(packInstances(list, 3, data, counts, starts)).toBe(false);
    list[0].heading = 1;
    expect(packInstances(list, 3, data, counts, starts)).toBe(true);
  });
});

describe('gfx shadow fit', () => {
  it('holds the whole visible area, and puts what is nearer the sun nearer in depth', () => {
    const area = shadowArea({ x: 10, y: 10, ppt: 48, tilt: 0.5 }, 960, 640, 2, { x0: 0, y0: 0, x1: 0, y1: 0, top: 0 });
    const m = new Float32Array(16);
    fitShadow(area, 2048, m, { texel: 0, depth: 0 });
    const clip = (x: number, y: number, z: number) => [0, 1, 2].map((r) => m[r] * x + m[r + 4] * y + m[r + 8] * z + m[r + 12]);
    for (const x of [area.x0, area.x1]) for (const y of [area.y0, area.y1]) for (const z of [0, area.top]) for (const v of clip(x, y, z)) expect(Math.abs(v)).toBeLessThanOrEqual(1);
    const ground = clip(10, 10, 0), caster = clip(10 + SUN[0], 10 + SUN[1], SUN[2]);
    expect(caster[0]).toBeCloseTo(ground[0], 4);
    expect(caster[1]).toBeCloseTo(ground[1], 4);
    expect(caster[2]).toBeLessThan(ground[2]);
  });
});
