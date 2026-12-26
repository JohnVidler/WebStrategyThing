import { describe, expect, it } from 'vitest';
import { casterMoved, packInstances, CASTER_FLOATS, INSTANCE_FLOATS, type Instance } from '../src/gfx/math';
import { anchorsOf, builtOf, damageOf, Debris, headingOf, liftPx, MAX_PIECES, muzzleAt, PIECE_MS, TILT } from '../src/gfx/match/pure';
import { oreHeap, scrapHeap } from '../src/gfx/match/props';
import { buildUnitModel } from '../src/gfx/units/index';
import { HQ_CLASS, TANK_CLASS } from '@wst/engine';

describe('the match view sums', () => {
  it('turns sprite state into model state', () => {
    expect(headingOf(Math.PI / 2)).toBeCloseTo(0); // a sprite facing right is a model heading 0
    expect(liftPx(2, 40)).toBeCloseTo(2 * TILT * 40);
    expect(damageOf(100, 100)).toBe(0);
    expect(damageOf(25, 100)).toBeCloseTo(0.75);
    expect(damageOf(0, 100)).toBeLessThan(1); // 1 is the dead wreck
    expect(builtOf(0)).toBeGreaterThan(0);
    expect(builtOf(50)).toBe(0.5);
  });

  it('finds the barrel end of a turret and turns it with the gun', () => {
    const tank = anchorsOf(buildUnitModel(TANK_CLASS.parts));
    expect(tank.pivot).toBeDefined();
    expect(tank.reach).toBeGreaterThan(0.2);
    expect(tank.muzzle).toBeGreaterThan(0.1);
    expect(tank.muzzle).toBeLessThanOrEqual(tank.height);
    const out = { x: 0, y: 0 };
    const ahead = { ...muzzleAt(tank, 5, 5, 0, 0, out) };
    expect(ahead.x).toBeCloseTo(5 + tank.pivot!.x + tank.reach);
    const turned = muzzleAt(tank, 5, 5, 0, Math.PI, out);
    expect(turned.x).toBeCloseTo(5 + tank.pivot!.x - tank.reach);
  });

  it('gives a design without a turret its own middle', () => {
    const bare = anchorsOf({ height: 100, pieces: [] });
    expect(bare.pivot).toBeUndefined();
    expect(muzzleAt(bare, 1, 2, 3, 4, { x: 0, y: 0 })).toEqual({ x: 1, y: 2 });
    expect(anchorsOf(buildUnitModel(HQ_CLASS.parts)).height).toBeGreaterThan(0.5);
  });

  it('throws pieces that fly, land, sink and go', () => {
    const d = new Debris(() => 0.5);
    d.throw(3, 0xff0000, 10, 10, 0.5, 0);
    const p = d.pieces[0];
    d.update(100, 0.1);
    expect(p.z).toBeGreaterThan(0.5);
    for (let t = 200; t <= 3000; t += 100) d.update(t, 0.1);
    expect(p.z).toBe(0);
    const at = [p.x, p.y];
    d.update(p.until - 100, 0.1);
    expect([p.x, p.y]).toEqual(at);
    expect(p.z).toBeLessThan(0);
    d.update(PIECE_MS + 2000, 0.1);
    expect(d.count).toBe(0);
  });

  it('holds only so many pieces, losing the oldest, and keeps its objects', () => {
    const d = new Debris(() => 0.5);
    for (let i = 0; i < MAX_PIECES + 5; i++) d.throw(i, 0, 0, 0, 0, i);
    expect(d.count).toBe(MAX_PIECES);
    const models = d.pieces.slice(0, d.count).map((p) => p.model);
    expect(models).not.toContain(0);
    expect(models).toContain(MAX_PIECES + 4);
    expect(new Set(d.pieces).size).toBe(d.pieces.length);
  });

  it('packs the build cut, which also moves the shadow', () => {
    const it0: Instance = { model: 0, x: 0, y: 0, z: 0, heading: 0, team: 0 };
    const data = new Float32Array(INSTANCE_FLOATS), counts = new Int32Array(1), starts = new Int32Array(1);
    packInstances([it0], 1, data, counts, starts);
    expect([data[13], data[14]]).toEqual([1, 0]);
    const kept = new Float32Array(CASTER_FLOATS);
    casterMoved(it0, 0, kept);
    it0.built = 0.5;
    it0.top = 2;
    expect(casterMoved(it0, 0, kept)).toBe(true);
    packInstances([it0], 1, data, counts, starts);
    expect([data[13], data[14]]).toEqual([0.5, 2]);
  });

  it('builds its small models', () => {
    expect(scrapHeap(3, 1).count).toBeGreaterThan(scrapHeap(0, 1).count);
    expect(oreHeap(5).count).toBeGreaterThan(oreHeap(1).count);
  });
});
