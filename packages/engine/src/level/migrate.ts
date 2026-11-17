import { createMatch, CORNERS, setUpPlayer, type MapDefinition } from '../game/map';
import { DEFAULT_BOT_LEVEL } from '../game/difficulty';
import { FEATURES } from '../game/features';
import { HQ_CLASS } from '../game/content';
import { STARTING_CREDITS, TILE } from '../game/rules';
import type { TerrainLayout } from '../game/terrain';
import { FEATURE_NAMES, LEVEL_FORMAT, LEVEL_VERSION, type FeatureName, type LevelDoc } from './types';
import { FEATURE_KIND_OF, parseLevel } from './parse';

/*
 * One-off migration of the older campaign map files (the "v1" format of campaigns/README.md, a layout and a seed or
 * drawn digit terrain, with a fixed human start and one standard bot) to the level document. It builds the level the
 * old way once and writes out what that made, so the level plays as it did and never changes with the generator.
 * Used by scripts/migrate-levels.mjs and by tests; the server no longer reads the old format.
 */

const LAYOUTS: readonly TerrainLayout[] = ['standard', 'open', 'scattered', 'ridges', 'dense', 'citadel'];
const BOT_CORNER = 1;
/** Where the old server put the human's HQ (the top-left corner's layout) and the standard bot's. */
const PLAYER_SLOT = 1;
const BOT_SLOT = 2;

export interface MigrationResult {
  readonly doc?: LevelDoc;
  readonly warnings: string[];
  readonly errors: string[];
}

const rec = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const num = (v: unknown, lo: number, hi: number, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

/**
 * v1 JSON to a level document. The human drops in at the top-left corner and the bot starts in the opposite corner
 * (the old server chose corners at random: a level has to say where, so these are fixed). The bot's base is written as
 * placed buildings and units, because a `base` start cannot mirror the layout into another corner. The old human
 * start drop and the bot's first harvest orders are not stored: the drop is the same drop, and the AI sends its own
 * harvesters to work.
 */
export function migrateV1(json: unknown): MigrationResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const root = rec(json);
  const m = rec(root?.map);
  if (!root || !m) {
    errors.push('Not a version 1 level file (no "map").');
    return { warnings, errors };
  }
  const drawn = Array.isArray(m.terrain) && m.terrain.every((r) => typeof r === 'string') ? (m.terrain as string[]) : undefined;
  const layout = LAYOUTS.includes(m.layout as TerrainLayout) ? (m.layout as TerrainLayout) : undefined;
  if (!drawn && !layout) {
    errors.push(`"map.layout" must be one of ${LAYOUTS.join(', ')}, or "map.terrain" must be drawn rows.`);
    return { warnings, errors };
  }
  const width = drawn ? (drawn[0]?.length ?? 0) : Math.round(num(m.width, 24, 192, 64));
  const height = drawn ? drawn.length : Math.round(num(m.height, 24, 192, 64));
  const seed = Math.round(num(m.seed, 0, 0x7fffffff, 0x5eed));
  const name = typeof root.name === 'string' ? root.name.trim() : 'Level';
  const map: MapDefinition = {
    id: 'migrate',
    name,
    width,
    height,
    layout: layout ?? 'open',
    description: name,
    density: num(m.density, 0, 5, 1),
    outposts: Math.round(num(m.outposts, 0, 6, 0)),
    ...(drawn && { terrain: drawn.join('') }),
  };

  // The old way, once: the generated world, then the standard bot's base in its corner.
  const sim = createMatch(seed, map);
  setUpPlayer(sim, BOT_SLOT, CORNERS[BOT_CORNER], STARTING_CREDITS);
  const hq = sim.unit.dense.find((e) => sim.unit.f.owner[e] === BOT_SLOT && sim.blueprintOf(e)?.name === HQ_CLASS.name);
  const botHome = hq === undefined ? { x: Math.floor(width * 0.75), y: Math.floor(height * 0.75) } : { x: sim.footprintOf(hq).x, y: sim.footprintOf(hq).y };

  const rows: string[] = [];
  const cells = sim.terrain.encode();
  for (let y = 0; y < height; y++) rows.push(cells.slice(y * width, (y + 1) * width));

  const features = sim.feature.dense.map((e) => {
    const kind = sim.feature.f.kind[e];
    const size = FEATURES[kind].size;
    const x = Math.round(sim.pos.f.x[e] / TILE - size / 2);
    const y = Math.round(sim.pos.f.y[e] / TILE - size / 2);
    return { kind: FEATURE_NAMES.find((n: FeatureName) => FEATURE_KIND_OF[n] === kind)!, x, y };
  });

  const objects: unknown[] = [];
  for (const e of sim.resource.dense) {
    if (!sim.resourcePatch.has(e)) continue;
    objects.push({ type: 'field', x: sim.tileX(sim.pos.f.x[e]), y: sim.tileY(sim.pos.f.y[e]), amount: sim.resource.f.amount[e] });
  }
  for (const e of sim.unit.dense) {
    const owner = sim.unit.f.owner[e];
    const bp = sim.blueprintOf(e);
    if (!bp) continue;
    const s = sim.stats(e);
    const at = s.structure ? sim.footprintOf(e) : { x: sim.tileX(sim.pos.f.x[e]), y: sim.tileY(sim.pos.f.y[e]) };
    const percent = (v: number, of: number): number => (of > 0 ? Math.max(0, Math.min(100, Math.round((v * 100) / of))) : 100);
    objects.push({
      type: 'unit',
      owner: owner === BOT_SLOT ? BOT_SLOT : 0,
      class: bp.name,
      x: at.x,
      y: at.y,
      hp: Math.max(1, percent(sim.health.f.hp[e], s.hp)),
      energy: percent(sim.energy.f.amount[e], s.energyCapacity),
    });
  }

  const v2 = {
    format: LEVEL_FORMAT,
    version: LEVEL_VERSION,
    seed,
    meta: { name, briefing: root.briefing },
    terrain: { width, height, rows },
    features,
    factions: [
      { slot: PLAYER_SLOT, name: 'You', kind: 'player', team: 0, matter: 0, start: { type: 'drop', x: 6, y: 6 } },
      { slot: BOT_SLOT, name: 'Opposition', kind: 'bot', team: 0, matter: STARTING_CREDITS, start: { type: 'none' }, bot: { skill: DEFAULT_BOT_LEVEL, pace: 1, home: botHome } },
    ],
    objects,
    ...(root.climate !== undefined && { climate: root.climate }),
    victory: { type: 'eliminate' },
    triggers: Array.isArray(root.triggers) ? root.triggers : [],
  };
  const parsed = parseLevel(v2);
  return { doc: parsed.doc, warnings: [...warnings, ...parsed.warnings], errors: parsed.errors };
}
