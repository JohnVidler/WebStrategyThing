/**
 * The level document (`wst-level`, version 2): everything a level is, as plain JSON data. It is fully
 * explicit: terrain is always stored as rows, and every feature, field, unit and building is listed, so
 * building a level draws no random numbers and a level never changes when the map generator does.
 * `docs/level-format.md` is the spec; `parse.ts` reads untrusted JSON into this shape, `serialise.ts`
 * writes it, `build.ts` makes a `Simulation` from it.
 *
 * A document returned by `parseLevel` is canonical: every field is present (optional ones only where
 * they carry meaning), so `parseLevel(JSON.parse(serialiseLevel(doc))).doc` equals `doc`.
 */

export const LEVEL_FORMAT = 'wst-level';
export const LEVEL_VERSION = 2;

/** A tile coordinate (whole tiles, from the top-left corner of the map). */
export interface LevelPoint {
  x: number;
  y: number;
}

export interface LevelBriefing {
  title: string;
  story: string[];
  objectives: string[];
  tips: string[];
  /** An image file name (png, jpg or webp) in the campaign's `images/` folder, shown on the briefing. */
  image?: string;
}

export interface LevelMeta {
  name: string;
  /** One static line or two for the campaign menu (not the briefing). */
  description?: string;
  briefing: LevelBriefing;
}

export interface LevelTerrain {
  width: number;
  height: number;
  /** One string per row, `width` characters each: `Terrain.encode()` alphabet, `0` open, `1`-`9` rock, `a`-`i` liquid depth 1-9. */
  rows: string[];
}

export const FEATURE_NAMES = ['vent', 'shack', 'tank', 'hall', 'ruin'] as const;
export type FeatureName = (typeof FEATURE_NAMES)[number];

/** A steam vent or a piece of scenery. (x, y) is its top-left tile. */
export interface LevelFeature {
  kind: FeatureName;
  x: number;
  y: number;
}

export const FACTION_KINDS = ['player', 'bot', 'scripted', 'neutral'] as const;
export type FactionKind = (typeof FACTION_KINDS)[number];

/** How a faction starts: a pod dropped at a tile, the starter base with its HQ near a tile, or only what is placed. */
export type FactionStart = { type: 'drop'; x: number; y: number } | { type: 'base'; x: number; y: number } | { type: 'none' };

/** The settings of a computer opponent (`kind: 'bot'`). */
export interface LevelBot {
  /** Index into `BOT_SKILLS` (0 Patsy to 5 Insane). */
  skill: number;
  /** Stretches the time before attacks (1 normal, more is gentler), 0.25-8. */
  pace: number;
  /** The tile its base is around (for the AI's idea of home); absent: the middle of its buildings. */
  home?: LevelPoint;
}

export interface LevelFaction {
  /** The level's own id for this faction, unique in the level. 0 is the built-in neutral faction, 1-8 the others (any of which may be `kind: 'neutral'`, an extra neutral faction with no start). */
  slot: number;
  name: string;
  /** 0xRRGGBB. */
  colour: number;
  kind: FactionKind;
  /** 0 = no team; factions with the same team above 0 are allied. */
  team: number;
  /** Starting matter put into the faction's silos (as far as they have room). */
  matter: number;
  start: FactionStart;
  /** Present for `kind: 'bot'` only. */
  bot?: LevelBot;
}

/** A resource field (a patch of matter) on a tile. */
export interface LevelField {
  type: 'field';
  x: number;
  y: number;
  amount: number;
}

/** A unit or a building (the class decides which) of a faction. For a building (x, y) is its top-left tile; for a unit, the tile it stands on. */
export interface LevelPlaced {
  type: 'unit';
  /** Faction slot. */
  owner: number;
  /** Name of one of the level's own classes owned by this faction, else of a starter class. */
  class: string;
  x: number;
  y: number;
  /** Hit points, percent of the maximum (1-100). Ignored for a site. */
  hp: number;
  /** Energy, percent of the capacity (0-100). Ignored for a site. */
  energy: number;
  /** A building only: an unfinished construction site (nothing invested yet). */
  site?: boolean;
  /** Matter in the cargo bay, if the class has one (capped at the bay's size). */
  cargo?: number;
  /** A name for scripts, unique across the level's objects. */
  name?: string;
}

export type LevelObject = LevelField | LevelPlaced;

/** A named rectangle of tiles: (x, y) is the top-left tile, w and h its size. */
export interface LevelRegion {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LevelMarker {
  name: string;
  x: number;
  y: number;
}

export interface LevelPath {
  name: string;
  points: LevelPoint[];
}

export const LOCKS = ['none', 'design', 'script', 'both'] as const;
export type LevelLock = (typeof LOCKS)[number];

/** A design that belongs to this level (an enemy unit, a story building, a unit given to the player). */
export interface LevelClass {
  name: string;
  parts: string[];
  /** The stored flow program (as in a design file); empty for none. */
  program: string;
  /** Faction slots that have this class. */
  owners: number[];
  /** The player may produce it (when the player is an owner). */
  playerMay: boolean;
  /** Always available to the player in this level. */
  required: boolean;
  /** What the player may not change. */
  lock: LevelLock;
}

/** The player's part limits; the whole section absent means no limit. A list left out means "no limit on that". */
export interface LevelLimits {
  chassis?: string[];
  modules?: string[];
  /** Names of starter classes the player begins with. */
  starters?: string[];
}

/** Weather limits, as in the v1 file's `climate` (see `campaigns/README.md`). */
export interface LevelClimate {
  skies?: string[];
  spellSeconds?: number;
  windMin?: number;
  windMax?: number;
  solarMin?: number;
  solarMax?: number;
  /** Second of the day cycle (0..119; the cycle is 120 s: sunrise at 0, midday at 42, night from 84) the level opens at. Absent: dawn. */
  dayStart?: number;
  /** The day and night cycle stops at `dayStart` (absent or false: it runs). */
  dayFixed?: boolean;
  /** The light (0..100) at full dark and at full sun, for what units see by; not what solar panels get. Absent: 0 and 100. */
  lightMin?: number;
  lightMax?: number;
  /** The weather the level opens with (one of the sky names), before the normal spells take over. Absent: the seed decides. */
  startSky?: string;
}

export type LevelCondition =
  | { type: 'eliminate' }
  | { type: 'survive'; seconds: number }
  | { type: 'destroy-named'; names: string[] }
  | { type: 'reach-region'; region: string }
  | { type: 'script' };

export interface LevelString {
  speaker: string;
  text: string;
}

export interface LevelDoc {
  format: typeof LEVEL_FORMAT;
  version: typeof LEVEL_VERSION;
  /** Seeds the weather and the simulation's own random stream (not used to build the level). */
  seed: number;
  meta: LevelMeta;
  terrain: LevelTerrain;
  features: LevelFeature[];
  factions: LevelFaction[];
  objects: LevelObject[];
  regions: LevelRegion[];
  markers: LevelMarker[];
  paths: LevelPath[];
  classes: LevelClass[];
  limits?: LevelLimits;
  /** The most units the player may own, 1 to the game's own limit. Absent: the game's limit. */
  unitCap?: number;
  climate?: LevelClimate;
  /** Fog of war (and vision-limited building). */
  fog: boolean;
  victory: LevelCondition;
  defeat: LevelCondition;
  /** Opaque, size-capped JSON; the mission package gives it a meaning. */
  triggers: unknown;
  /** Dialogue text by key. */
  strings: Record<string, LevelString>;
}

export interface ParsedLevel {
  doc?: LevelDoc;
  warnings: string[];
  errors: string[];
}
