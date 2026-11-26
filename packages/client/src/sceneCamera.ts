/*
 * The view a cutscene holds, as numbers: where the camera is (tiles), how far in (the renderer's zoom, relative to
 * "whole map fits"), and how it eases from one view to the next. The renderer owns the actual camera and calls this
 * each frame while a move is running; nothing here touches Pixi.
 */

export interface View {
  x: number;
  y: number;
  zoom: number;
}

/** Smoothstep: slow in, slow out. */
export const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The view `t` (0 to 1) of the way from `a` to `b`: position straight, zoom in log space so a zoom in and a zoom out feel alike. */
export function easeView(a: View, b: View, t: number, out: View): View {
  const k = smooth(t);
  out.x = a.x + (b.x - a.x) * k;
  out.y = a.y + (b.y - a.y) * k;
  out.zoom = a.zoom > 0 && b.zoom > 0 ? a.zoom * Math.pow(b.zoom / a.zoom, k) : b.zoom;
  return out;
}

/** The renderer's zoom that shows `span` tiles across the shorter side of a screen, kept between `min` and `max`; `keep` when `span` is 0. */
export function zoomForSpan(span: number, screenMin: number, fitScale: number, min: number, max: number, keep: number): number {
  if (!(span > 0) || !(fitScale > 0)) return keep;
  return Math.max(min, Math.min(max, screenMin / span / fitScale));
}

/** One camera move, started at `start` ms and taking `ms` (0: a cut). */
export interface Move {
  from: View;
  to: View;
  start: number;
  ms: number;
}

/** Where a move is at `now` (written into `out`), and whether it has arrived. */
export function moveAt(m: Move, now: number, out: View): boolean {
  const t = m.ms <= 0 ? 1 : (now - m.start) / m.ms;
  easeView(m.from, m.to, t, out);
  return t >= 1;
}
