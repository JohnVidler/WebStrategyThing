import { Rng, type LevelDoc, type LevelFeature, type LevelObject } from '@wst/engine';
import { Occupancy } from './footprint';

/**
 * Resource fields and scenery for a generated level (Generate with "fields and features"): a few fields near each faction's start
 * and some more spread over the map, vents and scenery on open ground. Deterministic for a seed. Units and buildings are kept; any
 * fields and features already placed are replaced. Everything lands only where the footprint rules allow.
 */
export function scatterObjects(doc: LevelDoc, seed: number): LevelDoc {
  const rng = new Rng((seed | 0) ^ 0x7f4a);
  const keep: LevelObject[] = doc.objects.filter((o) => o.type === 'unit');
  const base: LevelDoc = { ...doc, objects: keep, features: [] };
  const occ = Occupancy.of(base);
  const { width, height } = doc.terrain;
  const fields: LevelObject[] = [];
  const features: LevelFeature[] = [];
  const area = (width * height) / 4096;

  const tryField = (x: number, y: number, amount: number): boolean => {
    if (!occ.fieldFits(x, y)) return false;
    occ.markField(x, y);
    fields.push({ type: 'field', x, y, amount });
    return true;
  };
  const amountOf = (): number => 1500 + rng.int(8) * 250;

  for (const f of doc.factions) {
    if (f.start.type === 'none') continue;
    for (let placed = 0, tries = 0; placed < 3 && tries < 60; tries++) {
      const a = (rng.int(3600) / 3600) * Math.PI * 2;
      const r = 7 + rng.int(7);
      if (tryField(Math.round(f.start.x + Math.cos(a) * r), Math.round(f.start.y + Math.sin(a) * r), amountOf())) placed++;
    }
  }
  const spread = Math.round(4 * Math.max(1, area));
  for (let placed = 0, tries = 0; placed < spread && tries < spread * 30; tries++) if (tryField(rng.int(width), rng.int(height), amountOf())) placed++;

  const kinds = ['vent', 'ruin', 'ruin', 'shack', 'tank', 'hall'] as const;
  const wanted = Math.round(5 * Math.max(1, area));
  for (let placed = 0, tries = 0; placed < wanted && tries < wanted * 30; tries++) {
    const kind = kinds[rng.int(kinds.length)];
    const x = rng.int(width);
    const y = rng.int(height);
    if (!occ.featureFits(kind, x, y)) continue;
    occ.markFeature(kind, x, y);
    features.push({ kind, x, y });
    placed++;
  }
  return { ...doc, objects: [...keep, ...fields], features };
}
