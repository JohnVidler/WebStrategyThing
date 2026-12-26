/**
 * The mothership on the menu: decides what the escort we are looking from sees of it, and when to draw. Frames are only
 * drawn while the ship is in the picture: nothing runs in a view without it, while the menu or the tab is hidden, or under
 * Reduce motion (a still picture). The ship itself is `ship.ts`.
 */
import { flickerAllowed, onReduceMotionChange, reduceMotion } from '../settings';
import { choosePass, openOn, passSpan, placeShip, shipScale, type Pass } from './flight';
import { SHIP_PARTS } from './model';
import { Mothership } from './ship';

/** The ship is dimmed, like the ground under it, so the menu stays the subject. */
const BRIGHTNESS = 0.7;
/** The parts of the ship a view can open on. */
const SIGHTS = [SHIP_PARTS.drive, SHIP_PARTS.podsAft, SHIP_PARTS.podsForward, SHIP_PARTS.fore] as const;
/** The menu opens with the bow this far (px) into the picture, so the ship is not a long wait away. */
const OPENING_LEAD = 560;
/** Share of views that show only the planet (never two running). */
const EMPTY_VIEWS = 0.18;

export interface MenuShip {
  /** Call after the menu was hidden or shown. */
  wake(): void;
  /** Swaps to another escort's view; returns the ship's heading in it (radians on the screen), or undefined if it is out of sight. */
  nextView(): number | undefined;
  /** Dev only: look at the next part of the ship. */
  step(): void;
}

/** Puts the ship in front of everything in `view`, inside `host` (`#menu-bg`). Returns undefined where WebGL2 is missing. */
export function startMenuShip(host: HTMLElement, view: HTMLElement): MenuShip | undefined {
  const ship = Mothership.create();
  if (!ship) return undefined;
  const { canvas } = ship;
  canvas.className = 'menu-bg-ship';
  canvas.hidden = true;
  view.append(canvas);

  let pass: Pass | undefined;
  let along = 0;
  let clock = 0;
  let last = 0;
  let frame: number | undefined;
  let opened = false;
  let sight = -1;
  let stop = 0;
  const awake = (): boolean => !ship.lost && !host.hidden && !document.hidden;

  const paint = (still: boolean): void => {
    if (!pass) return;
    const w = window.innerWidth, h = window.innerHeight;
    const at = { ...placeShip(pass, along, h), heading: pass.heading, scale: shipScale(w, h) * pass.zoom };
    ship.draw(w, h, at, { brightness: BRIGHTNESS, beacons: still || !flickerAllowed() ? 'steady' : clock });
  };
  const tick = (now: number): void => {
    frame = undefined;
    if (!pass || !awake() || reduceMotion()) return; // wake() carries on from here
    const dt = Math.min(0.1, (now - last) / 1000); // a stalled tab does not make the ship leap
    last = now;
    clock += dt;
    along += pass.speed * dt;
    const { from, to } = passSpan(pass, window.innerWidth, window.innerHeight);
    if (along < from || along > to) {
      pass = undefined; // left behind: open planet until the next cut
      canvas.hidden = true;
      return;
    }
    paint(false);
    frame = requestAnimationFrame(tick);
  };
  const show = (next: Pass, at: number): void => {
    pass = next;
    along = at;
    canvas.hidden = false;
  };
  const wake = (): void => {
    if (!awake()) return;
    if (reduceMotion()) {
      // A still picture: the ship parked with its pods in view, beacons steady.
      show({ heading: 0.2, offset: 0, zoom: 0.8, speed: 0 }, 0);
      paint(true);
    } else if (pass && frame === undefined) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
  const nextView = (): number | undefined => {
    if (ship.lost || reduceMotion()) return undefined;
    const w = window.innerWidth, h = window.innerHeight;
    if (!opened) {
      // The menu opens on the bow coming in.
      opened = true;
      const next = { ...choosePass(Math.random), speed: 52, zoom: 0.9 };
      show(next, passSpan(next, w, h).from + OPENING_LEAD);
    } else if (pass && Math.random() < EMPTY_VIEWS) {
      pass = undefined;
      canvas.hidden = true;
      return undefined;
    } else {
      // Always another part of the ship than last time.
      sight = (sight + 1 + Math.floor(Math.random() * (SIGHTS.length - 1))) % SIGHTS.length;
      const next = choosePass(Math.random);
      show(next, openOn(next, SIGHTS[sight], w, h));
    }
    wake();
    return pass?.heading;
  };
  ship.onLost = () => {
    canvas.hidden = true;
    pass = undefined;
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('resize', () => {
    if (reduceMotion()) wake();
  });
  onReduceMotionChange(wake);
  wake();
  return {
    wake,
    nextView,
    step() {
      if (reduceMotion() || ship.lost) return;
      const w = window.innerWidth, h = window.innerHeight;
      pass ??= choosePass(Math.random);
      const { from, to } = passSpan(pass, w, h);
      const at = [SIGHTS[3], SIGHTS[1], SIGHTS[0]][stop++ % 4];
      show(pass, at === undefined ? (pass.speed > 0 ? from + OPENING_LEAD : to - OPENING_LEAD) : -at * shipScale(w, h) * pass.zoom);
      wake();
    },
  };
}
