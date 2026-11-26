import { FEATURE_KIND_OF, FEATURE_NAMES, LEVEL_CAPS, placeFeatures, RESOURCE_PATCH_AMOUNT, Rng, Simulation, Terrain, TILE, type FeatureName, type LevelDoc, type LevelFeature, type LevelObject } from '@wst/engine';
import { featureSize, Occupancy } from './footprint';

/**
 * Fields and scenery for a generated level: what the game's map generator would scatter, made explicit as placed things so the
 * level stays the same whatever the generator does later. Fields go round every faction's start and in the middle of the map;
 * vents and scenery come from the engine's own `placeFeatures` (on a throwaway simulation), which keeps clear of the starts and fields.
 * Draws only from its own `Rng`, so the same document and seed always give the same result.
 */

const START_PATCHES = 6;
const CENTRE_PATCHES = 6;
const CLEAR_RADIUS = 8;

const FEATURE_OF_KIND = new Map<number, FeatureName>(FEATURE_NAMES.map((n) => [FEATURE_KIND_OF[n], n]));

/** New fields (no overlaps with existing ones in `keep`, on open ground) near each start and the middle. */
export function scatterFields(doc: LevelDoc, seed: number, keep: readonly LevelObject[]): LevelObject[] {
  const { width, height } = doc.terrain;
  const terrain = Terrain.decode(width, height, doc.terrain.rows.join(''));
  const rng = new Rng((seed | 0) ^ 0xf1e1d5);
  const taken = new Set<number>();
  for (const o of keep) if (o.type === 'field') taken.add(o.y * width + o.x);
  const out: LevelObject[] = [];
  const room = () => LEVEL_CAPS.objects - keep.length - out.length;
  const patch = (cx: number, cy: number, count: number, spread: number): void => {
    for (let i = 0; i < count && room() > 0; i++) {
      const cell = terrain.nearestWalkable(cx - spread + rng.int(2 * spread + 1), cy - spread + rng.int(2 * spread + 1), 6);
      if (!cell || terrain.heightAt(cell[0], cell[1]) !== 0 || taken.has(cell[1] * width + cell[0])) continue;
      taken.add(cell[1] * width + cell[0]);
      out.push({ type: 'field', x: cell[0], y: cell[1], amount: RESOURCE_PATCH_AMOUNT });
    }
  };
  for (const f of doc.factions) {
    if (f.start.type === 'none') continue;
    // The patch sits a few tiles from the start, on the side facing the middle of the map.
    const towardX = Math.sign(width / 2 - f.start.x);
    const towardY = Math.sign(height / 2 - f.start.y);
    patch(Math.max(0, Math.min(width - 1, f.start.x + towardX * 5)), Math.max(0, Math.min(height - 1, f.start.y + towardY * 5)), START_PATCHES, 2);
  }
  patch(Math.floor(width / 2), Math.floor(height / 2), CENTRE_PATCHES, 2);
  return out;
}

/** Vents and scenery the engine's generator would place, keeping clear of the starts and of `fields`. */
export function scatterFeatures(doc: LevelDoc, seed: number, fields: readonly LevelObject[]): LevelFeature[] {
  const { width, height } = doc.terrain;
  const terrain = Terrain.decode(width, height, doc.terrain.rows.join(''));
  const sim = new Simulation({ width, height, seed }, terrain);
  for (const o of fields) if (o.type === 'field') sim.spawnResourcePatch(o.x * TILE + TILE / 2, o.y * TILE + TILE / 2, o.amount);
  const clear = doc.factions.filter((f) => f.start.type !== 'none').map((f) => ({ x: (f.start as { x: number }).x, y: (f.start as { y: number }).y, r: CLEAR_RADIUS }));
  placeFeatures(sim, seed, clear);
  const out: LevelFeature[] = [];
  const store = sim.feature;
  for (const e of store.dense) {
    const kind = FEATURE_OF_KIND.get(store.f.kind[e]);
    if (!kind) continue;
    // Positions are the centre of the footprint; the top-left tile is what the document keeps.
    const size = featureSize(kind);
    out.push({ kind, x: Math.round(sim.pos.f.x[e] / TILE - size / 2), y: Math.round(sim.pos.f.y[e] / TILE - size / 2) });
    if (out.length >= LEVEL_CAPS.features) break;
  }
  return out;
}

/**
 * The document with its resource fields and features replaced by freshly scattered ones (units and buildings stay). Anything that would
 * land under a placed building is dropped. The same document and seed always give the same result.
 */
export function scatterLevel(doc: LevelDoc, seed: number): LevelDoc {
  const kept = doc.objects.filter((o) => o.type !== 'field');
  const fields = scatterFields(doc, seed, kept);
  const features = scatterFeatures(doc, seed, fields);
  const withUnits: LevelDoc = { ...doc, objects: kept, features: [] };
  const occ = Occupancy.of(withUnits);
  const goodFeatures = features.filter((f) => occ.featureFits(f.kind, f.x, f.y));
  const withFeatures: LevelDoc = { ...withUnits, features: goodFeatures };
  const occ2 = Occupancy.of(withFeatures);
  const goodFields = fields.filter((o) => o.type === 'field' && occ2.fieldFits(o.x, o.y));
  return { ...withFeatures, objects: [...goodFields, ...kept] };
}
