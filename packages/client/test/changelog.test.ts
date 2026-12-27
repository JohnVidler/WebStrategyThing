import { describe, expect, it } from 'vitest';
import { CHANGELOG, parseChangelog } from '../src/changelog';

describe('changelog', () => {
  it('reads dated sections with an optional headline and summary, and ignores comments, blanks and stray text', () => {
    const text = '# a comment\r\nstray\n\n## 2026-02-02\n### Big day\nA short\nsummary.\n- Two\n-\n- Three\n\n## 2026-01-01\n- One\n## empty\n';
    expect(parseChangelog(text)).toEqual([
      { date: '2026-02-02', title: 'Big day', summary: 'A short summary.', changes: ['Two', 'Three'] },
      { date: '2026-01-01', title: '', summary: '', changes: ['One'] },
    ]);
  });

  it('keeps blank-line separated summary paragraphs apart', () => {
    const [e] = parseChangelog('## 2026-03-03\nOne\nstill one.\n\nTwo.\n\n- A\n');
    expect(e.summary).toBe('One still one.\n\nTwo.');
  });

  it('the shipped changelog.md has dated entries, newest first, each with a headline and a summary', () => {
    expect(CHANGELOG.length).toBeGreaterThan(1);
    const dates = CHANGELOG.map((e) => e.date);
    expect(dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))).toBe(true);
    expect([...dates].sort().reverse()).toEqual(dates);
    // Not of the newest day alone: a day's first entry may be a single line.
    expect(CHANGELOG.flatMap((e) => e.changes).length).toBeGreaterThan(5);
    for (const e of CHANGELOG) {
      expect(e.title).not.toBe('');
      expect(e.summary).not.toBe('');
      expect(e.changes.length).toBeGreaterThan(0);
    }
  });
});
