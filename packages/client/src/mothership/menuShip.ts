/**
 * The mothership on the menu: decides when it comes by, how the camera zooms on it, and when to draw. The picture never cuts
 * to the ship: it always slides in from off the screen, and there are no cuts (`crossing`) until it has slid out again.
 * Frames are only drawn during a crossing: nothing runs otherwise, while the menu or the tab is hidden, or under Reduce
 * motion (a still picture). The ship itself is `ship.ts`.
 */
import { flickerAllowed, onReduceMotionChange, reduceMotion } from '../settings';
import { BASE_ZOOM, ZOOM_STOPS, ZOOM_TOTAL_S, approach, centred, choosePass, nextZoom, passSpan, placeShip, shipScale, zoomAt, type Pass } from './flight';
import { POD_BAYS, SHIP_PARTS } from './model';
import { POD_FLIGHT_S, podAt, seenAt } from './podFlight';
import { Mothership, type Craft } from './ship';
import { chooseWing, placeWing, viewCentre, wingReach, type Wing } from './wing';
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
/** Seconds between groups of fighters going by, and before the first once the ship is in view. */
const WING_GAP_S: readonly [number, number] = [8, 20];
const FIRST_WING_S: readonly [number, number] = [5, 12];
/** Seconds between pods leaving or coming back, and before the first once the ship is in view. */
const POD_GAP_S: readonly [number, number] = [14, 32];
const FIRST_POD_S: readonly [number, number] = [4, 14];
/** The fighters in the still picture: a vic over the pods. */
const STILL_WING: Wing = { height: 480, heading: 0, speed: 0, lane: -0.62, slots: [[0, 0], [-100, -92], [-100, 92]] };
const STILL_AT: readonly [number, number] = [620, 0];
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
  /** Dev only: send a group of fighters past now, over and under the ship by turns. */
  fighters(): void;
  /** Dev only: a pod leaves, or the next time one comes back. */
  pod(): void;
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
  let wing: { of: Wing; from: readonly [number, number]; along: number } | undefined;
  /** `clock` time of the next group of fighters. */
  let wingDue: number | undefined;
  let over = Math.random() < 0.5;
  const flying: Craft[] = [];
  /** Which of the empty cradles have a pod in them during this crossing; settled before the ship is in view. */
  const docked = POD_BAYS.map(() => false);
  /** The pod on the move: `t` is its place in the flight (`podAt`), which a return runs backwards. */
  let moving: { bay: number; t: number; back: boolean } | undefined;
  let podDue: number | undefined;
  let devLaunch = true;
  const awake = (): boolean => !ship.lost && !host.hidden && !document.hidden;

  const setZoom = (to: number): void => {
    zoom = to;
    planet.style.scale = to === BASE_ZOOM ? '' : String((to / BASE_ZOOM) ** PLANET_SHARE);
  };
  const paint = (of: Pass, still: boolean): void => {
    const w = window.innerWidth, h = window.innerHeight;
    canvas.hidden = false;
    const scale = shipScale(w, h) * zoom;
    const pose = { ...placeShip(of, along, h, zoom), heading: of.heading, scale };
    if (still) placeWing(STILL_WING, STILL_AT, 0, h, scale, 0, flying);
    else if (wing) placeWing(wing.of, wing.from, wing.along, h, shipScale(w, h) * BASE_ZOOM, clock, flying);
    else flying.length = 0;
    if (!still) addPods();
    ship.draw(w, h, pose, { brightness: BRIGHTNESS, beacons: still || !flickerAllowed() ? 'steady' : clock }, flying);
  };
  const addPods = (): void => {
    docked.forEach((there, i) => {
      if (there) flying.push(podAt(POD_BAYS[i], 0));
    });
    if (moving) flying.push(podAt(POD_BAYS[moving.bay], moving.t));
  };
  /** Takes the ship away. The zoom stays until the next cut, so nothing jumps. */
  const clear = (): void => {
    pass = undefined;
    move = undefined;
    zoomDue = undefined;
    wing = undefined;
    wingDue = undefined;
    moving = undefined;
    podDue = undefined;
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
      if (clock >= zoomDue && !moving) startZoom(); // a zoom would lose the pod off the edge
    }
  };
  /** Sends a group from astern: it starts off the screen however far out the camera zooms meanwhile. */
  const sendWing = (of: Pass, w: number, h: number): void => {
    const next = chooseWing(Math.random, over, of.offset > 0 ? -1 : 1);
    over = !over;
    const from = viewCentre(placeShip(of, along, h, zoom), of.heading, shipScale(w, h) * zoom);
    wing = { of: next, from, along: -wingReach(next, of, w, h, shipScale(w, h) * ZOOM_STOPS[0]) };
  };
  const runWing = (of: Pass, w: number, h: number, dt: number, here: boolean): void => {
    if (wing) {
      wing.along += wing.of.speed * dt;
      const scale = shipScale(w, h) * zoom;
      const [x, y] = viewCentre(placeShip(of, along, h, zoom), of.heading, scale);
      const gone = (wing.from[0] - x) * Math.cos(wing.of.heading) + (wing.from[1] - y) * Math.sin(wing.of.heading) + wing.along;
      if (gone > wingReach(wing.of, of, w, h, scale)) {
        wing = undefined;
        wingDue = clock + between(WING_GAP_S);
      }
    } else if (here) {
      wingDue ??= clock + between(FIRST_WING_S);
      if (clock >= wingDue) sendWing(of, w, h);
    }
  };
  /** Whether a pod `t` seconds into its flight is off the screen, at this zoom. */
  const unseen = (of: Pass, bay: number, t: number, w: number, h: number, at: number): boolean => {
    const { x, y, near } = seenAt(podAt(POD_BAYS[bay], t), placeShip(of, along, h, at), of.heading, shipScale(w, h) * at);
    const room = 200 * shipScale(w, h) * at * near;
    return Math.abs(x) > w / 2 + room || Math.abs(y) > h / 2 + room;
  };
  const sendPod = (of: Pass, bay: number, w: number, h: number): void => {
    let t = 0;
    const back = !docked[bay];
    // A return starts where its flight is off the screen, however far out the camera zooms meanwhile.
    if (back) for (t = 4; t < POD_FLIGHT_S && !unseen(of, bay, t, w, h, ZOOM_STOPS[0]); ) t += 0.25;
    docked[bay] = false;
    moving = { bay, t, back };
  };
  /** How far from the middle of the screen a cradle will be in `seconds`, as a share of the way to the edge (stricter towards the top and bottom, where pods head: they need room to be seen). */
  const bayAt = (of: Pass, bay: number, w: number, h: number, seconds: number): number => {
    const [x, y, z] = POD_BAYS[bay].at;
    const later = placeShip(of, along + of.speed * seconds, h, zoom);
    const seen = seenAt({ x, y, z }, later, of.heading, shipScale(w, h) * zoom);
    return Math.max(Math.abs(seen.x) / (w / 2), (Math.abs(seen.y) / (h / 2)) * 1.1);
  };
  const runPods = (of: Pass, w: number, h: number, dt: number, here: boolean): void => {
    if (moving) {
      moving.t += moving.back ? -dt : dt;
      if (moving.back ? moving.t > 0 : moving.t < POD_FLIGHT_S && (moving.t < 4 || !unseen(of, moving.bay, moving.t, w, h, zoom))) return;
      docked[moving.bay] = moving.back;
      moving = undefined;
      podDue = clock + between(POD_GAP_S);
    } else if (here) {
      podDue ??= clock + between(FIRST_POD_S);
      if (clock < podDue || move) return;
      // Only where the cradle itself will be in view for the part that matters: the leaving, or the docking at the end.
      const good = POD_BAYS.map((_, i) => i).filter((i) => (docked[i] ? bayAt(of, i, w, h, 0) < 0.8 && bayAt(of, i, w, h, 5) < 0.8 : bayAt(of, i, w, h, 9) < 0.8 && bayAt(of, i, w, h, 16) < 0.8));
      if (good.length) sendPod(of, good[Math.floor(Math.random() * good.length)], w, h);
      else podDue = clock + 1;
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
    const here = along >= from && along <= to;
    runWing(pass, w, h, dt, here);
    runPods(pass, w, h, dt, here);
    // The last fighters and pods are let through before the cuts go on.
    if (!wing && !moving && (pass.speed > 0 ? along > to : along < from)) {
      clear();
      onClear();
      return;
    }
    if (here || wing || moving) paint(pass, false); // else it is still on its way in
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
    for (let i = 0; i < docked.length; i++) docked[i] = Math.random() < 0.5;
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
    fighters() {
      if (reduceMotion() || ship.lost) return;
      if (!pass) this.step();
      if (pass) sendWing(pass, window.innerWidth, window.innerHeight);
    },
    pod() {
      if (reduceMotion() || ship.lost) return;
      if (!pass) this.step();
      if (!pass) return;
      const w = window.innerWidth, h = window.innerHeight;
      const of = pass;
      const bay = POD_BAYS.map((_, i) => i).sort((a, b) => bayAt(of, a, w, h, 5) - bayAt(of, b, w, h, 5))[0];
      if (bayAt(of, bay, w, h, 5) > 0.8) along = -POD_BAYS[bay].at[0] * shipScale(w, h);
      docked[bay] = devLaunch;
      devLaunch = !devLaunch;
      sendPod(of, bay, w, h);
    },
  };
}
