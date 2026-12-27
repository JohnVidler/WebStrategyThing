const STORAGE_KEY = 'wst-campaigns';

/**
 * Progress through a campaign, by level id (a level's script can send the player down a branch, so "how many levels"
 * no longer says where they are): the levels won, the levels they may start, whether the campaign was finished (a
 * level with no successor or `next(END)` was won), and the level won last. `skipped` are the levels the player passed over
 * (absent when none): open, and not won.
 *
 * Saved progress from before branching was one number per campaign, the count of levels won in order. It is read as
 * "the first N levels of the campaign's order are won, and the next one is open" (see `readProgress`) and written back
 * in the new form the next time a level is won, so nothing is lost either way.
 */
export interface Progress {
  readonly done: readonly string[];
  readonly open: readonly string[];
  readonly ended: boolean;
  readonly last?: string;
  readonly skipped?: readonly string[];
}

type SavedEntry = number | { done: string[]; open: string[]; ended: boolean; last?: string; skipped?: string[] };
type Saved = Record<string, SavedEntry>;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 40) : []);

function load(): Saved {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    const saved: Saved = {};
    if (raw && typeof raw === 'object') {
      for (const [id, v] of Object.entries(raw)) {
        if (typeof v === 'number' && v > 0) saved[id] = Math.floor(v);
        else if (v && typeof v === 'object' && !Array.isArray(v)) {
          const e = v as Record<string, unknown>;
          const skipped = strings(e.skipped);
          saved[id] = { done: strings(e.done), open: strings(e.open), ended: e.ended === true, ...(typeof e.last === 'string' && { last: e.last }), ...(skipped.length && { skipped }) };
        }
      }
    }
    return saved;
  } catch {
    return {};
  }
}

function store(saved: Saved): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Not persisted; the player just loses their place next visit.
  }
}

/** One saved entry as progress through `order` (the campaign's level ids in order); ids the campaign no longer has are dropped, and its first level is always open. */
function progressOf(entry: SavedEntry | undefined, order: readonly string[]): Progress {
  const first = order.slice(0, 1);
  if (entry === undefined) return { done: [], open: first, ended: false };
  if (typeof entry === 'number') {
    const n = Math.min(entry, order.length);
    return { done: order.slice(0, n), open: order.slice(0, n + 1), ended: entry >= order.length, ...(n > 0 && { last: order[n - 1] }) };
  }
  const known = (ids: readonly string[]) => order.filter((id) => ids.includes(id));
  const done = known(entry.done);
  const open = known([...entry.open, ...first]);
  const skipped = known(entry.skipped ?? []).filter((id) => !done.includes(id));
  return { done, open, ended: entry.ended, ...(entry.last && order.includes(entry.last) && { last: entry.last }), ...(skipped.length && { skipped }) };
}

/** Where the player is in a campaign whose levels have these ids, in order. */
export function readProgress(campaign: string, order: readonly string[]): Progress {
  return progressOf(load()[campaign], order);
}

/**
 * The level after `level` in a campaign: the one the level's script chose (`chosen`, from the match result: an id, or '' for
 * the end of the campaign) when the campaign has it, else the next in order; '' when there is none.
 */
export function successorLevel(order: readonly string[], level: string, chosen: string | undefined): string {
  if (chosen === '') return '';
  if (chosen !== undefined && chosen !== level && order.includes(chosen)) return chosen;
  return order[order.indexOf(level) + 1] ?? '';
}

/**
 * Records that `level` was won and the campaign goes on to `next` ('' means the campaign is finished). `next` opens; replaying
 * a level never closes anything. Returns the successor that was recorded.
 */
export function completeLevel(campaign: string, order: readonly string[], level: string, chosen?: string): string {
  const next = successorLevel(order, level, chosen);
  if (!order.includes(level)) return next;
  const saved = load();
  const before = progressOf(saved[campaign], order);
  const done = new Set(before.done);
  done.add(level);
  const open = new Set(before.open);
  open.add(level);
  if (next) open.add(next);
  const skipped = (before.skipped ?? []).filter((id) => id !== level); // won after all
  saved[campaign] = {
    done: order.filter((id) => done.has(id)),
    open: order.filter((id) => open.has(id)),
    ended: before.ended || next === '',
    last: level,
    ...(skipped.length && { skipped }),
  };
  store(saved);
  return next;
}

/** Passes over `level`: the next one in order opens, and this one stays open, marked as skipped unless it was won. Returns the next level's id, or '' (and changes nothing) when there is none. */
export function skipLevel(campaign: string, order: readonly string[], level: string): string {
  const next = successorLevel(order, level, undefined);
  if (!next || !order.includes(level)) return '';
  const p = readProgress(campaign, order);
  setProgress(campaign, order, { ...p, open: [...p.open, level, next], skipped: p.done.includes(level) ? p.skipped : [...(p.skipped ?? []), level] });
  return next;
}

/** Forgets how far the player got in a campaign, so it starts again from the first level. Designs are separate: see `clearStore`. */
export function resetCampaign(campaign: string): void {
  const saved = load();
  delete saved[campaign];
  store(saved);
}

/** Overwrites a campaign's progress as given (ids the campaign does not have are dropped). Used by `skipLevel` and the dev panels; a normal win goes through `completeLevel`. */
export function setProgress(campaign: string, order: readonly string[], p: Progress): void {
  const saved = load();
  const known = (ids: readonly string[]) => order.filter((id) => ids.includes(id));
  const skipped = known(p.skipped ?? []);
  saved[campaign] = { done: known(p.done), open: known(p.open), ended: p.ended, ...(p.last && order.includes(p.last) && { last: p.last }), ...(skipped.length && { skipped }) };
  store(saved);
}

/** The raw text stored for all campaigns' progress (`null` when none or unreadable). For the dev panels. */
export function storedProgress(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Levels won. */
export const completedCount = (p: Progress): number => p.done.length;

/** The level "Continue" starts: the first open level not yet won or skipped, else (a finished campaign) the one won last, else the last in order. */
export function continueLevel(p: Progress, order: readonly string[]): string {
  return order.find((id) => p.open.includes(id) && !p.done.includes(id) && !p.skipped?.includes(id)) ?? p.last ?? order[order.length - 1];
}
