import type { Graphics } from 'pixi.js';

/**
 * The HQ cargo pod: what the first seconds of a match look like. A shipping-container pod, wider than the HQ it carries,
 * with a thruster on each corner, brakes down onto the site with the HQ strapped beneath it. It hangs there while the HQ
 * is set down (the server adds the HQ at `land`; the pod covers the site, so it does not just appear), kicks up dust,
 * then climbs away off the map and uncovers it. Looks only; the server decides when the HQ lands, when its units come
 * out and when orders are accepted (`DROP_*` in the engine). The client draws the flight over the same number of ticks
 * from the moment the `drop` message arrives, and holds input until the server's tick passes `unlock`.
 */

/** What the `drop` message said, with the wall-clock time the drop began (ms, `performance.now()`). */
export interface DropState {
  /** Top-left tile and width of the HQ, in tiles. */
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly startMs: number;
  /** Server ticks: when the pod appeared, the HQ was set down, the units came out, and orders were accepted again. */
  readonly start: number;
  readonly land: number;
  readonly deploy: number;
  readonly unlock: number;
}

/** How high the pod starts, how high it hovers while the HQ is set down, and how high it is when it has left, in tiles. */
export const POD_START_HEIGHT = 36;
export const POD_HOVER_HEIGHT = 1.1;
export const POD_EXIT_HEIGHT = 70;
/** The pod's length and width as a share of the HQ's width: it covers the whole site. */
export const POD_LENGTH = 1.9;
export const POD_WIDTH = 1.12;
/** Share of the time between landing and unlock the pod hangs over the site before it climbs. */
const HOLD = 0.3;
/** Heights (tiles) below which the thrusters scour the ground, and the time (ticks) the landing ring of dust takes. */
const BLAST_HEIGHT = 12;
const RING_TICKS = 12;
/** The pod's lean (radians) over the site and from `LEAN_HEIGHT` tiles up, and how far its nozzles are below its middle, as a share of its length. */
const LEAN_LOW = 0.1;
const LEAN_HIGH = 0.5;
const LEAN_HEIGHT = 20;
const NOZZLE_DEPTH = 0.28;
const BOX = 0x44586a;
const BOX_DARK = 0x2a3846;
const BOX_LIGHT = 0x6a7f92;
const STRAP = 0xc9a227;
const NOZZLE = 0x20262e;
const FIRE = 0xffa43a;
const FIRE_CORE = 0xfff1c9;
/** A thruster's flame from the outside in: half width (nozzle radii), length, colour and strength. */
const FLAME = [[1.25, 1, 0xff7a2a, 0.22], [1, 0.85, FIRE, 0.4], [0.72, 0.62, 0xffd27a, 0.6], [0.42, 0.42, FIRE_CORE, 0.9]] as const;
const MARK = 0xffd24a;
const DUST = 0xa89c88;
/** The container's colours, for the pods slung under the menu's mothership (`mothership/model.ts`). */
export const POD_COLOURS = { box: BOX, dark: BOX_DARK, strap: STRAP, nozzle: NOZZLE } as const;

export interface PodFlight {
  /** Server ticks since the pod appeared (fractional). */
  readonly ticks: number;
  /** Height above the ground, in tiles. */
  readonly height: number;
  /** Engine power, 0 (off) to 1. */
  readonly throttle: number;
  /** 0 on the way down and while hovering, 0 to 1 as it climbs away. */
  readonly leaving: number;
}

/** Where the pod is and how hard it is burning, by how long ago it appeared. */
export function podFlight(drop: DropState, nowMs: number, tickMs: number): PodFlight {
  const ticks = Math.max(0, (nowMs - drop.startMs) / tickMs);
  const down = Math.max(1, drop.land - drop.start);
  if (ticks < down) {
    // Braking: it slows to a hover over the site, so the engines work harder the nearer it gets.
    const p = ticks / down;
    return { ticks, height: POD_HOVER_HEIGHT + (POD_START_HEIGHT - POD_HOVER_HEIGHT) * (1 - p) * (1 - p), throttle: 0.55 + 0.4 * p, leaving: 0 };
  }
  const span = Math.max(1, drop.unlock - drop.land);
  const q = Math.max(0, Math.min(1, (ticks - down) / span));
  const climb = Math.max(0, (q - HOLD) / (1 - HOLD));
  return { ticks, height: POD_HOVER_HEIGHT + POD_EXIT_HEIGHT * climb * climb, throttle: 0.8 + 0.2 * climb, leaving: climb };
}

/** Where everything is on screen this frame (pixels); one object is reused, as the renderer reads it for the lights too. */
export interface PodLayout {
  flight: PodFlight;
  /** Centre of the HQ's site, and half its width. */
  cx: number;
  cy: number;
  r: number;
  /** Centre of the pod, its length and width (these grow with height). */
  px: number;
  py: number;
  len: number;
  wid: number;
  /** Nozzle radius. */
  nr: number;
  /** Size of the pod's footprint on the ground (no perspective). */
  groundLen: number;
  groundWid: number;
  /** 0..1: how much the pod is showing (Reduce motion fades it in and out). */
  alpha: number;
  /** 0..1: how hard the thrusters are scouring the ground (nothing when high up). */
  heat: number;
  /** Ticks since the HQ was set down (negative before). */
  sinceLand: number;
  /** How far it leans back (radians): steep while it is high, showing its side, and nearly flat over the site. */
  lean: number;
  /** How far it is turned off its line (radians), as it holds itself steady. */
  sway: number;
  /** The nozzles on the screen: half the distance between the two rows, and how far they are below the pod's middle. */
  nozzleHalf: number;
  nozzleDown: number;
}

const layout: PodLayout = { flight: { ticks: 0, height: 0, throttle: 0, leaving: 0 }, cx: 0, cy: 0, r: 0, px: 0, py: 0, len: 0, wid: 0, nr: 0, groundLen: 0, groundWid: 0, alpha: 1, heat: 0, sinceLand: 0, lean: 0, sway: 0, nozzleHalf: 0, nozzleDown: 0 };

/** Works out where the pod is. The returned object is shared: use it before the next call. */
export function podLayout(drop: DropState, nowMs: number, tickMs: number, ox: number, oy: number, scale: number, still: boolean): PodLayout {
  const f = podFlight(drop, nowMs, tickMs);
  const L = layout;
  L.flight = f;
  L.cx = ox + (drop.x + drop.size / 2) * scale;
  L.cy = oy + (drop.y + drop.size / 2) * scale;
  L.r = (drop.size / 2) * scale;
  const down = Math.max(1, drop.land - drop.start);
  const height = still ? POD_HOVER_HEIGHT : f.height;
  // Perspective: higher means nearer the camera, so larger.
  const s = 1 + (height - POD_HOVER_HEIGHT) * 0.012;
  L.groundLen = L.r * 2 * POD_LENGTH;
  L.groundWid = L.r * 2 * POD_WIDTH;
  L.len = L.groundLen * s;
  L.wid = L.groundWid * s;
  L.nr = L.groundWid * 0.085;
  L.px = L.cx;
  L.py = L.cy - (height - POD_HOVER_HEIGHT) * scale;
  // Reduce motion: fade in while it would fall, fade out while it would climb.
  L.alpha = still ? Math.min(Math.min(1, f.ticks / down), 1 - Math.max(0, Math.min(1, (f.ticks - down) / Math.max(1, drop.unlock - drop.land)))) : 1;
  L.heat = f.throttle * Math.max(0, Math.min(1, 1 - (height - POD_HOVER_HEIGHT) / BLAST_HEIGHT));
  L.sinceLand = f.ticks - down;
  const high = Math.min(1, (height - POD_HOVER_HEIGHT) / LEAN_HEIGHT);
  L.lean = LEAN_LOW + (LEAN_HIGH - LEAN_LOW) * high * (2 - high);
  L.sway = still ? 0 : Math.sin(nowMs / 310) * 0.012 * (1 + high);
  if (!still) L.lean += Math.sin(nowMs / 430) * 0.015;
  L.nozzleHalf = (L.wid / 2) * Math.cos(L.lean);
  L.nozzleDown = L.len * NOZZLE_DEPTH * Math.sin(L.lean);
  return L;
}

/**
 * Draws the pod over the HQ's site: the landing mark, dust and shadow on the ground, the corner thrusters' flames and the
 * container with the HQ strapped under it. When `still` (Reduce motion) it does not move: it fades in over the site,
 * stays, and fades out, with no dust and no flicker. With `flat` false the container is left out: the 3D one
 * (`dropPodView.ts`) goes on top. Tile coordinates are turned to screen ones with `ox`, `oy` and `scale`.
 */
export function drawDropPod(g: Graphics, drop: DropState, nowMs: number, tickMs: number, ox: number, oy: number, scale: number, still: boolean, flat = true): void {
  const L = podLayout(drop, nowMs, tickMs, ox, oy, scale, still);
  const f = L.flight;
  const { cx, cy, r, px, py, len, wid, nr, alpha } = L;
  const arriving = Math.min(1, f.ticks / Math.max(1, drop.land - drop.start));
  // The landing mark: a ring that tightens onto the site as the pod nears, so the player can see where it will come down.
  const markAlpha = still ? alpha : 1 - f.leaving;
  const pulse = still ? 0 : (nowMs / 160) % 1;
  g.circle(cx, cy, r * (1.9 - 0.7 * arriving)).stroke({ width: Math.max(2, scale * 0.08), color: MARK, alpha: (0.35 + 0.35 * arriving) * markAlpha });
  g.circle(cx, cy, r * (1.1 + 0.25 * pulse)).stroke({ width: Math.max(1.5, scale * 0.05), color: MARK, alpha: 0.5 * (1 - pulse) * markAlpha });

  // The shadow stays on the ground, larger and fainter the higher the pod is.
  const spread = len / L.groundLen;
  g.rect(cx - L.groundLen * spread * 0.5, cy - L.groundWid * spread * 0.5 + r * 0.1, L.groundLen * spread, L.groundWid * spread).fill({ color: 0x000000, alpha: Math.max(0.05, 0.3 / spread) * alpha });

  const gx0 = cx - L.groundLen / 2;
  const gy0 = cy - L.groundWid / 2 + r * 0.1;
  if (!still && L.heat > 0.02) {
    // Dust blown out from under each thruster, and a ring of it rolling away from the site as the HQ is set down.
    for (let c = 0; c < 4; c++) {
      const dx = gx0 + (c & 1) * L.groundLen;
      const dy = gy0 + (c >> 1) * L.groundWid;
      for (let k = 0; k < 6; k++) {
        const phase = (nowMs / 650 + k / 6 + c * 0.27) % 1;
        const a = k * 1.05 + c * 0.9 + nowMs / 1400;
        const d = nr * (1 + 7 * phase) * (0.7 + 0.5 * L.heat);
        g.circle(dx + Math.cos(a) * d, dy + Math.sin(a) * d * 0.8, nr * (1.1 + 2.6 * phase)).fill({ color: DUST, alpha: 0.2 * L.heat * (1 - phase) });
      }
    }
    const u = L.sinceLand / RING_TICKS;
    if (u > 0 && u < 1) {
      g.ellipse(cx, cy + r * 0.1, r * (1.3 + 1.9 * u), r * (1.0 + 1.5 * u)).stroke({ width: Math.max(3, scale * (0.5 - 0.35 * u)), color: DUST, alpha: 0.4 * (1 - u) });
    }
  }

  // Corner thrusters: flames plumed down the screen (towards the ground) with a glow where they burn.
  let i = 0;
  for (const sy of [-1, 1]) {
    for (const sx of [-1, 1]) {
      const nx = px + sx * len * 0.5;
      const ny = flat ? py + sy * wid * 0.5 : py + sy * L.nozzleHalf + L.nozzleDown;
      const flick = still ? 1 : 0.85 + 0.15 * Math.sin(nowMs / 37 + i * 1.9) + 0.08 * Math.sin(nowMs / 23 + i);
      const plume = nr * (1.2 + 4.5 * f.throttle) * flick * (still ? 0.4 : 1);
      if (!flat) {
        // Rounded tongues, one inside the other, from the mouth of the bell.
        for (const [w, l, color, a] of FLAME) {
          const half = nr * w, tip = ny + plume * 1.25 * l;
          g.moveTo(nx - half, ny).bezierCurveTo(nx - half * 1.25, ny + (tip - ny) * 0.45, nx - half * 0.25, ny + (tip - ny) * 0.8, nx, tip);
          g.bezierCurveTo(nx + half * 0.25, ny + (tip - ny) * 0.8, nx + half * 1.25, ny + (tip - ny) * 0.45, nx + half, ny).fill({ color, alpha: a * alpha });
        }
        i++;
        continue;
      }
      g.circle(nx, ny, nr * 3.2).fill({ color: FIRE, alpha: 0.1 * f.throttle * alpha });
      g.poly([nx - nr * 0.9, ny, nx + nr * 0.9, ny, nx, ny + plume]).fill({ color: FIRE, alpha: 0.6 * alpha });
      g.poly([nx - nr * 0.45, ny, nx + nr * 0.45, ny, nx, ny + plume * 0.55]).fill({ color: FIRE_CORE, alpha: 0.85 * alpha });
      i++;
    }
  }

  if (!flat) return;

  // The container: roof with corrugation, a rim, door end, cargo straps and corner castings.
  const x0 = px - len / 2;
  const y0 = py - wid / 2;
  g.rect(x0, y0, len, wid).fill({ color: BOX, alpha }).stroke({ width: Math.max(1, wid * 0.03), color: BOX_DARK, alpha });
  const ribs = 18;
  for (let k = 1; k < ribs; k++) {
    const rx = x0 + (len * k) / ribs;
    g.moveTo(rx, y0 + wid * 0.06).lineTo(rx, y0 + wid * 0.94).stroke({ width: Math.max(1, len * 0.01), color: k % 2 ? BOX_DARK : BOX_LIGHT, alpha: 0.5 * alpha });
  }
  // The HQ hangs below in two heavy straps: bands over the roof with a buckle on each edge.
  for (const at of [0.3, 0.64]) {
    const sx = x0 + len * at;
    g.rect(sx - len * 0.016, y0, len * 0.032, wid).fill({ color: STRAP, alpha: 0.85 * alpha });
    g.rect(sx - len * 0.03, y0 - wid * 0.02, len * 0.06, wid * 0.1).fill({ color: BOX_DARK, alpha });
    g.rect(sx - len * 0.03, y0 + wid * 0.92, len * 0.06, wid * 0.1).fill({ color: BOX_DARK, alpha });
  }
  // Door end: two leaves, a divider and the locking bars.
  const dx = x0 + len * 0.9;
  g.rect(dx, y0 + wid * 0.06, len * 0.09, wid * 0.88).fill({ color: BOX_DARK, alpha: 0.7 * alpha });
  g.moveTo(dx, py).lineTo(dx + len * 0.09, py).stroke({ width: Math.max(1, wid * 0.025), color: BOX_LIGHT, alpha: 0.8 * alpha });
  // A pale stencilled panel at the other end.
  g.rect(x0 + len * 0.06, py - wid * 0.1, len * 0.12, wid * 0.2).fill({ color: 0xd8dde2, alpha: 0.55 * alpha });
  // Corner castings carry the thrusters; running lights blink on them (red on the left, green on the right).
  const cast = wid * 0.17;
  const blink = still ? 1 : 0.35 + 0.65 * (Math.sin(nowMs / 260) > 0.4 ? 1 : 0);
  for (const sy of [-1, 1]) {
    for (const sx of [-1, 1]) {
      const nx = px + sx * len * 0.5;
      const ny = py + sy * wid * 0.5;
      g.rect(nx - cast / 2, ny - cast / 2, cast, cast).fill({ color: BOX_DARK, alpha });
      g.circle(nx, ny, nr * 1.35).fill({ color: NOZZLE, alpha });
      g.circle(nx, ny, nr * 0.8).fill({ color: FIRE_CORE, alpha: (0.35 + 0.6 * f.throttle) * alpha });
      const lx = nx - sx * cast * 0.9;
      g.circle(lx, ny - sy * cast * 0.4, Math.max(1.5, nr * 0.32)).fill({ color: sx < 0 ? 0xff4a3a : 0x4aff7a, alpha: blink * alpha });
    }
  }
}
