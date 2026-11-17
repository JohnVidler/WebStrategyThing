import { FEATURE_NAMES } from '@wst/engine';
import { BUILT_IN_TEMPLATES, footOfParts } from './footprint';
import { iconOf } from './paletteIcons';
import { TERRAIN_KINDS } from './terrainTools';

/**
 * The palette as data: sections of items. The DOM builds itself from this (`sectionsHtml`, then `wirePalette`), so a later package
 * adds items (and the tool that places them) without reshaping the editor. `tool` names what picking an item selects.
 *
 * Adding items from outside (level classes, say): `setPaletteItems(source, sectionId, items)` puts a source's items at the end of a
 * section, replacing what the same source added before (pass `[]` to remove them); `addPaletteSection` adds a whole new section.
 * Both tell `onPaletteChange` listeners, and the editor rebuilds the palette.
 */

export interface PaletteItem {
  readonly id: string;
  readonly label: string;
  readonly title: string;
  /** CSS colour of the glyph tile an item shows before (or instead of) its icon, and the base colour of terrain icons. */
  readonly swatch: string;
  /** What the icon shows; without one the item is a coloured tile with its glyph. */
  readonly icon?: PaletteIcon;
  /** One or two characters for the fallback tile; the first letter of the label by default. */
  readonly glyph?: string;
  /** For terrain items: the elevation painted. */
  readonly elevation?: number;
  /** For object items: what a click places. */
  readonly place?: Placing;
  /** For markup items: the mode picking the item selects. */
  readonly mode?: 'select' | 'region' | 'marker' | 'path';
}

/** How an item's thumbnail is made (see `paletteIcons.ts`). `class` is drawn by the game's renderer from the class's parts. */
export type PaletteIcon =
  | { readonly kind: 'terrain'; readonly elevation: number }
  | { readonly kind: 'class'; readonly parts: readonly string[] }
  | { readonly kind: 'field' }
  | { readonly kind: 'feature'; readonly name: string }
  | { readonly kind: 'markup'; readonly mode: string }
  | { readonly kind: 'image'; readonly url: string }
  | { readonly kind: 'glyph' };

/** What the place mode puts down: a resource field, a vent or scenery (by feature name), or a unit or building (by class name). */
export interface Placing {
  readonly type: 'field' | 'feature' | 'unit';
  readonly name: string;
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

const TERRAIN_SECTION: PaletteSection = {
  id: 'terrain',
  label: 'Terrain',
  emptyNote: '',
  items: TERRAIN_KINDS.map((k) => ({
    id: k.id,
    label: k.label.replace('Shallow water', 'Shallow').replace('Deep water', 'Deep'),
    title: k.title,
    swatch: swatchOf(k.id, k.elevation),
    icon: { kind: 'terrain', elevation: k.elevation } as PaletteIcon,
    elevation: k.elevation,
  })),
};

const FEATURE_SWATCH: Record<string, string> = { vent: '#8fb4c9', shack: '#a08560', tank: '#7d8a99', hall: '#9a7d6a', ruin: '#6f6a64' };
const FEATURE_TITLE: Record<string, string> = { vent: 'A steam vent: open ground, power for the right parts', shack: 'Scenery: a small shack', tank: 'Scenery: a storage tank', hall: 'Scenery: a hall', ruin: 'Scenery: a ruin' };

const RESOURCES_SECTION: PaletteSection = {
  id: 'resources',
  label: 'Resources',
  emptyNote: '',
  items: [{ id: 'field', label: 'Matter', title: 'A resource field (click to place; amount in the inspector)', swatch: '#5fcf9b', icon: { kind: 'field' }, place: { type: 'field', name: 'field' } }],
};

const FEATURES_SECTION: PaletteSection = {
  id: 'features',
  label: 'Features',
  emptyNote: '',
  items: FEATURE_NAMES.map((n) => ({
    id: `feature:${n}`,
    label: n[0].toUpperCase() + n.slice(1),
    title: FEATURE_TITLE[n] ?? n,
    swatch: FEATURE_SWATCH[n] ?? '#888888',
    icon: { kind: 'feature', name: n } as PaletteIcon,
    place: { type: 'feature', name: n } as Placing,
  })),
};

const classItems = (structure: boolean): PaletteItem[] =>
  BUILT_IN_TEMPLATES.filter((c) => footOfParts(c.parts)?.structure === structure).map((c) => ({
    id: `class:${c.name}`,
    label: c.name,
    title: `${c.name} for the chosen owner (click to place)`,
    swatch: structure ? '#6b7d93' : '#c9d1d9',
    icon: { kind: 'class', parts: c.parts } as PaletteIcon,
    place: { type: 'unit', name: c.name } as Placing,
  }));

const UNITS_SECTION: PaletteSection = { id: 'units', label: 'Units', emptyNote: '', items: classItems(false) };
const BUILDINGS_SECTION: PaletteSection = { id: 'buildings', label: 'Buildings', emptyNote: '', items: classItems(true) };

const MARKUP_SECTION: PaletteSection = {
  id: 'markup',
  label: 'Markup',
  emptyNote: '',
  items: [
    { id: 'select', label: 'Select', title: 'Select and move things (V). Drag to box-select, Alt+drag to duplicate, Delete removes.', swatch: '#4ea1ff', icon: { kind: 'markup', mode: 'select' }, mode: 'select' },
    { id: 'region', label: 'Region', title: 'Drag out a named region', swatch: '#3fb97a', icon: { kind: 'markup', mode: 'region' }, mode: 'region' },
    { id: 'marker', label: 'Marker', title: 'Click to drop a named marker', swatch: '#e0b341', icon: { kind: 'markup', mode: 'marker' }, mode: 'marker' },
    { id: 'path', label: 'Path', title: 'Click point by point; Enter or double-click finishes, Esc cancels', swatch: '#c77dff', icon: { kind: 'markup', mode: 'path' }, mode: 'path' },
  ],
};

// --- the section data API ---------------------------------------------------------------------

interface Entry {
  section: { -readonly [K in keyof PaletteSection]: PaletteSection[K] };
  base: readonly PaletteItem[];
  /** Items added from outside, by source name. */
  added: Map<string, readonly PaletteItem[]>;
}

const entries: Entry[] = [TERRAIN_SECTION, RESOURCES_SECTION, FEATURES_SECTION, UNITS_SECTION, BUILDINGS_SECTION, MARKUP_SECTION].map((s) => ({ section: { ...s }, base: s.items, added: new Map() }));

/** Every section in order, with its current items. The same array object for the life of the page, so holding it is safe. */
export const PALETTE: readonly PaletteSection[] = entries.map((e) => e.section);
const list = PALETTE as PaletteSection[];
const listeners = new Set<() => void>();
const changed = (): void => listeners.forEach((f) => f());

/** Calls `f` after any section or item is added, replaced or removed. Returns a function that stops listening. */
export function onPaletteChange(f: () => void): () => void {
  listeners.add(f);
  return () => void listeners.delete(f);
}

/** Puts `items` at the end of section `sectionId`, replacing what `source` added there before. An unknown section id is ignored. */
export function setPaletteItems(source: string, sectionId: string, items: readonly PaletteItem[]): void {
  const e = entries.find((x) => x.section.id === sectionId);
  if (!e) return;
  if (items.length) e.added.set(source, items);
  else e.added.delete(source);
  e.section.items = [...e.base, ...[...e.added.values()].flat()];
  changed();
}

/** Adds a section (before section `before`, or at the end), or replaces the items of one with the same id. */
export function addPaletteSection(section: PaletteSection, before?: string): void {
  const have = entries.find((x) => x.section.id === section.id);
  if (have) {
    have.base = section.items;
    have.section.items = [...section.items, ...[...have.added.values()].flat()];
  } else {
    const at = before ? entries.findIndex((x) => x.section.id === before) : -1;
    const e: Entry = { section: { ...section }, base: section.items, added: new Map() };
    if (at < 0) {
      entries.push(e);
      list.push(e.section);
    } else {
      entries.splice(at, 0, e);
      list.splice(at, 0, e.section);
    }
  }
  changed();
}

/** Every item of every section. */
export const allPaletteItems = (): PaletteItem[] => PALETTE.flatMap((s) => s.items);

// --- the DOM ------------------------------------------------------------------------------------

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Sections the user folded away, and the search text, kept across rebuilds of the palette. */
const folded = new Set<string>();
let findText = '';
try {
  for (const id of JSON.parse(localStorage.getItem('wst-level-editor-folded') ?? '[]') as string[]) folded.add(id);
} catch {
  // No storage: sections start open.
}
const saveFolded = (): void => {
  try {
    localStorage.setItem('wst-level-editor-folded', JSON.stringify([...folded]));
  } catch {
    // Not kept; fine.
  }
};

const glyphOf = (i: PaletteItem): string => i.glyph ?? i.label.slice(0, 1).toUpperCase();

/**
 * The search box and a collapsible section (a `details`) per palette section, each a grid of item buttons: icon tile and short
 * label, with the full words in the tooltip. `extras` is HTML placed under a section's grid, by section id (the Markup layer ticks).
 * Item buttons keep `data-item` and `aria-pressed`, which the editor wires and syncs.
 */
export function sectionsHtml(isOn: (i: PaletteItem) => boolean, extras: Readonly<Record<string, string>> = {}): string {
  const find = `<input type="search" class="le-find" id="le-find" placeholder="Find an item" aria-label="Find a palette item" value="${esc(findText)}" />`;
  const sections = PALETTE.map((s) => {
    const grid = s.items.length
      ? `<div class="le-grid">${s.items
          .map(
            (i) =>
              `<button class="le-item" data-item="${esc(i.id)}" title="${esc(i.title)}" aria-label="${esc(i.title)}" aria-pressed="${isOn(i)}" data-find="${esc(`${i.label} ${i.title}`.toLowerCase())}"><span class="le-ico" style="--sw:${i.swatch}"><b aria-hidden="true">${esc(glyphOf(i))}</b></span><span class="le-lab">${esc(i.label)}</span></button>`,
          )
          .join('')}</div>`
      : `<div class="le-empty">${esc(s.emptyNote)}</div>`;
    return `<details class="le-sect" data-section="${esc(s.id)}"${folded.has(s.id) ? '' : ' open'}><summary><span>${esc(s.label)}</span><small>${s.items.length || ''}</small></summary>${grid}${extras[s.id] ?? ''}</details>`;
  }).join('');
  return `${find}<div class="le-sections">${sections}<div class="le-empty le-nomatch" hidden>Nothing matches.</div></div>`;
}

/** Applies the search text: hides items that do not match and any section left with none (such sections open while searching). */
function applyFind(host: HTMLElement): void {
  const text = findText.trim().toLowerCase();
  let shown = 0;
  host.classList.toggle('finding', !!text);
  host.querySelectorAll<HTMLDetailsElement>('details.le-sect').forEach((d) => {
    let any = false;
    d.querySelectorAll<HTMLElement>('.le-item').forEach((b) => {
      const hit = !text || (b.dataset.find ?? '').includes(text);
      b.hidden = !hit;
      any = any || hit;
    });
    d.hidden = !!text && !any;
    if (any) shown++;
    if (text) d.open = any;
    else d.open = !folded.has(d.dataset.section ?? '');
  });
  const none = host.querySelector<HTMLElement>('.le-nomatch');
  if (none) none.hidden = !text || shown > 0;
}

/** Fills the item tiles with their thumbnails (made once each and cached; a failure leaves the glyph tile). */
function hydrateIcons(host: HTMLElement): void {
  const items = new Map(allPaletteItems().map((i) => [i.id, i]));
  host.querySelectorAll<HTMLElement>('.le-item').forEach((b) => {
    const item = items.get(b.dataset.item ?? '');
    const tile = b.querySelector<HTMLElement>('.le-ico');
    if (!item || !tile) return;
    const show = (url: string | undefined): void => {
      if (!url || !tile.isConnected) return;
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      img.src = url;
      tile.replaceChildren(img);
    };
    const made = iconOf(item);
    if (typeof made === 'string' || made === undefined) show(made);
    else void made.then(show);
  });
}

/**
 * Makes the sections work once their HTML is in `host`: folding is remembered, the search box filters, the arrow keys move between
 * items (Tab also reaches every item), and the thumbnails are drawn in. Click and selection stay with the editor.
 */
export function wirePalette(host: HTMLElement): void {
  host.querySelectorAll<HTMLDetailsElement>('details.le-sect').forEach((d) => {
    d.ontoggle = () => {
      if (findText.trim()) return; // searching opens and closes sections by itself
      if (d.open) folded.delete(d.dataset.section ?? '');
      else folded.add(d.dataset.section ?? '');
      saveFolded();
    };
  });
  const find = host.querySelector<HTMLInputElement>('#le-find');
  if (find) {
    find.oninput = () => {
      findText = find.value;
      applyFind(host);
    };
    find.onkeydown = (ev) => {
      if (ev.key === 'Escape' && find.value) {
        ev.stopPropagation();
        find.value = findText = '';
        applyFind(host);
      }
    };
  }
  host.querySelectorAll<HTMLElement>('.le-grid').forEach((grid) => {
    grid.onkeydown = (ev) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
      if (!keys.includes(ev.key) || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      const btns = [...grid.querySelectorAll<HTMLButtonElement>('.le-item:not([hidden])')];
      const at = btns.indexOf(document.activeElement as HTMLButtonElement);
      if (at < 0) return;
      let to = at;
      if (ev.key === 'ArrowLeft') to = at - 1;
      else if (ev.key === 'ArrowRight') to = at + 1;
      else if (ev.key === 'Home') to = 0;
      else if (ev.key === 'End') to = btns.length - 1;
      else {
        // Up and down: the nearest item in the row above or below, by column position.
        const cur = btns[at];
        const row = ev.key === 'ArrowUp' ? btns.filter((b) => b.offsetTop < cur.offsetTop) : btns.filter((b) => b.offsetTop > cur.offsetTop);
        if (row.length) {
          const wantTop = ev.key === 'ArrowUp' ? Math.max(...row.map((b) => b.offsetTop)) : Math.min(...row.map((b) => b.offsetTop));
          to = btns.indexOf(row.filter((b) => b.offsetTop === wantTop).sort((a, b) => Math.abs(a.offsetLeft - cur.offsetLeft) - Math.abs(b.offsetLeft - cur.offsetLeft))[0]);
        }
      }
      ev.preventDefault();
      ev.stopPropagation();
      btns[Math.max(0, Math.min(btns.length - 1, to))]?.focus();
    };
  });
  applyFind(host);
  hydrateIcons(host);
}
