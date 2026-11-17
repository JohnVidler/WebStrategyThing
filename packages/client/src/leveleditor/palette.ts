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

const later = (id: string, label: string): PaletteSection => ({ id, label, items: [], emptyNote: 'Not built yet.' });

export const PALETTE: readonly PaletteSection[] = [TERRAIN_SECTION, later('resources', 'Resources'), later('features', 'Features'), later('units', 'Units'), later('buildings', 'Buildings'), later('markup', 'Markup')];

/** The owner strip (faction chips above the palette) is filled by the factions package; until then it is a placeholder. */
export const OWNER_STRIP_NOTE = 'Owners: factions arrive with unit placing.';
