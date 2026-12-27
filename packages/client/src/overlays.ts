/*
 * Map overlays a mission puts up (`highlight(region)`, `arrow(unit)`): the server owns the list and sends it in
 * `missionState`; this file is the pure part the renderer draws from (reading the list, the pulse and the bob).
 * Both are static under Reduce motion.
 */
import { UI_PARTS, type OverlayInfo } from '@wst/engine';

/** Most overlays at once (the mission API's cap). */
export const OVERLAY_MAX = 8;
/** Time of one pulse of a highlight, and of one bob of an arrow, in milliseconds. */
export const OVERLAY_PULSE_MS = 2400;
export const ARROW_BOB_MS = 1500;
/** How far an arrow rises above its lowest point, in pixels. */
export const ARROW_BOB_PX = 6;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Reads the `overlays` part of a `missionState` message, dropping anything malformed and capping the list. */
export function readOverlays(list: unknown): OverlayInfo[] {
  if (!Array.isArray(list)) return [];
  const out: OverlayInfo[] = [];
  for (const o of list) {
    if (out.length >= OVERLAY_MAX) break;
    if (o && typeof o === 'object' && num(o.id) && num(o.x) && num(o.y) && num(o.w) && num(o.h) && num(o.unit) && o.w >= 0 && o.h >= 0) out.push({ id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, unit: o.unit, ...((UI_PARTS as readonly unknown[]).includes(o.ui) && { ui: o.ui }) });
  }
  return out;
}

/** A region highlight's strength, 0.35 to 1; steady (0.7) with Reduce motion. */
export function highlightPulse(now: number, id: number, still: boolean): number {
  if (still) return 0.7;
  return 0.675 + 0.325 * Math.sin((now / OVERLAY_PULSE_MS + id * 0.29) * Math.PI * 2);
}

/** How high (pixels) an arrow floats above its lowest point; halfway with Reduce motion. */
export function arrowBob(now: number, id: number, still: boolean): number {
  if (still) return ARROW_BOB_PX / 2;
  return (ARROW_BOB_PX * (1 + Math.sin((now / ARROW_BOB_MS + id * 0.41) * Math.PI * 2))) / 2;
}
