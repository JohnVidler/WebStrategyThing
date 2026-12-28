/**
 * The mothership on the menu: decides when it comes by, how the camera zooms on it (sometimes after a search: `search.ts`), and when to draw. The picture never cuts
 * to the ship: it always slides in from off the screen, and there are no cuts (`crossing`) until it has slid out again.
 * Between crossings, or during them, small patrols pass far below (`patrol.ts`); without the ship in view, the canvas is only a small square round them. Frames are only drawn while there is any of this to see: nothing runs otherwise, while the menu or the tab is hidden, or when the
 * background is to hold still (a still picture). The ship itself is `ship.ts`.
 */
import type { Point } from './builder';
import { menuDetail, menuStill, onMenuDetailChange } from '../menuDetail';
import { flickerAllowed } from '../settings';
import { BASE_ZOOM, ZOOM_STOPS, ZOOM_TOTAL_S, approach, centred, choosePass, nextZoom, passSpan, panAt, placeShip, shipScale, zoomAt, type Pass } from './flight';
import { ContactHud } from './contactHud';
import { POD_BAYS, SHIP_PARTS } from './model';
import { POD_FLIGHT_S, podAt, seenAt } from './podFlight';
import { choosePatrol, leaderAt, partRound, placePatrol, rangeOf, type Extent, type Part, type Patrol } from './patrol';
import { SPIN_RATE, SPIN_STILL } from './spinner';
import { planSearch, searchAt, type Search } from './search';
import { Mothership, drawDensity, type Craft } from './ship';
import { chooseWing, placeWing, viewCentre, wingReach, type Wing } from './wing';
import { FULL, ZoomHud } from './zoomHud';

/** The ship is dimmed, like the ground under it, so the menu stays the subject. */
const BRIGHTNESS = 0.7;
/** Least time between frames with the simple background, ms: 30 a second, less a little so a frame that comes early still counts. */
const SIMPLE_FRAME_MS = 1000 / 30 - 4;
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
/** Likewise when the camera moves sideways towards something: about what keeps the ground growing out of the same spot as the ship. */
const PLANET_PAN = 0.2;
/** The closest stop: the only one the camera leaves the middle for. */
const CLOSE = Math.max(...ZOOM_STOPS);
/** How many of the zooms in to the closest stop start with a search. */
const SEARCH_CHANCE = 0.6;
/** What a search settles on must have ship round it for this long after the zoom, seconds. */
const STAY_S = 4;
const STILL: Pass = { heading: 0.2, offset: 0, speed: 0 };
/** Seconds between groups of fighters going by, and before the first once the ship is in view. */
const WING_GAP_S: readonly [number, number] = [8, 20];
const FIRST_WING_S: readonly [number, number] = [5, 12];
/** Seconds between pods leaving or coming back, and before the first once the ship is in view. */
const POD_GAP_S: readonly [number, number] = [14, 32];
const FIRST_POD_S: readonly [number, number] = [4, 14];
/** Seconds between patrols far below, and before the first; and how many of them the camera picks out. */
const PATROL_GAP_S: readonly [number, number] = [22, 55];
const FIRST_PATROL_S: readonly [number, number] = [3, 6];
const CONTACT_CHANCE = 0.75;
/** How many of the pods that come back have been damaged. */
const DAMAGE_CHANCE = 0.33;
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
  /** Dev only: search, then zoom in, now. */
  search(): void;
  /** Dev only: send a group of fighters past now, over and under the ship by turns. */
  fighters(): void;
  /** Dev only: a patrol passes far below now, and the camera picks it out. */
  patrol(): void;
  /** Dev only: a pod leaves, or the next time one comes back. With `damaged`, a damaged one comes home. */
  pod(damaged?: boolean): void;
  /** Dev only: a damaged pod comes home. */
  wreck(): void;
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
  const contact = new ContactHud(host);

  let pass: Pass | undefined;
  let along = 0;
  let clock = 0;
  let last = 0;
  let frame: number | undefined;
  let opened = false;
  let empty = 0;
  let stop = 0;
  let zoom = BASE_ZOOM;
  /** How far the camera has moved off its course to look at something, screen px at zoom 1; not 0 only at or near the closest stop. */
  let aim: readonly [number, number] = [0, 0];
  /** `start` is when the frame locks on, after the search if there is one. */
  let move: { from: number; to: number; start: number; aimFrom: readonly [number, number]; aimTo: readonly [number, number]; search?: Search } | undefined;
  /** `clock` time of the next zoom, once the ship has reached the middle of the screen. */
  let zoomDue: number | undefined;
  let wing: { of: Wing; from: readonly [number, number]; along: number } | undefined;
  /** `clock` time of the next group of fighters. */
  let wingDue: number | undefined;
  let over = Math.random() < 0.5;
  const flying: Craft[] = [];
  /** Which of the empty cradles have a pod in them during this crossing, and in what state; settled before the ship is in view. */
  const docked: ('' | 'sound' | 'damaged')[] = POD_BAYS.map(() => '');
  /** The pod on the move: `t` is its place in the flight (`podAt`), which a return runs backwards. */
  let moving: { bay: number; t: number; back: boolean; rough: boolean } | undefined;
  let podDue: number | undefined;
  /** The patrol far below: `t` seconds on its way; `noticed` is when the camera picked it out, `pick` whether it will. */
  let patrol: { of: Patrol; t: number; pick: boolean; noticed?: number; part?: Part } | undefined;
  let patrolTimer: number | undefined;
  let patrolled = false;
  let lastWing: string | undefined;
  let devLaunch = true;
  const awake = (): boolean => !ship.lost && !host.hidden && !document.hidden;

  const setCamera = (to: number, at: readonly [number, number]): void => {
    zoom = to;
    aim = at;
    planet.style.scale = to === BASE_ZOOM ? '' : String((to / BASE_ZOOM) ** PLANET_SHARE);
    planet.style.translate = at[0] || at[1] ? `${-at[0] * to * PLANET_PAN}px ${-at[1] * to * PLANET_PAN}px` : '';
  };
  /** The ship's middle on the screen at a zoom, now or `seconds` from now. */
  const shipAt = (of: Pass, h: number, at: number, seconds = 0): { x: number; y: number } => {
    const { x, y } = placeShip(of, along + of.speed * seconds, h, at);
    return { x: x - aim[0] * at, y: y - aim[1] * at };
  };
  /** How far along its course the ship seems to be, given where the camera looks. */
  const seenAlong = (of: Pass): number => along - aim[0] * Math.cos(of.heading) - aim[1] * Math.sin(of.heading);
  /** Puts the canvas over a part of the screen, or back over all of it. */
  const setPart = (part: Part | undefined): void => {
    const { style } = canvas, d = drawDensity();
    style.width = style.height = part ? `${part.size / d}px` : '';
    style.translate = part ? `${part.left / d}px ${part.top / d}px` : '';
  };
  /** Draws the ship on its pass `of` and what flies by it, or only the patrol when the ship is not in view. */
  const paint = (of: Pass | undefined, still: boolean): void => {
    const w = window.innerWidth, h = window.innerHeight;
    canvas.hidden = false;
    const scale = shipScale(w, h) * zoom;
    const pose = of ? { ...shipAt(of, h, zoom), heading: of.heading, scale } : { x: 0, y: 0, heading: 0, scale };
    if (still) placeWing(STILL_WING, STILL_AT, 0, h, scale, 0, flying);
    else if (wing) placeWing(wing.of, wing.from, wing.along, h, shipScale(w, h) * BASE_ZOOM, clock, flying);
    else flying.length = 0;
    if (!still && of) addPods();
    const seen = !still && patrol ? followPatrol(patrol, pose, w, h) : undefined;
    const part = !of && patrol && seen ? (patrol.part = partRound(seen, w, h, drawDensity(), patrol.part?.size)) : undefined;
    setPart(part);
    ship.draw(w, h, pose, { brightness: BRIGHTNESS, ship: of !== undefined, beacons: still || !flickerAllowed() ? 'steady' : clock, spin: still ? SPIN_STILL : SPIN_STILL + clock * SPIN_RATE }, flying, part);
  };
  /** Adds the patrol's fighters and puts the brackets round them while the camera has noticed them; returns where they are. */
  const followPatrol = (one: NonNullable<typeof patrol>, pose: { x: number; y: number; heading: number; scale: number }, w: number, h: number): Extent => {
    // A zoom moves it as it moves the planet.
    const [x, y] = leaderAt(one.of, one.t), k = (zoom / BASE_ZOOM) ** PLANET_SHARE;
    const lead = [x * k - aim[0] * zoom * PLANET_PAN, y * k - aim[1] * zoom * PLANET_PAN] as const;
    const seen: Extent = placePatrol(one.of, lead, pose, pose.heading, pose.scale, clock, flying);
    const inside = Math.abs(seen.x) < w * 0.44 && Math.abs(seen.y) < h * 0.42;
    // It is picked out on its way in, and never while a zoom has the brackets.
    if (one.pick && one.noticed === undefined && inside && !move && one.t < one.of.lasts * 0.6) one.noticed = clock;
    if (one.noticed === undefined) return seen;
    if (move || !contact.update(clock - one.noticed, seen.x, seen.y, seen.half, one.of.name, one.of.slots.length, rangeOf(one.of, [x, y]))) {
      contact.stop();
      one.noticed = undefined;
      one.pick = false;
    }
    return seen;
  };
  const dropPatrol = (): void => {
    patrol = undefined;
    contact.stop();
  };
  const sendPatrol = (pick: boolean): void => {
    contact.stop();
    patrol = { of: choosePatrol(Math.random, window.innerWidth, window.innerHeight, lastWing), t: 0, pick };
    lastWing = patrol.of.name;
    run();
  };
  const schedulePatrol = (): void => {
    if (patrolTimer !== undefined) return;
    patrolTimer = window.setTimeout(() => {
      patrolTimer = undefined;
      if (!awake() || menuStill()) return; // wake() starts it again
      if (!patrol) sendPatrol(Math.random() < CONTACT_CHANCE);
      schedulePatrol();
    }, between(patrolled ? PATROL_GAP_S : FIRST_PATROL_S) * 1000);
    patrolled = true;
  };
  const addPods = (): void => {
    docked.forEach((there, i) => {
      if (there) flying.push(podAt(POD_BAYS[i], 0, there === 'damaged'));
    });
    if (moving) flying.push(podAt(POD_BAYS[moving.bay], moving.t, moving.rough));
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
  const startZoom = (to: number, search?: Search): void => {
    const wait = search?.lasts ?? 0;
    move = { from: zoom, to, start: clock + wait, aimFrom: aim, aimTo: [0, 0], search };
    if (pass && search) {
      // Aimed so that what was found is in the middle when the lens stops; the ship keeps its steady pace throughout.
      const w = window.innerWidth, h = window.innerHeight;
      const { x, y, near } = seenAt(pointOf(search.looks[search.looks.length - 1]), placeShip(pass, along + pass.speed * (wait + ZOOM_TOTAL_S), h, 1), pass.heading, shipScale(w, h));
      move.aimTo = [x / near, y / near];
    }
    hud.play(move.from, move.to, wait, menuDetail() === 'full');
  };
  const pointOf = ([x, y, z]: Point): { x: number; y: number; z: number } => ({ x, y, z });
  /** Looks for something to zoom in on; undefined if nothing in view is worth it. */
  const search = (of: Pass, w: number, h: number): Search | undefined => {
    const scale = shipScale(w, h);
    return planSearch(
      Math.random,
      (at, seconds) => seenAt(pointOf(at), shipAt(of, h, zoom, seconds), of.heading, scale * zoom),
      w,
      h,
      (FULL * zoom) / CLOSE,
      ([x]) => centred(of, -x * scale, w, h, STAY_S),
    );
  };
  /** The frame's middle: on what is being looked at, or on what filled the screen when zooming out. */
  const frameAt = (of: Pass, w: number, h: number, t: number): { x: number; y: number } => {
    if (!move?.search) return { x: ((move?.aimFrom[0] ?? 0) - aim[0]) * zoom, y: ((move?.aimFrom[1] ?? 0) - aim[1]) * zoom };
    const { looks, lasts } = move.search;
    const { from, to, p } = searchAt(move.search, t + lasts);
    const ship = shipAt(of, h, zoom), scale = shipScale(w, h) * zoom;
    const a = seenAt(pointOf(looks[from]), ship, of.heading, scale), b = seenAt(pointOf(looks[to]), ship, of.heading, scale);
    return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
  };
  const runZoom = (now: Pass, w: number, h: number): void => {
    if (move) {
      const { from, to, aimFrom, aimTo } = move;
      const t = clock - move.start;
      const next = zoomAt(t, from, to), k = panAt(next, from, to);
      setCamera(next, [aimFrom[0] + (aimTo[0] - aimFrom[0]) * k, aimFrom[1] + (aimTo[1] - aimFrom[1]) * k]);
      const { x, y } = frameAt(now, w, h, t);
      hud.update(t, zoom, x, y, !move.search ? '' : t < 0 ? 'SEARCHING' : `LOCK: ${move.search.name}`);
      if (t >= ZOOM_TOTAL_S) {
        setCamera(to, aimTo);
        move = undefined;
        hud.stop();
        zoomDue = clock + between(ZOOM_GAP_S);
      }
    } else if (centred(now, seenAlong(now), w, h, ZOOM_TOTAL_S + 4)) {
      zoomDue ??= clock + between(FIRST_ZOOM_S);
      if (clock < zoomDue || moving || patrol?.noticed !== undefined) return; // a zoom would lose the pod off the edge, or the contact
      const to = nextZoom(zoom, Math.random);
      startZoom(to, to === CLOSE && Math.random() < SEARCH_CHANCE ? search(now, w, h) : undefined);
    }
  };
  /** Sends a group from astern: it starts off the screen however far out the camera zooms meanwhile, and if it looks straight ahead again. */
  const sendWing = (of: Pass, w: number, h: number): void => {
    const next = chooseWing(Math.random, over, of.offset > 0 ? -1 : 1);
    over = !over;
    const from = viewCentre(shipAt(of, h, zoom), of.heading, shipScale(w, h) * zoom);
    wing = { of: next, from, along: -wingReach(next, of, w, h, shipScale(w, h) * ZOOM_STOPS[0]) - Math.hypot(...aim) / shipScale(w, h) };
  };
  const runWing = (of: Pass, w: number, h: number, dt: number, here: boolean): void => {
    if (wing) {
      wing.along += wing.of.speed * dt;
      const scale = shipScale(w, h) * zoom;
      const [x, y] = viewCentre(shipAt(of, h, zoom), of.heading, scale);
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
    const { x, y, near } = seenAt(podAt(POD_BAYS[bay], t), shipAt(of, h, at), of.heading, shipScale(w, h) * at);
    const room = 460 * shipScale(w, h) * at * near; // the pod and its flames
    return Math.abs(x) > w / 2 + room || Math.abs(y) > h / 2 + room;
  };
  const sendPod = (of: Pass, bay: number, w: number, h: number, rough?: boolean): void => {
    let t = 0;
    const back = !docked[bay];
    // A return starts where its flight is off the screen, however far out the camera zooms meanwhile.
    if (back) for (t = 4; t < POD_FLIGHT_S && !unseen(of, bay, t, w, h, ZOOM_STOPS[0]); ) t += 0.25;
    docked[bay] = '';
    moving = { bay, t, back, rough: back && (rough ?? Math.random() < DAMAGE_CHANCE) };
  };
  /** How far from the middle of the screen a cradle will be in `seconds`, as a share of the way to the edge (stricter towards the top and bottom, where pods head: they need room to be seen). */
  const bayAt = (of: Pass, bay: number, w: number, h: number, seconds: number): number => {
    const [x, y, z] = POD_BAYS[bay].at;
    const later = shipAt(of, h, zoom, seconds);
    const seen = seenAt({ x, y, z }, later, of.heading, shipScale(w, h) * zoom);
    return Math.max(Math.abs(seen.x) / (w / 2), (Math.abs(seen.y) / (h / 2)) * 1.1);
  };
  const runPods = (of: Pass, w: number, h: number, dt: number, here: boolean): void => {
    if (moving) {
      moving.t += moving.back ? -dt : dt;
      if (moving.back ? moving.t > 0 : moving.t < POD_FLIGHT_S && (moving.t < 4 || !unseen(of, moving.bay, moving.t, w, h, zoom))) return;
      docked[moving.bay] = !moving.back ? '' : moving.rough ? 'damaged' : 'sound';
      moving = undefined;
      podDue = clock + between(POD_GAP_S);
    } else if (here) {
      podDue ??= clock + between(FIRST_POD_S);
      if (clock < podDue || move) return;
      // Only where the cradle itself will be in view for the part that matters: the leaving, or the docking at the end.
      // A damaged one stays where it is.
      const good = POD_BAYS.map((_, i) => i).filter((i) => docked[i] !== 'damaged' && (docked[i] ? bayAt(of, i, w, h, 0) < 0.8 && bayAt(of, i, w, h, 5) < 0.8 : bayAt(of, i, w, h, 9) < 0.8 && bayAt(of, i, w, h, 16) < 0.8));
      if (good.length) sendPod(of, good[Math.floor(Math.random() * good.length)], w, h);
      else podDue = clock + 1;
    }
  };
  /** Moves the ship and everything about it on; returns whether there is anything of it to see. */
  const cross = (of: Pass, dt: number): boolean => {
    along += of.speed * dt;
    const w = window.innerWidth, h = window.innerHeight;
    runZoom(of, w, h);
    const { from, to } = passSpan(of, w, h, zoom);
    const seen = seenAlong(of);
    const here = seen >= from && seen <= to;
    runWing(of, w, h, dt, here);
    runPods(of, w, h, dt, here);
    // The last fighters and pods are let through before the cuts go on.
    if (!wing && !moving && seen > to) {
      clear();
      onClear();
      return false;
    }
    return here || wing !== undefined || moving !== undefined;
  };
  const tick = (now: number): void => {
    frame = undefined;
    if (!(pass || patrol) || !awake() || menuStill()) return; // wake() carries on from here
    if (menuDetail() !== 'full' && now - last < SIMPLE_FRAME_MS) {
      frame = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(0.1, (now - last) / 1000); // a stalled tab does not make the ship leap
    last = now;
    clock += dt;
    if (patrol) {
      patrol.t += dt;
      if (patrol.t > patrol.of.lasts) dropPatrol();
    }
    const ship = pass !== undefined && cross(pass, dt);
    if (ship || patrol) paint(ship ? pass : undefined, false); // else it is still on its way in
    else canvas.hidden = true;
    if (!pass && !patrol) return;
    frame = requestAnimationFrame(tick);
  };
  const run = (): void => {
    if (frame !== undefined || !awake()) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const wake = (): void => {
    if (!awake()) return;
    if (menuStill()) {
      dropPatrol();
      // A still picture: the ship parked with its pods in view, beacons steady.
      clear();
      setCamera(BASE_ZOOM, [0, 0]);
      along = 0;
      paint(STILL, true);
      return;
    }
    schedulePatrol();
    if (pass || patrol) run();
    else canvas.hidden = true;
  };
  /** Dev only: gives up on a zoom and looks straight ahead again. */
  const straighten = (): void => {
    if (move) hud.stop();
    move = undefined;
    setCamera(zoom, [0, 0]);
  };
  const bring = (seconds: number): number => {
    pass = choosePass(Math.random);
    along = approach(pass, window.innerWidth, window.innerHeight, zoom, seconds);
    empty = Math.round(between(EMPTY_VIEWS));
    for (let i = 0; i < docked.length; i++) docked[i] = Math.random() < 0.5 ? 'sound' : '';
    wake();
    return pass.heading;
  };
  ship.onLost = () => {
    const was = pass;
    dropPatrol();
    clear();
    if (was) onClear();
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('resize', () => {
    if (menuStill()) wake();
  });
  onMenuDetailChange(wake);
  wake();
  return {
    wake,
    crossing: () => pass !== undefined,
    nextView() {
      if (ship.lost || menuStill()) return undefined;
      dropPatrol(); // another view: it is not there
      clear();
      setCamera(BASE_ZOOM, [0, 0]);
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
      if (menuStill() || ship.lost) return;
      if (!pass) bring(0);
      straighten();
      along = -DEV_STOPS[stop++ % DEV_STOPS.length] * shipScale(window.innerWidth, window.innerHeight);
    },
    zoom() {
      if (pass && !move) startZoom(nextZoom(zoom, Math.random));
    },
    search() {
      if (menuStill() || ship.lost || move) return;
      if (!pass) this.step();
      if (zoom === CLOSE) setCamera(BASE_ZOOM, [0, 0]); // already as close as it gets
      if (pass) startZoom(CLOSE, search(pass, window.innerWidth, window.innerHeight));
    },
    fighters() {
      if (menuStill() || ship.lost) return;
      if (!pass) this.step();
      if (pass) sendWing(pass, window.innerWidth, window.innerHeight);
    },
    patrol() {
      if (!menuStill() && !ship.lost) sendPatrol(true);
    },
    wreck() {
      this.pod(true);
    },
    pod(damaged?: boolean) {
      if (menuStill() || ship.lost) return;
      if (!pass) this.step();
      if (!pass) return;
      const w = window.innerWidth, h = window.innerHeight;
      const of = pass;
      const bay = POD_BAYS.map((_, i) => i).sort((a, b) => bayAt(of, a, w, h, 5) - bayAt(of, b, w, h, 5))[0];
      if (bayAt(of, bay, w, h, 5) > 0.8) {
        straighten();
        along = -POD_BAYS[bay].at[0] * shipScale(w, h);
      }
      docked[bay] = !damaged && devLaunch ? 'sound' : '';
      if (!damaged) devLaunch = !devLaunch;
      sendPod(of, bay, w, h, damaged ? true : undefined);
    },
  };
}
