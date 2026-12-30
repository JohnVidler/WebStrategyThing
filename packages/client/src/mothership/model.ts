/**
 * The mothership, from stern to bow: a drive section (engine bells, reactors, radiators, propellant tanks), a long spine
 * with the drop pods clamped along both sides under gantries, the crew's spin habitat (`spinner.ts`) ahead of them, outriggers
 * from end to end, and a fore section with the hangars, crew decks and bridge.
 * The pods (`pod.ts`) are the ones that deliver the HQ at the start of a match, the craft in the hangars are `fighter.ts`.
 */
import { MeshBuilder, Surface, type BlockPaint, type Flat, type Paint, type Point } from './builder';
import { addFighter } from './fighter';
import { addWear } from './wear';
import { POD_LEN, POD_TALL, POD_WID, addPod } from './pod';
import { SPIN_X } from './spinner';

/** A light at one of the ship's extremities that flashes twice, then waits. */
export interface Beacon {
  readonly at: Point;
  readonly colour: number;
  /** Seconds its flashes lag behind the cycle. */
  readonly delay: number;
  /** How far its light spreads; 120 when left out. */
  readonly radius?: number;
}

/** A steady soft light: an engine, a hangar mouth, a lamp. `stretch` pulls it out towards the stern (a plume). */
export interface Glow {
  readonly at: Point;
  readonly colour: number;
  readonly radius: number;
  readonly power: number;
  readonly stretch?: number;
  /** Burns with the engines (`ShipLook.engines`). */
  readonly engine?: boolean;
  /** A main engine's torch: drawn with a core, shock diamonds and a flow, not as a plain streak. */
  readonly drive?: boolean;
  /** A pod's lift flame: a stretched light that points down out of its bell, whichever way the pod has turned. */
  readonly down?: boolean;
  /** Direction a stretched light points, radians from astern. */
  readonly turn?: number;
  /** One of the small manoeuvring jets (`Jet`): lit only by `Craft.jets`. */
  readonly jet?: number;
  /** A welder's arc: it comes and goes (`weldLevel`), this many seconds behind the others. */
  readonly weld?: number;
}

export interface ShipModel {
  readonly vertices: Uint8Array<ArrayBuffer>;
  readonly count: number;
  readonly beacons: readonly Beacon[];
  readonly glows: readonly Glow[];
  /** For a small craft that belongs in a place on the ship: how high it sits there, so that it is lit the same away from it. */
  readonly berth?: number;
}

/** The ship's ends and half its beam (ship pixels): enough to know when it is out of sight. */
export const SHIP_STERN = -3880;
export const SHIP_BOW = 3130;
export const SHIP_HALF_BEAM = 820;
/** The main engines' plumes: where they start, their half width and their length. The ship is in view until `PLUME_END` has gone. */
const PLUME_FROM = -3070;
const PLUME_WIDTH = 260;
const PLUME_LENGTH = 2600;
export const PLUME_END = PLUME_FROM - PLUME_LENGTH;
/** Middles of the ship's sections along its length (ship pixels), to aim a view at. */
export const SHIP_PARTS = { drive: -2350, podsAft: -900, podsForward: 500, fore: 2100 } as const;

const DARK = 0x141920;
const FRAME = 0x2b333e;
const HULL = 0x4b5665;
const HULL_DEEP = 0x3a4452;
const HULL_PALE = 0x68758a;
const STEEL = 0x8b95a5;
const WHITE = 0xaab4c2;
const FOIL = 0x8f7440;
const AMBER = 0xffc247;
const HAZARD = 0xc9a227;
const TEAM = 0x3f7fc4;
const LAMP = 0xffd9a0;
const DRIVE = 0x8fd8ff;
const RED = 0xff4a3a;
const STROBE = 0xe8f4ff;

const plates = (colour: number, chamfer = 10, side?: Paint): BlockPaint => ({ colour, surface: Surface.Plates, chamfer, side: side ?? { colour, surface: Surface.Plates } });

/** Pod slots along the spine: this many a side in each of two rows. The bay ahead of them is the spin habitat's (`spinner.ts`). */
export const STATIONS = 8;
export const PITCH = 320;
export const FIRST = -1280;
/** Slots whose pod has already been dropped (row, side, station): only the cradle is left. */
const EMPTY = new Set(['1,1,2', '1,-1,5', '0,1,6', '1,1,6', '1,-1,0']);

/** The pod controllers' cabin on top of the spine: the station it is at, half its length along the ship, and its back, front, floor and roof. */
export const CABIN = { station: 2, half: 37, back: -14, front: 62, floor: 222, roof: 264 } as const;

/** How far the outriggers run outboard of the gantries' ends, and an open claw's distance from the side of its pod's place. */
const OUTRIGGER = 48;
const CLAW = 24;

/** Centre line and floor height of each row of pods: the outer one hangs lower. */
export const POD_ROWS = [{ y: 104 + 44 + POD_WID / 2, z: -76 }, { y: 104 + 44 + POD_WID * 1.5 + 44, z: -118 }] as const;

/** Height of the middle of a pod clamped in the outer row. */
export const POD_BERTH = POD_ROWS[1].z + POD_TALL / 2;

/** An empty cradle a pod can leave from or come back to. */
export interface PodBay {
  /** Middle of a pod clamped in it, in ship space. */
  readonly at: Point;
  /** The side of the ship it is on: 1 is starboard. */
  readonly side: 1 | -1;
  /** Painted on the pod that belongs in it. */
  readonly number: number;
}

/** A cradle's number: 1 to 32 from the bow, across each station from port to starboard. */
export const podNumber = (row: number, side: number, station: number): number => (STATIONS - 1 - station) * 4 + (side < 0 ? 2 - row : 3 + row);

/** The empty cradles of the outer row, which have nothing outboard of them or below. */
export const POD_BAYS: readonly PodBay[] = [...EMPTY].map((key) => key.split(',').map(Number)).filter(([row]) => row === 1)
  .map(([row, side, i]) => ({ at: [FIRST + i * PITCH, side * POD_ROWS[row].y, POD_BERTH], side: side as 1 | -1, number: podNumber(row, side, i) }));

/** Small repeatable random numbers for the deck clutter, so the ship is the same ship every time. */
function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fittings on a gantry arm at `x` that only show from close by: a cable tray, lamps over the pods, bolted plates on the end block. */
function addGantryDetail(m: MeshBuilder, x: number, reach: number): void {
  const z = (y: number): number => 52 - ((y - 100) / (reach - 100)) * 38;
  for (const [dx, r, colour] of [[-6, 2.2, DARK], [-1, 1.8, FOIL], [4, 2.2, DARK]] as const) m.bar([x + dx, 106, z(106) + 6], [x + dx, reach - 16, z(reach - 16) + 6], r * 2, { colour });
  for (let y = 124; y < reach - 12; y += 30) m.box(x - 11, y - 1.5, x + 9, y + 1.5, z(y) + 2, z(y) + 9, { colour: STEEL });
  for (const y of [180, 262, 372, 452]) for (const s of [-1, 1]) {
    m.box(x + s * 21 - 5, y - 6, x + s * 21 + 5, y + 6, z(y) - 8, z(y) + 1, { colour: FRAME });
    m.box(x + s * 21 - 4, y - 5, x + s * 21 + 4, y + 5, z(y) - 9, z(y) - 8, { colour: 0xe8f0ff, glow: 0.9, rim: false });
  }
  // The end block: a hatch, a junction box with its hoses and lifting eyes.
  m.box(x - 15, reach - 10.8, x + 3, reach - 9.5, -42, -8, { colour: HULL, chamfer: 0.5 });
  m.bar([x - 1, reach - 12, -30], [x - 1, reach - 12, -20], 1.8, { colour: HAZARD });
  m.box(x + 6, reach - 14, x + 18, reach - 9, -20, 2, { colour: DARK });
  for (const u of [8, 12, 16]) m.bar([x + u, reach - 12, -20], [x + u, reach - 12, -52], 2, { colour: u === 12 ? 0x9a3428 : DARK });
  for (const s of [-1, 1]) m.drum(x + s * 15, reach + 2, 4, 24, 28, { colour: HAZARD });
}

/** The same for the walkway between the rows and the rail outboard of them: hand rails with posts, deck plates, a pipe run and marker lamps. */
function addWalkwayDetail(m: MeshBuilder, cx: number, wy: number, reach: number): void {
  const a = cx - PITCH / 2 + 26, b = cx + PITCH / 2 - 26;
  m.box(a, wy - 6.5, b, wy + 6.5, 8, 9, { colour: HULL, surface: Surface.Plates });
  for (const s of [-1, 1]) {
    // Broken where the clamps reach across.
    for (const [from, to] of [[a, cx - 72], [cx - 30, cx + 18], [cx + 60, b]] as const) {
      for (const up of [17, 25]) m.bar([from, wy + s * 8, up], [to, wy + s * 8, up], 1.7, { colour: HAZARD });
      for (let k = 0; k <= 2; k++) m.bar([from + ((to - from) * k) / 2, wy + s * 8, 8], [from + ((to - from) * k) / 2, wy + s * 8, 25.5], 1.9, { colour: HAZARD });
    }
  }
  for (const [dy, colour] of [[-3.4, FOIL], [0, STEEL], [3.4, DARK]] as const) m.bar([cx - PITCH / 2 + 24, reach + dy, -8], [cx + PITCH / 2 - 24, reach + dy, -8], 2.8, { colour });
  for (let x = a + 6; x < b; x += 34) m.box(x - 1.5, reach - 6.5, x + 1.5, reach + 6.5, -10, -5.6, { colour: FRAME });
  for (const u of [-90, 0, 90]) m.box(cx + u - 4, reach - 8, cx + u + 4, reach - 5.8, -20, -14, { colour: AMBER, glow: 0.8, rim: false });
}

/** `closed` builds the undersides too, for views that are not from above; `detail` dresses the pods for views from close by. */
export function buildMothership({ closed = false, detail = false } = {}): ShipModel {
  const cab = FIRST + CABIN.station * PITCH;
  // Only what the cabin looks down on needs to stand being looked at from close by.
  const m = new MeshBuilder(closed, detail ? (x, y) => Math.abs(x - cab) < 520 && y > -60 : undefined);
  const beacons: Beacon[] = [];
  const glows: Glow[] = [];
  const roll = dice(4711);
  const beacon = (at: Point, colour: number, delay: number): void => {
    m.drum(at[0], at[1], 7, at[2] - 27, at[2] - 4, { colour: STEEL }, 8);
    m.drum(at[0], at[1], 4, at[2] - 4, at[2], { colour, glow: 0.7 }, 8);
    beacons.push({ at, colour, delay });
  };
  /** Hatches, housings and vents scattered over a deck. */
  const clutter = (x0: number, y0: number, x1: number, y1: number, z: number, n: number): void => {
    for (let i = 0; i < n; i++) {
      const w = 14 + roll() * 44, h = 12 + roll() * 30;
      const x = x0 + roll() * Math.max(0, x1 - x0 - w), y = y0 + roll() * Math.max(0, y1 - y0 - h);
      const kind = roll();
      const colour = [HULL_DEEP, HULL_PALE, HULL, FRAME][Math.floor(roll() * 4)];
      if (kind < 0.6) m.box(x, y, x + w, y + h, z, z + 6 + roll() * 14, { colour, chamfer: 3 });
      else if (kind < 0.8) m.box(x, y, x + w, y + h, z, z + 5, { colour: DARK, surface: Surface.Ribs });
      else m.drum(x + h / 2, y + h / 2, h / 2, z, z + 8 + roll() * 12, { colour, chamfer: 3 }, 12);
    }
  };
  /** A twin-barrelled point-defence mount, as on the game's towers. */
  const turret = (x: number, y: number, z: number, aim: number): void => {
    m.drum(x, y, 30, z, z + 10, { colour: FRAME, chamfer: 3 });
    m.drum(x, y, 21, z + 10, z + 30, { colour: HULL_PALE, chamfer: 6 });
    const c = Math.cos(aim), s = Math.sin(aim);
    for (const o of [-7, 7]) m.bar([x - s * o, y + c * o, z + 20], [x - s * o + c * 58, y + c * o + s * 58, z + 20], 6, { colour: STEEL });
  };

  // ---- Spine ----
  const spineEnd = 1500;
  for (let i = 0; i < STATIONS + 1; i++) {
    const x0 = FIRST - PITCH / 2 + i * PITCH - 70, x1 = Math.min(spineEnd + 60, x0 + 140);
    // Armoured knots where the gantries join on; between them an open girder with tanks and conduits inside.
    m.box(x0, -104, x1, 104, -80, 62, plates(HULL, 14));
    m.box(x0 + 26, -58, x1 - 26, 58, 62, 84, plates(HULL_PALE, 8));
    clutter(x0 + 30, -50, x1 - 30, 50, 84, 4);
    if (i === STATIONS) break;
    const a = x1, b = x0 + PITCH;
    for (const y of [-84, 84]) for (const z of [48, -66]) m.bar([a, y, z], [b, y, z], 20, { colour: HULL_PALE });
    for (let k = 0; k < 2; k++) {
      const p = a + ((b - a) * k) / 2, q = a + ((b - a) * (k + 1)) / 2;
      m.bar([p, k % 2 ? 84 : -84, 48], [q, k % 2 ? -84 : 84, 48], 11, { colour: STEEL });
      m.bar([q, -84, 48], [q, 84, 48], 11, { colour: STEEL });
      for (const y of [-84, 84]) m.bar([p, y, k % 2 ? 48 : -66], [q, y, k % 2 ? -66 : 48], 11, { colour: STEEL });
    }
    const tank = i % 3 === 1 ? FOIL : i % 3 === 2 ? WHITE : HULL_PALE;
    for (const y of [-38, 38]) m.lathe(y, -20, [[a - 2, 9], [a + 8, 9], [a + 12, 24], [a + 26, 33], [b - 26, 33], [b - 12, 24], [b - 8, 9], [b + 2, 9]], { colour: tank, surface: Surface.Tube });
  }
  for (const [y, r, colour] of [[-70, 7, STEEL], [70, 7, STEEL], [-14, 9, HULL_DEEP], [12, 6, FOIL]] as const) {
    m.lathe(y, Math.abs(y) > 40 ? 70 : 92, [[-1500, r], [spineEnd, r]], { colour }, 6);
  }
  // The trunk the spin habitat turns on, with a bearing race either side of its drum.
  m.lathe(0, 0, [[FIRST - PITCH / 2 + STATIONS * PITCH + 60, 108], [1560, 108]], { colour: HULL, surface: Surface.Tube }, 18);
  for (const x of [SPIN_X - 66, SPIN_X + 66]) m.lathe(0, 0, [[x - 10, 108], [x - 10, 134], [x + 10, 134], [x + 10, 108]], { colour: STEEL }, 18);

  // The pod controllers' cabin: on a tower astride the girder, with a wide window over the starboard cradles (a briefing room: `plan.ts`).
  m.box(cab - 40, -72, cab + 40, 72, 54, 104, plates(HULL_DEEP, 6));
  m.box(cab - 24, CABIN.back + 4, cab + 24, CABIN.front - 18, 104, CABIN.floor - 14, { colour: HULL_PALE, surface: Surface.Plates, side: { colour: HULL_DEEP, surface: Surface.Windows } });
  for (const s of [-1, 1]) for (const y of [CABIN.back + 2, CABIN.front - 16]) m.bar([cab + s * 36, y, 104], [cab + s * 26, y, CABIN.floor - 12], 6, { colour: STEEL });
  m.box(cab - CABIN.half - 6, CABIN.back - 6, cab + CABIN.half + 6, CABIN.front - 4, CABIN.floor - 14, CABIN.floor, plates(HULL_PALE, 4));
  m.box(cab - CABIN.half, CABIN.back, cab + CABIN.half, CABIN.front, CABIN.floor, CABIN.roof, { ...plates(HULL, 6), side: { colour: HULL_DEEP, surface: Surface.Plates } });
  m.box(cab - 30, CABIN.front - 1, cab + 30, CABIN.front + 1.5, CABIN.floor + 5, CABIN.roof - 8, { colour: 0x6b5a40, glow: 0.5 });
  for (const s of [-1, 1]) {
    m.box(cab + s * 28 - 5, CABIN.front - 16, cab + s * 28 + 5, CABIN.front + 6, CABIN.roof, CABIN.roof + 6, { colour: FRAME });
    glows.push({ at: [cab + s * 28, CABIN.front + 8, CABIN.roof + 3], colour: LAMP, radius: 30, power: 0.5 });
  }
  m.box(cab - 22, CABIN.back + 8, cab + 6, CABIN.back + 30, CABIN.roof, CABIN.roof + 13, { colour: HULL_PALE, chamfer: 3 });
  m.drum(cab + 20, CABIN.back + 18, 9, CABIN.roof, CABIN.roof + 9, { colour: FRAME, chamfer: 3 }, 12);

  // Collars: solid blocks that flare out from the spine's ends into the drive section and the fore section, with a housing where the pipes go in.
  for (const [thin, wide, broad] of [[-1450, -1530, 250], [1450, 1560, 230]] as const) {
    m.prism([[thin, -124], [thin, 124], [wide, broad], [wide, -broad]], -140, 66, plates(HULL_DEEP, 10));
    const mid = thin + Math.sign(thin) * 34;
    m.box(mid - 32, -96, mid + 32, 96, 66, 110, plates(HULL_PALE, 8));
  }

  // ---- Drop pods and gantries ----
  const rows = POD_ROWS;
  const reach = rows[1].y + POD_WID / 2 + 26;
  for (const side of [-1, 1]) {
    for (let i = 0; i <= STATIONS; i++) {
      const x = FIRST - PITCH / 2 + i * PITCH;
      // The gantry arm: a lattice girder over the gap between pods, stepping down with the rows.
      m.truss([x, side * 100, 52], [x, side * reach, 14], 28, 30, 7, { colour: STEEL });
      m.box(x - 24, side > 0 ? reach - 10 : -reach - 14, x + 24, side > 0 ? reach + 14 : -reach + 10, -60, 24, { colour: HULL_PALE, chamfer: 5 });
      if (detail && side > 0) addGantryDetail(m, x, reach);
      if (i % 3 === 0) {
        m.bar([x, side * (reach + 10), 14], [x, side * (reach + 62), 14], 9, { colour: STEEL });
        beacon([x, side * (reach + 62), 28], side < 0 ? RED : 0x4aff7a, 0.16 * (STATIONS - i));
      }
      if (i === STATIONS) continue;
      const cx = x + PITCH / 2;
      // The outboard rail that ties the arms together, with a hazard-striped walkway along it.
      m.bar([x + 24, side * reach, -16], [x + PITCH - 24, side * reach, -16], 12, { colour: HULL_PALE });
      const wy = side * (rows[0].y + POD_WID / 2 + 22);
      m.box(x + 18, wy - 9, x + PITCH - 18, wy + 9, -2, 8, { colour: HAZARD, surface: Surface.Hazard });
      if (detail && side > 0) addWalkwayDetail(m, cx, wy, reach);
      rows.forEach((row, r) => {
        const y = side * row.y;
        if (!EMPTY.has(`${r},${side},${i}`)) {
          addPod(m, cx, y, row.z, podNumber(r, side, i), detail);
          // Clamps reach from the walkway and the spine onto the straps.
          for (const at of [0.3, 0.64]) {
            const sx = cx - POD_LEN / 2 + POD_LEN * at;
            for (const e of [-1, 1]) m.box(sx - 13, y + e * (POD_WID / 2 + 11) - 16, sx + 13, y + e * (POD_WID / 2 + 11) + 16, row.z + 70, row.z + 106, { colour: FRAME, chamfer: 4 });
          }
        } else {
          // An empty cradle: the claws swung back to either side and the umbilical stowed. Nothing lies under the pod's
          // place or across it, so a pod drops out and comes back through clear space.
          const clear = POD_WID / 2 + CLAW;
          for (const at of [0.3, 0.64]) {
            const sx = cx - POD_LEN / 2 + POD_LEN * at;
            for (const e of [-1, 1]) {
              m.box(sx - 14, y + e * clear - 7, sx + 14, y + e * clear + 7, row.z + 70, row.z + 122, { colour: HAZARD, chamfer: 4 });
              if (!detail || side < 0) continue;
              // The claw's jaw pads and the ram that swings it.
              m.box(sx - 11, y + e * (clear - 9) - 2, sx + 11, y + e * (clear - 9) + 2, row.z + 74, row.z + 96, { colour: DARK });
              for (const u of [-6, 6]) m.bar([sx + u, y + e * (clear - 8), row.z + 104], [sx + u, y + e * (clear - 8), row.z + 118], 4, { colour: STEEL });
              for (const v of [80, 88]) m.box(sx - 12, y + e * (clear - 11) - 0.8, sx + 12, y + e * (clear - 11) + 0.8, row.z + v, row.z + v + 3, { colour: STEEL });
            }
            // The inner row's claws nearest the spine hang from an arm of their own.
            if (r === 0) m.bar([sx, side * 80, 48], [sx, y - side * clear, row.z + 114], 12, { colour: HULL_DEEP });
          }
          // It hangs on the walkway's side of the cradle.
          const walk = r === 0 ? side : -side;
          m.bar([cx + 20, wy, 2], [cx + 66, y + walk * clear, row.z + 74], 8, { colour: FOIL });
          m.box(cx + 58, y + walk * clear - 7, cx + 76, y + walk * clear + 7, row.z + 62, row.z + 80, { colour: FRAME, chamfer: 3 });
          glows.push({ at: [cx - POD_LEN / 2 + POD_LEN * 0.3, y - side * clear, row.z + 128], colour: AMBER, radius: 34, power: 0.5 });
        }
      });
    }
  }
  // ---- Outriggers ----
  // A heavy girder down each side, outboard of the pods and the spin habitat, ties the bow to the stern.
  const rail = reach + OUTRIGGER;
  for (const side of [-1, 1]) {
    m.box(-1540, side * rail - 20, 1600, side * rail + 20, -64, -8, { ...plates(HULL, 8), side: { colour: HULL_DEEP, surface: Surface.Ribs } });
    // Doubler straps along its top, and a tie to the end of every gantry arm.
    for (let x = -1360; x <= 1440; x += 160) m.box(x - 22, side * rail - 23, x + 22, side * rail + 23, -12, -3, { colour: HULL_PALE });
    for (let i = 0; i <= STATIONS; i++) {
      const x = FIRST - PITCH / 2 + i * PITCH;
      m.box(x - 18, side * (reach + 8) - 6, x + 18, side * (reach + OUTRIGGER - 14) + 6, -44, -10, { colour: FRAME, chamfer: 4 });
    }
    // At the bow a sponson carries it into the fore section's flank.
    m.prism([[1490, side * 420], [1760, side * 440], [1650, side * (rail + 26)], [1490, side * (rail + 26)]], -124, 4, plates(HULL_PALE, 14));
    // At the stern a second member rakes in to the engine block, outside the tanks.
    m.bar([-1530, side * rail, -36], [-2180, side * 358, -30], 36, { colour: HULL_PALE });
  }
  // Cross-frames at both ends, so the two girders and the spine work as one.
  for (const [x0, x1] of [[-1544, -1472], [1494, 1558]]) {
    m.box(x0, -rail - 20, x1, rail + 20, -112, -24, plates(HULL_DEEP, 12));
    for (const side of [-1, 1]) m.box(x0 + 6, side * 250 - 90, x1 - 6, side * 250 + 90, -24, -10, { colour: HULL_PALE, chamfer: 4 });
  }

  // The pod crane: a portal on the outboard rails, astride the spine, with its trolley over the empty slots.
  const crane = FIRST + 6 * PITCH + 30;
  for (const dx of [-38, 38]) {
    m.truss([crane + dx, -reach, 150], [crane + dx, reach, 150], 30, 30, 8, { colour: HAZARD });
    for (const side of [-1, 1]) m.bar([crane + dx, side * reach, 140], [crane + dx * 1.5, side * reach, -10], 16, { colour: HAZARD });
  }
  // Where its legs meet its beams.
  for (const side of [-1, 1]) m.box(crane - 60, side * reach - 14, crane + 60, side * reach + 14, 112, 156, { colour: FRAME, chamfer: 5 });
  for (const side of [-1, 1]) m.box(crane - 74, side * reach - 16, crane + 74, side * reach + 16, -8, 18, { colour: FRAME, chamfer: 5 });
  m.box(crane - 58, rows[0].y - 46, crane + 58, rows[0].y + 46, 150, 186, plates(HULL_PALE, 8));
  m.drum(crane, rows[0].y, 24, 186, 200, { colour: FRAME, chamfer: 4 });
  beacon([crane, -reach, 176], AMBER, 0.5);
  beacon([crane, reach, 176], AMBER, 0.5);

  // ---- Drive section ----
  // The shadow shield keeps the reactors' radiation off everything forward of it.
  m.prism([[-1580, -330], [-1520, -290], [-1520, 290], [-1580, 330]], -170, 96, plates(WHITE, 10));
  m.box(-1604, -350, -1580, 350, -180, 108, { colour: FRAME, chamfer: 6 });
  // Propellant tanks in a cage, bedded in the solid keel that carries the thrust forward.
  m.prism([[-2120, -340], [-2120, 340], [-1575, 320], [-1575, -320]], -176, -72, plates(HULL_DEEP, 8));
  for (const [y, z, r, colour] of [[-262, -40, 86, WHITE], [262, -40, 86, WHITE], [-90, 0, 84, FOIL], [90, 0, 84, FOIL]] as const) {
    const a = -2090, b = -1616;
    m.lathe(y, z, [[a, 10], [a + 16, r * 0.55], [a + 44, r * 0.86], [a + 80, r], [b - 80, r], [b - 44, r * 0.86], [b - 16, r * 0.55], [b, 10]], { colour, surface: Surface.Tube }, 18);
    for (const x of [a + 110, (a + b) / 2, b - 110]) m.lathe(y, z, [[x - 9, r], [x - 9, r + 7], [x + 9, r + 7], [x + 9, r]], { colour: HULL_DEEP }, 18);
  }
  for (const y of [-176, 0, 176]) m.truss([-2132, y, 88], [-1598, y, 88], 26, 40, 7, { colour: STEEL });
  // Engine block, stepped, with the reactors along the top.
  const block: Flat[] = [[-2100, -300], [-2100, 300], [-2160, 372], [-2560, 372], [-2640, 290], [-2640, -290], [-2560, -372], [-2160, -372]];
  m.prism(block, -180, 60, plates(HULL_DEEP, 20));
  m.prism([[-2120, -210], [-2120, 210], [-2170, 262], [-2540, 262], [-2600, 200], [-2600, -200], [-2540, -262], [-2170, -262]], 60, 112, plates(HULL, 14));
  for (const x of [-2210, -2350, -2490]) {
    m.drum(x, 0, 60, 112, 134, { colour: FRAME, chamfer: 6 }, 20);
    m.drum(x, 0, 46, 134, 172, { colour: HULL_PALE, chamfer: 12 }, 20);
    m.drum(x, 0, 24, 172, 176, { colour: DRIVE, glow: 0.75 }, 16);
    glows.push({ at: [x, 0, 180], colour: DRIVE, radius: 80, power: 0.35 });
    for (const s of [-1, 1]) {
      m.box(x - 44, s * 96 - 12, x + 44, s * 96 + 12, 112, 140, { colour: HULL_PALE, chamfer: 5 });
      m.box(x - 46, s * 172 - 42, x + 46, s * 172 + 42, 112, 124, { colour: DARK, surface: Surface.Ribs });
      m.lathe(s * 72, 112, [[x - 60, 8], [x + 60, 8]], { colour: FOIL }, 6);
    }
  }
  for (const s of [-1, 1]) {
    m.box(-2540, s * 240 - 8, -2180, s * 240 + 8, 112, 116, { colour: TEAM });
    clutter(-2540, s > 0 ? 276 : -352, -2170, s > 0 ? 352 : -276, 60, 14);
    // Radiators: long hot panels on booms, one of the ship's extremities.
    for (let i = 0; i < 4; i++) {
      const x0 = -2570 + i * 108, x1 = x0 + 94;
      const y0 = s * 392, y1 = s * (720 - Math.abs(i - 1.5) * 26);
      m.bar([x0 + 47, s * 360, -18], [x0 + 47, y1, -18], 12, { colour: STEEL });
      if (s > 0 && i === 3) {
        // Snapped off by something passing: a jagged stump, still hot, on a bare boom.
        m.prism([[x0, y0], [x1, y0], [x1, 508], [x0 + 60, 548], [x0 + 26, 524], [x0, 572]], -34, -24, { colour: 0x59342c, surface: Surface.Radiator, glow: 0.3 });
      } else if (s < 0 && i === 1) {
        // Shut down for repair: cold, with two of its panels off.
        m.box(x0, y1, x1, y0, -34, -24, { colour: 0x3b434e, surface: Surface.Ribs });
        for (const y of [-470, -610]) m.box(x0 + 10, y - 30, x1 - 10, y + 30, -24, -21, { colour: DARK });
      } else m.box(x0, Math.min(y0, y1), x1, Math.max(y0, y1), -34, -24, { colour: 0x59342c, surface: Surface.Radiator, glow: 0.3 });
    }
    m.truss([-2590, s * 540, -6], [-2120, s * 540, -6], 24, 9, 6, { colour: HULL_PALE });
    // The frame is rooted in the block's side: a rail along it, and the end booms carried on into the hull.
    m.box(-2606, s > 0 ? 330 : -400, -2104, s > 0 ? 400 : -330, -46, -8, { colour: HULL_PALE, chamfer: 6 });
    m.bar([-2590, s * 300, -10], [-2590, s * 760, -10], 14, { colour: STEEL });
    m.bar([-2120, s * 290, -10], [-2120, s * 760, -10], 14, { colour: STEEL });
    beacon([-2590, s * 764, 8], s < 0 ? RED : 0x4aff7a, 1.75);
    beacon([-2120, s * 764, 8], s < 0 ? RED : 0x4aff7a, 1.55);
  }
  // Thrust frame: a solid beam across the stern, wider than the block, that the engines push against.
  const aft = -2800;
  m.prism([[-2620, -290], [-2620, 290], [-2700, 560], [aft, 560], [aft, -560], [-2700, -560]], -180, 34, { ...plates(FRAME, 12), side: { colour: FRAME, surface: Surface.Ribs } });
  m.box(aft + 24, -500, aft + 72, 500, 34, 58, plates(HULL_DEEP, 8));
  // Main engines, far enough apart that no bell hides its neighbour from any view.
  for (const y of [-420, 0, 420]) {
    const z = -50;
    m.box(aft + 14, y - 92, -2650, y + 92, 34, 74, plates(HULL, 10));
    m.lathe(y, z, [[aft + 4, 112], [aft - 26, 112], [aft - 40, 84], [aft - 66, 68]], { colour: STEEL }, 24, true);
    m.lathe(y, z, [[aft - 60, 66], [aft - 112, 96], [aft - 190, 128], [aft - 290, 151], [aft - 400, 164]], { colour: HULL_DEEP, surface: Surface.Tube }, 32, true);
    // Inside: a hot lining, and the chamber at the bottom of it.
    m.lathe(y, z, [[aft - 66, 60], [aft - 112, 90], [aft - 190, 122], [aft - 290, 145], [aft - 399, 158]], { colour: 0x35506a, glow: 0.35 }, 32, true);
    m.face(Array.from({ length: 24 }, (_, i): Point => [aft - 80, y + Math.cos((i / 24) * Math.PI * 2) * 74, z + Math.sin((i / 24) * Math.PI * 2) * 74]), [-1, 0, 0], { colour: DRIVE, glow: 1 });
    for (const [x, r] of [[aft - 120, 100], [aft - 210, 134], [aft - 392, 165]]) m.lathe(y, z, [[x + 9, r - 4], [x + 7, r + 7], [x - 7, r + 7], [x - 9, r - 4]], { colour: STEEL }, 32, true);
    // Gimbal struts and feed lines.
    for (const o of [-1, 1]) {
      m.bar([aft + 8, y + o * 118, 20], [aft - 150, y + o * 84, 28], 13, { colour: HULL_PALE });
      m.bar([aft + 20, y + o * 46, 66], [aft - 112, y + o * 30, 36], 10, { colour: FOIL });
    }
    // The exhaust starts well inside, where the bell hides its beginning from above.
    glows.push({ at: [PLUME_FROM, y, z], colour: DRIVE, radius: PLUME_WIDTH, power: 1, stretch: PLUME_LENGTH / PLUME_WIDTH, engine: true, drive: true });
    // The glare round the mouth of the bell.
    glows.push({ at: [aft - 410, y, z], colour: 0x4f8dff, radius: 290, power: 0.55, engine: true });
  }
  for (const s of [-1, 1]) {
    // Manoeuvring thrusters: a pair a side in a housing bolted to the end of the thrust frame.
    m.box(-2780, s > 0 ? 540 : -700, -2690, s > 0 ? 700 : -540, -110, 22, plates(HULL_PALE, 10));
    m.box(-2766, s > 0 ? 566 : -676, -2704, s > 0 ? 676 : -566, 22, 36, { colour: DARK, surface: Surface.Ribs });
    for (const y of [592, 656]) {
      m.lathe(s * y, -40, [[-2774, 25], [-2794, 25], [-2800, 17], [-2812, 17], [-2850, 28], [-2884, 32]], { colour: STEEL }, 16, true);
      m.lathe(s * y, -40, [[-2814, 13], [-2850, 24], [-2883, 28]], { colour: DARK }, 16, true);
    }
    m.bar([-2730, s * 690, 10], [-2900, s * 770, 50], 11, { colour: STEEL });
    beacon([-2902, s * 771, 68], STROBE, 1.9);
  }

  // ---- Fore section ----
  /** A fighter on its landing skid. */
  const park = (x: number, y: number, z: number): void => {
    m.box(x - 22, y - 5, x + 24, y + 5, z, z + 9, { colour: DARK, rim: false });
    addFighter(m, x, y, z);
  };
  const low = -180, deck = 56;
  m.prism([[1540, -210], [1640, -380], [1640, 380], [1540, 210]], low, deck - 8, plates(HULL, 14));
  // The main hangar: a well in the deck with its doors slid half open. The hull is built round it.
  const hx0 = 1690, hx1 = 2070, hy = 206, floor = -120;
  const well: Paint = { colour: 0x6b5a40, surface: Surface.LitWall, glow: 0.55 };
  m.box(1640, -470, hx0, 470, low, deck, plates(HULL_PALE, 12));
  for (const s of [-1, 1]) {
    const y0 = s > 0 ? hy : -470, y1 = s > 0 ? 470 : -hy;
    m.box(hx0, y0, hx1, y1, low, deck, plates(HULL, 12));
    // Inside walls of the well.
    m.face([[hx0, s * (hy - 1), floor], [hx1, s * (hy - 1), floor], [hx1, s * (hy - 1), deck - 14], [hx0, s * (hy - 1), deck - 14]], [0, -s, 0], well);
    // Doors: heavy leaves on rails, hazard-edged.
    m.box(hx0 + 4, s > 0 ? 132 : -300, hx1 - 4, s > 0 ? 300 : -132, deck, deck + 18, plates(HULL_PALE, 5));
    m.box(hx0 + 4, s > 0 ? 122 : -138, hx1 - 4, s > 0 ? 138 : -122, deck + 2, deck + 21, { colour: HAZARD, surface: Surface.Hazard });
    // Crew decks outboard of the hangar: terraces with rows of lit windows.
    m.box(hx0 + 20, s > 0 ? 318 : -452, hx1 - 20, s > 0 ? 452 : -318, deck, deck + 34, { colour: HULL_PALE, surface: Surface.Windows, chamfer: 8, side: { colour: HULL, surface: Surface.Windows } });
    m.box(hx0 + 70, s > 0 ? 344 : -426, hx1 - 90, s > 0 ? 426 : -344, deck + 34, deck + 62, { colour: HULL, surface: Surface.Windows, chamfer: 8, side: { colour: HULL_DEEP, surface: Surface.Windows } });
    clutter(hx0 + 80, s > 0 ? 354 : -416, hx1 - 100, s > 0 ? 416 : -354, deck + 62, 7);
  }
  for (const [x, dir] of [[hx0 + 1, 1], [hx1 - 1, -1]]) m.face([[x, -hy, floor], [x, hy, floor], [x, hy, deck - 14], [x, -hy, deck - 14]], [dir, 0, 0], well);
  m.face([[hx0, -hy, floor], [hx1, -hy, floor], [hx1, hy, floor], [hx0, hy, floor]], [0, 0, 1], { colour: 0x4a4f58, surface: Surface.Deck, glow: 0.3 });
  for (const [x, y] of [[1770, -64], [1770, 60], [1920, -4]]) park(x, y, floor);
  for (const x of [1700, 1880, 2060]) for (const s of [-1, 1]) glows.push({ at: [x, s * 150, floor + 60], colour: LAMP, radius: 110, power: 0.22 });

  // Flank hangars: open landing decks cut into both sides, with an apron out over the edge.
  const fx0 = 2150, fx1 = 2380, inner = 340;
  m.box(hx1, -470, fx0, 470, low, deck, plates(HULL_PALE, 12));
  m.box(fx0, -inner, fx1, inner, low, deck, plates(HULL, 12));
  m.box(fx1, -470, fx1 + 80, 470, low, deck, plates(HULL_PALE, 12));
  for (const s of [-1, 1]) {
    const y0 = s > 0 ? inner : -590, y1 = s > 0 ? 590 : -inner;
    m.box(fx0, y0, fx1, y1, -118, -96, { colour: 0x4a4f58, surface: Surface.Deck, glow: 0.12, side: { colour: HULL_DEEP } });
    m.box(fx0, s > 0 ? 576 : -590, fx1, s > 0 ? 590 : -576, -96, -90, { colour: HAZARD, surface: Surface.Hazard });
    m.face([[fx0, s * (inner + 1), -96], [fx1, s * (inner + 1), -96], [fx1, s * (inner + 1), deck - 14], [fx0, s * (inner + 1), deck - 14]], [0, s, 0], well);
    park(2230, s * 452, -96);
    for (const x of [fx0 + 40, fx1 - 40]) glows.push({ at: [x, s * (inner + 20), -40], colour: LAMP, radius: 90, power: 0.35 });
    beacon([fx0 + 12, s * 594, -76], s < 0 ? RED : 0x4aff7a, 0.05);
    beacon([fx1 - 12, s * 594, -76], s < 0 ? RED : 0x4aff7a, 0.05);
  }
  // Bow: a tapering armoured wedge behind a collision shield, with the sensor boom out in front.
  m.prism([[2460, -470], [2630, -352], [2630, 352], [2460, 470]], low, deck, plates(HULL, 14));
  m.prism([[2630, -340], [2790, -190], [2790, 190], [2630, 340]], low + 20, deck - 14, plates(HULL_DEEP, 14));
  m.prism([[2790, -210], [2826, -160], [2826, 160], [2790, 210]], low, deck + 6, plates(WHITE, 8));
  m.truss([2826, 0, 10], [3080, 0, 0], 40, 34, 8, { colour: STEEL });
  m.drum(3090, 0, 26, -34, 14, { colour: HULL_PALE, chamfer: 8 });
  for (const s of [-1, 1]) {
    m.bar([2826, s * 90, 0], [2990, s * 150, 0], 7, { colour: STEEL });
    m.bar([2990, s * 150, 0], [3060, s * 150, 0], 4, { colour: WHITE });
    m.box(2480, s * 300 - 8, 2615, s * 300 + 8, deck, deck + 4, { colour: TEAM });
    turret(2560, s * 218, deck, 0.25 * s);
    turret(1664, s * 420, deck, Math.PI - 0.7 * s);
    clutter(2650, s > 0 ? 60 : -210, 2770, s > 0 ? 210 : -60, deck - 14, 8);
    beacon([2616, s * 346, 66], s < 0 ? RED : 0x4aff7a, 0);
  }
  beacon([3090, 0, 32], STROBE, 0);
  // Command tower: stepped decks up to the bridge, the mast and the dishes.
  m.box(2100, -230, 2440, 230, deck, 104, { ...plates(HULL_PALE, 12), side: { colour: HULL, surface: Surface.Windows } });
  m.box(2140, -160, 2420, 160, 104, 150, { colour: HULL, surface: Surface.Windows, chamfer: 10, side: { colour: HULL_DEEP, surface: Surface.Windows } });
  m.prism([[2230, -120], [2370, -120], [2420, -70], [2420, 70], [2370, 120], [2230, 120]], 150, 196, { ...plates(WHITE, 14), side: { colour: HULL_DEEP, surface: Surface.Windows } });
  m.prism([[2392, -66], [2412, -56], [2412, 56], [2392, 66]], 186, 200, { colour: 0x7fd4ff, glow: 0.5 });
  m.box(2250, -70, 2350, 70, 196, 212, { colour: HULL_PALE, chamfer: 6 });
  m.drum(2190, 0, 16, 150, 250, { colour: STEEL }, 10);
  m.bar([2190, -92, 226], [2190, 92, 226], 7, { colour: STEEL });
  m.bar([2150, 0, 240], [2230, 0, 240], 6, { colour: STEEL });
  beacon([2190, 0, 268], RED, 0.9);
  const dish = (x: number, y: number, z: number, r: number): void => {
    m.drum(x, y, r * 0.3, z, z + r * 0.5, { colour: FRAME }, 10);
    m.drum(x, y, r, z + r * 0.5, z + r * 0.62, { colour: WHITE, chamfer: 3 }, 24);
    m.drum(x, y, r * 0.82, z + r * 0.62, z + r * 0.63, { colour: HULL_PALE }, 24);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      m.bar([x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8, z + r * 0.62], [x, y, z + r * 1.2], 4, { colour: STEEL });
    }
    m.drum(x, y, r * 0.13, z + r * 1.1, z + r * 1.26, { colour: 0xff8a5c, glow: 0.3 }, 8);
  };
  dish(2160, -196, 104, 40);
  dish(2160, 196, 104, 40);
  dish(1600, 0, deck - 8, 74);
  clutter(2250, -220, 2430, -170, 104, 5);
  clutter(2250, 170, 2430, 220, 104, 5);
  clutter(1650, -200, 1686, 200, deck, 8);
  clutter(2390, -460, 2450, 460, deck, 14);
  clutter(2080, -460, 2140, 460, deck, 14);
  clutter(2470, -190, 2600, 190, deck, 12);

  addWear(m, glows);
  return { vertices: m.finish(), count: m.count, beacons, glows };
}
