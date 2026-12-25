import { describe, expect, it } from 'vitest';
import { Terrain } from '@wst/engine';
import { boxToTile, fitMap, fogBrightness, groundRgb, radarReach } from '../src/minimap';

describe('minimap', () => {
  it('keeps the map shape inside a square box, centred', () => {
    const wide = fitMap(200, 200, 100, 50);
    expect(wide.w).toBe(200);
    expect(wide.h).toBe(100);
    expect(wide.x).toBe(0);
    expect(wide.y).toBe(50);
    expect(wide.scale).toBe(2);
    const tall = fitMap(200, 200, 40, 80);
    expect(tall.h).toBe(200);
    expect(tall.x).toBe(50);
  });

  it('turns a click into a tile, clamped to the map', () => {
    const fit = fitMap(200, 200, 100, 50);
    expect(boxToTile(fit, 100, 50, 100, 100)).toEqual({ x: 50, y: 25 });
    expect(boxToTile(fit, 100, 50, -20, 0)).toEqual({ x: 0, y: 0 });
    expect(boxToTile(fit, 100, 50, 999, 999)).toEqual({ x: 100, y: 50 });
  });

  it('dims ground by what the player knows', () => {
    expect(fogBrightness(2)).toBe(1);
    expect(fogBrightness(1)).toBeLessThan(1);
    expect(fogBrightness(0)).toBeLessThan(fogBrightness(1));
  });

  it('reaches as far as the energy a pulse can spend allows', () => {
    expect(radarReach(800)).toBe(32);
  });

  it('colours ground, rock and liquid differently', () => {
    const t = new Terrain(3, 1);
    t.passable[1] = 0;
    t.heights[1] = 3;
    t.depth[2] = 2;
    const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
    groundRgb(t, 0, a);
    groundRgb(t, 1, b);
    groundRgb(t, 2, c);
    expect(c[2]).toBeGreaterThan(c[0]);
    expect(b[0]).toBeGreaterThan(a[0]);
  });
});
