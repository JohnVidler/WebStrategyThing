import { describe, expect, it } from 'vitest';
import { parseBriefingScript, plainBriefing } from '../src/level/briefingScript';

describe('briefing script', () => {
  it('splits text, waits and sounds in order and hides the tags', () => {
    const { steps, problems } = parseBriefingScript(['Hello [wait 2s]there[play ui.confirm] now', 'Second']);
    expect(problems).toEqual([]);
    expect(steps).toEqual([
      { kind: 'text', text: 'Hello ' },
      { kind: 'para' },
      { kind: 'wait', ms: 2000 },
      { kind: 'text', text: 'there' },
      { kind: 'play', sound: 'ui.confirm' },
      { kind: 'text', text: ' now' },
      { kind: 'para' },
      { kind: 'text', text: 'Second' },
    ]);
    expect(plainBriefing(['Hello [wait 2s]there[play x] now', 'Second'])).toEqual(['Hello ', 'there now', 'Second']);
  });

  it('reads milliseconds, fractions and caps long waits', () => {
    const ms = (t: string) => (parseBriefingScript([t]).steps[0] as { ms: number }).ms;
    expect(ms('[wait 400ms]')).toBe(400);
    expect(ms('[wait 1.5s]')).toBe(1500);
    expect(ms('[wait 3]')).toBe(3000);
    expect(ms('[WAIT 99s]')).toBe(10_000);
  });

  it('drops bad tags with a problem and keeps the text', () => {
    const { steps, problems } = parseBriefingScript(['a[wait soon]b[dance]c[play bad name!]d']);
    expect(steps.every((s) => s.kind === 'text')).toBe(true);
    expect(plainBriefing(['a[wait soon]b[dance]c'])).toEqual(['abc']);
    expect(problems).toHaveLength(3);
  });

  it('handles an escaped bracket and an unclosed one', () => {
    expect(plainBriefing(['x [[y] z'])).toEqual(['x [y] z']);
    const r = parseBriefingScript(['open [wait']);
    expect(r.problems).toHaveLength(1);
    expect(plainBriefing(['open [wait'])).toEqual(['open [wait']);
  });

  it('treats a wait as a blank line as well as a delay', () => {
    const kinds = (t: string[]) => parseBriefingScript(t).steps.map((s) => s.kind);
    expect(kinds(['A[wait 1s]B'])).toEqual(['text', 'para', 'wait', 'text']);
    expect(kinds(['A[wait 1s][wait 1s]B'])).toEqual(['text', 'para', 'wait', 'wait', 'text']);
    expect(plainBriefing(['A[wait 1s]B'])).toEqual(['A', 'B']);
  });

  it('leaves no stray paragraph break for an empty paragraph', () => {
    expect(parseBriefingScript(['A', '[wait 1s]', 'B']).steps.filter((s) => s.kind === 'para')).toHaveLength(1);
    expect(parseBriefingScript(['[wait 1s]A']).steps.map((s) => s.kind)).toEqual(['wait', 'text']);
    expect(parseBriefingScript(['A', '', 'B']).steps.filter((s) => s.kind === 'para')).toHaveLength(1);
  });
});
