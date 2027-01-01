/**
 * The mothership's plan: its true size, and where the rooms we show from the inside are on it. The blueprints
 * (`design-docs/graphics/mothership.md`, drawn by `blueprint.ts`) and the briefing rooms (`../briefing/`) both read it, so a window
 * always looks out on what is really there. Ship space is as in `builder.ts`: x to the bow, y to starboard, z up.
 */
import type { Point } from './builder';
import { CABIN, FIRST, PITCH, POD_BAYS, SHIP_BOW, podNumber, type PodBay } from './model';
import { SPIN_X, TUNNEL } from './spinner';

/** Metres to a ship pixel: the habitat's floors, 468 px out, feel half a g at a turn in 18 s. */
export const METRES = 0.085;
/** The stern-most solid thing: the lips of the main engines' bells. (`SHIP_STERN` in `model.ts` allows for their glare.) */
export const HULL_STERN = -3200;
export const HULL_LENGTH_M = (SHIP_BOW - HULL_STERN) * METRES;

/** The pod bay: the control cabin on top of the spine (`CABIN`), looking to starboard across both rows of cradles at its station. */
const bayX = FIRST + CABIN.station * PITCH;
export const BAY_CABIN = {
  /** Middle of the cabin's floor at its window: the origin of the room's own metres (`../briefing/rooms.ts`). */
  floor: [bayX, CABIN.front - 1 / METRES, CABIN.floor + 1] as Point,
  /** The pods outside: the inner row's stays, the outer row's comes and goes. */
  inner: podNumber(0, 1, CABIN.station),
  outer: podNumber(1, 1, CABIN.station),
} as const;
export const BAY_CRADLE: PodBay = POD_BAYS.find((b) => b.number === BAY_CABIN.outer)!;

/** The habitat ring: the tunnel between the crew modules. Its windows look aft, along the spine and the rows of pods. */
export const RING = { x: SPIN_X, floor: TUNNEL.floor, ceiling: TUNNEL.ceiling, half: TUNNEL.half } as const;

/** The command deck: inside the armoured fore section, under the command tower. No windows. */
export const COMMAND_DECK = { at: [2270, 0, 0] as Point, size: [104, 110] } as const;
