import type { World } from '../ecs/world';
import type { BlueprintStats } from './blueprint';
import { Aim, Construction, Feature, Light, Missile, Position, Resource, Unit } from './components';
import { BUILDING_VISION, HAZE_MIN_SIGHT, HAZE_VISION_FRACTION, LIGHT_HALF_ANGLE, LIGHT_TILES_PER_ENERGY, NIGHT_VISION_FRACTION, NIGHT_VISION_LOSS, TILE, UNIT_VISION, WEAPON_CONE_HALF_ANGLE } from './rules';
import type { Terrain } from './terrain';

/*
 * Fog of war. A player sees their own units and buildings, every resource field
 * (the map is known), and anything within the vision of one of their own: at
 * least a small radius, more with sensor modules. The server sends each player
 * only what they can see; the client draws the same vision as fog.
 *
 * Sight is blocked by line of sight when the map's `Terrain` is given: rock and
 * buildings are opaque (liquid is not) (you see the face of one, never past it), and a viewer sees
 * out of its own footprint. Flying units look down over everything. Without a
 * terrain the vision is the plain circle.
 */

export function visionRange(s: BlueprintStats): number {
  return Math.max(s.sensorRange, s.structure ? BUILDING_VISION : UNIT_VISION);
}

/** How far a weapon that outranges its owner's sight sees along the way it points (a thin wedge); 0 if it has no such cone. Lobbed artillery fires blind: it needs a spotter. */
export function coneRange(s: BlueprintStats): number {
  const w = s.weapon;
  return w && w.kind !== 'tesla' && w.kind !== 'flak' && w.kind !== 'lob' && w.range > visionRange(s) ? w.range : 0;
}

/**
 * Sight range at the given sunlight (0..100) and haze (0..100). By day in clear air it is `visionRange`; as it gets dark the fog closes
 * in by up to a quarter of the range, at most three tiles, in proportion to how dark it is.
 */
export function visionAt(s: BlueprintStats, sun: number, haze = 0): number {
  const r = visionRange(s);
  const dim = r - Math.min(NIGHT_VISION_LOSS, r * NIGHT_VISION_FRACTION) * (1 - Math.min(100, Math.max(0, sun)) / 100);
  // Mist, dust and the like (`haze` 0..100) shrink it further, but never below a couple of tiles (or the range, if that is less).
  return haze <= 0 ? dim : Math.max(Math.min(dim, HAZE_MIN_SIGHT), dim - r * HAZE_VISION_FRACTION * (Math.min(100, haze) / 100));
}

export interface Viewer {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Looks down from above: nothing blocks it. */
  readonly air?: boolean;
  /** Stands well above the ground (a spotlight tower): 1x1 buildings do not block it, only rock, smoke and larger buildings do. */
  readonly tall?: boolean;
  /** Footprint (tiles) of a building viewer, whose own tiles never block its sight. */
  readonly size?: number;
  /** A wedge instead of a circle: it points along `heading` (radians, 0 = east, clockwise on screen) and reaches `half` either side. */
  readonly heading?: number;
  readonly half?: number;
}

const TAU = Math.PI * 2;
/** Smallest angle between two directions. */
const angleBetween = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** `owner` is one player, or a team of players who share what they see. */
const isOwner = (owner: number | ReadonlySet<number>, id: number): boolean => (typeof owner === 'number' ? owner === id : owner.has(id));

/** Own entities' vision circles (sub-tile units). `stats` may be undefined while class info is in flight. */
export function viewersOf(
  world: World,
  owner: number | ReadonlySet<number>,
  stats: (e: number) => BlueprintStats | undefined,
  skip?: (e: number) => boolean,
  sun = 100,
  haze = 0,
): Viewer[] {
  const unit = world.store(Unit);
  const pos = world.store(Position);
  const aim = world.store(Aim);
  const light = world.store(Light);
  const sites = world.store(Construction);
  const out: Viewer[] = [];
  for (const e of unit.dense) {
    // An unfinished building sees nothing until it is complete.
    if (!isOwner(owner, unit.f.owner[e]) || !pos.has(e) || sites.has(e) || skip?.(e)) continue;
    const s = stats(e);
    if (!s) continue;
    const size = s.structure ? s.footprint : 0;
    // A spotlight tower stands high above the other small buildings, and sees over them.
    const tall = s.structure && light.has(e) ? true : undefined;
    out.push({ x: pos.f.x[e], y: pos.f.y[e], r: visionAt(s, sun, haze), air: s.flying, size, tall });
    // A long-range weapon also sees a thin wedge along its barrel, out to its range.
    const reach = aim.has(e) ? coneRange(s) : 0;
    if (reach > 0) out.push({ x: pos.f.x[e], y: pos.f.y[e], r: reach, air: s.flying, size, heading: (aim.f.heading[e] / 256) * TAU, half: WEAPON_CONE_HALF_ANGLE });
    // A lit spotlight sees a wedge along its beam, as long as the power it is paid.
    if (light.has(e) && light.f.power[e] > 0) {
      out.push({ x: pos.f.x[e], y: pos.f.y[e], r: (light.f.power[e] / 10) * LIGHT_TILES_PER_ENERGY * TILE, air: s.flying, size, tall, heading: (light.f.heading[e] / 256) * TAU, half: LIGHT_HALF_ANGLE });
    }
  }
  return out;
}

/** True if the point (sub-tile units) is inside one of the vision circles or wedges. */
export function inVision(viewers: readonly Viewer[], x: number, y: number): boolean {
  return viewers.some((v) => {
    const d2 = (x - v.x) ** 2 + (y - v.y) ** 2;
    if (d2 > v.r * v.r) return false;
    return v.half === undefined || d2 < TILE * TILE || angleBetween(Math.atan2(y - v.y, x - v.x), v.heading!) <= v.half;
  });
}

/** Slots in a map's table of remembered viewers (a power of two). */
const VIEW_CACHE_SLOTS = 4096;

/**
 * The tiles a set of viewers can see, by recursive shadowcasting. A tile is marked with the current
 * generation, so nothing is cleared between uses; one grid per map is reused (`VisionGrid.of`).
 */
export class VisionGrid {
  private static readonly cache = new WeakMap<Terrain, VisionGrid>();
  /** A tile is in view when its entry equals `gen`. */
  readonly stamp: Uint32Array;
  gen = 0;
  private t!: Terrain;
  private cx = 0;
  private cy = 0;
  private fx = 0;
  private fy = 0;
  private rt = 0;
  private reach = 0;
  private ox0 = 0;
  private oy0 = 0;
  private ox1 = 0;
  private oy1 = 0;
  /** The wedge being scanned (radians), or `coneHalf` < 0 for a full circle. */
  private coneHeading = 0;
  private coneHalf = -1;
  /** The wedge's direction as a unit vector and the tangent of its half angle, worked out once per viewer for `inWedge`. */
  private coneX = 1;
  private coneY = 0;
  private coneTan = 0;
  /** The viewer being scanned sees over 1x1 buildings. */
  private tall = false;

  /*
   * A viewer that has not moved sees the same tiles tick after tick (towers, parked and idle units), so the second
   * time the exact same viewer turns up its tiles are kept and later ticks replay them instead of shadowcasting.
   * A fixed table with no allocation per lookup (a moving unit only rewrites its slot); dropped whenever the
   * terrain's `version` moves (buildings and rock change what blocks sight), and skipped while smoke is up.
   */
  private cacheVersion = -1;
  private readonly cacheKey = new Float64Array(VIEW_CACHE_SLOTS * 7);
  private readonly cacheTiles: (Uint32Array | null)[] = new Array<Uint32Array | null>(VIEW_CACHE_SLOTS).fill(null);
  /** While a viewer is being recorded for the cache: the tiles it marks. */
  private rec: number[] | null = null;
  private readonly recBuf: number[] = [];
  /** Counts for tests and tuning. */
  cacheReplays = 0;
  cacheScans = 0;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.stamp = new Uint32Array(width * height);
  }

  static of(terrain: Terrain): VisionGrid {
    let g = VisionGrid.cache.get(terrain);
    if (!g) VisionGrid.cache.set(terrain, (g = new VisionGrid(terrain.width, terrain.height)));
    return g;
  }

  /** Tiles under a smoke cloud (non-zero), which block sight like rock; null while there is none. */
  private smoke: Uint8Array | null = null;
  /** Moves on every `setSmoke`, so sight worked out before it is not reused. */
  smokeRevision = 0;

  /** Sees through the smoke another grid holds (a team's sight follows the map's). */
  takeSmoke(from: VisionGrid): void {
    this.smoke = from.smoke;
  }

  /**
   * Sets the smoke clouds, as a flat list of (x, y, radius) in tiles. The covered tiles are written into `into` (cleared first;
   * the caller keeps it, e.g. to test for smoke), or a grid-owned array if none is given.
   */
  setSmoke(flat: readonly number[], into?: Uint8Array): void {
    const out = into ?? (this.smoke && this.smoke.length === this.stamp.length ? this.smoke : new Uint8Array(this.stamp.length));
    out.fill(0);
    for (let k = 0; k + 2 < flat.length; k += 3) {
      const cx = flat[k], cy = flat[k + 1], r = flat[k + 2] + 0.3;
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(this.height - 1, Math.ceil(cy + r)); y++) {
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(this.width - 1, Math.ceil(cx + r)); x++) {
          if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) out[y * this.width + x] = 1;
        }
      }
    }
    this.smoke = flat.length > 0 ? out : null;
    this.smokeRevision++;
  }

  /** Forgets everything seen so far. */
  begin(): void {
    if (++this.gen === 0xffffffff) {
      this.stamp.fill(0);
      this.gen = 1;
    }
  }

  seen(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height && this.stamp[ty * this.width + tx] === this.gen;
  }

  /** Adds what each viewer sees on `terrain` to the current generation. */
  add(terrain: Terrain, viewers: readonly Viewer[]): void {
    for (const v of viewers) this.addOne(terrain, v);
  }

  addOne(terrain: Terrain, v: Viewer): void {
    this.t = terrain;
    this.fx = v.x / TILE;
    this.fy = v.y / TILE;
    this.rt = v.r / TILE;
    this.cx = Math.floor(this.fx);
    this.cy = Math.floor(this.fy);
    this.reach = Math.ceil(this.rt) + 1;
    this.coneHalf = v.half ?? -1;
    this.tall = v.tall === true;
    this.coneHeading = v.heading ?? 0;
    if (v.half !== undefined) {
      this.coneX = Math.cos(this.coneHeading);
      this.coneY = Math.sin(this.coneHeading);
      this.coneTan = v.half < Math.PI / 2 ? Math.tan(v.half) : 0;
    }
    if (v.air) {
      for (let y = Math.max(0, this.cy - this.reach); y <= Math.min(this.height - 1, this.cy + this.reach); y++) {
        for (let x = Math.max(0, this.cx - this.reach); x <= Math.min(this.width - 1, this.cx + this.reach); x++) this.mark(x, y);
      }
      return;
    }
    const size = v.size ?? 0;
    // A unit sees from the middle of its tile: units in one tile share a scan, and one still moving inside its tile keeps its cached tiles.
    if (size === 0 && v.half === undefined) {
      this.fx = this.cx + 0.5;
      this.fy = this.cy + 0.5;
    }
    this.ox0 = size > 0 ? Math.round(this.fx - size / 2) : this.cx;
    this.oy0 = size > 0 ? Math.round(this.fy - size / 2) : this.cy;
    this.ox1 = this.ox0 + Math.max(size, 1) - 1;
    this.oy1 = this.oy0 + Math.max(size, 1) - 1;
    // Same viewer as last tick: replay its tiles (or, the second time, record them for next time).
    let slot = -1;
    if (this.smoke === null) {
      if (terrain.version !== this.cacheVersion) {
        this.cacheVersion = terrain.version;
        this.cacheTiles.fill(null);
      }
      const h = Math.imul(Math.round(this.fx * 4) ^ Math.imul(Math.round(this.fy * 4), 0x9e3779b1) ^ Math.imul(Math.round(v.r), 0x85ebca6b) ^ Math.imul(size, 0xc2b2ae35) ^ Math.round(this.coneHeading * 256), 0x27d4eb2f);
      slot = (h ^ (h >>> 15)) & (VIEW_CACHE_SLOTS - 1);
      const k = this.cacheKey;
      const o = slot * 7;
      if (k[o] === this.fx && k[o + 1] === this.fy && k[o + 2] === v.r && k[o + 3] === size && k[o + 4] === (this.tall ? 1 : 0) && k[o + 5] === this.coneHeading && k[o + 6] === this.coneHalf) {
        const tiles = this.cacheTiles[slot];
        if (tiles) {
          const stamp = this.stamp;
          const gen = this.gen;
          for (let i = 0; i < tiles.length; i++) stamp[tiles[i]] = gen;
          this.cacheReplays++;
          return;
        }
        // Seen twice in the same spot: it is not moving, so keep its tiles this time.
        this.recBuf.length = 0;
        this.rec = this.recBuf;
      } else {
        k[o] = this.fx;
        k[o + 1] = this.fy;
        k[o + 2] = v.r;
        k[o + 3] = size;
        k[o + 4] = this.tall ? 1 : 0;
        k[o + 5] = this.coneHeading;
        k[o + 6] = this.coneHalf;
        this.cacheTiles[slot] = null;
      }
    }
    this.cacheScans++;
    this.scanAll();
    if (this.rec) {
      this.cacheTiles[slot] = Uint32Array.from(this.rec);
      this.rec = null;
    }
  }

  private scanAll(): void {
    this.mark(this.cx, this.cy);
    // Eight octants, as (xx, xy, yx, yy) transforms.
    this.octant(1, 0, 0, 1);
    this.octant(0, 1, 1, 0);
    this.octant(0, -1, 1, 0);
    this.octant(-1, 0, 0, 1);
    this.octant(-1, 0, 0, -1);
    this.octant(0, -1, -1, 0);
    this.octant(0, 1, -1, 0);
    this.octant(1, 0, 0, -1);
  }

  /**
   * Scans one octant. A wedge only looks at the slopes it covers (and skips octants it does not touch), so a long
   * thin cone costs little however far it reaches. Rows run along the octant's axis (-xy, -yy); the slope is the
   * tangent of the angle from that axis towards the side (-xx, -yx), from 0 (the axis) to 1 (the diagonal).
   */
  private octant(xx: number, xy: number, yx: number, yy: number): void {
    if (this.coneHalf < 0) {
      this.scan(1, 1, 0, xx, xy, yx, yy);
      return;
    }
    const ux = this.coneX;
    const uy = this.coneY;
    const along = -xy * ux - yy * uy;
    if (along <= 0) return; // more than 90 degrees off this octant's axis
    const centre = Math.atan2(-xx * ux - yx * uy, along);
    const slack = 0.08; // a tile is not a point
    const lo = Math.max(0, centre - this.coneHalf - slack);
    const hi = Math.min(Math.PI / 4, centre + this.coneHalf + slack);
    if (hi < lo || centre - this.coneHalf - slack > Math.PI / 4 || centre + this.coneHalf + slack < 0) return;
    this.scan(1, Math.tan(hi), Math.tan(lo), xx, xy, yx, yy);
  }

  private mark(x: number, y: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const dx = x + 0.5 - this.fx;
    const dy = y + 0.5 - this.fy;
    const d2 = dx * dx + dy * dy;
    if (d2 > this.rt * this.rt) return;
    if (this.coneHalf >= 0 && !this.inWedge(dx, dy, d2)) return;
    this.stamp[y * this.width + x] = this.gen;
    if (this.rec !== null) this.rec.push(y * this.width + x);
  }

  /**
   * One octant of recursive shadowcasting. Rows run outwards from the viewer; `start` and `end` are
   * the slopes (1 to 0) still open. (xx, xy, yx, yy) maps a row/column offset onto the map.
   */
  private scan(row: number, start: number, end: number, xx: number, xy: number, yx: number, yy: number): void {
    if (start < end) return;
    // Everything the tile loop reads, hoisted: this is the dearest loop in a fogged match (every viewer, every tick, for the server and the client).
    const { width: w, height: h, stamp, gen, rec, cx, cy, reach, fx, fy, ox0, oy0, ox1, oy1, smoke } = this;
    const passable = this.t.passable;
    const depth = this.t.depth;
    const solid = this.tall ? this.t.bulk : this.t.occupied;
    const rt2 = this.rt * this.rt;
    const cone = this.coneHalf >= 0;
    let from = start;
    for (let i = row; i <= reach; i++) {
      let blocked = false;
      let next = from;
      const dy = -i;
      for (let dx = -i; dx <= 0; dx++) {
        const left = (dx - 0.5) / (dy + 0.5);
        const right = (dx + 0.5) / (dy - 0.5);
        if (from < right) continue;
        if (end > left) break;
        const mx = cx + dx * xx + dy * xy;
        const my = cy + dx * yx + dy * yy;
        let wall = true; // beyond the map edge sight stops
        if (mx >= 0 && my >= 0 && mx < w && my < h) {
          const k = my * w + mx;
          const ddx = mx + 0.5 - fx;
          const ddy = my + 0.5 - fy;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 <= rt2 && (!cone || this.inWedge(ddx, ddy, d2))) {
            stamp[k] = gen;
            if (rec !== null) rec.push(k);
          }
          // Rock, buildings and smoke block sight; liquid (water, lava, a void) is open to the eye. A building viewer's own tiles never block it.
          wall = mx >= ox0 && mx <= ox1 && my >= oy0 && my <= oy1 ? false : (passable[k] !== 1 && depth[k] === 0) || solid[k] !== 0 || (smoke !== null && smoke[k] !== 0);
        }
        if (blocked) {
          if (wall) {
            next = right;
          } else {
            blocked = false;
            from = next;
          }
        } else if (wall && i < reach) {
          blocked = true;
          this.scan(i + 1, from, left, xx, xy, yx, yy);
          next = right;
        }
      }
      if (blocked) break;
    }
  }

  /** Is a tile at this offset from the viewer inside the wedge being scanned (a tile counts if any part of it is)? */
  private inWedge(dx: number, dy: number, d2: number): boolean {
    if (d2 <= 2) return true;
    const along = dx * this.coneX + dy * this.coneY;
    const across = Math.abs(dy * this.coneX - dx * this.coneY);
    // Well inside the wedge proper: no trigonometry needed.
    if (across < along * this.coneTan) return true;
    return Math.atan2(across, along) <= this.coneHalf + 0.75 / Math.sqrt(d2);
  }
}

/** Numbers per viewer that decide what `VisionGrid.addOne` marks for it. */
const SIGHT_FIELDS = 7;

/**
 * One team's view, kept between callers: `look` scans only when what decides the result has changed (the viewers, the
 * terrain or the smoke), and otherwise hands back the tiles from last time. So the answer is always the one a fresh
 * scan of those viewers would give, whenever in the tick it is asked, and the server's fog, exploring, artillery
 * spotting and the rest share one scan while nothing moves between them.
 */
export class TeamSight {
  private grid: VisionGrid | undefined;
  private terrainVersion = -1;
  private smokeRevision = -1;
  private count = -1;
  private key = new Float64Array(64 * SIGHT_FIELDS);
  /** Moves each time the tiles are scanned again. */
  revision = 0;

  look(terrain: Terrain, viewers: readonly Viewer[]): VisionGrid {
    const shared = VisionGrid.of(terrain);
    const grid = (this.grid ??= new VisionGrid(terrain.width, terrain.height));
    let same = viewers.length === this.count && terrain.version === this.terrainVersion && shared.smokeRevision === this.smokeRevision;
    if (viewers.length * SIGHT_FIELDS > this.key.length) {
      this.key = new Float64Array(viewers.length * 2 * SIGHT_FIELDS);
      same = false;
    }
    const k = this.key;
    for (let i = 0, o = 0; i < viewers.length; i++, o += SIGHT_FIELDS) {
      const v = viewers[i];
      const size = v.size ?? 0;
      // As in `addOne`: a unit on the ground with no wedge sees from the middle of its tile, wherever it is within it.
      const snap = !v.air && size === 0 && v.half === undefined;
      const x = snap ? Math.floor(v.x / TILE) : v.x;
      const y = snap ? Math.floor(v.y / TILE) : v.y;
      const flags = (v.air ? 1 : 0) + (v.tall ? 2 : 0) + (snap ? 4 : 0);
      const heading = v.heading ?? 0;
      const half = v.half ?? -1;
      if (same && k[o] === x && k[o + 1] === y && k[o + 2] === v.r && k[o + 3] === size && k[o + 4] === flags && k[o + 5] === heading && k[o + 6] === half) continue;
      same = false;
      k[o] = x;
      k[o + 1] = y;
      k[o + 2] = v.r;
      k[o + 3] = size;
      k[o + 4] = flags;
      k[o + 5] = heading;
      k[o + 6] = half;
    }
    if (same) return grid;
    this.count = viewers.length;
    this.terrainVersion = terrain.version;
    this.smokeRevision = shared.smokeRevision;
    this.revision++;
    grid.takeSmoke(shared);
    grid.begin();
    grid.add(terrain, viewers);
    return grid;
  }
}

/** The tiles under an entity: a building's footprint, or the one tile a unit or missile is in. */
function seenAt(grid: VisionGrid, x: number, y: number, size: number): boolean {
  if (size <= 1) return grid.seen(Math.floor(x / TILE), Math.floor(y / TILE));
  const ox = Math.round(x / TILE - size / 2);
  const oy = Math.round(y / TILE - size / 2);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) if (grid.seen(ox + i, oy + j)) return true;
  return false;
}

/** True if the point (sub-tile units) is in view of one of the viewers, with rock and buildings blocking sight. */
export function inSight(terrain: Terrain, viewers: readonly Viewer[], x: number, y: number): boolean {
  const grid = VisionGrid.of(terrain);
  grid.begin();
  grid.add(terrain, viewers);
  return seenAt(grid, x, y, 1);
}

/**
 * Every entity `owner` can see this tick. Pass the map's terrain for line of sight; without it
 * vision is the plain circle. `sight` (a team's kept view) saves scanning again what was just scanned.
 */
export function visibleTo(
  world: World,
  owner: number | ReadonlySet<number>,
  stats: (e: number) => BlueprintStats | undefined,
  terrain?: Terrain,
  sun = 100,
  haze = 0,
  sight?: TeamSight,
): Set<number> {
  const unit = world.store(Unit);
  const missiles = world.store(Missile);
  const pos = world.store(Position);
  const viewers = viewersOf(world, owner, stats, undefined, sun, haze);
  const seen = new Set<number>(world.store(Resource).dense);
  for (const f of world.store(Feature).dense) seen.add(f); // the map's vents and scenery are known
  let grid: VisionGrid | undefined;
  if (terrain && sight) grid = sight.look(terrain, viewers);
  else if (terrain) {
    grid = VisionGrid.of(terrain);
    grid.begin();
    grid.add(terrain, viewers);
  }
  for (const e of pos.dense) {
    if (seen.has(e)) continue;
    // Your own missiles stay in view however far they fly.
    if ((unit.has(e) && isOwner(owner, unit.f.owner[e])) || (missiles.has(e) && isOwner(owner, missiles.f.owner[e]))) {
      seen.add(e);
      continue;
    }
    const x = pos.f.x[e];
    const y = pos.f.y[e];
    if (grid) {
      const st = unit.has(e) ? stats(e) : undefined;
      const size = st?.structure ? st.footprint : 1;
      if (seenAt(grid, x, y, size)) seen.add(e);
      continue;
    }
    for (const v of viewers) {
      if ((x - v.x) ** 2 + (y - v.y) ** 2 <= v.r * v.r) {
        seen.add(e);
        break;
      }
    }
  }
  return seen;
}
