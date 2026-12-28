import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Some tests are seconds of plain work, and the machine may be slow (GitHub's) or busy. This only catches a test that hangs:
    // what must be fast has its own budget in engine/test/perf*.test.ts.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
