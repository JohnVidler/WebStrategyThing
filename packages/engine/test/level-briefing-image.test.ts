import { describe, expect, it } from 'vitest';
import { parseLevel, serialiseLevel } from '../src';
import { sampleDoc } from './level.test';

/** M8: a level's briefing may name a picture (a file name in the campaign's images folder). */

const withImage = (image: unknown): unknown => {
  const json = JSON.parse(serialiseLevel(sampleDoc())) as { meta: { briefing: Record<string, unknown> } };
  json.meta.briefing.image = image;
  return json;
};

describe('the briefing image', () => {
  it('round-trips through parse and serialise, after the tips', () => {
    const r = parseLevel(withImage('gate.jpg'));
    expect(r.warnings).toEqual([]);
    expect(r.doc!.meta.briefing.image).toBe('gate.jpg');
    const text = serialiseLevel(r.doc!);
    expect(text).toContain('"image": "gate.jpg"');
    expect(text.indexOf('"tips"')).toBeLessThan(text.indexOf('"image"'));
    expect(serialiseLevel(parseLevel(JSON.parse(text)).doc!)).toBe(text);
  });

  it('is left out of a level without one, so existing files serialise as before', () => {
    expect(serialiseLevel(sampleDoc())).not.toContain('"image"');
    expect(parseLevel(JSON.parse(serialiseLevel(sampleDoc()))).doc!.meta.briefing).not.toHaveProperty('image');
  });

  it('warns and drops a bad value, keeping the rest of the level', () => {
    for (const bad of ['../x.png', 'a/b.png', 'x.gif', '', 5, null, ['a.png']]) {
      const r = parseLevel(withImage(bad));
      expect(r.errors, String(bad)).toEqual([]);
      expect(r.doc!.meta.briefing).not.toHaveProperty('image');
      expect(r.warnings.some((w) => w.includes('briefing.image')), String(bad)).toBe(true);
      expect(r.doc!.meta.briefing.title).toBe('Sample level');
    }
  });
});
