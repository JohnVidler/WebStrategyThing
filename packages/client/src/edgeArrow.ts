/*
 * Edge indicators: a small arrow clamped to the edge of the screen that points at a mission marker (a point of
 * interest, a highlight or a unit arrow) that is off screen. This is the pure part (where the arrow goes and which
 * way it points); the renderer draws it into a Graphics it already owns. Nothing here allocates: the caller passes
 * an `out` object it reuses.
 */

export interface EdgeSpot {
  /** Screen position (CSS pixels) of the arrow's centre. */
  x: number;
  y: number;
  /** Direction from the middle of the screen to the target, in radians (0 points right). */
  angle: number;
}

/**
 * Where the edge arrow for a target at screen position (`px`, `py`) goes on a `w` by `h` screen, kept `margin` pixels in
 * from the edge. Returns false when the target is on screen (inside the same inset rectangle), true after filling `out`.
 */
export function edgeSpot(px: number, py: number, w: number, h: number, margin: number, out: EdgeSpot): boolean {
  if (!(w > 2 * margin && h > 2 * margin) || !Number.isFinite(px) || !Number.isFinite(py)) return false;
  if (px >= margin && px <= w - margin && py >= margin && py <= h - margin) return false;
  const cx = w / 2;
  const cy = h / 2;
  const dx = px - cx;
  const dy = py - cy;
  const sx = dx === 0 ? Infinity : (cx - margin) / Math.abs(dx);
  const sy = dy === 0 ? Infinity : (cy - margin) / Math.abs(dy);
  const s = Math.min(sx, sy);
  out.x = cx + dx * s;
  out.y = cy + dy * s;
  out.angle = Math.atan2(dy, dx);
  return true;
}
