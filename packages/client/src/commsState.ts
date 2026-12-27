/*
 * The Comms panel's logic, apart from the DOM (`commsPanel.ts`): the history of a mission's messages (kept by cue id, so
 * a reconnect never doubles a line), which lines the player has not seen, what was cut off, and the few small rules the
 * panel draws from. Pure, so it is unit-tested (`test/commsPanel.test.ts`). See STYLE.md, "NPC comms and portraits".
 */
import { parseBriefingScript, type CommsEntry } from '@wst/engine';

/** Most messages kept (and rows in the panel). */
export const HISTORY_MAX = 200;
/** How long a toast stays after its line has ended or was cut off. */
export const LINGER_MS = 6000;
/** Most toasts at once; the oldest goes first (it is in the history). */
export const TOAST_MAX = 3;
/** How long the pointer moves about on a toast before the full panel opens: not when it only crosses on its way. */
export const HOVER_OPEN_MS = 200;
/** How long a panel opened by hovering stays once the pointer has left it. */
export const HOVER_CLOSE_MS = 700;
/** A line replaced within this much of its end was not cut off: the server's clock and ours are not quite the same. */
export const CUT_SLACK_MS = 500;

export interface Added {
  readonly entry: CommsEntry;
  /** False when a message with this id was already held (the entry returned is the held one). */
  readonly added: boolean;
  /** Where it sits in the list, oldest first. */
  readonly index: number;
  /** An entry pushed out by the cap. */
  readonly dropped?: CommsEntry;
}

export class CommsHistory {
  /** Oldest first (cue ids only ever grow). */
  readonly entries: CommsEntry[] = [];
  private readonly unseen = new Set<number>();

  get unseenCount(): number {
    return this.unseen.size;
  }

  get(id: number): CommsEntry | undefined {
    return this.entries.find((e) => e.id === id);
  }

  /** Adds a message in id order. `seen`: the player has it in front of them. */
  add(entry: CommsEntry, seen: boolean): Added {
    let index = this.entries.length;
    while (index > 0 && this.entries[index - 1].id >= entry.id) index--;
    const held = this.entries[index];
    if (held?.id === entry.id) {
      if (seen) this.unseen.delete(held.id);
      return { entry: held, added: false, index };
    }
    this.entries.splice(index, 0, entry);
    if (!seen) this.unseen.add(entry.id);
    if (this.entries.length <= HISTORY_MAX) return { entry, added: true, index };
    const dropped = this.entries.shift()!;
    this.unseen.delete(dropped.id);
    return { entry, added: true, index: index - 1, dropped };
  }

  markCut(id: number): CommsEntry | undefined {
    const e = this.get(id);
    if (e) e.cut = true;
    return e;
  }

  markAllSeen(): void {
    this.unseen.clear();
  }

}

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined);

/** Reads the `entries` of a `commsLog` message, dropping anything malformed and keeping the newest `HISTORY_MAX`. */
export function readCommsLog(list: unknown): CommsEntry[] {
  if (!Array.isArray(list)) return [];
  const out: CommsEntry[] = [];
  for (const v of list.slice(-HISTORY_MAX) as Partial<Record<keyof CommsEntry, unknown>>[]) {
    if (!v || typeof v !== 'object') continue;
    const speaker = str(v.speaker, 100);
    const text = str(v.text, 2000);
    if (!Number.isFinite(v.id) || !Number.isFinite(v.tick) || speaker === undefined || text === undefined) continue;
    const help = str(v.help, 2000);
    const portrait = str(v.portrait, 200);
    const voice = str(v.voice, 100);
    out.push({ id: v.id as number, tick: v.tick as number, kind: v.kind === 'hint' ? 'hint' : 'line', speaker, text, ...(help && { help }), ...(portrait && { portrait }), ...(voice && { voice }), ...(v.cut === true && { cut: true }) });
  }
  return out;
}

/** Whether a line that started `elapsedMs` ago and lasts `ms` is still being said (so a new one cuts it off). */
export const cutsOff = (elapsedMs: number, ms: number): boolean => elapsedMs < ms - CUT_SLACK_MS;

/** A message's words without its `[wait]` and `[play]` tags: what a line not being typed shows. */
export const plainText = (text: string): string =>
  parseBriefingScript([text])
    .steps.map((s) => (s.kind === 'text' ? s.text : s.kind === 'para' ? '\n' : ''))
    .join('');

/**
 * A speaker's name colour: the same name always gets the same hue, light enough to read on the dark glass. The seed is
 * one that keeps the tutorial's cast well apart.
 */
export function speakerColour(name: string): string {
  let h = 34840;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h ^= h >>> 13;
  return `hsl(${(h >>> 0) % 360} 70% 74%)`;
}

/** Mission time, `m:ss`. */
export function missionTime(tick: number, tickRate: number): string {
  const s = tick > 0 && tickRate > 0 ? Math.floor(tick / tickRate) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
