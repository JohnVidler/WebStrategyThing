/*
 * Telling a mission what the player does with the interface (the `uiUsed` message, the script's Interface event).
 * Only in a mission (a `missionState` has arrived); the same action and part (or unit) at most once a second and at
 * most four messages a second in all. It is a hint only: the server trusts none of it.
 */
import type { ClientMessage, UiAction, UiPart } from '@wst/engine';

export const SAME_GAP_MS = 1000;
export const PER_SECOND = 4;
/** A top-bar list counts as opened after it has been open this long. */
export const OPEN_MS = 300;
/** The view counts as moved once its middle has gone this share of its radius, or it is this much larger or smaller. */
const MOVED = 0.25;
const ZOOMED = 1.2;

export class UiThrottle {
  private readonly last = new Map<string, number>();
  private readonly sent: number[] = [];

  /** Whether a message with this key may go now (and counts it if so). */
  allow(key: string, now: number): boolean {
    while (this.sent.length && now - this.sent[0] >= 1000) this.sent.shift();
    if (this.sent.length >= PER_SECOND) return false;
    const before = this.last.get(key);
    if (before !== undefined && now - before < SAME_GAP_MS) return false;
    this.last.set(key, now);
    this.sent.push(now);
    return true;
  }
}

export interface View {
  x: number;
  y: number;
  radius: number;
}

export class UiUsage {
  private readonly throttle = new UiThrottle();
  private inMission = false;
  private from: View | undefined;
  private movedSent = false;
  private single = -1;

  constructor(
    private readonly send: (msg: ClientMessage) => void,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** A `missionState` arrived; `view` is where the player is looking when the mission is first heard from. */
  mission(view: () => View): void {
    if (this.inMission) return;
    this.inMission = true;
    this.from = view();
  }

  /** A new connection: not known to be in a mission until it says so again. */
  reset(): void {
    this.inMission = false;
    this.movedSent = false;
    this.single = -1;
  }

  used(action: UiAction, part?: UiPart, unit?: number): void {
    if (!this.inMission || !this.throttle.allow(`${action}:${part ?? unit ?? ''}`, this.now())) return;
    this.send({ t: 'uiUsed', action, ...(part && { part }), ...(unit !== undefined && { unit }) });
  }

  /** The player panned or zoomed. */
  viewMoved(view: () => View): void {
    if (!this.inMission || this.movedSent || !this.from) return;
    const at = view();
    const from = this.from;
    const zoom = at.radius / from.radius;
    if (Math.hypot(at.x - from.x, at.y - from.y) < from.radius * MOVED && zoom < ZOOMED && zoom > 1 / ZOOMED) return;
    this.movedSent = true;
    this.used('camera');
  }

  /** The view was placed for the player (the drop-in frames the site): measure from here. */
  viewPlaced(view: () => View): void {
    if (this.inMission && !this.movedSent) this.from = view();
  }

  /** The one own unit selected now, or -1 when none or several are. Reported when it becomes so. */
  selected(unit: number): void {
    if (unit === this.single) return;
    this.single = unit;
    if (unit >= 0) this.used('select', undefined, unit);
  }
}

/** Reports a top-bar list (matter, energy, units) that stays open: by the pointer over its tile or list, or by focus. */
export function watchTopBar(bar: HTMLElement, usage: UiUsage): void {
  let over: string | undefined;
  let timer = 0;
  const enter = (target: EventTarget | null) => {
    let el = target as Element | null;
    while (el && el.parentElement !== bar) el = el.parentElement;
    const key = (el as HTMLElement | null)?.dataset.tile;
    const part = key === 'matter' || key === 'energy' || key === 'units' ? key : undefined;
    if (part === over) return;
    over = part;
    window.clearTimeout(timer);
    if (part) timer = window.setTimeout(() => usage.used('open', part), OPEN_MS);
  };
  bar.addEventListener('pointerover', (e) => enter(e.target));
  bar.addEventListener('pointerleave', () => enter(null));
  bar.addEventListener('focusin', (e) => enter(e.target));
  bar.addEventListener('focusout', () => enter(null));
}
