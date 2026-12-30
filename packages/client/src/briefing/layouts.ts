/**
 * Where everything goes in a briefing room, on a stage of 1920 x 1080. A layout is only a starting place: any part can be
 * moved, added or taken away while the briefing plays (`stage.ts`).
 */
import type { RoomName } from './roomScene';

/** A part's place on the stage (px), how far it is turned to face the player and how far it hangs crooked (degrees). */
export interface Place {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly yaw?: number;
  readonly roll?: number;
  /** Hung from the ceiling on an arm; left out for one fixed to the wall or to the screen above it. */
  readonly arm?: boolean;
}

export interface Layout {
  readonly room: RoomName;
  /** Places for the speakers' screens, in the order they are filled. */
  readonly screens: readonly Place[];
  readonly dialog: Place;
  readonly objectives: Place;
  /** Left out where the buttons go under the objectives. */
  readonly actions?: Place;
}

const at = (x: number, y: number, w: number, h: number, yaw = 0, arm = false, roll = 0): Place => ({ x, y, w, h, yaw, arm, roll });
const SIDES = { objectives: at(36, 640, 470, 400, 14), actions: at(1414, 742, 470, 290, -14) };

export const LAYOUTS = {
  /** Four screens in a row over the plot table. */
  command: { room: 'command', screens: [at(190, 104, 290, 316, 16, true), at(600, 84, 290, 316, 5, true), at(1030, 84, 290, 316, -5, true), at(1440, 104, 290, 316, -16, true)], dialog: at(540, 742, 840, 280), ...SIDES },
  /** The same with room for a fifth. */
  commandFive: { room: 'command', screens: [at(90, 112, 270, 296, 18, true), at(450, 90, 270, 296, 9, true), at(825, 80, 270, 296, 0, true), at(1200, 90, 270, 296, -9, true), at(1560, 112, 270, 296, -18, true)], dialog: at(540, 742, 840, 280), ...SIDES },
  /** Two by two on the locker side, so the windows are clear. */
  ring: { room: 'ring', screens: [at(96, 84, 306, 280, 10, true), at(436, 96, 306, 280, 6, true), at(96, 374, 306, 280, 10), at(436, 386, 306, 280, 6)], dialog: at(96, 706, 1010, 310), objectives: at(1180, 676, 690, 366, -7) },
  /** Two down each side of the window, the upper ones a third of a screen further in. */
  bay: { room: 'bay', screens: [at(140, 84, 300, 272, 20), at(1480, 84, 300, 272, -20), at(40, 366, 300, 272, 20), at(1580, 366, 300, 272, -20)], dialog: at(540, 768, 840, 264), objectives: at(36, 656, 470, 390, 12), actions: at(1414, 746, 470, 290, -12) },
} as const satisfies Record<string, Layout>;
export type LayoutName = keyof typeof LAYOUTS;
