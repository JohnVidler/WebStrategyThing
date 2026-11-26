import { MAX_UNITS_PER_PLAYER } from '../game/rules';
import { DAY_SECONDS } from './parse';
import type { LevelClimate, LevelDoc } from './types';

/*
 * Pure helpers for editing the time of day, light, opening sky and unit cap of a level (the editor's Level rules tab).
 * Each returns a new document or climate and never leaves a field at its default value in the file.
 */

/** Seconds into the day cycle at which the light is highest, and the first second of night (the sunlit part is 70% of the cycle). */
export const DAY_MIDDAY_SECONDS = 42;
export const DAY_NIGHT_SECONDS = 84;

export const LIGHT_DEFAULTS = { lightMin: 0, lightMax: 100 } as const;

/** A whole number of seconds into the day cycle, wrapped into 0..DAY_SECONDS-1. */
export const clampDayStart = (seconds: number): number => ((Math.round(Number.isFinite(seconds) ? seconds : 0) % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS;

/** A light level held to 0..100. */
export const clampLight = (v: number): number => Math.min(100, Math.max(0, Math.round(Number.isFinite(v) ? v : 0)));

/** A unit cap held to 1..the game's own limit. */
export const clampUnitCap = (v: number): number => Math.min(MAX_UNITS_PER_PLAYER, Math.max(1, Math.round(Number.isFinite(v) ? v : MAX_UNITS_PER_PLAYER)));

/** The climate with the given changes, dropping what is back at its default, and absent altogether when empty. */
function tidy(c: LevelClimate): LevelClimate | undefined {
  const out: LevelClimate = { ...c };
  if (out.dayStart === 0) delete out.dayStart;
  if (out.dayFixed !== true) delete out.dayFixed;
  if (out.lightMin === 0) delete out.lightMin;
  if (out.lightMax === 100) delete out.lightMax;
  return Object.keys(out).length ? out : undefined;
}

/** The document with its climate replaced by `c` (defaults dropped; none at all when nothing is left). */
export function withClimate(doc: LevelDoc, c: LevelClimate): LevelDoc {
  const next = tidy(c);
  const { climate: _old, ...rest } = doc;
  return next ? { ...rest, climate: next } : rest;
}

/** Opening time of day (seconds into the cycle) and whether the cycle runs; `fixed` true stops it there. */
export function setTimeOfDay(doc: LevelDoc, seconds: number, fixed: boolean): LevelDoc {
  return withClimate(doc, { ...doc.climate, dayStart: clampDayStart(seconds), dayFixed: fixed });
}

/** The light at full dark and full sun; the ends are put in order. */
export function setLightRange(doc: LevelDoc, min: number, max: number): LevelDoc {
  const a = clampLight(min);
  const b = clampLight(max);
  return withClimate(doc, { ...doc.climate, lightMin: Math.min(a, b), lightMax: Math.max(a, b) });
}

/** The weather the level opens with, or undefined to let the seed decide. */
export function setStartSky(doc: LevelDoc, sky: string | undefined): LevelDoc {
  const { startSky: _old, ...rest } = doc.climate ?? {};
  return withClimate(doc, sky ? { ...rest, startSky: sky } : rest);
}

/** The player's unit cap, or undefined (or the game's own limit) for none. */
export function setUnitCap(doc: LevelDoc, cap: number | undefined): LevelDoc {
  const { unitCap: _old, ...rest } = doc;
  return cap === undefined || clampUnitCap(cap) === MAX_UNITS_PER_PLAYER ? rest : { ...rest, unitCap: clampUnitCap(cap) };
}
