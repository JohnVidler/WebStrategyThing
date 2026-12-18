import type { Blueprint } from '../game/blueprint';
import { DRONE_PRESETS, NEUTRAL_CLASS, programFromText, STARTER_CLASSES, type ClassTemplate } from '../game/content';
import { FEATURES } from '../game/features';
import { defineClass, setUpPlayer, type Corner } from '../game/map';
import type { Climate } from '../game/power';
import { DAY_LENGTH, TILE } from '../game/rules';
import { Simulation } from '../game/simulation';
import { Terrain } from '../game/terrain';
import { TICK_RATE } from '../net/protocol';
import { FEATURE_KIND_OF, SKY_BY_NAME } from './parse';
import type { LevelClimate, LevelDoc, LevelFaction, LevelPlaced } from './types';

/** How the level's faction slots become owner ids: slot n is owner n (the neutral slot 0 is the neutral owner 0), unless `owners` says otherwise. */
export interface LevelBuildOptions {
  /** Slot to owner id. Slots left out keep their own number; the neutral slot always stays 0. Owner ids must be unique. */
  readonly owners?: ReadonlyMap<number, number> | Readonly<Record<number, number>>;
  /** Replaces the document's seed (for the weather and the simulation's random stream). */
  readonly seed?: number;
}

/** A start the build leaves to the caller: the player's, or a `drop` (applied with `scheduleDropAt`, as the server does at the start of a match). */
export interface LevelStart {
  readonly slot: number;
  readonly owner: number;
  readonly faction: LevelFaction;
}

export interface LevelBuild {
  readonly sim: Simulation;
  readonly doc: LevelDoc;
  /** Faction slot to owner id (every faction of the document, and the neutral slot 0). */
  readonly owners: ReadonlyMap<number, number>;
  /** Named object to entity id. */
  readonly named: ReadonlyMap<string, number>;
  /** Factions whose `drop` or `base` start was not applied here (the player's, and any `drop`): the caller sets them up. */
  readonly pendingStarts: readonly LevelStart[];
  /** What could not be placed as written (no room, a class that does not build, a program that does not compile). The rest is built. */
  readonly problems: readonly string[];
}

/** The base's top-left layout puts its clear patch on tile (8, 9); a `base` start at (x, y) moves that to the tile. */
export const BASE_ANCHOR = { x: 8, y: 9 } as const;

/** The weather limits of a level's `climate` in the simulation's own form. */
export const climateOf = (c: LevelClimate): Climate => ({
  ...(c.skies && { skies: c.skies.map((n) => SKY_BY_NAME[n]).filter((s) => s !== undefined) }),
  ...(c.spellSeconds !== undefined && { spellTicks: Math.round(c.spellSeconds * TICK_RATE) }),
  ...(c.windMin !== undefined && { windMin: c.windMin }),
  ...(c.windMax !== undefined && { windMax: c.windMax }),
  ...(c.solarMin !== undefined && { solarMin: c.solarMin }),
  ...(c.solarMax !== undefined && { solarMax: c.solarMax }),
  ...(c.startTime !== undefined && { startTick: Math.min(DAY_LENGTH - 1, Math.round(c.startTime * TICK_RATE)) }),
  ...(c.dayCycle === false && { fixedDay: true }),
  ...(c.startSky !== undefined && SKY_BY_NAME[c.startSky] !== undefined && { startSky: SKY_BY_NAME[c.startSky] }),
  ...(c.lightMin !== undefined && { lightMin: c.lightMin }),
  ...(c.lightMax !== undefined && { lightMax: c.lightMax }),
});

const BUILT_IN: readonly ClassTemplate[] = [...STARTER_CLASSES, ...DRONE_PRESETS, NEUTRAL_CLASS];

/**
 * Builds a match world from a level document with exact placement: the terrain from its rows, then the features,
 * fields, base starts and placed units and buildings, in the order the document lists them. It never draws from the
 * simulation's random stream, so the same document always gives the same world, whatever the map generator does.
 * Nothing here knows about sockets or players: factions become owner ids (see `LevelBuildOptions`), and the player's
 * start and any `drop` are left to the caller (`pendingStarts`). The document should come from `parseLevel`.
 * Problems with single objects are reported in `problems` and the object is skipped; the build itself does not fail.
 *
 * Starter classes are defined for an owner when something of theirs needs one (a placed unit, or `setUpPlayer` for a
 * base start). `setUpPlayer` and `scheduleDrop` define the whole starter set again, so a caller applying the player's
 * start should expect an owner who already has a placed starter class to get a second class of that name.
 */
export function createLevelMatch(doc: LevelDoc, options: LevelBuildOptions = {}): LevelBuild {
  const problems: string[] = [];
  const { width, height } = doc.terrain;
  const terrain = Terrain.decode(width, height, doc.terrain.rows.join(''));
  const sim = new Simulation({ width, height, seed: options.seed ?? doc.seed }, terrain);
  if (doc.climate) sim.weather.setClimate(climateOf(doc.climate));
  if (doc.unitCap !== undefined) sim.unitCap = doc.unitCap;
  sim.requirePlacementVision = doc.fog;

  // Owners.
  const given = options.owners instanceof Map ? options.owners : new Map(Object.entries(options.owners ?? {}).map(([k, v]) => [Number(k), v]));
  const owners = new Map<number, number>([[0, 0]]);
  const used = new Set<number>([0]);
  for (const f of doc.factions) {
    const owner = f.slot === 0 ? 0 : (given.get(f.slot) ?? f.slot);
    if (f.slot !== 0) {
      if (!Number.isInteger(owner) || owner < 1 || used.has(owner)) throw new Error(`Faction slot ${f.slot}: owner id ${String(owner)} is not a free whole number above 0`);
      used.add(owner);
    }
    owners.set(f.slot, owner);
  }
  for (const f of doc.factions) {
    if (f.team > 0) sim.teams.set(owners.get(f.slot)!, f.team);
    if (f.kind === 'neutral' && f.slot !== 0) sim.neutralOwners.add(owners.get(f.slot)!);
  }

  // Features: steam vents and scenery. A solid one needs free ground (and then blocks it for what follows).
  for (const f of doc.features) {
    const kind = FEATURE_KIND_OF[f.kind];
    const size = FEATURES[kind].size;
    if (!terrain.footprintFree(f.x, f.y, size)) problems.push(`The ${f.kind} at ${f.x},${f.y} is not on open ground; skipped.`);
    else sim.spawnFeature(kind, f.x, f.y);
  }

  // Resource fields first, so units that start by harvesting find them.
  for (const o of doc.objects) {
    if (o.type !== 'field') continue;
    if (!terrain.walkable(o.x, o.y)) problems.push(`The resource field at ${o.x},${o.y} is not on open ground.`);
    sim.spawnResourcePatch(o.x * TILE + TILE / 2, o.y * TILE + TILE / 2, o.amount);
  }

  // The player's part limits (the level's own classes and the starter classes are exempt from them).
  const playerFaction = doc.factions.find((f) => f.kind === 'player');
  const playerOwner = playerFaction ? owners.get(playerFaction.slot) : undefined;
  if (playerOwner !== undefined) sim.blueprints.setLimits(playerOwner, doc.limits);

  // Classes: the level's own first, then starter classes as they are needed.
  const classes = new Map<string, Blueprint>();
  const key = (owner: number, name: string): string => `${owner}:${name}`;
  for (const c of doc.classes) {
    for (const slot of c.owners) {
      const owner = owners.get(slot);
      if (owner === undefined) continue;
      try {
        const forPlayer = owner === playerOwner;
        const bp = sim.blueprints.define(owner, c.name, c.parts, {
          origin: 'level',
          ...(forPlayer && c.lock !== 'none' && { lock: c.lock }),
          ...(forPlayer && !c.playerMay && { noProduce: true }),
          ...(forPlayer && c.required && { required: true }),
        });
        classes.set(key(owner, c.name), bp);
        if (c.program) {
          try {
            // The stored form is JSON; a program written as text (`on(Idle, ...)`) is read as text and stored the same way.
            sim.setProgram(bp.id, c.program.trimStart().startsWith('{') ? c.program : programFromText(c.name, c.program));
          } catch (err) {
            problems.push(`The program of class "${c.name}" does not compile (${err instanceof Error ? err.message : String(err)}); it has none.`);
          }
        }
      } catch (err) {
        problems.push(`Class "${c.name}" cannot be made (${err instanceof Error ? err.message : String(err)}); skipped.`);
      }
    }
  }
  const classFor = (owner: number, name: string): Blueprint | undefined => {
    const k = key(owner, name);
    const have = classes.get(k);
    if (have) return have;
    const template = BUILT_IN.find((t) => t.name === name);
    if (!template) return undefined;
    const bp = defineClass(sim, owner, template);
    classes.set(k, bp);
    return bp;
  };

  // Base starts of computer and scripted factions (the player's, and any drop, are the caller's).
  const pendingStarts: LevelStart[] = [];
  const gave = new Set<number>();
  for (const f of doc.factions) {
    const owner = owners.get(f.slot)!;
    if (f.kind === 'neutral') continue;
    if (f.start.type === 'none') continue;
    if (f.kind === 'player' || f.start.type === 'drop') {
      pendingStarts.push({ slot: f.slot, owner, faction: f });
      continue;
    }
    const corner: Corner = { flipX: false, flipY: false, offsetX: f.start.x - BASE_ANCHOR.x, offsetY: f.start.y - BASE_ANCHOR.y };
    try {
      for (const bp of setUpPlayer(sim, owner, corner, f.matter)) classes.set(key(owner, bp.name), bp);
      gave.add(f.slot);
    } catch (err) {
      problems.push(`The base of faction ${f.slot} at ${f.start.x},${f.start.y} could not be placed (${err instanceof Error ? err.message : String(err)}).`);
    }
  }

  // Placed units and buildings.
  const named = new Map<string, number>();
  for (const o of doc.objects) {
    if (o.type !== 'unit') continue;
    const owner = owners.get(o.owner);
    const bp = owner === undefined ? undefined : classFor(owner, o.class);
    if (!bp) {
      problems.push(`"${o.class}" of faction ${o.owner} at ${o.x},${o.y} is not a class; skipped.`);
      continue;
    }
    const e = place(sim, bp, o, problems);
    if (e < 0) continue;
    if (o.name !== undefined) named.set(o.name, e);
  }

  // Starting matter, into whatever silos the faction has by now.
  for (const f of doc.factions) {
    if (f.matter <= 0 || gave.has(f.slot) || f.slot === 0) continue;
    if (f.start.type === 'drop' || (f.kind === 'player' && f.start.type === 'base')) continue; // the caller's start brings its own matter
    let left = f.matter;
    const owner = owners.get(f.slot)!;
    for (const b of sim.stockpile.dense) if (left > 0 && sim.unit.f.owner[b] === owner) left -= sim.addStock(b, left);
  }
  return { sim, doc, owners, named, pendingStarts, problems };
}

/** Puts one placed unit or building into the world; returns its entity, or -1 when it does not fit (and says why in `problems`). */
function place(sim: Simulation, bp: Blueprint, o: LevelPlaced, problems: string[]): number {
  let e: number;
  try {
    if (bp.stats.structure) {
      e = sim.spawnStructure(bp, o.x, o.y, o.site ? 1 : o.energy / 100, !o.site);
    } else {
      e = sim.spawnUnit(bp, o.x * TILE + TILE / 2, o.y * TILE + TILE / 2);
      if (sim.tileX(sim.pos.f.x[e]) !== o.x || sim.tileY(sim.pos.f.y[e]) !== o.y) problems.push(`The ${bp.name} at ${o.x},${o.y} had no room there and stands nearby.`);
    }
  } catch (err) {
    problems.push(`The ${bp.name} at ${o.x},${o.y} could not be placed (${err instanceof Error ? err.message : String(err)}); skipped.`);
    return -1;
  }
  if (!sim.isSite(e)) {
    const s = sim.stats(e);
    sim.health.f.hp[e] = Math.max(1, Math.floor((s.hp * o.hp) / 100));
    sim.health.markChanged(e);
    sim.energy.f.amount[e] = Math.floor((s.energyCapacity * o.energy) / 100);
    sim.energy.markChanged(e);
  }
  if (o.cargo !== undefined && sim.cargo.has(e)) {
    sim.cargo.f.amount[e] = Math.min(sim.stats(e).cargo, o.cargo);
    sim.cargo.markChanged(e);
  }
  return e;
}

/**
 * Applies `limits.starters`: a starter or drone class the level does not list is retired and barred for the player
 * (it stays defined, so the starter base and the pod still work, and units already placed carry on). Call it after
 * the player's start has defined the starter classes. Returns the classes that changed, for the owner's clients.
 */
export function applyStarterLimits(sim: Simulation, doc: LevelDoc, owner: number): Blueprint[] {
  const allowed = doc.limits?.starters;
  if (!allowed) return [];
  const names = new Set([...STARTER_CLASSES, ...DRONE_PRESETS].map((c) => c.name));
  const changed: Blueprint[] = [];
  for (const bp of sim.blueprints.ownedBy(owner)) {
    if (bp.origin === 'level' || !names.has(bp.name) || allowed.includes(bp.name)) continue;
    bp.retired = true;
    bp.barred = true;
    changed.push(bp);
  }
  return changed;
}
