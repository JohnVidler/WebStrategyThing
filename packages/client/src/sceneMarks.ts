/*
 * Map overlays from a mission's cues: a ping ring on a spot, a region outlined, an arrow over a unit. Drawn each frame
 * into one reused `Graphics` (a handful of shapes, nothing allocated per mark); the renderer clears it when none are
 * showing. Under Reduce motion the rings do not expand and the arrow does not bob.
 */
import type { Graphics } from 'pixi.js';
import type { LiveMark } from './sceneModel';

const COLOUR = 0xffd24a;
const DARK = 0x05080d;

/** How visible a mark is at `age` ms of `life`: it comes in over 150 ms and goes out over the last 500 ms. */
export function markAlpha(age: number, life: number): number {
  if (age < 0 || age >= life) return 0;
  return Math.max(0, Math.min(1, age / 150, (life - age) / 500));
}

export interface MarkView {
  readonly offX: number;
  readonly offY: number;
  /** Pixels per tile. */
  readonly scale: number;
  /** An entity's position in tiles, or false if it is not on the map. Writes into `out`. */
  unitAt(e: number, out: { x: number; y: number }): boolean;
}

const spot = { x: 0, y: 0 };

/** Draws every live mark; returns how many were drawn. */
export function drawSceneMarks(g: Graphics, marks: readonly LiveMark[], now: number, view: MarkView, still: boolean): number {
  let drawn = 0;
  for (const m of marks) {
    const age = now - m.bornMs;
    const a = markAlpha(age, m.lifeMs);
    if (a <= 0) continue;
    const s = view.scale;
    if (m.kind === 'ping') {
      const cx = view.offX + m.x * s;
      const cy = view.offY + m.y * s;
      if (still) {
        g.circle(cx, cy, s * 1.1).stroke({ width: 3, color: COLOUR, alpha: 0.9 * a });
      } else {
        for (let k = 0; k < 2; k++) {
          const t = ((age / 1100 + k * 0.5) % 1 + 1) % 1;
          g.circle(cx, cy, s * (0.4 + 1.8 * t)).stroke({ width: 3, color: COLOUR, alpha: 0.9 * a * (1 - t) });
        }
      }
      g.circle(cx, cy, Math.max(2, s * 0.12)).fill({ color: COLOUR, alpha: a });
    } else if (m.kind === 'highlight') {
      const pulse = still ? 1 : 0.75 + 0.25 * Math.sin(age / 220);
      const x = view.offX + m.x * s;
      const y = view.offY + m.y * s;
      g.rect(x, y, m.w * s, m.h * s).fill({ color: COLOUR, alpha: 0.08 * a }).stroke({ width: 2.5, color: COLOUR, alpha: 0.9 * a * pulse });
    } else if (view.unitAt(m.unit, spot)) {
      const bob = still ? 0 : Math.sin(age / 180) * 0.15;
      const tx = view.offX + spot.x * s;
      const ty = view.offY + (spot.y - 0.9 + bob) * s;
      const w = Math.max(6, s * 0.45);
      const h = Math.max(8, s * 0.7);
      g.poly([tx, ty, tx - w, ty - h, tx - w * 0.4, ty - h, tx - w * 0.4, ty - h * 1.8, tx + w * 0.4, ty - h * 1.8, tx + w * 0.4, ty - h, tx + w, ty - h]).fill({ color: COLOUR, alpha: a }).stroke({ width: 1.5, color: DARK, alpha: 0.8 * a });
    } else continue;
    drawn++;
  }
  return drawn;
}
