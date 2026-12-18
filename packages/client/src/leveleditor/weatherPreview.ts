import { daylight, Sky, TICK_RATE, type LevelDoc } from '@wst/engine';
import type { ClientState } from '../state';
import { rangeOf, startTimeOf } from './levelSettings';

/**
 * The editor's weather preview (EDITOR_PLAN.md, M3e): a sky and a time of day forced on the editor's own map, client side only,
 * the way Dev Options forces them in a match. Nothing is saved in the level and nothing reaches the server. Pure rules here; the
 * editor applies them to its `ClientState` after each feed.
 */

export type PreviewLight = 'off' | 'start' | 'day' | 'dusk' | 'night';

export interface SkyPreview {
  /** A sky name from the level's list (`dry`, `rain`, ...), or '' for no forced sky (the editor's plain clear map). */
  sky: string;
  light: PreviewLight;
}

export const NO_PREVIEW: SkyPreview = { sky: '', light: 'off' };

export const PREVIEW_LIGHTS: readonly { id: PreviewLight; label: string }[] = [
  { id: 'off', label: 'Full daylight' },
  { id: 'start', label: "The level's start time" },
  { id: 'day', label: 'Midday' },
  { id: 'dusk', label: 'Dusk' },
  { id: 'night', label: 'Night' },
];

const KINDS: Readonly<Record<string, number>> = { dry: Sky.Dry, rain: Sky.Rain, storm: Sky.Storm, heat: Sky.Heat, dust: Sky.Dust, mist: Sky.Mist };

/** The `Sky` to force for a name, or -1 for none. */
export const previewSkyKind = (name: string): number => KINDS[name] ?? -1;

/** Daylight 0..100 the preview shows: the chosen time, held to the level's daylight range. */
export function previewDaylight(doc: LevelDoc, light: PreviewLight): number {
  const [lo, hi] = rangeOf(doc, 'light');
  const base = light === 'start' ? daylight(startTimeOf(doc) * TICK_RATE) : light === 'day' ? 100 : light === 'dusk' ? 30 : light === 'night' ? 0 : 100;
  return light === 'off' ? 100 : Math.max(lo, Math.min(hi, base));
}

/**
 * Puts the preview on a client state (run after every feed, which resets it to clear and full daylight). With Reduce motion on,
 * only the light is forced: rain, dust and lightning would be moving effects, so the sky stays clear and `skipped` says so.
 */
export function applyPreview(state: ClientState, doc: LevelDoc, p: SkyPreview, reduced: boolean): { skipped: boolean } {
  state.devSun = previewDaylight(doc, p.light);
  const kind = previewSkyKind(p.sky);
  if (kind < 0 || kind === Sky.Dry) {
    state.setSky(Sky.Dry, 100, 0);
    return { skipped: false };
  }
  if (reduced) return { skipped: true };
  state.setSky(kind, 100, 0);
  return { skipped: false };
}
