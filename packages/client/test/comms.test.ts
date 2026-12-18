import { describe, expect, it } from 'vitest';
import { CRT_H, CRT_W, drawStatic, flicker, frameSeed, framePlan, noise } from '../src/crtStatic';
import { portraitUrl } from '../src/portraitBox';
import { commsKey, commsMs } from '../src/scene';

describe('comms logic', () => {
  it('lengths and keys', () => {
    expect(commsMs(30, 10)).toBe(3000);
    expect(commsMs(0, 10)).toBe(8000);
    expect(commsKey('Escape', {})).toBe('close');
    expect(commsKey('Enter', {})).toBe('close');
    expect(commsKey('a', {})).toBe('swallow');
    expect(commsKey('r', { ctrl: true })).toBe('pass');
  });

  it('only fetches portraits from the campaign images route (or shipped ones)', () => {
    expect(portraitUrl('mara.png', '/api/v1', 'frontier')).toBe('/api/v1/campaigns/frontier/images/mara.png');
    for (const bad of ['https://evil.example/a.png', '//evil/a.png', '../a.png', 'a/b.png', 'data:image/png;base64,AA', 'plain', '', undefined]) expect(portraitUrl(bad, '/api/v1', 'frontier')).toBeUndefined();
    expect(portraitUrl('mara.png', '/api/v1', undefined)).toBeUndefined();
  });
});

describe('CRT static', () => {
  it('draws the same frame for the same seed and a different one for the next', () => {
    const a = new Uint8ClampedArray(CRT_W * CRT_H * 4);
    const b = new Uint8ClampedArray(a.length);
    drawStatic(a, CRT_W, CRT_H, frameSeed(1, 3), 3, false);
    drawStatic(b, CRT_W, CRT_H, frameSeed(1, 3), 3, false);
    expect(Array.from(a)).toEqual(Array.from(b));
    drawStatic(b, CRT_W, CRT_H, frameSeed(1, 4), 4, false);
    expect(Array.from(a)).not.toEqual(Array.from(b));
  });

  it('is dark, opaque, has scanlines and a vignette', () => {
    const a = new Uint8ClampedArray(CRT_W * CRT_H * 4);
    drawStatic(a, CRT_W, CRT_H, 7, 0, true);
    let max = 0;
    let even = 0;
    let odd = 0;
    for (let y = 0; y < CRT_H; y++)
      for (let x = 0; x < CRT_W; x++) {
        const i = (y * CRT_W + x) * 4;
        expect(a[i + 3]).toBe(255);
        max = Math.max(max, a[i + 1]);
        if (x > 12 && x < CRT_W - 12 && y > 12 && y < CRT_H - 12) (y % 2 ? (odd += a[i + 1]) : (even += a[i + 1]));
      }
    expect(max).toBeLessThan(110);
    expect(even).toBeGreaterThan(odd);
    const centre = (CRT_H / 2) * CRT_W * 4 + (CRT_W / 2) * 4;
    expect(a[centre + 1] + a[centre - 4 + 1] + a[centre + 4 + 1]).toBeGreaterThan(a[1] + a[5] + a[9] - 1);
  });

  it('plans one still frame with Reduce motion and an animated one otherwise; flicker stays in range', () => {
    expect(framePlan(true)).toEqual({ still: true, fps: 0 });
    const p = framePlan(false);
    expect(p.still).toBe(false);
    expect(p.fps).toBeGreaterThanOrEqual(10);
    expect(p.fps).toBeLessThanOrEqual(15);
    for (let f = 0; f < 200; f++) expect(flicker(f)).toBeGreaterThanOrEqual(0.88);
    for (let f = 0; f < 200; f++) expect(flicker(f)).toBeLessThanOrEqual(1);
    const r = noise(5);
    expect(r()).toBeGreaterThanOrEqual(0);
    expect(noise(5)()).toBe(noise(5)());
  });
});
