/**
 * Looks only: heavy weapons kick back when they fire. The gun barrel slides back along its own line and eases forward again,
 * and the biggest ones blow a few puffs of dust out from under the vehicle (or the tower's base). Nothing here is a game rule.
 */

/** How a weapon kicks: the barrel's travel (tiles), how long the kick takes (ms), and the dust puffs thrown out (0 for none). */
export interface Kick {
  readonly travel: number;
  readonly ms: number;
  readonly puffs: number;
}

/** Light weapons (the light gun, a laser, a flak burst, tesla, ion, flame) do not kick. */
export const NO_KICK: Kick = { travel: 0, ms: 0, puffs: 0 };

/**
 * The kick of a weapon of this kind and damage per shot. Heavier hits kick harder and last longer; the biggest
 * guns also throw dust. `lob` is the lobbing artillery (see `lob.ts` in the engine).
 */
export function kickOf(kind: string | undefined, damage: number): Kick {
  switch (kind) {
    case 'cannon':
      return damage >= 80 ? { travel: 0.34, ms: 520, puffs: 6 } : { travel: 0.2, ms: 320, puffs: 2 };
    case 'lob':
      return damage >= 100 ? { travel: 0.42, ms: 700, puffs: 9 } : { travel: 0.28, ms: 480, puffs: 4 };
    case 'rail':
      return { travel: 0.36, ms: 600, puffs: 7 };
    case 'missile':
      return damage >= 40 ? { travel: 0.14, ms: 300, puffs: 2 } : NO_KICK;
    case 'gun':
      // The rotary gun's fast shots shudder the barrel a little; the light gun does nothing.
      return damage >= 15 ? { travel: 0.07, ms: 110, puffs: 0 } : NO_KICK;
    default:
      return NO_KICK;
  }
}

/** Fraction of the kick still in effect after `age` ms: an instant snap back, then an ease forward (0 once over). */
export function kickAmount(age: number, ms: number): number {
  if (ms <= 0 || age < 0 || age >= ms) return 0;
  const snap = 0.12; // the first eighth of the time is the kick itself
  const t = age / ms;
  if (t < snap) return t / snap;
  const u = (t - snap) / (1 - snap);
  return (1 - u) * (1 - u);
}

/** Where the barrel sits (tiles, relative to its mount) while kicking: back along the direction it points (`dirX`, `dirY` is a unit vector). */
export function kickOffset(kick: Kick, age: number, dirX: number, dirY: number): { x: number; y: number } {
  const k = kick.travel * kickAmount(age, kick.ms);
  return { x: -dirX * k, y: -dirY * k };
}
