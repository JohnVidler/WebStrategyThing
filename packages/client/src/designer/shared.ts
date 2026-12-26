import type { BlueprintStats } from '@wst/engine';
import { DEFAULT_DESIGNS, isFlowSource, PARTS } from '@wst/engine';
import type { Draft } from '../flow/FlowDocument';
import type { ClientState } from '../state';

export interface DesignerActions {
  defineClass(name: string, parts: string[]): void;
  uploadProgram(blueprint: number, source: string): void;
  retireClass(blueprint: number, retired: boolean): void;
  /** Image of a (possibly unsaved) design at `pxPerTile` pixels per map tile, in the player's colours or a rival's. With `fit`, instead scaled so its longer side is `fit` pixels, however small the design. */
  preview(parts: readonly string[], pxPerTile: number, rival?: boolean, fit?: number): Promise<string>;
  iconFor(blueprint: number, size?: number): Promise<string>;
  /** When given, the designer shows buttons to download, upload and reset the saved set of classes (the offline designer; in a match they live on the menu). */
  designFiles?: { download(): void; upload(file: File): void; reset(): void; /** Opens the library and deck panel (the offline designer). */ deck?(): void };
  /** In a campaign mission: the Designer offers "Save to my library" for the open class and a Campaign designs panel (M3c). */
  campaign?: { saveToLibrary(blueprint: number): void; openPanel(): void };
}

/** False when the level's part limits forbid this part for the player (always true outside a limited mission). */
export function partAllowed(state: ClientState, id: string): boolean {
  const l = state.partLimits;
  if (!l) return true;
  const set = PARTS[id]?.slot === 'chassis' ? l.chassis : l.modules;
  return !set || set.has(id);
}

/** How many more of this part a design may take under the level's count cap (given the parts it already has), or undefined when the part has no cap. */
export function partsLeft(state: ClientState, parts: readonly string[], id: string): number | undefined {
  const max = state.partLimits?.counts?.[id];
  if (max === undefined) return undefined;
  let n = 0;
  for (const p of parts) if (p === id) n++;
  return Math.max(0, max - n);
}

/** Why the level's count caps refuse a design of these parts (a design called `name`), or undefined. The server checks again. */
export function capProblem(state: ClientState, name: string, parts: readonly string[]): string | undefined {
  const l = state.partLimits;
  if (!l) return undefined;
  const over: string[] = [];
  for (const id of Object.keys(l.counts ?? {})) if (partsLeft(state, parts, id) === 0 && parts.filter((p) => p === id).length > l.counts![id]) over.push(`at most ${l.counts![id]} ${PARTS[id]?.name ?? id} per design`);
  if (over.length) return `Not available in this mission: ${over.join(', ')}`;
  if (l.designs !== undefined) {
    let live = 0;
    for (const b of state.blueprints.ownedBy(state.myId)) if (!b.retired && !b.barred && b.origin !== 'level' && !DEFAULT_DESIGNS.has(b.name) && b.name !== name) live++;
    if (live >= l.designs) return `Not available in this mission: at most ${l.designs} designs of your own at a time`;
  }
  return undefined;
}

/** The label of a level class's lock, for the badge and the tooltip; undefined for a class that is not locked. */
export const LOCK_BADGE: Readonly<Record<'design' | 'script' | 'both', { text: string; title: string }>> = {
  design: { text: 'Design locked', title: 'The mission fixes this design; you can still change its program.' },
  script: { text: 'Script locked', title: 'The mission fixes this program; you can read it but not change it.' },
  both: { text: 'Locked', title: 'The mission fixes both the design and the program of this unit.' },
};

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Uploaded versions kept per class; saved in the browser so they survive reloads. */
const HISTORY_LIMIT = 12;
/** Versions saved with the old text language are not shown; this key starts a fresh history. */
const HISTORY_KEY = 'wst-program-history-2';

export interface Version {
  readonly source: string;
  readonly at: Date;
}

/** Saved history, keyed by class name and parts (blueprint ids change between sessions). */
function loadStoredHistory(): Record<string, { source: string; at: string }[]> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '{}');
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, { source: string; at: string }[]>) : {};
  } catch {
    return {};
  }
}

/** Uploaded program versions per class, oldest first, persisted in the browser. */
export class ProgramHistory {
  private readonly versions = new Map<number, Version[]>();
  private readonly stored = loadStoredHistory();

  constructor(private readonly state: ClientState) {}

  remember(blueprint: number, source: string): void {
    const list = this.versionsOf(blueprint);
    if (list.at(-1)?.source === source) return;
    list.push({ source, at: new Date() });
    if (list.length > HISTORY_LIMIT) list.shift();
    const key = this.keyOf(blueprint);
    if (!key) return;
    this.stored[key] = list.map((v) => ({ source: v.source, at: v.at.toISOString() }));
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(this.stored));
    } catch {
      // storage full or unavailable: history just lasts for this session
    }
  }

  /** A class's versions, oldest first, seeded from the browser's saved history the first time it is needed. */
  versionsOf(blueprint: number): Version[] {
    let list = this.versions.get(blueprint);
    if (!list) {
      const key = this.keyOf(blueprint);
      list = (key ? (this.stored[key] ?? []) : [])
        .filter((v) => typeof v.source === 'string' && isFlowSource(v.source))
        .map((v) => ({ source: v.source, at: new Date(v.at) }));
      this.versions.set(blueprint, list);
    }
    return list;
  }

  private keyOf(blueprint: number): string | undefined {
    const bp = this.state.blueprints.get(blueprint);
    return bp ? `${bp.name}|${bp.parts.join(',')}` : undefined;
  }
}

/**
 * What the Design and Code tabs share. The designer shell owns it; the tabs read and edit it
 * through this interface and ask the shell to `refresh()` after a change.
 */
export interface DesignerModel {
  readonly state: ClientState;
  readonly actions: DesignerActions;
  readonly history: ProgramHistory;
  /** Existing class being viewed, or -1 for the new design draft. */
  selected: number;
  /** Modules of the unsaved draft (index 0 is the chassis). */
  draft: string[];
  draftName: string;
  /** Program of the unsaved draft. */
  draftProgram: Draft;
  /** Unsaved edits per class (the program text and its graph layout); server-confirmed sources live in ClientState.programs. */
  readonly edits: Map<number, Draft>;
  /** Derived stats of the design on show, or undefined if it is invalid (see `statsError`). */
  readonly stats: BlueprintStats | undefined;
  readonly statsError: string;
  /** Memory slots the program on show occupies (variables, distinct numbers, locals). */
  programMemory(): number;
  /** True while the design on show is the editable draft rather than an existing class. */
  readonly editable: boolean;
  /** Modules of the design on show. */
  currentParts(): readonly string[];
  showResult(text: string, ok: boolean): void;
  /** Re-derives stats and redraws every tab. */
  refresh(): void;
  /** Shows an existing class (or the draft with -1). */
  select(id: number): void;
  newDesign(parts?: string[], name?: string, program?: Draft): void;
}
