import { mangle, type LevelDoc } from '@wst/engine';
import type { Item } from './objects';

/** Linking the map and the script: the constant a thing on the map is called in triggers, and the things a piece of script refers to. Pure. */

/** The constant for an item (`R_NORTH_GATE` for the region "North Gate"), or undefined for something scripts cannot name (a feature, a field, an unnamed unit). */
export function constantOfItem(doc: LevelDoc, item: Item): string | undefined {
  const name = nameOfItem(doc, item);
  const m = name === undefined ? '' : mangle(name);
  if (!m) return undefined;
  return `${{ object: 'U_', region: 'R_', marker: 'MK_', path: 'P_', feature: '' }[item.kind]}${m}`;
}

function nameOfItem(doc: LevelDoc, item: Item): string | undefined {
  if (item.kind === 'object') {
    const o = doc.objects[item.i];
    return o?.type === 'unit' ? o.name : undefined;
  }
  if (item.kind === 'region') return doc.regions[item.i]?.name;
  if (item.kind === 'marker') return doc.markers[item.i]?.name;
  if (item.kind === 'path') return doc.paths[item.i]?.name;
  return undefined;
}

/** The regions, markers, paths and named objects whose constants appear in `text`. */
export function referencedItems(doc: LevelDoc, text: string): Item[] {
  const words = new Set<string>();
  for (const m of text.matchAll(/(?<![A-Za-z0-9_])(?:R|MK|P|U)_[A-Za-z0-9_]+/g)) words.add(m[0]);
  if (words.size === 0) return [];
  const out: Item[] = [];
  const test = (item: Item): void => {
    const c = constantOfItem(doc, item);
    if (c && words.has(c)) out.push(item);
  };
  doc.regions.forEach((_, i) => test({ kind: 'region', i }));
  doc.markers.forEach((_, i) => test({ kind: 'marker', i }));
  doc.paths.forEach((_, i) => test({ kind: 'path', i }));
  doc.objects.forEach((o, i) => o.type === 'unit' && test({ kind: 'object', i }));
  return out;
}
