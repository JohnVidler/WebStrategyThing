import { describe, expect, it } from 'vitest';
import { TILE, Terrain, VisionGrid, type Viewer } from '../src';

/** A map with scattered rock, so sight is blocked in places. */
function rocky(): Terrain {
  const t = new Terrain(80, 60);
  for (let i = 0; i < 90; i++) t.passable[((i * 37) % 60) * 80 + ((i * 53) % 80)] = 0;
  t.version++;
  return t;
}

const viewers: Viewer[] = [
  { x: 10.5 * TILE, y: 10.5 * TILE, r: 9 * TILE, size: 2 },
  { x: 30.5 * TILE, y: 20.5 * TILE, r: 12 * TILE, size: 0, tall: true },
  { x: 50.2 * TILE, y: 40.7 * TILE, r: 20 * TILE, size: 1, heading: 1.2, half: 0.2 },
  { x: 60.5 * TILE, y: 12.5 * TILE, r: 7 * TILE, size: 0, air: true },
];

function seenTiles(g: VisionGrid, w: number, h: number): string {
  let s = '';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) s += g.seen(x, y) ? '1' : '0';
  return s;
}

/** A fresh grid: nothing remembered, so every viewer is scanned. */
function reference(t: Terrain, vs: readonly Viewer[]): string {
  const g = new VisionGrid(t.width, t.height);
  g.begin();
  g.add(t, vs);
  return seenTiles(g, t.width, t.height);
}

describe('vision cache for stationary viewers', () => {
  it('replays the same tiles as a fresh scan, from the third look on', () => {
    const t = rocky();
    const g = new VisionGrid(t.width, t.height);
    const want = reference(t, viewers);
    for (let tick = 0; tick < 5; tick++) {
      g.begin();
      g.add(t, viewers);
      expect(seenTiles(g, t.width, t.height)).toBe(want);
    }
    expect(g.cacheReplays).toBeGreaterThanOrEqual(3 * 2); // the ground viewers replay in the last looks
  });

  it('forgets everything when the terrain changes (a building goes up)', () => {
    const t = rocky();
    const g = new VisionGrid(t.width, t.height);
    for (let tick = 0; tick < 4; tick++) {
      g.begin();
      g.add(t, viewers);
    }
    const before = g.cacheReplays;
    t.occupied[20 * 80 + 33] = 1; // a wall just beside the second viewer
    t.version++;
    g.begin();
    g.add(t, viewers);
    expect(g.cacheReplays).toBe(before); // nothing replayed: the table was dropped
    expect(seenTiles(g, t.width, t.height)).toBe(reference(t, viewers));
  });

  it('a viewer that moves is scanned afresh and still matches', () => {
    const t = rocky();
    const g = new VisionGrid(t.width, t.height);
    for (let tick = 0; tick < 6; tick++) {
      const moving: Viewer[] = [...viewers, { x: (20 + tick * 0.4) * TILE, y: 30 * TILE, r: 10 * TILE }];
      g.begin();
      g.add(t, moving);
      expect(seenTiles(g, t.width, t.height)).toBe(reference(t, moving));
    }
  });

  it('is skipped while smoke is up, and matches the uncached result', () => {
    const t = rocky();
    const g = new VisionGrid(t.width, t.height);
    for (let tick = 0; tick < 4; tick++) {
      g.begin();
      g.add(t, viewers);
    }
    g.setSmoke([32, 20, 3]);
    const replays = g.cacheReplays;
    g.begin();
    g.add(t, viewers);
    expect(g.cacheReplays).toBe(replays);
    const fresh = new VisionGrid(t.width, t.height);
    fresh.setSmoke([32, 20, 3]);
    fresh.begin();
    fresh.add(t, viewers);
    expect(seenTiles(g, t.width, t.height)).toBe(seenTiles(fresh, t.width, t.height));
  });
});
