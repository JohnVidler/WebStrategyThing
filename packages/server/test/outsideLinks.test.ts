import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// Here rather than with the client's tests because it reads files (Vitest blanks stylesheets that are imported).
it('the client loads nothing from other companies, as its data notice says', () => {
  const outside = /(<(link|script|img|iframe)\b[^>]*|url\(\s*["']?|@import\s*["']?)(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i;
  for (const bad of ['<link href="https://fonts.googleapis.com/css2?family=X" rel="stylesheet" />', "src: url('//cdn.example/x.woff2')", '@import "https://cdn.example/x.css"']) expect(bad).toMatch(outside);
  const root = join(import.meta.dirname, '../../client');
  expect(readFileSync(join(root, 'src/dataNotice.ts'), 'utf8')).toContain('nothing is loaded from other companies');
  const files = globSync(['*.html', 'src/**/*.css'], { cwd: root });
  expect(files.length).toBeGreaterThan(3);
  for (const file of files) expect(readFileSync(join(root, file), 'utf8'), file).not.toMatch(outside);
});
