import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pickBackdrop } from '../src/backdrops';

describe('loading screen pictures', () => {
  it('never picks the last one again, and can pick any other', () => {
    for (let last = 0; last < 5; last++) {
      const seen = new Set(Array.from({ length: 40 }, (_, i) => pickBackdrop(5, last, i / 40)));
      expect([...seen].sort()).toEqual([0, 1, 2, 3, 4].filter((i) => i !== last));
    }
    expect(pickBackdrop(5, -1, 0.999)).toBe(4);
    expect(pickBackdrop(1, 0, 0.5)).toBe(0);
  });

  it('lists exactly the pictures there are, each light enough to load alongside the game', () => {
    const src = join(import.meta.dirname, '../src'), files = readdirSync(join(src, 'backdrops')).filter((f) => f.endsWith('.webp'));
    const listed = [...readFileSync(join(src, 'backdrops.ts'), 'utf8').matchAll(/backdrops\/(\w+\.webp)'/g)].map((m) => m[1]);
    expect([...listed].sort()).toEqual([...files].sort());
    for (const f of listed) expect(existsSync(join(src, 'backdrops', f)) && readFileSync(join(src, 'backdrops', f)).length, f).toBeLessThan(250_000);
  });
});
