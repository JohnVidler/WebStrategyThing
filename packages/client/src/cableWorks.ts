/**
 * The power links as they are being shown: which courses are known, and how far along each has been laid. A new cable finds
 * its way (`cables.ts`) and is then laid out from its first building to its second over several frames, so that placing a
 * building never costs a long one. Pure: `gfx/match/cables.ts` and `Renderer.drawLinks` draw what is here.
 */
import type { Terrain } from '@wst/engine';
import { layCable, type Cable, type CableEnd } from './cables';
import { Budget } from './gfx/lod/budget';

/** Time a frame may spend finding ways for cables, ms (one is always found). */
export const ROUTE_MS = 1;
/** Tiles a cable is laid in a frame, and how many are laid at a time: the rest wait their turn. */
export const LAY_PER_FRAME = 0.3;
export const LAYING_AT_ONCE = 4;

/** A link as the game has it now. */
export interface LinkWish {
  readonly id: number;
  readonly owner: number;
  /** `cableKey`: while it stays the same the course stays. */
  readonly key: number;
  readonly a: CableEnd;
  readonly b: CableEnd;
}

export class CableLink {
  /** Its course; undefined until a way has been found. */
  cable: Cable | undefined;
  /** Tiles of it laid from `a`; infinite once all of it is there, and it stays so when the course changes. */
  shown = 0;
  queued = false;

  constructor(readonly id: number, public owner: number, public key: number, public a: CableEnd, public b: CableEnd, public whole: boolean) {}

  get complete(): boolean {
    return this.shown === Infinity;
  }
}

export class CableWorks {
  links = new Map<number, CableLink>();
  /** Changes whenever there is something else to draw. */
  version = 0;
  private readonly queue: CableLink[] = [];
  private readonly laying: CableLink[] = [];

  constructor(private readonly budget: Budget = new Budget(ROUTE_MS), private readonly lay: typeof layCable = layCable) {}

  /**
   * The links there are now. One that is gone goes at once; one whose surroundings changed keeps its old course until the new
   * one is found. With `whole`, new ones are not laid out: they were there already (a match's start, a reconnect).
   */
  set(wishes: readonly LinkWish[], whole: boolean): void {
    const before = this.links;
    this.links = new Map();
    let changed = before.size !== wishes.length;
    for (const w of wishes) {
      let link = before.get(w.id);
      if (!link) {
        link = new CableLink(w.id, w.owner, w.key, w.a, w.b, whole);
        this.ask(link);
        changed = true;
      } else if (link.key !== w.key || link.owner !== w.owner) {
        link.owner = w.owner;
        link.key = w.key;
        link.a = w.a;
        link.b = w.b;
        this.ask(link);
        changed = true;
      }
      this.links.set(w.id, link);
    }
    if (!changed) return;
    this.version++;
    let kept = 0;
    for (const link of this.laying) if (this.has(link)) this.laying[kept++] = link;
    this.laying.length = kept;
  }

  /** One frame's work: cables being laid go a little further, then ways are found as far as there is time. */
  work(terrain: Terrain, still: boolean): void {
    let kept = 0;
    for (let i = 0; i < this.laying.length; i++) {
      const link = this.laying[i];
      if (still) link.shown = Infinity;
      else if (i < LAYING_AT_ONCE) link.shown += LAY_PER_FRAME;
      if (link.shown >= link.cable!.length) link.shown = Infinity;
      if (still || i < LAYING_AT_ONCE) this.version++;
      if (!link.complete) this.laying[kept++] = link;
    }
    this.laying.length = kept;

    this.budget.begin();
    while (this.queue.length && this.budget.affords()) {
      const link = this.queue.shift()!;
      link.queued = false;
      if (!this.has(link)) continue;
      const first = !link.cable;
      this.budget.run(() => (link.cable = this.lay(terrain, link.a, link.b)));
      this.version++;
      if (link.whole || still) link.shown = Infinity;
      else if (first) this.laying.push(link);
    }
  }

  /** How many cables are still to find their way or be laid. */
  get waiting(): number {
    return this.queue.length + this.laying.length;
  }

  clear(): void {
    this.links = new Map();
    this.queue.length = this.laying.length = 0;
    this.version++;
  }

  /** Whether it is still one of the links (one removed and made again is another). */
  private has(link: CableLink): boolean {
    return this.links.get(link.id) === link;
  }

  private ask(link: CableLink): void {
    if (link.queued) return;
    link.queued = true;
    this.queue.push(link);
  }
}

/** Where the icons are, a link is one plain line between the middles of its two buildings: the point `t` (0..1) along it. */
export function straightAt(link: CableLink, t: number, out: { x: number; y: number; z: number }): void {
  const { a, b } = link;
  out.x = a.x + a.size / 2 + (b.x + b.size / 2 - a.x - a.size / 2) * t;
  out.y = a.y + a.size / 2 + (b.y + b.size / 2 - a.y - a.size / 2) * t;
  out.z = 0;
}

export function straightLength(link: CableLink): number {
  const { a, b } = link;
  return Math.hypot(b.x + b.size / 2 - a.x - a.size / 2, b.y + b.size / 2 - a.y - a.size / 2);
}
