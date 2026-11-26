import type { LevelDoc } from '@wst/engine';
import { footOf } from './footprint';
import { factionOf, sameItem, type Item } from './objects';
import { objectSections, type PlaceWhat } from './palette';
import { constantOf } from './renames';
import { itemConstant } from './triggers';
import { levelClassOf } from './itemEdits';

/**
 * The right-click menu: `menuFor` decides what the menu holds for what is under the pointer and what is selected (pure, so it is tested
 * without a DOM), and `openContextMenu` draws one and runs it from the keyboard too. Nothing here changes the document: a chosen item
 * hands its `MenuAct` back to the editor (`menuActions.ts`), which commits one undo step.
 */

/** What the pointer is on: a thing of the level, the ring of a faction's start, or (null) empty ground. */
export type Hit = Item | { readonly kind: 'start'; readonly slot: number };

export type MenuAct =
  | { readonly t: 'properties' }
  | { readonly t: 'rename' }
  | { readonly t: 'renameClass' }
  | { readonly t: 'duplicate' }
  | { readonly t: 'copy' }
  | { readonly t: 'delete' }
  | { readonly t: 'selectKind' }
  | { readonly t: 'selectOwner' }
  | { readonly t: 'copyConstant'; readonly text: string }
  | { readonly t: 'makeTrigger' }
  | { readonly t: 'paste' }
  | { readonly t: 'place'; readonly what: PlaceWhat }
  | { readonly t: 'faction'; readonly slot: number }
  | { readonly t: 'showStart'; readonly slot: number };

export interface MenuItem {
  readonly id: string;
  readonly label: string;
  readonly act?: MenuAct;
  /** Shown greyed, with this as the reason (title text). */
  readonly disabled?: string;
  readonly danger?: boolean;
  /** A non-clickable heading line. */
  readonly heading?: boolean;
  /** A line above this item. */
  readonly sep?: boolean;
  readonly children?: readonly MenuItem[];
}

export interface MenuOpts {
  /** Is something copied to paste? */
  readonly hasClip?: boolean;
  /** The faction new things belong to (the owner strip). */
  readonly owner?: number;
}

const startIsAt = (doc: LevelDoc, x: number, y: number): number | undefined => {
  let best: number | undefined;
  let bestD = Infinity;
  for (const f of doc.factions) {
    if (f.start.type === 'none') continue;
    const d = Math.max(Math.abs(f.start.x - x), Math.abs(f.start.y - y));
    if (d <= 1 && d < bestD) (best = f.slot), (bestD = d);
  }
  return best;
};

/** The faction whose start ring is at the tile (within one tile of it), if any. */
export const startAt = startIsAt;

/** The things a menu's action works on: the whole selection when the pointer is on a selected item, else just what is under it. */
export function menuTargets(hit: Hit | null, selection: readonly Item[]): Item[] {
  if (!hit || hit.kind === 'start') return [];
  return selection.some((s) => sameItem(s, hit)) ? [...selection] : [hit];
}

const KIND_WORD: Record<Item['kind'], string> = { object: 'thing', feature: 'feature', region: 'region', marker: 'marker', path: 'path' };

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A one-line description of what an item is, for the menu's heading. */
export function describeItem(doc: LevelDoc, it: Item): string {
  switch (it.kind) {
    case 'object': {
      const o = doc.objects[it.i];
      if (!o) return 'Gone';
      if (o.type === 'field') return 'Resource field';
      return `${o.name ? `${o.name}: ` : ''}${o.class}`;
    }
    case 'feature':
      return `Feature: ${doc.features[it.i]?.kind ?? ''}`;
    case 'region':
      return `Region ${doc.regions[it.i]?.name ?? ''}`;
    case 'marker':
      return `Marker ${doc.markers[it.i]?.name ?? ''}`;
    case 'path':
      return `Path ${doc.paths[it.i]?.name ?? ''}`;
  }
}

const sep = (item: MenuItem): MenuItem => ({ ...item, sep: true });

/** The menu for empty ground: Paste, Place here (a submenu of the palette), and new region, marker and path. */
function groundMenu(doc: LevelDoc, opts: MenuOpts): MenuItem[] {
  const owner = opts.owner ?? doc.factions.find((f) => f.kind === 'player')?.slot ?? 1;
  const faction = factionOf(doc, owner);
  const sections = objectSections(doc, owner).filter((s) => s.id !== 'markup');
  const place: MenuItem[] = sections
    .filter((s) => s.items.length)
    .map((s) => ({
      id: `place:${s.id}`,
      label: s.id === 'units' || s.id === 'buildings' ? `${s.label} of ${faction?.name ?? 'the owner'}` : s.label,
      children: s.items.map((i) => ({ id: `place:${i.id}`, label: i.label, act: { t: 'place', what: i.place } as MenuAct })),
    }));
  return [
    { id: 'paste', label: 'Paste here', act: { t: 'paste' }, disabled: opts.hasClip ? undefined : 'Nothing is copied yet (select things and press Ctrl+C).' },
    { id: 'place', label: 'Place here', children: place },
    sep({ id: 'new-region', label: 'New region here', act: { t: 'place', what: { kind: 'region' } } }),
    { id: 'new-marker', label: 'New marker here', act: { t: 'place', what: { kind: 'marker' } } },
    { id: 'new-path', label: 'New path here', act: { t: 'place', what: { kind: 'path' } } },
  ];
}

/**
 * The menu for what is under the pointer (`hit`, null for empty ground) with `selection` as the editor has it. On a selected item the
 * menu is for the whole selection, and a selection of mixed kinds offers only the actions every kind has. Entries that cannot work say why.
 */
export function menuFor(doc: LevelDoc, hit: Hit | null, selection: readonly Item[], opts: MenuOpts = {}): MenuItem[] {
  if (!hit) return groundMenu(doc, opts);
  if (hit.kind === 'start') {
    const f = factionOf(doc, hit.slot);
    if (!f) return groundMenu(doc, opts);
    const constant = constantOf('faction', f.name);
    return [
      { id: 'heading', label: `${f.name}: start`, heading: true },
      { id: 'faction', label: 'Faction properties…', act: { t: 'faction', slot: f.slot } },
      { id: 'show', label: 'Centre on its start', act: { t: 'showStart', slot: f.slot } },
      sep({ id: 'const', label: constant ? `Copy constant name (${constant})` : 'Copy constant name', act: constant ? { t: 'copyConstant', text: constant } : undefined, disabled: constant ? undefined : 'The name has no letters or digits.' }),
    ];
  }
  const targets = menuTargets(hit, selection);
  const many = targets.length > 1;
  const kinds = new Set(targets.map((t) => (t.kind === 'object' && doc.objects[t.i]?.type === 'field' ? 'field' : t.kind)));
  const same = kinds.size === 1;
  const only = targets[0];
  const items: MenuItem[] = [];
  items.push({ id: 'heading', label: many ? `${plural(targets.length, 'thing')} selected` : describeItem(doc, only), heading: true });
  // Properties: one thing, or several objects (units, buildings, fields) whose shared fields can be edited.
  const allObjects = targets.every((t) => t.kind === 'object');
  if (!many || allObjects) items.push({ id: 'properties', label: 'Properties…', act: { t: 'properties' } });
  else items.push({ id: 'properties', label: 'Properties…', disabled: 'Pick things of one kind to edit them together (units, buildings and fields can be edited together).' });
  if (!many) {
    const named = only.kind === 'region' || only.kind === 'marker' || only.kind === 'path' || (only.kind === 'object' && doc.objects[only.i]?.type === 'unit');
    if (named) items.push({ id: 'rename', label: 'Rename…', act: { t: 'rename' } });
    if (only.kind === 'object') {
      const o = doc.objects[only.i];
      if (o?.type === 'unit' && levelClassOf(doc, o.class)) items.push({ id: 'rename-class', label: `Rename class ${o.class}…`, act: { t: 'renameClass' } });
    }
  }
  items.push({ id: 'duplicate', label: 'Duplicate', act: { t: 'duplicate' } });
  items.push({ id: 'copy', label: 'Copy', act: { t: 'copy' } });
  items.push({ id: 'delete', label: 'Delete', act: { t: 'delete' }, danger: true });
  if (!many) {
    if (only.kind === 'object') {
      const o = doc.objects[only.i];
      if (o?.type === 'unit') {
        const foot = footOf(doc, o.owner, o.class);
        items.push(sep({ id: 'select-kind', label: `Select all ${o.class}${foot?.structure ? ' buildings' : ' units'}`, act: { t: 'selectKind' } }));
        items.push({ id: 'select-owner', label: `Select all of ${factionOf(doc, o.owner)?.name ?? 'this faction'}`, act: { t: 'selectOwner' } });
      } else items.push(sep({ id: 'select-kind', label: 'Select all resource fields', act: { t: 'selectKind' } }));
    } else if (only.kind === 'feature') items.push(sep({ id: 'select-kind', label: `Select all ${doc.features[only.i]?.kind ?? 'such'} features`, act: { t: 'selectKind' } }));
    else items.push(sep({ id: 'select-kind', label: `Select all ${KIND_WORD[only.kind]}s`, act: { t: 'selectKind' } }));
    const constant = itemConstant(doc, only);
    const mustName = only.kind === 'object' ? 'Give it a name first (Rename…): scripts refer to things by name.' : only.kind === 'feature' ? 'Scenery has no name for scripts.' : 'It has no name to make a constant from.';
    items.push({ id: 'const', label: constant ? `Copy constant name (${constant})` : 'Copy constant name', act: constant ? { t: 'copyConstant', text: constant } : undefined, disabled: constant ? undefined : mustName });
    if (only.kind === 'object' && doc.objects[only.i]?.type === 'unit') items.push({ id: 'make-trigger', label: 'Make a trigger for this…', act: { t: 'makeTrigger' }, disabled: doc.objects[only.i] && (doc.objects[only.i] as { name?: string }).name ? undefined : 'Give it a name first (Rename…): the trigger names it.' });
  } else if (same && only.kind === 'object') {
    items.push(sep({ id: 'select-kind', label: 'Select all of this kind', act: { t: 'selectKind' } }));
  }
  return items;
}

// --- the menu on screen -------------------------------------------------------------------------------------

export interface OpenMenu {
  close(): void;
}

/**
 * Shows `items` as a menu at the client position (x, y) inside `root`. Up, Down, Home, End, Enter, Right (open a submenu), Left and
 * Escape work as in a desktop menu; a click outside closes it. `onPick` gets the chosen action; the menu is gone by then. There is no motion.
 */
export function openContextMenu(root: HTMLElement, items: readonly MenuItem[], x: number, y: number, onPick: (act: MenuAct) => void, onClose?: () => void): OpenMenu {
  const menus: HTMLElement[] = [];
  let closed = false;
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const close = (refocus = true): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('wheel', onBlur, true);
    menus[0]?.remove();
    if (refocus && previous?.isConnected) previous.focus();
    onClose?.();
  };
  const build = (list: readonly MenuItem[], sub: boolean): HTMLElement => {
    const el = document.createElement('div');
    el.className = `le-menu${sub ? ' sub' : ''}`;
    el.setAttribute('role', 'menu');
    for (const it of list) {
      if (it.sep) el.appendChild(Object.assign(document.createElement('div'), { className: 'le-menu-sep', role: 'separator' }));
      if (it.heading) {
        el.appendChild(Object.assign(document.createElement('div'), { className: 'le-menu-heading', textContent: it.label }));
        continue;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `le-menu-item${it.danger ? ' danger' : ''}`;
      b.setAttribute('role', 'menuitem');
      b.tabIndex = -1;
      b.textContent = it.label;
      if (it.disabled) {
        b.setAttribute('aria-disabled', 'true');
        b.title = it.disabled;
      }
      if (it.children) {
        b.setAttribute('aria-haspopup', 'menu');
        b.setAttribute('aria-expanded', 'false');
        const arrow = document.createElement('span');
        arrow.className = 'le-menu-arrow';
        arrow.textContent = '▸';
        arrow.setAttribute('aria-hidden', 'true');
        b.appendChild(arrow);
        const child = build(it.children, true);
        child.hidden = true;
        const wrap = document.createElement('div');
        wrap.className = 'le-menu-wrap';
        wrap.append(b, child);
        const open = (): void => {
          for (const s of el.querySelectorAll<HTMLElement>(':scope > .le-menu-wrap > .le-menu')) if (s !== child) ((s.hidden = true), s.parentElement?.querySelector('button')?.setAttribute('aria-expanded', 'false'));
          child.hidden = false;
          b.setAttribute('aria-expanded', 'true');
          place(child, true);
        };
        b.onclick = open;
        wrap.addEventListener('pointerenter', open);
        b.dataset.opens = '1';
        el.appendChild(wrap);
        continue;
      }
      b.onclick = () => {
        if (it.disabled || !it.act) return;
        const act = it.act;
        close(false);
        onPick(act);
      };
      b.addEventListener('pointerenter', () => {
        for (const s of el.querySelectorAll<HTMLElement>(':scope > .le-menu-wrap > .le-menu')) ((s.hidden = true), s.parentElement?.querySelector('button')?.setAttribute('aria-expanded', 'false'));
        b.focus({ preventScroll: true });
      });
      el.appendChild(b);
    }
    menus.push(el);
    return el;
  };
  /** Keeps a menu on the screen: flip to the other side of its parent or slide up as needed. */
  const place = (el: HTMLElement, isSub: boolean): void => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const r = el.getBoundingClientRect();
    if (isSub) {
      const parent = el.parentElement!.getBoundingClientRect();
      el.style.left = r.right > vw ? 'auto' : '100%';
      el.style.right = r.right > vw ? '100%' : 'auto';
      if (parent.top + r.height > vh) el.style.top = `${Math.max(-parent.top, vh - parent.top - r.height - 4)}px`;
      return;
    }
    el.style.left = `${Math.max(0, Math.min(x, vw - r.width - 4))}px`;
    el.style.top = `${Math.max(0, Math.min(y, vh - r.height - 4))}px`;
  };
  const visibleItems = (menu: HTMLElement): HTMLButtonElement[] => [...menu.querySelectorAll<HTMLButtonElement>(':scope > .le-menu-item, :scope > .le-menu-wrap > .le-menu-item')];
  const menuOf = (el: Element | null): HTMLElement | null => el?.closest<HTMLElement>('.le-menu') ?? null;
  const onKey = (ev: KeyboardEvent): void => {
    const active = document.activeElement instanceof HTMLButtonElement && menus.some((m) => m.contains(document.activeElement)) ? document.activeElement : null;
    const menu = menuOf(active) ?? menus[0];
    const list = visibleItems(menu);
    const at = active ? list.indexOf(active) : -1;
    const stop = (): void => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    if (ev.key === 'Escape') {
      stop();
      if (menu !== menus[0] && menu.parentElement) {
        menu.hidden = true;
        const opener = menu.parentElement.querySelector<HTMLButtonElement>(':scope > button');
        opener?.setAttribute('aria-expanded', 'false');
        opener?.focus();
      } else close();
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      stop();
      if (!list.length) return;
      list[(at + (ev.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length].focus();
    } else if (ev.key === 'Home' || ev.key === 'End') {
      stop();
      list[ev.key === 'Home' ? 0 : list.length - 1]?.focus();
    } else if (ev.key === 'ArrowRight' && active?.dataset.opens) {
      stop();
      active.click();
      visibleItems(active.parentElement!.querySelector<HTMLElement>('.le-menu')!)[0]?.focus();
    } else if (ev.key === 'ArrowLeft' && menu !== menus[0]) {
      stop();
      menu.hidden = true;
      const opener = menu.parentElement?.querySelector<HTMLButtonElement>(':scope > button');
      opener?.setAttribute('aria-expanded', 'false');
      opener?.focus();
    } else if (ev.key === 'Tab') stop();
    else if (ev.key === 'Enter' || ev.key === ' ') {
      stop();
      active?.click();
    } else if (!ev.ctrlKey && !ev.metaKey) ev.stopPropagation(); // the editor's single-key shortcuts stay quiet while a menu is open
  };
  const onOutside = (ev: PointerEvent): void => {
    if (!menus[0].contains(ev.target as Node)) close(false);
  };
  const onBlur = (): void => close(false);
  const top = build(items, false);
  top.style.left = `${x}px`;
  top.style.top = `${y}px`;
  root.appendChild(top);
  place(top, false);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onOutside, true);
  window.addEventListener('blur', onBlur);
  window.addEventListener('wheel', onBlur, true);
  visibleItems(top)[0]?.focus({ preventScroll: true });
  return { close: () => close() };
}
