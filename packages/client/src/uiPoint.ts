/*
 * A mission pointing at a part of the screen (`point(UI_UNITS)`, an overlay with `ui`): the element gets a pulsing accent
 * ring (`[data-ui-point]` in style.css, steady with Reduce motion) while the overlay exists. The ring is CSS on the
 * element itself, so it follows the element with no layout reads; an element that is rebuilt is marked again when the
 * page's elements change (a `MutationObserver` that runs only while something is pointed at).
 */
import { UI_PARTS, type OverlayInfo, type UiPart } from '@wst/engine';

/** Every part's element. A selector that matches nothing is quietly not outlined, and is when it appears. */
export const UI_SELECTORS: Record<UiPart, string> = {
  units: '#resource-bars > [data-tile="units"]',
  matter: '#resource-bars > [data-tile="matter"]',
  energy: '#resource-bars > [data-tile="energy"]',
  objectives: '#objectives',
  comms: '#comms .comms-panel, #comms .comms-tab',
  selection: '#selection-title, #selection-section',
  orders: '#actions-section',
  build: '#build-section, #production',
  groups: '#groups',
  minimap: '#minimap > canvas',
  sight: '#minimap [data-part="sight"]',
  radar: '#minimap [data-part="radar"]',
  alerts: '#toasts > *',
  modules: '#modules-box',
  players: '#scoreboard',
  docs: '#docs-open',
};

const MARK = 'data-ui-point';

/** The parts the overlays of a `missionState` message point at (unknown names are ignored). */
export function uiPartsOf(overlays: unknown): UiPart[] {
  if (!Array.isArray(overlays)) return [];
  const out: UiPart[] = [];
  for (const o of overlays as (Partial<OverlayInfo> | null)[]) {
    const ui = o?.ui;
    if (ui && (UI_PARTS as readonly string[]).includes(ui) && !out.includes(ui)) out.push(ui);
  }
  return out;
}

interface Marked {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

export interface PointHost {
  find(selector: string): Iterable<Marked>;
  /** Calls `changed` when elements come or go, until the returned function is called. */
  watch(changed: () => void): () => void;
}

const pageHost: PointHost = {
  find: (selector) => document.querySelectorAll(selector),
  watch: (changed) => {
    const observer = new MutationObserver(changed);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  },
};

export class UiPointer {
  private parts: readonly UiPart[] = [];
  private marked: Marked[] = [];
  private unwatch: (() => void) | undefined;

  constructor(private readonly host: PointHost = pageHost) {}

  set(parts: readonly UiPart[]): void {
    if (parts.length === this.parts.length && parts.every((p, i) => p === this.parts[i])) return;
    this.parts = [...parts];
    for (const el of this.marked) el.removeAttribute(MARK);
    this.marked = [];
    if (!parts.length) {
      this.unwatch?.();
      this.unwatch = undefined;
      return;
    }
    this.apply();
    this.unwatch ??= this.host.watch(() => this.apply());
  }

  /** Marks whatever of the parts is in the page now. Setting a data attribute is not a change the watch reports. */
  private apply(): void {
    this.marked = [];
    for (const part of this.parts) {
      for (const el of this.host.find(UI_SELECTORS[part])) {
        el.setAttribute(MARK, part);
        this.marked.push(el);
      }
    }
  }
}
