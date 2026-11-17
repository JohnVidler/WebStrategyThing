import { describe, expect, it } from 'vitest';
import { builtInPrograms, computeGolden } from './fixtures/flow-golden-lib';
import { GOLDEN } from './fixtures/flow-host-golden';

/**
 * Proof that moving events and blocks behind the host changed no compiled unit program: a fingerprint of every
 * built-in program (starter classes, neutral class, drone presets, the new-class program, every block's defaults)
 * is compared with values generated from the code before the refactor (`fixtures/flow-host-golden.ts`).
 * Never regenerate that fixture.
 */
describe('unit host golden fingerprints', () => {
  it('covers a useful number of programs', () => {
    expect(Object.keys(builtInPrograms()).length).toBeGreaterThan(40);
  });

  it('every built-in program compiles and prints exactly as it did before the host refactor', () => {
    const now = computeGolden();
    expect(Object.keys(now)).toEqual(Object.keys(GOLDEN));
    expect(now).toEqual(GOLDEN);
  });
});
