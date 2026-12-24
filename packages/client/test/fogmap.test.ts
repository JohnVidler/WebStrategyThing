import { describe, expect, it } from 'vitest';
import {
  FOG_DEEP_ALPHA,
  FOG_DEEP_FALLOFF,
  FOG_DEEP_START,
  FOG_SEEN_ALPHA,
  FOG_UNSEEN_ALPHA,
  MIST_FOG_COLOUR,
  fogDarkness,
  fogFieldImage,
  fogImage,
  fogScale,
} from '../src/fogmap';

const S = 4;
/** Renders at S pixels per tile; `alpha(x, y)` takes tile coordinates (the centre of the tile). */
function render(vision: Uint8Array, w: number, h: number, mist = 0, scale = S) {
  const out = new Uint8ClampedArray(w * scale * h * scale * 4);
  fogImage(vision, w, h, out, mist, scale);
  const W = w * scale;
  return {
    out,
    px: (x: number, y: number): number => out[(y * W + x) * 4 + 3] / 255,
    tile: (x: number, y: number): number => out[((y * scale + scale / 2) * W + x * scale + scale / 2) * 4 + 3] / 255,
  };
}

describe('fog image', () => {
  it('is clear in view, dimmed where seen before and dark where never seen', () => {
    expect(fogDarkness(2)).toBe(0);
    expect(fogDarkness(1)).toBe(FOG_SEEN_ALPHA);
    expect(fogDarkness(0)).toBe(FOG_UNSEEN_ALPHA);
    const w = 9;
    expect(render(new Uint8Array(w * w).fill(2), w, w).tile(4, 4)).toBe(0);
    const seen = render(new Uint8Array(w * w).fill(1), w, w);
    expect(seen.tile(4, 4)).toBeCloseTo(FOG_SEEN_ALPHA, 2);
    expect(seen.px(0, 0)).toBeCloseTo(FOG_SEEN_ALPHA, 2); // the border does not fade
    const unseen = render(new Uint8Array(w * w).fill(0), w, w);
    expect(unseen.px(0, 0)).toBeCloseTo(FOG_DEEP_ALPHA, 2);
    expect(unseen.tile(4, 4)).toBeCloseTo(FOG_DEEP_ALPHA, 2); // nothing known anywhere: as dark as it goes
  });

  it('has a strong contrast between what is in view and what is dimmed', () => {
    expect(FOG_SEEN_ALPHA).toBeGreaterThanOrEqual(0.5);
    expect(FOG_UNSEEN_ALPHA).toBeGreaterThanOrEqual(0.85);
  });

  it('cuts a crisp edge: the change from clear to dimmed happens within about a tile', () => {
    const w = 16;
    const vision = new Uint8Array(w * w).fill(1);
    for (let y = 0; y < w; y++) for (let x = 0; x < 8; x++) vision[y * w + x] = 2; // the left half is in view
    const r = render(vision, w, w);
    const y = 8 * S + 1;
    const row = Array.from({ length: w * S }, (_, x) => r.px(x, y));
    expect(row[3 * S]).toBe(0);
    expect(row[13 * S]).toBeCloseTo(FOG_SEEN_ALPHA, 1);
    // From the last fully clear pixel to the first fully dimmed one is at most a tile: crisp, but not a one-pixel step.
    const lastClear = row.lastIndexOf(0, 8 * S + S);
    const firstDim = row.findIndex((a, x) => x > lastClear && a >= FOG_SEEN_ALPHA - 0.02);
    expect(firstDim - lastClear).toBeGreaterThanOrEqual(1);
    expect(firstDim - lastClear).toBeLessThanOrEqual(S);
    // Nothing in view is dimmed, and the edge sits where the view ends (between tile 7 and tile 8).
    expect(row[7 * S]).toBe(0);
    expect(row[9 * S]).toBeGreaterThan(FOG_SEEN_ALPHA * 0.8);
  });

  it('draws a darker rim just outside the edge than further out', () => {
    const w = 20;
    const vision = new Uint8Array(w * w).fill(1);
    for (let y = 0; y < w; y++) for (let x = 0; x < 8; x++) vision[y * w + x] = 2;
    const r = render(vision, w, w);
    const y = 10 * S + 1;
    let peak = 0;
    for (let x = 8 * S - S; x < 8 * S + 2 * S; x++) peak = Math.max(peak, r.px(x, y));
    expect(peak).toBeGreaterThan(FOG_SEEN_ALPHA + 0.03);
    expect(r.px(16 * S, y)).toBeCloseTo(FOG_SEEN_ALPHA, 2);
  });

  it('keeps the edge of a diagonal view smooth rather than stepping tile by tile', () => {
    const w = 24;
    const vision = new Uint8Array(w * w).fill(0);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if (x + y < w) vision[y * w + x] = 2;
    const r = render(vision, w, w);
    // Walk along the contour (x + y = w tiles): the edge pixel moves one step at a time, never jumping a tile.
    let last = -1;
    for (let py = 2 * S; py < (w - 2) * S; py++) {
      let edge = -1;
      for (let px = 0; px < w * S; px++) if (r.px(px, py) > 0.3) { edge = px; break; }
      if (last >= 0) expect(Math.abs(edge - last)).toBeLessThanOrEqual(2);
      last = edge;
    }
  });

  it('picks a sensible picture size', () => {
    expect(fogScale(128, 128)).toBe(4);
    expect(fogScale(160, 160)).toBe(3);
    expect(fogScale(256, 256)).toBe(2);
    expect(fogScale(1000, 1000)).toBe(2);
    expect(fogScale(8, 8)).toBe(4);
  });

  it('redraws a big map quickly', () => {
    const w = 160;
    const vision = new Uint8Array(w * w).fill(0);
    for (let y = 40; y < 100; y++) for (let x = 30; x < 110; x++) vision[y * w + x] = y % 7 === 0 ? 1 : 2;
    const scale = fogScale(w, w);
    const out = new Uint8ClampedArray(w * scale * w * scale * 4);
    fogImage(vision, w, w, out, 0, scale); // warm up
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) fogImage(vision, w, w, out, 0, scale);
    const each = (performance.now() - t0) / 10;
    console.log(`fog redraw ${w}x${w} at scale ${scale}: ${each.toFixed(1)} ms`);
    expect(each).toBeLessThan(60);
  });
});

describe('fog in mist', () => {
  const w = 14;
  const vision = new Uint8Array(w * w).fill(0);
  for (let y = 0; y < w; y++) for (let x = 0; x < 7; x++) vision[y * w + x] = 2;

  it('turns pale grey-white instead of near black', () => {
    const clear = render(vision, w, w, 0).out;
    const misty = render(vision, w, w, 1).out;
    expect(misty[0]).toBeGreaterThan(clear[0] + 100);
    expect(misty[1]).toBeGreaterThan(clear[1] + 100);
    expect([misty[0], misty[1], misty[2]]).toEqual([...MIST_FOG_COLOUR]);
    expect(render(vision, w, w, 0.5).out[0]).toBeGreaterThan(clear[0]);
    expect(render(vision, w, w, 0.5).out[0]).toBeLessThan(misty[0]);
  });

  it('fades over a wider band than in clear air, still reaching full dark far from the edge', () => {
    const band = (mist: number): number => {
      const r = render(vision, w, w, mist);
      let n = 0;
      for (let x = 0; x < w * S; x++) {
        const a = r.px(x, 7 * S);
        if (a > 0.02 && a < FOG_UNSEEN_ALPHA - 0.02) n++;
      }
      return n;
    };
    expect(band(1)).toBeGreaterThan(band(0));
    expect(render(vision, w, w, 1).tile(13, 7)).toBeGreaterThanOrEqual(FOG_UNSEEN_ALPHA - 0.1);
  });
});

describe('deep fog', () => {
  it('darkens never-seen ground the further it is from known ground, up to the deepest level', () => {
    const w = 60;
    const vision = new Uint8Array(w * 3).fill(0);
    vision[1 * w + 0] = 1; // only the far left of the middle row was ever seen
    const r = render(vision, w, 3, 0, 2);
    const a = (x: number): number => r.tile(x, 1);
    expect(a(FOG_DEEP_START + 1)).toBeLessThan(a(FOG_DEEP_START + 1 + FOG_DEEP_FALLOFF / 2));
    expect(a(FOG_DEEP_START + 1 + FOG_DEEP_FALLOFF / 2)).toBeLessThan(a(w - 1));
    expect(a(w - 1)).toBeCloseTo(FOG_DEEP_ALPHA, 1);
  });
});

describe('fog field picture', () => {
  it('holds in view, seen and never-seen darkness in the red, green and blue channels', () => {
    const w = 12;
    const vision = new Uint8Array(w * w).fill(0);
    for (let y = 0; y < w; y++) for (let x = 0; x < 5; x++) vision[y * w + x] = 2;
    for (let y = 0; y < w; y++) for (let x = 5; x < 8; x++) vision[y * w + x] = 1;
    const out = new Uint8ClampedArray(w * w * 4);
    fogFieldImage(vision, w, w, out);
    const at = (x: number, c: number): number => out[(6 * w + x) * 4 + c];
    expect(at(1, 0)).toBeGreaterThan(240); // in view
    expect(at(10, 0)).toBeLessThan(15);
    expect(at(6, 1)).toBeGreaterThan(200); // seen
    expect(at(11, 1)).toBeLessThan(40);
    expect(at(11, 2)).toBeGreaterThanOrEqual(Math.round(FOG_UNSEEN_ALPHA * 255) - 1);
    expect(at(3, 3)).toBe(255);
  });
});
