/**
 * When the match music should turn to combat. The first hit only fades the music out ('waiting'); it turns to the
 * combat track if the action is still going a few seconds later, so a stray shot does not set it off.
 */

/** How long a first hit is given to come to nothing. */
export const RESOLVE_SECONDS = 3;
/** A hit at least this long after the first means the action is continuing (one volley lands well within it). */
export const CONTINUE_SECONDS = 1;
/** Combat music lingers this long after the last damage seen. */
export const LINGER_SECONDS = 15;

export type CombatPhase = 'calm' | 'waiting' | 'fighting';

export class CombatMusic {
  private phase: CombatPhase = 'calm';
  private onset = 0;
  /** The last hit already judged, so it cannot start a second wait. */
  private settled = -Infinity;

  /** `lastHit` is the tick of the last damage seen (-Infinity: none yet). */
  update(tick: number, lastHit: number, tickRate: number): CombatPhase {
    if (this.phase === 'calm' && lastHit > this.settled) {
      this.phase = 'waiting';
      this.onset = lastHit;
    }
    if (this.phase === 'waiting' && tick - this.onset >= RESOLVE_SECONDS * tickRate) {
      this.phase = lastHit - this.onset >= CONTINUE_SECONDS * tickRate ? 'fighting' : 'calm';
      this.settled = lastHit;
    }
    if (this.phase === 'fighting' && tick - lastHit > LINGER_SECONDS * tickRate) {
      this.phase = 'calm';
      this.settled = lastHit;
    }
    return this.phase;
  }
}
