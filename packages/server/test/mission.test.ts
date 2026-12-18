import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createLevelMatch, MissionDirector, parseLevel } from '@wst/engine';

// The full First Steps playthrough (scene, objectives, probe, win) is in firstSteps.test.ts; this keeps the file-level smoke check.
describe('First Steps', () => {
  it('loads from the real level file with a mission that compiles, three objectives and no opening problems', () => {
    const file = JSON.parse(readFileSync(new URL('../../../campaigns/tutorial/maps/01-first-steps.json', import.meta.url), 'utf8'));
    const parsed = parseLevel(file);
    expect(parsed.errors).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    const build = createLevelMatch(parsed.doc!);
    expect(build.problems).toEqual([]);
    const d = new MissionDirector(parsed.doc!, build);
    expect(d.problems).toEqual([]);
    expect(d.objectives.map((o) => o.key)).toEqual(['harvest', 'build', 'destroy']);
  });
});
