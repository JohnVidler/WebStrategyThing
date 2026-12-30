import { describe, expect, it } from 'vitest';
import { LAYOUTS, type Place } from '../src/briefing/layouts';
import { BAY_ROUND_S, bayFlight, bayTraffic, ringFrame } from '../src/briefing/roomScene';
import { STRIDE, type Point } from '../src/mothership/builder';
import { CABIN, FIRST, PITCH, POD_BAYS, buildMothership, type ShipModel } from '../src/mothership/model';
import { BAY_CABIN, BAY_CRADLE, METRES, RING } from '../src/mothership/plan';
import { POD_TALL, buildDropPod } from '../src/mothership/pod';
import { POD_FLIGHT_S } from '../src/mothership/podFlight';

const near = (a: Point, b: Point): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
const extent = ({ vertices, count }: ShipModel): number[] => {
  const view = new DataView(vertices.buffer, vertices.byteOffset), out = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
    const v = view.getFloat32(i * STRIDE + k * 4, true);
    out[k] = Math.min(out[k], v);
    out[k + 3] = Math.max(out[k + 3], v);
  }
  return out;
};

describe('the briefing rooms on the ship', () => {
  it('puts the bay cabin beside two cradles in line, the outer one empty for a pod to come and go', () => {
    const { floor, inner, outer } = BAY_CABIN;
    expect(floor[0]).toBe(FIRST + CABIN.station * PITCH);
    expect(floor[1]).toBeLessThan(CABIN.front);
    expect(floor[1]).toBeGreaterThan(CABIN.back);
    expect(outer).toBe(inner + 1);
    expect(POD_BAYS.map((b) => b.number)).toContain(outer);
    expect(POD_BAYS.map((b) => b.number)).not.toContain(inner);
    expect(BAY_CRADLE.at[0]).toBeCloseTo(floor[0]);
    expect(BAY_CRADLE.side).toBe(1);
  });

  it('stands the ring on the habitat’s own floor and turns with it', () => {
    const top = ringFrame(Math.PI / 2);
    // Half round, what was overhead is underfoot.
    near(top.way([0, 1, 0]), [0, 0, -1]);
    near(ringFrame(-Math.PI / 2).way([0, 1, 0]), [0, 0, 1]);
    near(top.way([1, 0, 0]), [-1, 0, 0]); // the windows look astern
    const [x, y, z] = top.place([0, 0, 0]);
    expect(x).toBe(RING.x);
    expect(Math.hypot(y, z)).toBeCloseTo(RING.floor, -1);
    const there: Point = [0.3, -0.5, 0.8], frame = ringFrame(1.234);
    near(frame.way(frame.way(there)), there);
  });

  it('drops the pod clear of the ship and keeps it in sight through the empty cradle on its way down', () => {
    const { at } = BAY_CRADLE, eye = CABIN.floor + 1.9 / METRES, from = CABIN.front - 1.1 / METRES;
    expect(bayFlight(0)).toMatchObject({ x: at[0], y: at[1], z: at[2] });
    let last = bayFlight(0);
    for (let t = 0.1; t <= POD_FLIGHT_S; t += 0.1) {
      const c = bayFlight(t);
      expect(Math.hypot(c.x - last.x, c.y - last.y, c.z - last.z), `no jump at ${t}`).toBeLessThan(40);
      expect(c.z, `always falling at ${t}`).toBeLessThan(last.z);
      // Its roof passes under the outboard rail with room to spare.
      if (c.y > at[1] + 5 && c.y < 720) expect(c.z + POD_TALL / 2).toBeLessThan(-80);
      // Between the walkway's far edge and the rail, as seen from the cabin.
      const below = (Math.atan2(eye - c.z, c.y - from) * 180) / Math.PI;
      if (t > 4.5 && t < 14) expect(below > 31 && below < 38, `${below} degrees down at ${t}`).toBe(true);
      last = c;
    }
  });

  it('keeps the bay’s round going without a jump', () => {
    expect(bayTraffic(0)).toMatchObject({ z: BAY_CRADLE.at[2] });
    expect(bayTraffic(BAY_ROUND_S / 2)).toBeUndefined();
    expect(bayTraffic(BAY_ROUND_S - 0.01)).toMatchObject({ z: BAY_CRADLE.at[2] });
    expect(bayTraffic(BAY_ROUND_S + 1)).toEqual(bayTraffic(1));
  });

  it('draws the same ship close up: detail and closed backs never change its outline', () => {
    const plain = buildMothership(), close = buildMothership({ closed: true, detail: true });
    expect(close.count).toBeGreaterThan(plain.count);
    const a = extent(plain), b = extent(close);
    a.forEach((v, i) => expect(b[i]).toBeCloseTo(v, 3));
    const pod = buildDropPod({ number: 24 }), fine = buildDropPod({ number: 24, closed: true, detail: true });
    const p = extent(pod), q = extent(fine);
    for (const i of [0, 1, 3, 4]) expect(q[i]).toBeCloseTo(p[i], 3);
  });
});

describe('briefing layouts', () => {
  const apart = (a: Place, b: Place): boolean => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
  it.each(Object.entries(LAYOUTS))('%s keeps every part on the stage and clear of the others', (_, layout) => {
    const parts: Place[] = [...layout.screens, layout.dialog, layout.objectives, ...('actions' in layout ? [layout.actions] : [])];
    for (const [i, p] of parts.entries()) {
      expect(p.x >= 0 && p.y >= 0 && p.x + p.w <= 1920 && p.y + p.h <= 1080).toBe(true);
      for (const o of parts.slice(i + 1)) expect(apart(p, o)).toBe(true);
    }
  });
});
