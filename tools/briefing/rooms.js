// The four rooms: camera, lights and screens. Metres; x right, y up, z away from the player.
import cams from '/packages/client/src/briefing/cameras.json' with { type: 'json' };
export const unit = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => a.map((v, i) => v - b[i]);
export const cameraOf = ({ eye, look, fov }) => {
  const fwd = unit(sub(look, eye)), right = unit(cross([0, 1, 0], fwd));
  return { eye, fwd, right, up: cross(fwd, right), focal: 1 / Math.tan((fov * Math.PI) / 360) };
};
/** A screen at `at` turned to face the point `to`. `role` says what the interface puts on it. */
const screen = (role, at, to, w, h, e, arm) => {
  const f = unit(sub(at, to)), right = unit(cross([0, 1, 0], f)), v = cross(f, right);
  return { role, at, right, u: right.map((x) => -x), v, w, h, e, arm };
};
/** A lamp of size w (along u) by h (along v) shining towards u x v. */
const lamp = (at, u, v, w, h, e) => ({ at, u, v, w, h, e });
const down = [[1, 0, 0], [0, 0, 1]]; // x × z = -y
const mul = (c, k) => c.map((v) => v * k);
const WARM = [1, 0.62, 0.3], COOL = [0.55, 0.76, 1], WHITE = [1, 0.94, 0.86], RED = [1, 0.13, 0.07], CRT = [0.35, 0.62, 0.72];

/** A light with no lamp to see: what the screens hung in front of the room throw back into it. */
const glow = (at, to, w, h, e) => ({ ...aim({ at, w, h, e }, to), kind: 3 });

// The rooms are empty: every screen, panel and button is a web element laid over them (`client/src/briefing/stage.ts`).
/** Light from outside through each of the ring's windows, from `up` metres above or below its middle. */
const panes = (up) => [-1.2, 1.2, 3.6, 6, 8.4, 10.8].map((z) => { const a = z / 38, r = 38 - 1.66 - up, m = 38 - 1.3; return glow([4.1, 38 - r * Math.cos(a), r * Math.sin(a)], [-1, 38 - m * Math.cos(a), m * Math.sin(a)], 1.9, 1.5, mul(COOL, 9)); });

export const rooms = {
  command: {
    ...cams.command, file: 'command', fog: 0.012, exposure: 1.3,
    lights: [
      lamp([0, 0.935, 0.75], [0, 0, 1], [1, 0, 0], 1.7, 2.9, mul([0.75, 0.9, 1], 1.1)),
      lamp([-3.2, 3.26, 1.6], ...down, 0.22, 2.4, mul(WARM, 18)), lamp([3.2, 3.26, 1.6], ...down, 0.22, 2.4, mul(WARM, 18)),
      lamp([0, 3.32, 4.7], ...down, 3.4, 0.16, mul(WARM, 24)),
      lamp([-2.9, 3.3, -2.2], ...down, 0.7, 0.18, mul(COOL, 34)), lamp([2.9, 3.3, -2.2], ...down, 0.7, 0.18, mul(COOL, 34)),
      lamp([-3.6, 1.55, 8.3], [-1, 0, 0], [0, 1, 0], 1.4, 2.3, mul(WHITE, 2.6)),
      glow([0, 2.7, -3.4], [0, 1, 3], 4, 0.8, mul(CRT, 2.6)),
    ],
  },
  ring: {
    ...cams.ring, file: 'ring', fog: 0.004, exposure: 1.3, step: 0.85,
    lights: [
      // Strips on every rib, following the floor as it climbs.
      ...[2.4, 4.8, 7.2, 9.6, 12].map((s) => { const a = s / 38, r = 38 - 3.0; return lamp([-0.35, 38 - r * Math.cos(a), r * Math.sin(a)], [1, 0, 0], [0, Math.sin(a), Math.cos(a)], 1.9, 0.12, mul([1, 0.7, 0.42], 60)); }),
      lamp([-0.35, 2.98, -0.6], ...down, 1.9, 0.2, mul([1, 0.7, 0.42], 44)),
    ],
    // What comes in at the windows, one picture for light from above and one for light from below: the client mixes them as the ring turns.
    layers: { high: panes(1.7), low: panes(-1.5) },
  },
  bay: {
    ...cams.bay, file: 'bay', fog: 0.008, exposure: 1.4,
    lights: [
      lamp([-1.6, 3.02, -0.7], ...down, 1.0, 0.1, mul(RED, 50)), lamp([1.6, 3.02, -0.7], ...down, 1.0, 0.1, mul(RED, 50)),
      lamp([0, 3.04, -2.4], ...down, 1.6, 0.1, mul(COOL, 46)),
      glow([0, 2.6, 2.4], [0, 1.1, -1], 4, 1.4, mul(COOL, 3.2)), // floodlit pods outside
    ],
  },
  vault: {
    file: 'vault', eye: [0, 1.62, -3.2], look: [0, 1.5, 1], fov: 54, fog: 0.02, exposure: 1.4,
    lights: [
      ...[-1.4, 1.2, 3.8].flatMap((z) => [lamp([-2.5, 1.75, z], [0, 0, 1], [0, 1, 0], 0.07, 2.1, mul([0.25, 0.85, 0.8], 20)), lamp([2.5, 1.75, z], [0, 0, -1], [0, 1, 0], 0.07, 2.1, mul([0.25, 0.85, 0.8], 20))]).map((l) => aim(l, [0, 1.6, l.at[2]])),
      lamp([0, 3.4, 2.4], ...down, 0.5, 0.5, mul([0.6, 0.95, 1], 40)), aim(lamp([0, 0.5, 7.6], 0, 0, 2.2, 0.1, mul(WARM, 40)), [0, 1, 0]),
      glow([0, 2.2, -3.1], [0, 1, 3], 2, 1.2, mul(CRT, 2.6)),
    ],
  },
  // The parts the screens are made of: a housing to stretch (`border-image`) and the arm that carries it.
  bezel: { file: 'bezel', eye: [0, 0, -12], look: [0, 0, 0], fov: 5.2, cut: true, exposure: 1.25, lights: [aim(lamp([-3, 5, -5], 0, 0, 2, 1, mul(WHITE, 30)), [0, 0, 0])] },
  arm: { file: 'arm', eye: [0, 0, -24], look: [0, 0, 0], fov: 5.2, cut: true, exposure: 1.25, lights: [aim(lamp([-3, 5, -5], 0, 0, 2, 1, mul(WHITE, 34)), [0, 0, 0])] },
};
for (const r of Object.values(rooms)) r.screens = [];
/** Turns a lamp to shine at a point. */
function aim(l, to) { const s = screen('', l.at, to, l.w, l.h, l.e); return { at: l.at, u: s.u, v: s.v, w: l.w, h: l.h, e: l.e }; }
