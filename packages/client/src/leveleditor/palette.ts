import { FEATURE_NAMES, type FeatureName, type LevelDoc } from '@wst/engine';
import { BUILT_IN_TEMPLATES, footOfParts } from './footprint';
import { hexOfColour } from './objects';
import { TERRAIN_KINDS } from './terrainTools';

/**
 * The palette as data: sections of items. The DOM builds itself from this, so a later package adds a section's items (and
 * the tool that places them) here without reshaping the editor. `tool` names what picking an item selects.
 */

export interface PaletteItem {
  readonly id: string;
  readonly label: string;
  readonly title: string;
  /** CSS colour of the swatch. */
  readonly swatch: string;
  /** For terrain items: the elevation painted. */
  readonly elevation?: number;
}

export interface PaletteSection {
  readonly id: string;
  readonly label: string;
  readonly items: readonly PaletteItem[];
  /** Shown when there are no items yet. */
  readonly emptyNote: string;
}

const ROCK_SHADES = ['#4b5058', '#555a63', '#60666f', '#6b717b', '#777d87', '#848a94', '#9298a1', '#a2a8b0', '#b4bac1'];

const swatchOf = (id: string, elevation: number): string => {
  if (elevation > 0) return ROCK_SHADES[elevation - 1];
  if (id === 'shallow') return '#3f7fa6';
  if (id === 'deep') return '#1f4a78';
  if (id === 'lava') return '#d9501c';
  if (id === 'void') return '#000000';
  return '#2a3340';
};

export const TERRAIN_SECTION: PaletteSection = {
  id: 'terrain',
  label: 'Terrain',
  emptyNote: '',
  items: TERRAIN_KINDS.map((k) => ({ id: k.id, label: k.label, title: k.title, swatch: swatchOf(k.id, k.elevation), elevation: k.elevation })),
};

/** What a palette item places. */
export type PlaceWhat =
  | { readonly kind: 'field' }
  | { readonly kind: 'feature'; readonly name: FeatureName }
  | { readonly kind: 'class'; readonly name: string }
  | { readonly kind: 'region' }
  | { readonly kind: 'marker' }
  | { readonly kind: 'path' };

export const samePlace = (a: PlaceWhat | null, b: PlaceWhat | null): boolean => !!a && !!b && a.kind === b.kind && (a as { name?: string }).name === (b as { name?: string }).name;

/** The terrain section only; the sections that place things depend on the document and the chosen owner (see `objectSections`). */
export const PALETTE: readonly PaletteSection[] = [TERRAIN_SECTION];

export interface PlaceItem extends PaletteItem {
  readonly place: PlaceWhat;
}
export interface PlaceSection {
  readonly id: string;
  readonly label: string;
  readonly items: readonly PlaceItem[];
  readonly emptyNote: string;
}

const FEATURE_LABELS: Record<FeatureName, [string, string]> = {
  vent: ['Steam vent', 'A steam vent: a building with a steam turbine on it makes power (1 tile)'],
  shack: ['Shack', 'Scenery: a small shack that blocks movement and sight (1 tile)'],
  tank: ['Storage tank', 'Scenery: a storage tank that blocks movement and sight (1 tile)'],
  hall: ['Hall', 'Scenery: a hall that blocks movement and sight (2 x 2 tiles)'],
  ruin: ['Ruin', 'Scenery: a ruin that blocks movement and sight (2 x 2 tiles)'],
};
const FEATURE_SWATCH: Record<FeatureName, string> = { vent: '#9ec9e8', shack: '#8a7a64', tank: '#7d8790', hall: '#9a8a70', ruin: '#6f6a64' };

/** The names of every class a faction may place without defining it: starters, drones and the neutral wanderer. */
export const STARTER_NAMES_ORDERED: readonly string[] = BUILT_IN_TEMPLATES.map((c) => c.name);

/**
 * The palette sections that place things, for the faction that would own them: fields, scenery, the units and buildings of the
 * starter classes and of the level's own classes that list the faction, and the markup (region, marker, path). Units and buildings
 * wear the faction's colour. No thumbnails (plain labelled swatches): drawing them with `art.ts` needs a renderer.
 */
export function objectSections(doc: LevelDoc, owner: number): PlaceSection[] {
  const colour = hexOfColour(doc.factions.find((f) => f.slot === owner)?.colour ?? 0x8a8f98);
  const units: PlaceItem[] = [];
  const buildings: PlaceItem[] = [];
  const add = (name: string, parts: readonly string[], own: boolean): void => {
    const foot = footOfParts(parts);
    if (!foot) return;
    const item: PlaceItem = { id: `class:${name}`, label: name, title: `${name}${own ? ' (this level)' : ''}${foot.structure ? `: a ${foot.size} x ${foot.size} building` : ''}`, swatch: colour, place: { kind: 'class', name } };
    (foot.structure ? buildings : units).push(item);
  };
  for (const c of BUILT_IN_TEMPLATES) add(c.name, c.parts, false);
  for (const c of doc.classes) if (c.owners.includes(owner) && !BUILT_IN_TEMPLATES.some((t) => t.name === c.name)) add(c.name, c.parts, true);
  return [
    { id: 'resources', label: 'Resources', emptyNote: '', items: [{ id: 'field', label: 'Field', title: 'A patch of matter to harvest. Drag to place a row.', swatch: '#5ad1c1', place: { kind: 'field' } }] },
    { id: 'features', label: 'Features', emptyNote: '', items: FEATURE_NAMES.map((n) => ({ id: `feature:${n}`, label: FEATURE_LABELS[n][0], title: FEATURE_LABELS[n][1], swatch: FEATURE_SWATCH[n], place: { kind: 'feature', name: n } })) },
    { id: 'units', label: 'Units', emptyNote: 'No units.', items: units },
    { id: 'buildings', label: 'Buildings', emptyNote: 'No buildings.', items: buildings },
    {
      id: 'markup',
      label: 'Markup',
      emptyNote: '',
      items: [
        { id: 'region', label: 'Region', title: 'A named rectangle for scripts. Drag it out.', swatch: '#4ea1ff', place: { kind: 'region' } },
        { id: 'marker', label: 'Marker', title: 'A named point for scripts. Click to place.', swatch: '#f5c542', place: { kind: 'marker' } },
        { id: 'path', label: 'Path', title: 'A named list of points. Click point by point; Enter or double-click finishes.', swatch: '#c77dff', place: { kind: 'path' } },
      ],
    },
  ];
}

/** Used to say where owners are chosen. */
export const OWNER_STRIP_NOTE = 'Owner of what you place:';
