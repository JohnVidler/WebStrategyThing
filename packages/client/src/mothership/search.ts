/**
 * The search before some of the zooms in: the camera's frame hops between things on the ship as if looking for one, settles
 * on the last of them, and the zoom then goes there instead of to the middle of the screen. Plain sums, no drawing.
 */
import type { Point } from './builder';
import { ZOOM_LOCK_S } from './flight';

/** Things worth a closer look, in ship space, with what the camera calls them. */
export const SIGHTS: readonly { readonly name: string; readonly at: Point }[] = [
  { name: 'BRIDGE', at: [2320, 0, 190] },
  { name: 'SPIN HABITAT', at: [1320, 0, 160] },
  { name: 'MAIN HANGAR', at: [1880, 0, 40] },
  { name: 'PORT HANGAR', at: [2265, -460, -90] },
  { name: 'STBD HANGAR', at: [2265, 460, -90] },
  { name: 'PORT CREW DECKS', at: [1880, -385, 90] },
  { name: 'STBD CREW DECKS', at: [1880, 385, 90] },
  { name: 'PORT ANTENNA', at: [2160, -196, 130] },
  { name: 'STBD ANTENNA', at: [2160, 196, 130] },
  { name: 'BOW SHIELD', at: [2800, 0, 50] },
  { name: 'LONG RANGE DISH', at: [1600, 0, 90] },
  { name: 'PORT GUNS', at: [2560, -218, 60] },
  { name: 'STBD GUNS', at: [2560, 218, 60] },
  { name: 'PORT DROP PODS', at: [960, -280, -40] },
  { name: 'STBD DROP PODS', at: [640, 280, -40] },
  { name: 'PORT DROP PODS', at: [-320, -280, -40] },
  { name: 'STBD DROP PODS', at: [0, 280, -40] },
  { name: 'PORT DROP PODS', at: [320, -280, -40] },
  { name: 'PORT DROP PODS', at: [-960, -280, -40] },
  { name: 'STBD DROP PODS', at: [-960, 280, -40] },
  { name: 'FUEL TANKS', at: [-1850, 0, 60] },
  { name: 'REACTORS', at: [-2350, 0, 150] },
  { name: 'MAIN ENGINES', at: [-2900, 0, 20] },
  { name: 'PORT ENGINE', at: [-2960, -420, 20] },
  { name: 'STBD ENGINE', at: [-2960, 420, 20] },
  { name: 'PORT RADIATORS', at: [-2355, -550, -20] },
  { name: 'STBD RADIATORS', at: [-2355, 550, -20] },
];

/** The frame's size while it searches, as a share of what it opens up to once it has found something. */
export const SEARCH_FRAME = 0.6;
/** Seconds a hop takes, and how long the frame looks at each thing before the next. */
const HOP_S = 0.45;
const LOOK_S: readonly [number, number] = [0.3, 0.75];
/** The last look is longer: it has made up its mind. */
const SURE_S = 0.6;
/** What it settles on is at least this far from the middle of the screen, as a share of the screen's height. */
const ASIDE = 0.1;

export interface Search {
  /** Where the frame looks, in ship space and in order; the last one is what it settles on. */
  readonly looks: readonly Point[];
  /** When the hop to each look starts, seconds (the frame opens on the first). */
  readonly hops: readonly number[];
  /** Seconds until the lens starts to move. */
  readonly lasts: number;
  /** What it settled on. */
  readonly name: string;
}

/** Where something is on the screen some seconds from now, px from its middle. */
export type See = (at: Point, seconds: number) => { x: number; y: number };

/**
 * Plans a search. `share` is the frame's share of the screen once it has locked on: all of the frame must fit on the screen until the lens moves, though the ship slides on meanwhile.
 * `worth` says whether a thing is worth zooming in on. Returns undefined if nothing is: zoom straight ahead instead.
 */
export function planSearch(random: () => number, see: See, width: number, height: number, share: number, worth: (at: Point) => boolean): Search | undefined {
  const count = 3 + Math.floor(random() * 3);
  const hops = [0];
  for (let i = 1; i < count; i++) hops.push(hops[i - 1] + HOP_S + LOOK_S[0] + random() * (LOOK_S[1] - LOOK_S[0]));
  const lasts = hops[count - 1] + HOP_S + SURE_S;
  const fits = (at: Point, seconds: number, size: number): boolean => {
    const { x, y } = see(at, seconds);
    return Math.abs(x) <= ((1 - size) / 2) * width && Math.abs(y) <= ((1 - size) / 2) * height;
  };
  const found = SIGHTS.filter(({ at }) => {
    const { x, y } = see(at, lasts);
    return Math.hypot(x, y) >= ASIDE * height && fits(at, lasts, share) && fits(at, lasts + ZOOM_LOCK_S + 0.2, share) && fits(at, hops[count - 1], share * SEARCH_FRAME) && worth(at);
  });
  if (!found.length) return undefined;
  const target = found[Math.floor(random() * found.length)];
  const looks: Point[] = [target.at];
  // Worked out backwards from the target; each look is well away from the one after it, or the frame would hardly move.
  for (let i = count - 2; i >= 0; i--) {
    const next = see(looks[0], hops[i]);
    const others = SIGHTS.filter(({ at }) => {
      const { x, y } = see(at, hops[i]);
      return !looks.includes(at) && Math.hypot(x - next.x, y - next.y) > 0.15 * height && fits(at, hops[i], share * SEARCH_FRAME);
    });
    if (!others.length) break;
    looks.unshift(others[Math.floor(random() * others.length)].at);
  }
  if (looks.length < 2) return undefined; // nothing to choose from: that is no search
  // With fewer looks than planned the first ones are left out, and the clock starts at the first that is left.
  const skipped = hops.slice(count - looks.length);
  return { looks, hops: skipped.map((at) => at - skipped[0]), lasts: lasts - skipped[0], name: target.name };
}

/** Where the frame is `t` seconds into the search: `p` of the way from one look to the next (indices into `looks`). */
export function searchAt({ hops }: Search, t: number): { from: number; to: number; p: number } {
  let to = hops.length - 1;
  while (to > 0 && t < hops[to]) to--;
  const q = Math.max(0, Math.min(1, (t - hops[to]) / HOP_S));
  return { from: Math.max(0, to - 1), to, p: to === 0 ? 1 : q * q * (3 - 2 * q) };
}
