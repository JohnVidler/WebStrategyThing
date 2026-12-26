import { HQ_CLASS } from '@wst/engine';
import { describe, expect, it } from 'vitest';
import { ghostStep } from '../src/gfx/ghost';
import { ICON_BELOW, Lru, MAX_SIDE, TILT, frameOf, iconUrl, pictureBox, pictureUrl, useIcon, type Part } from '../src/gfx/picture';
import { mesh } from '../src/gfx/scene';
import { buildUnitModel } from '../src/gfx/units/index';

/** A tile-square plate, `z` model units up. */
const plate = (z: number): Part => ({
  mesh: mesh((m) => m.face([[-50, -50, z], [50, -50, z], [50, 50, z], [-50, 50, z]], [0, 0, 1], { colour: 0xffffff, rim: false })),
  at: { x: 0, y: 0, z: 0, heading: 0 },
});

describe('pictures of designs', () => {
  it('uses the flat icon only for small ones', () => {
    expect(useIcon({ fit: ICON_BELOW - 1 })).toBe(true);
    expect(useIcon({ fit: 36 })).toBe(false);
    expect(useIcon({ ppt: 8 })).toBe(true);
    expect(useIcon({ ppt: 32 })).toBe(false);
  });

  it('crops to the model with its height and shadow', () => {
    const flat = pictureBox([plate(0)]);
    expect(flat.x0).toBeCloseTo(-0.5);
    expect(flat.x1).toBeCloseTo(0.5);
    expect(flat.y1).toBeCloseTo(0.5);
    const high = pictureBox([plate(100)]);
    // Up the screen by the tilt, and the shadow falls right and down.
    expect(high.y0).toBeCloseTo(-0.5 - TILT);
    expect(high.x1).toBeGreaterThan(0.5);
    expect(high.y1).toBeGreaterThan(0.5);
    // A rotor's disc casts none.
    expect(pictureBox([{ ...plate(100), blur: true }]).x1).toBeCloseTo(0.5);
  });

  it('turns parts by their heading', () => {
    const long: Part = { mesh: mesh((m) => m.face([[0, -10, 0], [200, -10, 0], [200, 10, 0]], [0, 0, 1], { colour: 0, rim: false })), at: { x: 0, y: 0, z: 0, heading: -Math.PI / 2 } };
    expect(pictureBox([long]).y0).toBeCloseTo(-2);
    expect(pictureBox([long]).x1).toBeCloseTo(0.1);
  });

  it('keeps the ground origin where it says, and no side over the limit', () => {
    const f = frameOf({ x0: -1, y0: -2, x1: 1, y1: 1 }, 64);
    expect(f.anchorX).toBeCloseTo(f.width / 2);
    // The origin is two tiles below the top edge, inside the padding.
    expect(f.anchorY).toBeCloseTo(2 + 2 * 64);
    const big = frameOf({ x0: -3, y0: -3, x1: 3, y1: 3 }, 1000);
    expect(Math.max(big.width, big.height)).toBeLessThanOrEqual(MAX_SIDE);
    expect(big.ppt).toBeLessThan(1000);
  });

  it('fits a real model, and a building covers its footprint', () => {
    const model = buildUnitModel(HQ_CLASS.parts);
    const box = pictureBox([{ mesh: model.hull, at: { x: 0, y: 0, z: 0, heading: 0 } }]);
    expect(box.x1 - box.x0).toBeGreaterThan(2);
    expect(box.x1 - box.x0).toBeLessThan(5);
  });

  it('drops the least recently used past the number or the weight', () => {
    const few = new Lru<string>(2);
    few.set('a', '1');
    few.set('b', '2');
    expect(few.get('a')).toBe('1');
    few.set('c', '3');
    expect(few.get('b')).toBeUndefined();
    expect(few.size).toBe(2);
    const light = new Lru<string>(10, 5, (v) => v.length);
    light.set('a', 'xxx');
    light.set('b', 'xxx');
    expect(light.get('a')).toBeUndefined();
    // One too heavy by itself is still kept until the next.
    light.set('c', 'xxxxxxxx');
    expect(light.size).toBe(1);
  });

  it('gives an icon its own size at twice the px', () => {
    expect(decodeURIComponent(iconUrl(HQ_CLASS.parts, 0x3399ff, 22))).toContain('width="44" height="44"');
  });

  it('leaves the old art to a caller with no page or WebGL2', async () => {
    await expect(pictureUrl(HQ_CLASS.parts, 0, { fit: 36 })).resolves.toBeUndefined();
  });

  it('draws ghosts at the step at or above the zoom', () => {
    expect(2 ** (ghostStep(48) / 2)).toBeGreaterThanOrEqual(48);
    expect(2 ** (ghostStep(48) / 2)).toBeLessThan(48 * Math.SQRT2);
    expect(ghostStep(1000)).toBe(ghostStep(500));
  });
});
