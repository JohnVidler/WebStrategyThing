import { describe, expect, it } from 'vitest';
import { STRIDE, MeshBuilder, inset } from '../src/mothership/builder';
import { BEACON_CYCLE_S, beaconLevel, choosePass, openOn, passSpan, placeShip, shipScale } from '../src/mothership/flight';
import { SHIP_BOW, SHIP_HALF_BEAM, SHIP_PARTS, SHIP_STERN, buildMothership } from '../src/mothership/model';

/** Counts separate flashes over some seconds of a beacon. */
function flashes(delay: number, seconds: number): number[] {
  const starts: number[] = [];
  let lit = false;
  for (let ms = 0; ms < seconds * 1000; ms += 5) {
    const on = beaconLevel(ms / 1000, delay) > 0;
    if (on && !lit) starts.push(ms / 1000);
    lit = on;
  }
  return starts;
}

describe('mothership beacons', () => {
  it('flash twice, then stay dark for far longer than the gap between the two', () => {
    const at = flashes(0.5, BEACON_CYCLE_S * 3);
    expect(at).toHaveLength(6);
    expect(at[1] - at[0]).toBeLessThan(0.4);
    expect(at[2] - at[1]).toBeGreaterThan(2.5);
    expect(at[2] - at[0]).toBeCloseTo(BEACON_CYCLE_S, 1);
  });

  it('sit at both sides, the bow and the stern', () => {
    const { beacons } = buildMothership();
    const xs = beacons.map((b) => b.at[0]), ys = beacons.map((b) => b.at[1]);
    expect(Math.max(...xs)).toBeGreaterThan(3000);
    expect(Math.min(...xs)).toBeLessThan(-2800);
    expect(Math.max(...ys)).toBeGreaterThan(700);
    expect(Math.min(...ys)).toBeLessThan(-700);
  });
});

/** Random numbers that follow a fixed list, round and round. */
const fixed = (...list: number[]): (() => number) => {
  let i = 0;
  return () => list[i++ % list.length];
};

describe('mothership views', () => {
  it('starts and ends with the whole ship off the screen, for any window and heading', () => {
    for (const [w, h] of [[1920, 1080], [900, 800], [3440, 1440], [800, 1400]]) {
      for (const a of [0, 0.3, 0.6, 0.99]) {
        for (const b of [0, 0.4, 0.6, 0.99]) {
          const pass = choosePass(fixed(a, b, 0.7, 0.2));
          const { from, to } = passSpan(pass, w, h);
          const s = shipScale(w, h) * pass.zoom;
          const c = Math.cos(pass.heading), d = Math.sin(pass.heading);
          // Sample the outline of the ship's box; none of it may lie inside the screen.
          const showing = (along: number): boolean => {
            const at = placeShip(pass, along, h);
            for (let i = 0; i <= 60; i++) {
              for (let j = -4; j <= 4; j++) {
                const x = (SHIP_STERN + ((SHIP_BOW - SHIP_STERN) * i) / 60) * s, y = ((SHIP_HALF_BEAM * j) / 4) * s;
                if (Math.abs(at.x + x * c - y * d) < w / 2 && Math.abs(at.y + x * d + y * c) < h / 2) return true;
              }
            }
            return false;
          };
          expect(showing(from)).toBe(false);
          expect(showing(to)).toBe(false);
          expect(showing(0)).toBe(true);
        }
      }
    }
  });
});

describe('an escort view', () => {
  it('opens with the ship in the picture and keeps it there for a while, overtaking or not', () => {
    for (const overtaking of [0, 0.9]) {
      for (const a of [0, 0.5, 0.99]) {
        const pass = choosePass(fixed(a, a, a, a, overtaking, a, 1 - a));
        expect(pass.speed < 0).toBe(overtaking < 0.35);
        for (const sight of Object.values(SHIP_PARTS)) {
          const { from, to } = passSpan(pass, 1920, 1080);
          const at = openOn(pass, sight, 1920, 1080);
          for (const t of [0, 9, 15]) {
            expect(at + pass.speed * t).toBeGreaterThan(from);
            expect(at + pass.speed * t).toBeLessThan(to);
          }
        }
      }
    }
  });
});

describe('mothership mesh', () => {
  it('is the same ship every time, inside its stated bounds, and small enough to draw cheaply', () => {
    const a = buildMothership(), b = buildMothership();
    expect(a.vertices.every((v, i) => v === b.vertices[i])).toBe(true);
    expect(a.vertices.byteLength).toBe(a.count * STRIDE);
    expect(a.count / 3).toBeLessThan(80_000);
    const view = new DataView(a.vertices.buffer, a.vertices.byteOffset);
    let bad = 0;
    for (let i = 0; i < a.count; i++) {
      const [x, y, z] = [0, 4, 8].map((o) => view.getFloat32(i * STRIDE + o, true));
      if (!(x >= SHIP_STERN && x <= SHIP_BOW && Math.abs(y) <= SHIP_HALF_BEAM && Math.abs(z) < 600)) bad++;
    }
    expect(bad).toBe(0);
  });

  it('faces every wall of a block outwards, whichever way round its outline runs', () => {
    for (const outline of [[[0, 0], [10, 0], [10, 10], [0, 10]], [[0, 10], [10, 10], [10, 0], [0, 0]]] as [number, number][][]) {
      const m = new MeshBuilder();
      m.prism(outline, 0, 10, { colour: 0xffffff, chamfer: 2 });
      const v = m.finish();
      const view = new DataView(v.buffer, v.byteOffset);
      for (let i = 0; i < m.count; i++) {
        const at = [0, 4, 8].map((o) => view.getFloat32(i * STRIDE + o, true) - 5);
        const n = [12, 13, 14].map((o) => view.getInt8(i * STRIDE + o) / 127);
        expect(at[0] * n[0] + at[1] * n[1] + at[2] * n[2]).toBeGreaterThan(0);
      }
      expect(inset(outline, 2).map((p) => [Math.min(p[0], 10 - p[0]), Math.min(p[1], 10 - p[1])]).flat().every((d) => Math.abs(d - 2) < 1e-9)).toBe(true);
    }
  });
});
