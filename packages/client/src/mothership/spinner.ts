/**
 * The mothership's spin habitat: three crew modules on spokes, joined by a tunnel, turning about the spine for gravity. It
 * is a mesh of its own, built at rest in ship space and turned about the ship's long axis as it is drawn (`ship.ts`), so
 * every block is closed all round: each side of it comes to face the camera. It turns inside the outriggers (`model.ts`).
 */
import { MeshBuilder, Surface, type Flat, type Paint, type Point } from './builder';
import { paintNumber } from './digits';
import type { Glow, ShipModel } from './model';

/** Where it turns, along the ship (ship pixels). */
export const SPIN_X = 1320;
/** Half the length of a module along the ship. */
export const SPIN_HALF_LENGTH = 140;
/** Radians a second: a turn in 18 s, about half a g at the modules' floors. */
export const SPIN_RATE = (Math.PI * 2) / 18;
/** The angle it is left at in a still picture. */
export const SPIN_STILL = 0.5;

/** A module's floor and roof, as distances from the axis, and half its width. */
const FLOOR = 468;
const ROOF = 376;
const HALF_WIDTH = 84;
/** No part of it is farther from the axis than this. */
export const SPIN_RADIUS = Math.hypot(FLOOR, HALF_WIDTH);
const MODULES = 3;
/** The tunnel that joins the modules: how far its floor and ceiling are from the axis, and half its width along the ship. */
export const TUNNEL = { floor: 446, ceiling: 404, half: 26 } as const;

const HULL: Paint = { colour: 0x68758a, surface: Surface.Plates };
const CABINS: Paint = { colour: 0x4b5665, surface: Surface.Windows };
const DEEP: Paint = { colour: 0x3a4452, surface: Surface.Plates };
const STEEL: Paint = { colour: 0x8b95a5 };
const TEAM: Paint = { colour: 0x3f7fc4 };
const LAMP = 0xffd9a0;

export function buildSpinner(): ShipModel {
  const m = new MeshBuilder();
  const glows: Glow[] = [];
  /** A point `r` from the axis and `t` across, on the arm at `angle`. */
  const at = (angle: number, x: number, r: number, t: number): Point => [x, r * Math.cos(angle) - t * Math.sin(angle), r * Math.sin(angle) + t * Math.cos(angle)];
  /** A closed block lying along the ship: `section` is its outline as [r, t], `paints` one for each side of it. */
  const block = (angle: number, x0: number, x1: number, section: readonly Flat[], paints: readonly Paint[], end: Paint): void => {
    const n = section.length;
    let mr = 0, mt = 0;
    for (const [r, t] of section) {
      mr += r / n;
      mt += t / n;
    }
    for (let i = 0; i < n; i++) {
      const [r0, t0] = section[i], [r1, t1] = section[(i + 1) % n];
      const out = at(angle, 0, (r0 + r1) / 2 - mr, (t0 + t1) / 2 - mt);
      m.face([at(angle, x0, r0, t0), at(angle, x1, r0, t0), at(angle, x1, r1, t1), at(angle, x0, r1, t1)], out, paints[i % paints.length]);
    }
    for (const [x, dir] of [[x0, -1], [x1, 1]]) m.face(section.map(([r, t]) => at(angle, x, r, t)), [dir, 0, 0], end);
  };
  const rect = (r0: number, r1: number, t: number): Flat[] => [[r0, -t], [r1, -t], [r1, t], [r0, t]];

  // The bearing drum that rides on the spine, with its drive ring.
  m.lathe(0, 0, [[SPIN_X - 52, 108], [SPIN_X - 52, 150], [SPIN_X + 52, 150], [SPIN_X + 52, 108]], { colour: 0x68758a, surface: Surface.Tube }, 24, true);
  m.lathe(0, 0, [[SPIN_X - 14, 150], [SPIN_X - 14, 162], [SPIN_X + 14, 162], [SPIN_X + 14, 150]], { colour: 0xc9a227 }, 24, true);

  const x0 = SPIN_X - SPIN_HALF_LENGTH, x1 = SPIN_X + SPIN_HALF_LENGTH;
  // A module's cross section, clockwise from its roof: chamfered, with windows round the sides.
  const hull: Flat[] = [[ROOF, -HALF_WIDTH + 26], [ROOF, HALF_WIDTH - 26], [ROOF + 24, HALF_WIDTH], [FLOOR - 24, HALF_WIDTH], [FLOOR, HALF_WIDTH - 26], [FLOOR, -HALF_WIDTH + 26], [FLOOR - 24, -HALF_WIDTH], [ROOF + 24, -HALF_WIDTH]];
  const sides = [HULL, DEEP, CABINS, DEEP, HULL, DEEP, CABINS, DEEP];
  for (let i = 0; i < MODULES; i++) {
    const a = (i / MODULES) * Math.PI * 2;
    block(a, x0, x1, hull, sides, DEEP);
    // End caps with a docking port each, and a coloured band to tell the turning by.
    for (const [from, to] of [[x0 - 18, x0], [x1, x1 + 18]]) block(a, from, to, rect(ROOF + 22, FLOOR - 22, HALF_WIDTH - 24), [DEEP], STEEL);
    block(a, SPIN_X - 12, SPIN_X + 12, rect(FLOOR - 2, FLOOR + 3, HALF_WIDTH - 30), [TEAM], TEAM);
    block(a, SPIN_X - 12, SPIN_X + 12, rect(ROOF - 3, ROOF + 2, HALF_WIDTH - 30), [TEAM], TEAM);
    // Its number, forward of the band, on every face the turning brings round: floor, roof and both walls.
    const x = SPIN_X + 76, mid = (FLOOR + ROOF) / 2;
    const figure = String(i + 1);
    for (const [r, s] of [[FLOOR + 0.8, 1], [ROOF - 0.8, -1]]) paintNumber(m, figure, 70, (u, v) => at(a, x + u, r, s * v), at(a, 0, s, 0));
    // On the walls too, the same way up as the pods' numbers whenever it shows: towards the axis on one, away on the other.
    for (const s of [-1, 1]) paintNumber(m, figure, 40, (u, v) => at(a, x + u, mid - s * v, s * (HALF_WIDTH + 0.8)), at(a, 0, 0, s));
    // The spoke: a lift shaft between two stays.
    block(a, SPIN_X - 26, SPIN_X + 26, rect(146, ROOF + 2, 24), [CABINS, HULL, CABINS, HULL], DEEP);
    for (const s of [-1, 1]) m.bar(at(a, SPIN_X + s * 40, 146, 0), at(a, SPIN_X + s * (SPIN_HALF_LENGTH - 24), ROOF + 6, 0), 11, STEEL);
    for (const t of [-1, 1]) {
      for (const x of [x0 + 30, x1 - 30]) glows.push({ at: at(a, x, ROOF - 6, t * (HALF_WIDTH - 30)), colour: LAMP, radius: 34, power: 0.55 });
    }
    // The tunnel on to the next module.
    const steps = 7, from = a + Math.asin(HALF_WIDTH / FLOOR) * 0.8, to = a + (Math.PI * 2) / MODULES - Math.asin(HALF_WIDTH / FLOOR) * 0.8;
    for (let k = 0; k < steps; k++) {
      const p = from + ((to - from) * k) / steps, q = from + ((to - from) * (k + 1)) / steps;
      const corners = (angle: number): Point[] => [[-TUNNEL.half, TUNNEL.ceiling], [TUNNEL.half, TUNNEL.ceiling], [TUNNEL.half, TUNNEL.floor], [-TUNNEL.half, TUNNEL.floor]].map(([x, r]) => at(angle, SPIN_X + x, r, 0));
      const u = corners(p), v = corners(q);
      // Its four walls: inner, forward, outer and aft.
      const mid = (p + q) / 2;
      const facing: readonly Point[] = [at(mid, 0, -1, 0), [1, 0, 0], at(mid, 0, 1, 0), [-1, 0, 0]];
      facing.forEach((out, e) => {
        const f = (e + 1) % 4;
        // Its aft wall is windows.
        m.face([u[e], u[f], v[f], v[e]], out, e === 3 ? CABINS : k % 2 ? HULL : DEEP);
      });
    }
  }
  return { vertices: m.finish(), count: m.count, beacons: [], glows };
}
