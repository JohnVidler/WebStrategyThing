import { describe, expect, it } from 'vitest';
import { clockText, objectivesSummary, updateObjectives, type MissionObjective } from '../src/objectives';

const o = (key: string, state: string, text = `Do ${key}`): MissionObjective => ({ key, text, state });

describe('mission objectives panel logic', () => {
  it('lists only the objectives that are not hidden, in order, with their states', () => {
    const r = updateObjectives(undefined, [o('a', 'shown'), o('b', 'hidden'), o('c', 'done'), o('d', 'failed'), o('e', 'nonsense')]);
    expect(r.rows).toEqual([
      { key: 'a', text: 'Do a', state: 'open' },
      { key: 'c', text: 'Do c', state: 'done' },
      { key: 'd', text: 'Do d', state: 'failed' },
    ]);
  });

  it('shows nothing when every objective is hidden or there are none', () => {
    expect(updateObjectives(undefined, [o('a', 'hidden')]).rows).toEqual([]);
    expect(updateObjectives(undefined, []).rows).toEqual([]);
  });

  it('reports nothing as changed on the first state of a connection, so a reconnect does not replay highlights', () => {
    const r = updateObjectives(undefined, [o('a', 'done'), o('b', 'failed'), o('c', 'shown')]);
    expect(r.done).toEqual([]);
    expect(r.failed).toEqual([]);
    expect(r.revealed).toEqual([]);
    expect(r.rows).toHaveLength(3);
  });

  it('reports each objective that becomes done or failed once', () => {
    const a = [o('a', 'shown'), o('b', 'shown'), o('c', 'shown')];
    const b = [o('a', 'done'), o('b', 'failed'), o('c', 'shown')];
    const r = updateObjectives(a, b);
    expect(r.done).toEqual(['a']);
    expect(r.failed).toEqual(['b']);
    // The same state again changes nothing.
    const again = updateObjectives(b, b);
    expect(again.done).toEqual([]);
    expect(again.failed).toEqual([]);
  });

  it('counts a hidden objective that is finished straight away as done, and one that is revealed as revealed', () => {
    const r = updateObjectives([o('a', 'hidden'), o('b', 'hidden')], [o('a', 'done'), o('b', 'shown')]);
    expect(r.done).toEqual(['a']);
    expect(r.revealed).toEqual(['b']);
  });

  it('does not report an objective that was set back to open, or one that stays hidden', () => {
    const r = updateObjectives([o('a', 'done'), o('b', 'hidden')], [o('a', 'shown'), o('b', 'hidden')]);
    expect(r.done).toEqual([]);
    expect(r.failed).toEqual([]);
    expect(r.revealed).toEqual([]);
    expect(r.rows.map((x) => x.state)).toEqual(['open']);
  });

  it('summarises how many of the visible objectives are done', () => {
    const rows = updateObjectives(undefined, [o('a', 'done'), o('b', 'shown'), o('c', 'failed'), o('d', 'hidden')]).rows;
    expect(objectivesSummary(rows)).toBe('1 of 3');
  });

  it('words the survive clock as minutes and seconds, and says nothing without one', () => {
    expect(clockText({ seconds: 185, limit: true })).toBe('Time left 3:05');
    expect(clockText({ seconds: 9, limit: false })).toBe('Hold out 0:09');
    expect(clockText({ seconds: 0, limit: true })).toBe('Time left 0:00');
    expect(clockText(undefined)).toBeUndefined();
    expect(clockText({ seconds: Number.NaN, limit: true })).toBeUndefined();
    expect(clockText({ seconds: -3, limit: true })).toBeUndefined();
  });
});
