import { TILE } from './parts';
import { groundSpeed, throttle } from './systems';
import type { Terrain } from './terrain';

/*
 * Where a unit will probably be over the next ticks, for a client to draw while a tick is late. Guesses only: the server's
 * positions always replace them. No side effects, and nothing here takes part in the simulation.
 */

/** How many ticks ahead a guess goes. */
export const PREDICT_TICKS = 2;
/** The most waypoints of a unit's route its owner is sent. */
export const ROUTE_WAYPOINTS = 3;

/** What a guess needs to know of a unit's class (`UnitStats` has it all). */
export interface Mover {
  readonly speed: number;
  readonly radius: number;
  readonly climb: number;
  readonly wade: number;
  readonly hover: boolean;
}

/** The waypoints still ahead, one reused buffer: `throttle` reads the first two. */
const ahead: number[] = [];

/**
 * A ground unit on a known route (sub-tile waypoints [x, y, ...]; `more`: it goes on past the last one). It stands at (x, y),
 * having moved (dx, dy) in the last tick. Writes its next positions to `out` as [x1, y1, x2, y2].
 */
export function predictRoute(t: Terrain, s: Mover, x: number, y: number, dx: number, dy: number, route: readonly number[], more: boolean, out: Float64Array): void {
  let cur = Math.sqrt(dx * dx + dy * dy);
  let hx = cur > 0 ? dx / cur : undefined;
  let hy = cur > 0 ? dy / cur : undefined;
  ahead.length = 0;
  for (let i = 0; i < route.length; i++) ahead.push(route[i]);
  for (let step = 0; step < PREDICT_TICKS; step++) {
    const ox = x;
    const oy = y;
    if (ahead.length > 0) {
      const top = groundSpeed(t, s, x, y);
      let budget = throttle(s.radius, s.speed, top, Math.min(top, cur), x, y, hx, hy, ahead);
      cur = budget;
      while (budget > 0 && ahead.length > 0) {
        const wx = ahead[0] - x;
        const wy = ahead[1] - y;
        const d = Math.sqrt(wx * wx + wy * wy);
        if (d > budget) {
          x += (wx * budget) / d;
          y += (wy * budget) / d;
          break;
        }
        x = ahead[0];
        y = ahead[1];
        budget -= d;
        ahead.splice(0, 2);
      }
    } else if (more) {
      x += (hx ?? 0) * cur;
      y += (hy ?? 0) * cur;
    }
    const mx = x - ox;
    const my = y - oy;
    const ml = Math.sqrt(mx * mx + my * my);
    if (ml > 0) {
      hx = mx / ml;
      hy = my / ml;
    }
    out[step * 2] = x;
    out[step * 2 + 1] = y;
  }
}

/** A ground unit whose route is unknown: straight on, but never into a cell it cannot enter (it stops short instead). */
export function predictStraight(t: Terrain, s: Mover, x: number, y: number, dx: number, dy: number, out: Float64Array): void {
  // A unit standing somewhere it could not walk to (pushed there, or squeezed) is not held by the rule.
  const free = !t.enterable(Math.floor(x / TILE), Math.floor(y / TILE), s.climb, s.wade);
  for (let step = 0; step < PREDICT_TICKS; step++) {
    if (free || t.enterable(Math.floor((x + dx) / TILE), Math.floor((y + dy) / TILE), s.climb, s.wade)) {
      x += dx;
      y += dy;
    }
    out[step * 2] = x;
    out[step * 2 + 1] = y;
  }
}

/**
 * True when a unit on a route is stepping round another (or being pushed): its last two moves went the same way, and not towards
 * its next waypoint. It keeps that up for some ticks, so straight on is the better guess. At a corner only one move is off.
 */
export function straying(x: number, y: number, px: number, py: number, dx: number, dy: number, route: readonly number[]): boolean {
  const wx = route[0] - x;
  const wy = route[1] - y;
  const v = Math.sqrt(dx * dx + dy * dy);
  const was = Math.sqrt(px * px + py * py);
  const d = Math.sqrt(wx * wx + wy * wy);
  if (v === 0 || was === 0 || d === 0) return false;
  return (dx * wx + dy * wy) / (v * d) < 0.8 && (dx * px + dy * py) / (v * was) > 0.9;
}
