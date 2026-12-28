import { describe, expect, it } from 'vitest';
import { LIGHT_HALF_ANGLE, TILE, Terrain, VisionGrid, WEAPON_CONE_HALF_ANGLE, type Viewer } from '../src';

/*
 * Which tiles a wedge covers is worked out from the heading's sine and cosine. It must be the same set as the angle
 * test it replaced gave. A flying viewer marks every tile in reach through that test, so it shows exactly that.
 */

/** The test as it was: the angle between the tile and the heading, by way of four trigonometric calls. */
function wanted(v: Viewer, x: number, y: number): boolean {
  const dx = x + 0.5 - v.x / TILE;
  const dy = y + 0.5 - v.y / TILE;
  const d2 = dx * dx + dy * dy;
  const rt = v.r / TILE;
  if (d2 > rt * rt) return false;
  if (d2 <= 2) return true;
  const a = Math.atan2(dy, dx);
  const diff = Math.abs(Math.atan2(Math.sin(a - v.heading!), Math.cos(a - v.heading!)));
  return diff <= v.half! + 0.75 / Math.sqrt(d2);
}

describe('wedges of sight', () => {
  it('cover the same tiles for every heading', () => {
    const size = 48;
    const terrain = new Terrain(size, size);
    const grid = new VisionGrid(size, size);
    const wrong: string[] = [];
    // Centred on a tile, on a corner (where many tiles sit at round angles) and off both.
    for (const [ox, oy] of [[24.5, 24.5], [24, 24], [24.3, 23.8]]) {
      for (const half of [WEAPON_CONE_HALF_ANGLE, LIGHT_HALF_ANGLE, Math.PI / 4]) {
        for (let h = 0; h < 256; h++) {
          const v: Viewer = { x: ox * TILE, y: oy * TILE, r: 20 * TILE, air: true, heading: (h / 256) * Math.PI * 2, half };
          grid.begin();
          grid.add(terrain, [v]);
          for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (grid.seen(x, y) !== wanted(v, x, y)) wrong.push(`${ox},${oy} heading ${h} half ${half}: ${x},${y}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});
