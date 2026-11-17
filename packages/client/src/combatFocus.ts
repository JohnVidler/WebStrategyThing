/**
 * Looks only: where the fighting is, for the spectator's "follow combat" camera. Damage seen by the client is logged
 * (position, amount, tick) in a small ring, and `hotspot` picks the place with the most recent damage. Nothing here is
 * a game rule.
 */

/** Damage records kept; the oldest are overwritten. */
export const COMBAT_LOG_CAP = 192;
/** Damage older than this many seconds no longer counts. */
export const COMBAT_WINDOW_SECONDS = 6;
/** Damage within this many tiles of each other counts as one fight. */
export const COMBAT_RADIUS = 9;
/** The most one hit counts for, so one big shell does not outweigh a long firefight. */
export const COMBAT_HIT_CAP = 60;

export interface Hotspot {
  /** Centre of the fight, in tiles. */
  x: number;
  y: number;
  /** How far the fight spreads from its centre, in tiles. */
  spread: number;
  /** Total recent damage, aged, in the fight. */
  weight: number;
}

export class CombatLog {
  private readonly x = new Float32Array(COMBAT_LOG_CAP);
  private readonly y = new Float32Array(COMBAT_LOG_CAP);
  private readonly amount = new Float32Array(COMBAT_LOG_CAP);
  private readonly tick = new Int32Array(COMBAT_LOG_CAP);
  private head = 0;
  private count = 0;
  private readonly weights = new Float32Array(COMBAT_LOG_CAP);

  /** Notes `amount` damage at (x, y) tiles on `tick`. */
  record(x: number, y: number, amount: number, tick: number): void {
    const i = this.head;
    this.x[i] = x;
    this.y[i] = y;
    this.amount[i] = Math.min(COMBAT_HIT_CAP, amount);
    this.tick[i] = tick;
    this.head = (i + 1) % COMBAT_LOG_CAP;
    if (this.count < COMBAT_LOG_CAP) this.count++;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  /**
   * The busiest place as of `now` (a tick), or false if nothing has been hit lately. Fills and returns `out`. Cost is
   * the square of the log size (192 at most), twice a second.
   */
  hotspot(now: number, tickRate: number, out: Hotspot): boolean {
    const window = COMBAT_WINDOW_SECONDS * tickRate;
    const n = this.count;
    const w = this.weights;
    for (let i = 0; i < n; i++) {
      const age = now - this.tick[i];
      w[i] = age < 0 || age > window ? 0 : this.amount[i] * (1 - age / window);
    }
    let best = -1;
    let bestScore = 0;
    const r2 = COMBAT_RADIUS * COMBAT_RADIUS;
    for (let i = 0; i < n; i++) {
      if (w[i] === 0) continue;
      let score = 0;
      for (let j = 0; j < n; j++) {
        if (w[j] === 0) continue;
        const dx = this.x[j] - this.x[i], dy = this.y[j] - this.y[i];
        if (dx * dx + dy * dy <= r2) score += w[j];
      }
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0) return false;
    let sx = 0, sy = 0, total = 0;
    for (let j = 0; j < n; j++) {
      if (w[j] === 0) continue;
      const dx = this.x[j] - this.x[best], dy = this.y[j] - this.y[best];
      if (dx * dx + dy * dy > r2) continue;
      sx += this.x[j] * w[j];
      sy += this.y[j] * w[j];
      total += w[j];
    }
    const cx = sx / total, cy = sy / total;
    let spread = 0;
    for (let j = 0; j < n; j++) {
      if (w[j] === 0) continue;
      const dx = this.x[j] - cx, dy = this.y[j] - cy;
      if (dx * dx + dy * dy <= r2 * 2.25) spread = Math.max(spread, Math.hypot(dx, dy));
    }
    out.x = cx;
    out.y = cy;
    out.spread = spread;
    out.weight = total;
    return true;
  }
}
