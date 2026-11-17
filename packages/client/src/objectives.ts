/**
 * The mission objectives panel's logic, apart from the DOM: given the objectives the server last sent and the ones it
 * has just sent, what to list and which objectives changed (so a highlight and a sound happen once, and not at all
 * for the state a fresh connection starts with). Pure, so it is unit-tested (`test/objectives.test.ts`).
 */

/** One entry of the server's `missionState` message. `state` is `hidden`, `shown`, `done` or `failed`. */
export interface MissionObjective {
  readonly key: string;
  readonly text: string;
  readonly state: string;
}

/** What a player sees: an objective is open until it is done or failed; hidden ones are not listed at all. */
export type ObjectiveShown = 'open' | 'done' | 'failed';

export interface ObjectiveRow {
  readonly key: string;
  readonly text: string;
  readonly state: ObjectiveShown;
}

export interface ObjectivesUpdate {
  /** Every visible objective, in the mission's order. Empty: show no panel. */
  readonly rows: ObjectiveRow[];
  /** Keys that became done or failed since `prev` (empty when there was no `prev`). */
  readonly done: string[];
  readonly failed: string[];
  /** Keys that appeared since `prev` (hidden before, or not there); they are not highlighted. */
  readonly revealed: string[];
}

const shownState = (state: string): ObjectiveShown | undefined => (state === 'shown' ? 'open' : state === 'done' ? 'done' : state === 'failed' ? 'failed' : undefined);

/**
 * `prev` is undefined for the first state after a (re)connection: nothing is reported as changed, so a reconnect
 * restores the panel without replaying every highlight.
 */
export function updateObjectives(prev: readonly MissionObjective[] | undefined, next: readonly MissionObjective[]): ObjectivesUpdate {
  const before = new Map<string, ObjectiveShown | undefined>();
  if (prev) for (const o of prev) before.set(o.key, shownState(o.state));
  const rows: ObjectiveRow[] = [];
  const done: string[] = [];
  const failed: string[] = [];
  const revealed: string[] = [];
  for (const o of next) {
    const state = shownState(o.state);
    if (!state) continue;
    rows.push({ key: o.key, text: o.text, state });
    if (!prev) continue;
    const was = before.get(o.key);
    if (was === state) continue;
    if (state === 'done') done.push(o.key);
    else if (state === 'failed') failed.push(o.key);
    else if (was === undefined) revealed.push(o.key);
  }
  return { rows, done, failed, revealed };
}

/** The countdown line for a level's `survive` rule: "Time left 3:05" when running out loses, "Hold out 3:05" when it wins. Undefined (or a clock that is not a whole number of seconds): no line. */
export function clockText(clock: { seconds: number; limit: boolean } | undefined): string | undefined {
  if (!clock || !Number.isFinite(clock.seconds) || clock.seconds < 0) return undefined;
  const s = Math.min(Math.floor(clock.seconds), 359_999);
  const m = Math.floor(s / 60);
  return `${clock.limit ? 'Time left' : 'Hold out'} ${m}:${String(s % 60).padStart(2, '0')}`;
}

/** "2 of 3 done" for the header; failed objectives count as neither done nor open. */
export function objectivesSummary(rows: readonly ObjectiveRow[]): string {
  const done = rows.filter((r) => r.state === 'done').length;
  return `${done} of ${rows.length}`;
}
