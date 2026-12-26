/**
 * The mothership on the menu: decides when it comes by, how the camera zooms on it, and when to draw. The picture never cuts
 * to the ship: it always slides in from off the screen, and there are no cuts (`crossing`) until it has slid out again.
 * Frames are only drawn during a crossing: nothing runs otherwise, while the menu or the tab is hidden, or under Reduce
 * motion (a still picture). The ship itself is `ship.ts`.
 */
import { flickerAllowed, onReduceMotionChange, reduceMotion } from '../settings';
import { BASE_ZOOM, ZOOM_TOTAL_S, approach, centred, choosePass, nextZoom, passSpan, placeShip, shipScale, zoomAt, type Pass } from './flight';
import { SHIP_PARTS } from './model';
import { Mothership } from './ship';
import { ZoomHud } from './zoomHud';

/** The ship is dimmed, like the ground under it, so the menu stays the subject. */
const BRIGHTNESS = 0.7;
/** The menu opens on the planet alone; the ship slides in after this many seconds, and later this soon after the cut before it. */
const FIRST_ARRIVAL_S = 9;
const ARRIVAL_S: readonly [number, number] = [3, 7];
/** Views of the planet alone between two crossings. */
const EMPTY_VIEWS: readonly [number, number] = [2, 4];
/** Seconds between zooms, and before the first once the ship fills the middle of the screen. */
const ZOOM_GAP_S: readonly [number, number] = [14, 28];
const FIRST_ZOOM_S: readonly [number, number] = [4, 10];
/** The planet is so far off that a zoom moves it less than the ship. */
const PLANET_SHARE = 0.6;
const STILL: Pass = { heading: 0.2, offset: 0, speed: 0 };
/** Parts of the ship the dev button steps through. */
const DEV_STOPS = [SHIP_PARTS.fore, SHIP_PARTS.podsAft, SHIP_PARTS.drive] as const;

const between = ([lo, hi]: readonly [number, number]): number => lo + Math.random() * (hi - lo);

export interface MenuShip {
  /** Call after the menu was hidden or shown. */
  wake(): void;
  /** True from the cut before the ship slides in until it has slid out: do not cut meanwhile. */
  crossing(): boolean;
  /** Picks what the next view shows; returns the ship's heading (radians on the screen) if it will come by, else undefined. */
  nextView(): number | undefined;
  /** Dev only: look at the next part of the ship. */
  step(): void;
  /** Dev only: zoom now. */
  zoom(): void;
}

export interface MenuShipParts {
  /** `#menu-bg`: the zoom's frame goes here. */
  readonly host: HTMLElement;
  /** Everything the camera sees; the ship goes in front. */
  readonly view: HTMLElement;
  /** The ground and clouds, which are scaled by a zoom. */
  readonly planet: HTMLElement;
  /** The ship has gone: cuts may go on. */
  onClear(): void;
}

/** Returns undefined where WebGL2 is missing. */
export function startMenuShip({ host, view, planet, onClear }: MenuShipParts): MenuShip | undefined {
  const ship = Mothership.create();
  if (!ship) return undefined;
  const { canvas } = ship;
  canvas.className = 'menu-bg-ship';
  canvas.hidden = true;
  view.append(canvas);
  const hud = new ZoomHud(host, view);

  let pass: Pass | undefined;
  let along = 0;
  let clock = 0;
  let last = 0;
  let frame: number | undefined;
  let opened = false;
  let empty = 0;
  let stop = 0;
  let zoom = BASE_ZOOM;
  let move: { from: number; to: number; start: number } | undefined;
  /** `clock` time of the next zoom, once the ship has reached the middle of the screen. */
  let zoomDue: number | undefined;
  const awake = (): boolean => !ship.lost && !host.hidden && !document.hidden;

  const setZoom = (to: number): void => {
    zoom = to;
    planet.style.scale = to === BASE_ZOOM ? '' : String((to / BASE_ZOOM) ** PLANET_SHARE);
  };
  const paint = (of: Pass, still: boolean): void => {
    const w = window.innerWidth, h = window.innerHeight;
    canvas.hidden = false;
    const pose = { ...placeShip(of, along, h, zoom), heading: of.heading, scale: shipScale(w, h) * zoom };
    ship.draw(w, h, pose, { brightness: BRIGHTNESS, beacons: still || !flickerAllowed() ? 'steady' : clock });
  };
  /** Takes the ship away. The zoom stays until the next cut, so nothing jumps. */
  const clear = (): void => {
    pass = undefined;
    move = undefined;
    zoomDue = undefined;
    hud.stop();
    canvas.hidden = true;
  };
  const startZoom = (): void => {
    move = { from: zoom, to: nextZoom(zoom, Math.random), start: clock };
    hud.play(move.from, move.to);
  };
  const runZoom = (now: Pass, w: number, h: number): void => {
    if (move) {
      const t = clock - move.start;
      setZoom(zoomAt(t, move.from, move.to));
      hud.update(t, zoom);
      if (t >= ZOOM_TOTAL_S) {
        move = undefined;
        hud.stop();
        zoomDue = clock + between(ZOOM_GAP_S);
      }
    } else if (centred(now, along, w, h, ZOOM_TOTAL_S + 4)) {
      zoomDue ??= clock + between(FIRST_ZOOM_S);
      if (clock >= zoomDue) startZoom();
    }
  };
  const tick = (now: number): void => {
    frame = undefined;
    if (!pass || !awake() || reduceMotion()) return; // wake() carries on from here
    const dt = Math.min(0.1, (now - last) / 1000); // a stalled tab does not make the ship leap
    last = now;
    clock += dt;
    along += pass.speed * dt;
    const w = window.innerWidth, h = window.innerHeight;
    runZoom(pass, w, h);
    const { from, to } = passSpan(pass, w, h, zoom);
    if (pass.speed > 0 ? along > to : along < from) {
      clear();
      onClear();
      return;
    }
    if (along >= from && along <= to) paint(pass, false); // else it is still on its way in
    frame = requestAnimationFrame(tick);
  };
  const wake = (): void => {
    if (!awake()) return;
    if (reduceMotion()) {
      // A still picture: the ship parked with its pods in view, beacons steady.
      clear();
      setZoom(BASE_ZOOM);
      along = 0;
      paint(STILL, true);
    } else if (!pass) {
      canvas.hidden = true;
    } else if (frame === undefined) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
  const bring = (seconds: number): number => {
    pass = choosePass(Math.random);
    along = approach(pass, window.innerWidth, window.innerHeight, zoom, seconds);
    empty = Math.round(between(EMPTY_VIEWS));
    wake();
    return pass.heading;
  };
  ship.onLost = () => {
    const was = pass;
    clear();
    if (was) onClear();
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('resize', () => {
    if (reduceMotion()) wake();
  });
  onReduceMotionChange(wake);
  wake();
  return {
    wake,
    crossing: () => pass !== undefined,
    nextView() {
      if (ship.lost || reduceMotion()) return undefined;
      clear();
      setZoom(BASE_ZOOM);
      if (!opened) {
        opened = true;
        return bring(FIRST_ARRIVAL_S);
      }
      if (empty > 0) {
        empty--;
        return undefined;
      }
      return bring(between(ARRIVAL_S));
    },
    step() {
      if (reduceMotion() || ship.lost) return;
      if (!pass) bring(0);
      along = -DEV_STOPS[stop++ % DEV_STOPS.length] * shipScale(window.innerWidth, window.innerHeight);
    },
    zoom() {
      if (pass && !move) startZoom();
    },
  };
}
