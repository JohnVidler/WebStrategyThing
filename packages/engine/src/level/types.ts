/**
 * The level document (`wst-level`, version 2): everything a level is, as plain JSON data. It is fully
 * explicit: terrain is always stored as rows, and every feature, field, unit and building is listed, so
 * building a level draws no random numbers and a level never changes when the map generator does.
 * `design-docs/level-editor/level-format.md` is the spec; `parse.ts` reads untrusted JSON into this shape, `serialise.ts`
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
  /** Somebody who matters: players see the name (underscores as spaces) under it in the match. Needs a `name`. */
  showName?: boolean;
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
  /** Most of a part (by id) one design may carry; 0 forbids it. */
  counts?: Record<string, number>;
  /** Most designs of the player's own at a time. */
  designs?: number;
}

/** Weather limits, as in the v1 file's `climate` (see `campaigns/README.md`). */
export interface LevelClimate {
  skies?: string[];
  spellSeconds?: number;
  windMin?: number;
  windMax?: number;
  solarMin?: number;
  solarMax?: number;
  /** Seconds into the day cycle the level opens at, 0 to 119 (0 sunrise, 42 midday, 84 dusk, then night). Default 0. */
  startTime?: number;
  /** `false`: the day and night cycle stands still at `startTime`. Written only when false (the cycle runs by default). */
  dayCycle?: boolean;
  /** The weather the level opens with (a name as in `skies`); the usual spells follow it. */
  startSky?: string;
  /** Held range of the daylight itself (what is seen, night sight), 0 to 100. Not the solar range. */
  lightMin?: number;
  lightMax?: number;
}

export type LevelCondition =
  | { type: 'eliminate' }
  | { type: 'survive'; seconds: number }
  | { type: 'destroy-named'; names: string[] }
  /** `hold`: seconds (1 to 3600) the region must be held without a break; left out, getting in is enough. */
  | { type: 'reach-region'; region: string; hold?: number }
  | { type: 'script' };

export interface LevelString {
  speaker: string;
  text: string;
  /** Help shown under the line but never spoken; `[key orderAttack]` becomes the player's own key for that control. */
  help?: string;
  /** The recording of this line: its sound tag, and its length in milliseconds (the server times the line by it). */
  voice?: { tag: string; ms: number };
  /** Optional portrait reference for this line: an image file name in the campaign's `images/` folder, or a shipped portrait id (`cleanPortrait`). Overrides the speaker table. */
  portrait?: string;
}

/** The portrait for a line: its own, else the one set for its speaker in `doc.speakers`. */
export const portraitOf = (doc: Pick<LevelDoc, 'speakers'>, line: LevelString): string | undefined => line.portrait ?? (line.speaker ? doc.speakers?.[line.speaker] : undefined);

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
  /** Most units the player may own, 1 to the game's own limit. Absent: the game's limit. */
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
  /** Portrait per speaker name (`cleanPortrait` references), so a name is set once for every line it speaks. */
  speakers?: Record<string, string>;
}

export interface ParsedLevel {
  doc?: LevelDoc;
  warnings: string[];
  errors: string[];
}
