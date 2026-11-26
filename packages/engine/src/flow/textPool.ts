/**
 * Text a script builds while it runs (`'T_TIMER' + n`) and may keep in a variable. Text is a whole number like every
 * other value: `TEXT_POOL_BASE + generation * SLOTS + slot`. Equal text shares one handle while it lives, the pool is a
 * ring (the oldest entry is overwritten when it is full), and a handle whose entry was overwritten reads as empty text,
 * so a stale value can never show someone else's string. Deterministic: no clocks, no hashing order.
 */
export const TEXT_POOL_BASE = 2_000_000;
const SLOTS = 128;
const GENERATIONS = 100_000;

export class TextPool {
  private readonly texts: string[] = new Array<string>(SLOTS).fill('');
  private readonly gens = new Int32Array(SLOTS);
  private readonly byText = new Map<string, number>();
  private next = 0;

  /** The handle of the text, adding it (and dropping the oldest entry if the ring is full). */
  add(text: string): number {
    const known = this.byText.get(text);
    if (known !== undefined) return known;
    const slot = this.next;
    this.next = (this.next + 1) % SLOTS;
    const old = this.texts[slot];
    if (this.byText.get(old) === TEXT_POOL_BASE + this.gens[slot] * SLOTS + slot) this.byText.delete(old);
    this.gens[slot] = (this.gens[slot] % (GENERATIONS - 1)) + 1;
    this.texts[slot] = text;
    const handle = TEXT_POOL_BASE + this.gens[slot] * SLOTS + slot;
    this.byText.set(text, handle);
    return handle;
  }

  /** The text a handle stands for, or undefined if it is not a live pool handle. */
  get(handle: number): string | undefined {
    const k = handle - TEXT_POOL_BASE;
    if (k < SLOTS) return undefined;
    const slot = k % SLOTS;
    return this.gens[slot] * SLOTS + slot === k && this.texts[slot] !== '' ? this.texts[slot] : undefined;
  }
}
