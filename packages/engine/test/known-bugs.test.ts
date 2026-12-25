import { describe, it } from 'vitest';

/** Known failing cases, kept as expected failures until someone owns the fix. When a fix lands the test starts passing, which `it.fails` reports as a failure: turn it into a plain `it`. */
describe('known bugs', () => {
  // The transmission-loss rounding case was fixed on 2026-12-25 and moved to `power-balance.test.ts`.
  it.todo('no known failing cases at the moment');
});
