/**
 * The level editor's left rail and flyout panel, as pure state: which section's panel is open and whether it is pinned.
 * The DOM lives in `editor.ts`; this file holds the rules so they can be tested without one.
 *
 * Rules: clicking a rail button opens that section, or closes the panel if it is already the open one. Picking an item closes an
 * unpinned panel (so the map is clear) and leaves a pinned one open. Clicking the map closes an unpinned panel; a pinned one stays
 * (that is the point of pinning: paint without reopening). Escape closes the panel either way.
 */

export interface RailState {
  /** Id of the section whose panel is open, or undefined when closed. */
  readonly open: string | undefined;
  readonly pinned: boolean;
}

export const RAIL_STORAGE_KEY = 'wst-level-editor-rail';

export const initialRail: RailState = { open: undefined, pinned: false };

export const toggleSection = (s: RailState, id: string): RailState => ({ ...s, open: s.open === id ? undefined : id });
export const togglePin = (s: RailState): RailState => ({ ...s, pinned: !s.pinned });
export const afterPick = (s: RailState): RailState => (s.pinned || s.open === undefined ? s : { ...s, open: undefined });
export const afterMapPress = (s: RailState): RailState => (s.pinned || s.open === undefined ? s : { ...s, open: undefined });
export const afterEscape = (s: RailState): RailState => (s.open === undefined ? s : { ...s, open: undefined });

/** Drops an open section that no longer exists (a palette section removed from outside). */
export const clampRail = (s: RailState, ids: readonly string[]): RailState => (s.open !== undefined && !ids.includes(s.open) ? { ...s, open: undefined } : s);

/** The part worth remembering: the last section (open or not) and the pin. The panel starts closed on reload, whatever it was. */
export interface RailMemory {
  readonly last: string | undefined;
  readonly pinned: boolean;
}

export const serialiseRail = (s: RailState, last: string | undefined): string => JSON.stringify({ last: s.open ?? last, pinned: s.pinned });

/** Reads what `serialiseRail` wrote; anything malformed gives the defaults. */
export function parseRail(text: string | null | undefined, ids: readonly string[]): RailMemory {
  try {
    const v = JSON.parse(text ?? '') as { last?: unknown; pinned?: unknown };
    return { last: typeof v.last === 'string' && ids.includes(v.last) ? v.last : undefined, pinned: v.pinned === true };
  } catch {
    return { last: undefined, pinned: false };
  }
}
