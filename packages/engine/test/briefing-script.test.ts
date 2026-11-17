import { describe, expect, it } from 'vitest';
import { briefingBlocks, briefingLength, parseBriefingScript, plainBriefing } from '../src/level/briefingScript';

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

  it('reads a speaker tag with a name, a portrait, no portrait, and the narrator again', () => {
    const steps = (t: string[], sp?: Record<string, string>) => parseBriefingScript(t, sp);
    expect(steps(['[say Mara mara.png]Hello']).steps).toEqual([{ kind: 'speaker', name: 'Mara', portrait: 'mara.png' }, { kind: 'text', text: 'Hello' }]);
    expect(steps(['[say Major Kay kay.webp]Hi']).steps[0]).toEqual({ kind: 'speaker', name: 'Major Kay', portrait: 'kay.webp' });
    expect(steps(['[say Mara]Hi'], { Mara: 'table.png' }).steps[0]).toEqual({ kind: 'speaker', name: 'Mara', portrait: 'table.png' });
    expect(steps(['[say Mara]Hi']).steps[0]).toEqual({ kind: 'speaker', name: 'Mara' });
    expect(steps(['[say]Hi']).steps[0]).toEqual({ kind: 'speaker', name: '' });
    expect(steps(['[SAY Dr. Smith]x']).problems).toEqual([]);
  });

  it('rejects an address or path as a portrait with a problem, keeping the speaker', () => {
    for (const bad of ['https://evil.example/a.png', '../a.png', 'a/b.png', 'x.svg', 'data:image/png;base64,AA']) {
      const r = parseBriefingScript([`[say Mara ${bad}]Hi`]);
      expect(r.problems).toHaveLength(1);
      expect(r.steps[0]).toEqual({ kind: 'speaker', name: 'Mara' });
    }
    expect(parseBriefingScript(['[dance]x']).problems[0]).toContain('use wait, play or say');
  });

  it('builds speaker blocks and stays backwards compatible', () => {
    const story = ['Intro line.', '[say Mara m.png]Welcome.', 'Second.[wait 1s]Third.', '[say Joe]Hey.', '[say]Back to narration.'];
    expect(briefingBlocks(story)).toEqual([
      { speaker: '', paragraphs: ['Intro line.'] },
      { speaker: 'Mara', portrait: 'm.png', paragraphs: ['Welcome.', 'Second.', 'Third.'] },
      { speaker: 'Joe', paragraphs: ['Hey.'] },
      { speaker: '', paragraphs: ['Back to narration.'] },
    ]);
    expect(briefingBlocks(['A', 'B[wait 1s]C'])).toEqual([{ speaker: '', paragraphs: ['A', 'B', 'C'] }]);
    expect(plainBriefing(story)).toEqual(['Intro line.', 'Welcome.', 'Second.', 'Third.', 'Hey.', 'Back to narration.']);
  });

  it('measures text and waits for comms lengths', () => {
    expect(briefingLength('Hello [wait 2s]there[play x]')).toEqual({ chars: 11, waitMs: 2000 });
    expect(briefingLength('[bad tag]plain')).toEqual({ chars: 5, waitMs: 0 });
  });
});
