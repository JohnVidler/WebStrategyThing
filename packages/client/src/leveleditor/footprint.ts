import { deriveStats, DRONE_PRESETS, elevationOfChar, FEATURE_KIND_OF, FEATURES, NEUTRAL_CLASS, STARTER_CLASSES, type FeatureName, type LevelDoc } from '@wst/engine';

/**
 * Where things may stand, as the engine would place them (`createLevelMatch`): the same ground rules, as plain functions of the
 * document. No DOM. An `Occupancy` is built once per document (or per drag), and every question after that is an index loop
 * that allocates nothing, so the ghost under the pointer can ask on every move.
 */

/** What a class occupies: a building's footprint (with its shape), or a unit's way of moving. */
export interface Foot {
  readonly structure: boolean;
  /** Side of a building's box in tiles; 1 for a unit. */
  readonly size: number;
  /** Rows of a building's layout inside its box ('X' covered), or null for a full square or a unit. */
  readonly shape: readonly string[] | null;
  readonly flying: boolean;
  /** The deepest liquid a unit may stand in. */
  readonly wade: number;
  /** The rock height a unit may climb onto. */
  readonly climb: number;
}

export const BUILT_IN_TEMPLATES = [...STARTER_CLASSES, ...DRONE_PRESETS, NEUTRAL_CLASS];
const STARTER_NAMES: ReadonlySet<string> = new Set(BUILT_IN_TEMPLATES.map((c) => c.name));
const feetByParts = new Map<string, Foot | null>();

/** The footprint of a class made of `parts`, or undefined if the parts do not make a class. Cached by parts. */
export function footOfParts(parts: readonly string[]): Foot | undefined {
  const key = parts.join(',');
  let foot = feetByParts.get(key);
  if (foot === undefined) {
    try {
      const s = deriveStats(parts);
      foot = { structure: s.structure, size: s.structure ? Math.max(1, s.footprint) : 1, shape: s.shape, flying: s.flying, wade: s.wade, climb: s.climb };
    } catch {
      foot = null;
    }
    feetByParts.set(key, foot);
  }
  return foot ?? undefined;
}

/** True for the names of the starter, drone and neutral classes every faction may place. */
export const isStarterClass = (name: string): boolean => STARTER_NAMES.has(name);

/** Is `name` a class a faction in slot `owner` may have placed: a starter class, or a level class that lists the slot. */
export function classKnown(doc: LevelDoc, owner: number, name: string): boolean {
  return STARTER_NAMES.has(name) || doc.classes.some((c) => c.name === name && c.owners.includes(owner));
}

/** The footprint of a class for a faction: the level's own class first, then a starter class. */
export function footOf(doc: LevelDoc, owner: number, name: string): Foot | undefined {
  const own = doc.classes.find((c) => c.name === name && c.owners.includes(owner));
  if (own) return footOfParts(own.parts);
  const template = BUILT_IN_TEMPLATES.find((c) => c.name === name);
  return template ? footOfParts(template.parts) : undefined;
}

export const featureSize = (kind: FeatureName): number => FEATURES[FEATURE_KIND_OF[kind]].size;
export const featureSolid = (kind: FeatureName): boolean => FEATURES[FEATURE_KIND_OF[kind]].solid;

/** Does cell (i, j) of a building's box belong to it. */
const covers = (foot: Foot, i: number, j: number): boolean => foot.shape === null || foot.shape[j].charCodeAt(i) === 88; // 'X'

const BUILDING = 1;
const SOLID = 2;
const FIELD = 4;
const VENT = 8;

/** Which placed things to leave out of an occupancy (for a selection being moved): indices into `doc.objects` and `doc.features`. */
export interface Skip {
  readonly objects?: ReadonlySet<number>;
  readonly features?: ReadonlySet<number>;
}

export class Occupancy {
  readonly width: number;
  readonly height: number;
  /** Signed elevation per cell (rock above 0, liquid below). */
  readonly elevation: Int8Array;
  private readonly flags: Uint8Array;

  private constructor(doc: LevelDoc) {
    this.width = doc.terrain.width;
    this.height = doc.terrain.height;
    this.elevation = new Int8Array(this.width * this.height);
    this.flags = new Uint8Array(this.width * this.height);
    const { rows } = doc.terrain;
    for (let y = 0; y < this.height; y++) {
      const row = rows[y];
      for (let x = 0; x < this.width; x++) {
        const c = row.charCodeAt(x);
        this.elevation[y * this.width + x] = elevationOfChar(c);
      }
    }
  }

  /** The ground alone, nothing placed. */
  static ofTerrain(doc: LevelDoc): Occupancy {
    return new Occupancy(doc);
  }

  /** The ground and everything the document places, except what `skip` names. Things off the map or on bad ground still count where they cover the map. */
  static of(doc: LevelDoc, skip?: Skip): Occupancy {
    const occ = new Occupancy(doc);
    doc.features.forEach((f, i) => {
      if (!skip?.features?.has(i)) occ.markFeature(f.kind, f.x, f.y);
    });
    doc.objects.forEach((o, i) => {
      if (skip?.objects?.has(i)) return;
      if (o.type === 'field') occ.mark(o.x, o.y, 1, null, FIELD);
      else {
        const foot = footOf(doc, o.owner, o.class);
        if (foot?.structure) occ.mark(o.x, o.y, foot.size, foot.shape, BUILDING);
      }
    });
    return occ;
  }

  inMap(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  private mark(x: number, y: number, size: number, shape: readonly string[] | null, flag: number): void {
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        if (shape !== null && shape[j].charCodeAt(i) !== 88) continue;
        const cx = x + i;
        const cy = y + j;
        if (this.inMap(cx, cy)) this.flags[cy * this.width + cx] |= flag;
      }
    }
  }

  markFeature(kind: FeatureName, x: number, y: number): void {
    this.mark(x, y, featureSize(kind), null, featureSolid(kind) ? SOLID : VENT);
  }

  markBuilding(foot: Foot, x: number, y: number): void {
    this.mark(x, y, foot.size, foot.shape, BUILDING);
  }

  markField(x: number, y: number): void {
    this.mark(x, y, 1, null, FIELD);
  }

  /** Every covered cell of a building is on the map, on open ground, and free of buildings and solid scenery. */
  buildingFits(foot: Foot, x: number, y: number): boolean {
    for (let j = 0; j < foot.size; j++) {
      for (let i = 0; i < foot.size; i++) {
        if (!covers(foot, i, j)) continue;
        const cx = x + i;
        const cy = y + j;
        if (!this.inMap(cx, cy)) return false;
        const k = cy * this.width + cx;
        if (this.elevation[k] !== 0 || (this.flags[k] & (BUILDING | SOLID)) !== 0) return false;
      }
    }
    return true;
  }

  /** A unit may stand on the tile: ground it can cross, and no building or solid scenery unless it flies. Units may share a tile. */
  unitFits(foot: Foot, x: number, y: number): boolean {
    if (!this.inMap(x, y)) return false;
    const k = y * this.width + x;
    if (foot.flying) return true;
    const e = this.elevation[k];
    if (e < 0 ? -e > foot.wade : e > foot.climb) return false;
    return (this.flags[k] & (BUILDING | SOLID)) === 0;
  }

  /** A resource field: open ground with nothing built or solid on it. Fields may overlap one another (a field's glow is only a look, and nothing in play depends on how many share a tile). */
  fieldFits(x: number, y: number): boolean {
    if (!this.inMap(x, y)) return false;
    const k = y * this.width + x;
    return this.elevation[k] === 0 && (this.flags[k] & (BUILDING | SOLID)) === 0;
  }

  /** A vent needs open ground (and no solid scenery); scenery needs open ground free of buildings and other scenery. */
  featureFits(kind: FeatureName, x: number, y: number): boolean {
    const size = featureSize(kind);
    const solid = featureSolid(kind);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const cx = x + i;
        const cy = y + j;
        if (!this.inMap(cx, cy)) return false;
        const k = cy * this.width + cx;
        if (this.elevation[k] !== 0 || (this.flags[k] & (solid ? BUILDING | SOLID : SOLID)) !== 0) return false;
      }
    }
    return true;
  }
}
