import { describe, expect, it } from 'vitest';
import { STRIDE, MeshBuilder, inset } from '../src/mothership/builder';
import { BASE_ZOOM, BEACON_CYCLE_S, ZOOM_LOCK_S, ZOOM_STOPS, ZOOM_TOTAL_S, approach, beaconLevel, centred, choosePass, nextZoom, panAt, passSpan, placeShip, shipScale, weldLevel, zoomAt } from '../src/mothership/flight';
import { PLUME_END, podNumber, POD_BAYS, SHIP_BOW, SHIP_HALF_BEAM, SHIP_STERN, buildMothership } from '../src/mothership/model';
import { POD_LEN, POD_TALL, POD_WID, buildDropPod } from '../src/mothership/pod';
import { groupsOf, piecesOf, type Piece } from './shipPieces';
import { SPIN_HALF_LENGTH, SPIN_RADIUS, SPIN_X, buildSpinner } from '../src/mothership/spinner';
import { POD_FLIGHT_S, podAt, seenAt } from '../src/mothership/podFlight';
import { SEARCH_FRAME, SIGHTS, planSearch, searchAt } from '../src/mothership/search';
import { MOST_CRAFT } from '../src/mothership/shaders';
import { chooseWing, nearness, placeWing, viewCentre, wingReach } from '../src/mothership/wing';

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
          const zoom = ZOOM_STOPS[Math.floor(b * ZOOM_STOPS.length)];
          const { from, to } = passSpan(pass, w, h, zoom);
          const s = shipScale(w, h) * zoom;
          const c = Math.cos(pass.heading), d = Math.sin(pass.heading);
          // Sample the outline of the ship's box; none of it may lie inside the screen.
          const showing = (along: number): boolean => {
            const at = placeShip(pass, along, h, zoom);
            for (let i = 0; i <= 60; i++) {
              for (let j = -4; j <= 4; j++) {
                const x = (PLUME_END + ((SHIP_BOW - PLUME_END) * i) / 60) * s, y = ((SHIP_HALF_BEAM * j) / 4) * s;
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

describe('a crossing', () => {
  it('starts with the ship out of sight and brings it in on time, always bow first', () => {
    for (const r of [0, 0.3, 0.6, 0.9]) {
      const pass = choosePass(fixed(r, 0.5, 0.7, 0.5, r));
      expect(pass.speed).toBeGreaterThan(0);
      const { from, to } = passSpan(pass, 1920, 1080, BASE_ZOOM);
      const inside = (at: number): boolean => at > from && at < to;
      const at = approach(pass, 1920, 1080, BASE_ZOOM, 5);
      expect(inside(at)).toBe(false);
      expect(inside(at + pass.speed * 4.9)).toBe(false);
      expect(inside(at + pass.speed * 5.1)).toBe(true);
      expect(centred(pass, at, 1920, 1080, 5)).toBe(false);
      expect(centred(pass, 0, 1920, 1080, 5)).toBe(true);
    }
  });
});

describe('the camera zoom', () => {
  it('holds while the frame locks on, then moves one way only and ends exactly on the new stop', () => {
    for (const [from, to] of [[0.8, 1.3], [1.3, 0.56]]) {
      expect(zoomAt(ZOOM_LOCK_S, from, to)).toBeCloseTo(from, 9);
      let before = from;
      for (let t = 0; t <= ZOOM_TOTAL_S; t += 0.02) {
        const z = zoomAt(t, from, to);
        expect((z - before) * Math.sign(to - from)).toBeGreaterThanOrEqual(-1e-9);
        before = z;
      }
      expect(zoomAt(ZOOM_TOTAL_S, from, to)).toBeCloseTo(to, 9);
    }
  });

  it('always goes to another stop', () => {
    for (const stop of ZOOM_STOPS) for (const r of [0, 0.5, 0.99]) expect(nextZoom(stop, () => r)).not.toBe(stop);
  });
});

describe('the search before a zoom', () => {
  const w = 1600, h = 900, share = 0.54;
  /** The ship's middle 40 px a second to the right, seen flat. */
  const see = ([x, y]: readonly number[], seconds: number) => ({ x: (x - 2100) * 0.8 + 40 * seconds, y: y * 0.8 });
  /** A repeatable spread of random numbers. */
  const dice = (seed: number): (() => number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  it('looks at different things in turn, all of the frame on the screen, and settles off the middle on something worth it', () => {
    const settled = new Set<string>();
    for (let seed = 1; seed < 200; seed++) {
      const search = planSearch(dice(seed * 7919), see, w, h, share, ([x]) => x < 2500);
      if (!search) continue;
      settled.add(search.name);
      const { looks, hops, lasts } = search;
      expect(looks.length).toBeGreaterThanOrEqual(2);
      expect(new Set(looks).size).toBe(looks.length);
      expect(hops).toHaveLength(looks.length);
      expect(hops[0]).toBe(0);
      expect(lasts).toBeLessThan(7);
      looks.forEach((at, i) => {
        const { x, y } = see(at, hops[i]);
        expect(Math.abs(x) + (share * SEARCH_FRAME * w) / 2).toBeLessThanOrEqual(w / 2 + 1e-6);
        expect(Math.abs(y) + (share * SEARCH_FRAME * h) / 2).toBeLessThanOrEqual(h / 2 + 1e-6);
      });
      const target = looks[looks.length - 1];
      expect(target[0]).toBeLessThan(2500);
      const end = see(target, lasts);
      expect(Math.hypot(end.x, end.y)).toBeGreaterThan(80);
    }
    expect(settled.size).toBeGreaterThan(2);
  });

  it('gives up when nothing is worth it', () => {
    expect(planSearch(dice(5), see, w, h, share, () => false)).toBeUndefined();
  });

  it('moves the frame without jumps and rests on the last look', () => {
    const search = { looks: SIGHTS.slice(0, 3).map((s) => s.at), hops: [0, 1, 2.1], lasts: 3.4, name: '' };
    const place = (t: number): number => {
      const { from, to, p } = searchAt(search, t);
      return from + (to - from) * p;
    };
    let before = 0;
    for (let t = 0; t <= 6; t += 0.01) {
      expect(place(t) - before).toBeGreaterThanOrEqual(-1e-9);
      expect(place(t) - before).toBeLessThan(0.06);
      before = place(t);
    }
    expect(place(search.lasts)).toBe(2);
  });

  it('moves the camera sideways in step with the lens, so one spot of the picture stays still', () => {
    for (const [from, to] of [[0.56, 1.3], [0.8, 1.3], [1.3, 0.56]]) {
      expect(panAt(from, from, to)).toBeCloseTo(0, 9);
      expect(panAt(to, from, to)).toBeCloseTo(1, 9);
      // The still spot, for a camera that ends up looking 300 px to the side.
      const spot = 300 / (1 - from / to);
      for (let t = 0; t <= ZOOM_TOTAL_S; t += 0.1) {
        const z = zoomAt(t, from, to);
        expect((spot - 300 * panAt(z, from, to)) * z).toBeCloseTo(spot * from, 6);
      }
    }
  });
});

describe('a welder', () => {
  it('works in spells with pauses between, and never shines brighter than its full power', () => {
    let on = 0;
    for (let t = 0; t < 80; t += 0.05) {
      const level = weldLevel(t, 1.3);
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(1);
      if (level > 0) on++;
    }
    expect(on / 1600).toBeGreaterThan(0.3);
    expect(on / 1600).toBeLessThan(0.7);
  });
});

describe('fighters going by', () => {
  const pass = choosePass(fixed(0.2, 0.5, 0.7, 0.9, 0.5, 0.5));
  it('fly clear of the ship, above it or below it, and look larger the higher they are', () => {
    for (const above of [true, false]) {
      for (const r of [0, 0.3, 0.7, 0.99]) {
        const wing = chooseWing(() => r, above, 1);
        expect(wing.slots.length).toBeLessThanOrEqual(MOST_CRAFT);
        for (const craft of placeWing(wing, [0, 0], 0, 1080, 0.8, r * 50, [])) {
          expect(above ? craft.z > 330 : craft.z < -300).toBe(true);
          expect(Math.abs(craft.z)).toBeLessThan(1500);
        }
        expect(nearness(wing.height) > 1.25).toBe(above);
        expect(nearness(wing.height) < 0.85).toBe(!above);
      }
    }
  });

  it('start and end off the screen', () => {
    for (const above of [true, false]) {
      for (const r of [0, 0.3, 0.7, 0.99]) {
        const wing = chooseWing(() => r, above, -1);
        const scale = shipScale(1920, 1080) * BASE_ZOOM;
        const at = placeShip(pass, 200, 1080, BASE_ZOOM);
        const from = viewCentre(at, pass.heading, scale);
        const far = wingReach(wing, pass, 1920, 1080, scale);
        const showing = (along: number): boolean => placeWing(wing, from, along, 1080, scale, 3, []).some(({ x, y, z }) => {
          const c = Math.cos(pass.heading), s = Math.sin(pass.heading), near = nearness(z);
          const sx = ((x * c - y * s) * scale + at.x) * near, sy = ((x * s + y * c) * scale + at.y) * near;
          return Math.abs(sx) < 960 + 40 && Math.abs(sy) < 540 + 40;
        });
        expect(showing(-far)).toBe(false);
        expect(showing(far)).toBe(false);
        expect(showing(0)).toBe(true);
      }
    }
  });
});

describe('a pod leaving the mothership', () => {
  it('starts clamped in its cradle and drops clear below the ship before it moves sideways, then goes far out and down', () => {
    expect(POD_BAYS.length).toBeGreaterThan(2);
    for (const bay of POD_BAYS) {
      const rest = podAt(bay, 0);
      expect([rest.x, rest.y, rest.z]).toEqual([...bay.at]);
      expect(rest.engines).toBe(0);
      expect(rest.jets!.slice(1).every((j) => j === 0)).toBe(true);
      let z = rest.z;
      for (let t = 0; t <= POD_FLIGHT_S; t += 0.05) {
        const pod = podAt(bay, t);
        expect(pod.z).toBeLessThanOrEqual(z);
        z = pod.z;
        // Still level with the cradle: it may not have moved towards its neighbours yet.
        if (pod.z > bay.at[2] - POD_TALL) expect(Math.hypot(pod.x - bay.at[0], pod.y - bay.at[1])).toBeLessThan(1);
        expect((pod.y - bay.at[1]) * bay.side).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('is off the screen by the end of its flight at every zoom, and small by then', () => {
    for (const [w, h] of [[1920, 1080], [1280, 800], [3440, 1440]]) {
      for (const a of [0, 0.3, 0.6, 0.99]) {
        const pass = choosePass(fixed(a, 0.9, 0.7, 0.2, 0.9));
        for (const zoom of ZOOM_STOPS) {
          for (const bay of POD_BAYS) {
            const scale = shipScale(w, h) * zoom;
            // The cradle in the middle of the screen: the longest way out.
            const at = placeShip(pass, -bay.at[0] * shipScale(w, h), h, zoom);
            const seen = seenAt(podAt(bay, POD_FLIGHT_S), at, pass.heading, scale);
            const room = 200 * scale * seen.near;
            expect(Math.abs(seen.x) > w / 2 + room || Math.abs(seen.y) > h / 2 + room).toBe(true);
            expect(seen.near).toBeLessThan(0.4);
          }
        }
      }
    }
  });
});

describe('the way out of a cradle', () => {
  it('is clear: nothing of the ship lies across or under the place of a pod that has gone', () => {
    const ship = piecesOf(buildMothership);
    for (const { at: [x, y, z] } of POD_BAYS) {
      // A pod only goes down from here (and comes up the same way), so each part of it sweeps what lies under that part:
      // the corner housings from the lugs on the roof, the wider thruster bells from the underside.
      const sweeps = [[13, z + POD_TALL / 2 + 11], [15, z - POD_TALL / 2 - 6]];
      const inTheWay = ship.filter((p) => sweeps.some(([out, top]) => {
        const half = [POD_LEN / 2 + out, POD_WID / 2 + out];
        return p.min[0] < x + half[0] && p.max[0] > x - half[0] && p.min[1] < y + half[1] && p.max[1] > y - half[1] && p.min[2] < top;
      }));
      expect(inTheWay.map((p) => `${p.kind} ${p.min.map(Math.round)} to ${p.max.map(Math.round)}`)).toEqual([]);
    }
  });
});

describe('the spin habitat', () => {
  /** Nearest a box round a piece comes to the axis the habitat turns about, and the farthest of its points. */
  const fromAxis = ({ min, max, points }: Piece): [number, number] => [
    Math.hypot(...[1, 2].map((i) => Math.max(0, min[i], -max[i]))),
    Math.max(...points.map((p) => Math.hypot(p[1], p[2]))),
  ];

  it('has room to turn all the way round', () => {
    const ship = piecesOf(buildMothership);
    const within = (half: number, inner: number): string[] => ship
      .filter((p) => p.min[0] < SPIN_X + half && p.max[0] > SPIN_X - half)
      .filter((p) => fromAxis(p)[1] > inner && fromAxis(p)[0] < SPIN_RADIUS + 10)
      .map((p) => `${p.kind} ${p.min.map(Math.round)} to ${p.max.map(Math.round)}`);
    // Where the spokes and stays sweep, only the trunk they ride on; under the modules' ends, only what is well inside them.
    expect(within(SPIN_HALF_LENGTH - 24, 150)).toEqual([]);
    expect(within(SPIN_HALF_LENGTH + 18, 360)).toEqual([]);
  });

  it('is held on by its bearing, and the whole ship stays cheap to draw with it', () => {
    const [, ...loose] = groupsOf(piecesOf(() => [buildMothership(), buildSpinner()]));
    expect(loose).toEqual([]);
    expect((buildMothership().count + buildSpinner().count) / 3).toBeLessThan(80_000);
  });
});

describe('a damaged pod coming home', () => {
  it('wallows on the way, but goes into its cradle as straight as any other', () => {
    for (const bay of POD_BAYS) {
      expect([podAt(bay, 0, true).x, podAt(bay, 0, true).y, podAt(bay, 0, true).z]).toEqual([...bay.at]);
      let strayed = 0;
      for (let t = 0; t <= POD_FLIGHT_S; t += 0.05) {
        const pod = podAt(bay, t, true), sound = podAt(bay, t);
        expect(pod.kind).toBe('wreck');
        expect(pod.z).toBeLessThanOrEqual(bay.at[2]);
        // Its roof below the underside of its neighbours before it may stray from the sound pod's course.
        if (pod.z > bay.at[2] - POD_TALL - 36) expect(Math.hypot(pod.x - sound.x, pod.y - sound.y, pod.roll - sound.roll, pod.heading - sound.heading)).toBeLessThan(0.01);
        strayed = Math.max(strayed, Math.hypot(pod.x - sound.x, pod.y - sound.y));
      }
      expect(strayed).toBeGreaterThan(40);
    }
  });

  it('shows its damage with everything still held on, and flames under it as under a sound one', () => {
    const [, ...loose] = groupsOf(piecesOf(() => buildDropPod({ damaged: true })));
    expect(loose).toEqual([]);
    expect(buildDropPod({ damaged: true }).count).toBeGreaterThan(buildDropPod().count);
    for (const damaged of [false, true]) expect(buildDropPod({ flames: true, damaged }).glows.filter((g) => g.down)).toHaveLength(4);
  });
});

describe('the drop pod', () => {
  it('is the same mesh clamped to the ship as in flight, and rests there unlit', () => {
    const one = piecesOf(buildDropPod), ship = piecesOf(buildMothership);
    const key = (kind: string, p: readonly (readonly number[])[], x: number, y: number, z: number): string => `${kind} ${p.map((q) => [q[0] - x, q[1] - y, q[2] - z].map((v) => Math.round(v * 5)).join()).join(' ')}`;
    const all = new Set(ship.map((p) => key(p.kind, p.points, 0, 0, 0)));
    // The neighbour of the first empty cradle, one station forward.
    const [x, y, z] = POD_BAYS[0].at;
    const missing = one.filter((p) => !all.has(key(p.kind, p.points, -(x + 320), -y, -z)));
    expect(missing).toEqual([]);
    const { brightness, lamps, clear, engines } = podAt(POD_BAYS[0], 0);
    expect([brightness, lamps, clear, engines]).toEqual([1, 0, 0, 0]);
  });

  it('carries its cradle\'s number, painted as on the pods still clamped, and no two cradles share one', () => {
    const all = [0, 1].flatMap((row) => [-1, 1].flatMap((side) => Array.from({ length: 8 }, (_, i) => podNumber(row, side, i))));
    expect(all.sort((a, b) => a - b)).toEqual(Array.from({ length: 32 }, (_, i) => i + 1));
    const key = (p: readonly (readonly number[])[], x: number, y: number, z: number): string => p.map((q) => [q[0] - x, q[1] - y, q[2] - z].map((v) => Math.round(v * 5)).join()).join(' ');
    const ship = new Set(piecesOf(buildMothership).map((p) => key(p.points, 0, 0, 0)));
    // The pod one station forward of the first empty cradle.
    const { at: [x, y, z], number } = POD_BAYS[0];
    const one = piecesOf(() => buildDropPod({ number: number - 4 }));
    expect(one.filter((p) => !ship.has(key(p.points, -(x + 320), -y, -z)))).toEqual([]);
  });

  it('is a small mesh of its own, no bigger than its shadow picture covers, with a thruster and a lamp on each corner', () => {
    const pod = buildDropPod();
    expect(pod.count / 3).toBeLessThan(5000);
    expect(pod.beacons).toHaveLength(4);
    expect(pod.glows.filter((g) => g.engine)).toHaveLength(4);
    const view = new DataView(pod.vertices.buffer, pod.vertices.byteOffset);
    let far = 0;
    for (let i = 0; i < pod.count; i++) far = Math.max(far, Math.hypot(...[0, 4, 8].map((o) => view.getFloat32(i * STRIDE + o, true))));
    expect(far).toBeLessThan(200);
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

  it('is all in one piece: nothing floats beside the hull', () => {
    for (const build of [buildMothership, buildDropPod]) {
      const [, ...loose] = groupsOf(piecesOf(build));
      const where = loose.map((g) => `${g.length} ${g[0].kind} at ${[0, 1, 2].map((i) => `${Math.round(Math.min(...g.map((p) => p.min[i])))}..${Math.round(Math.max(...g.map((p) => p.max[i])))}`).join(' ')}`);
      expect(where).toEqual([]);
    }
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
