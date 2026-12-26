import { describe, expect, it } from 'vitest';
import { keyInHash, withKey } from '../src/playerKey';
import { qrCode, qrSvg } from '../src/qr';

const print = (grid: boolean[][]): string => {
  let hash = 0x811c9dc5;
  for (const row of grid) for (const dark of row) hash = Math.imul(hash ^ (dark ? 1 : 0), 0x01000193);
  return (hash >>> 0).toString(16);
};

/** The most each version holds: bytes, modules a side, fingerprint. Each was read back correctly by macOS's own barcode reader (2026-12-26); if one changes, scan the new code before changing it here. */
const VERIFIED: readonly [number, number, string][] = [
  [14, 21, '950236e1'],
  [26, 25, '7d7ca1c1'],
  [42, 29, '77c88577'],
  [62, 33, '1b35d29b'],
  [84, 37, '8b3c36b1'],
  [106, 41, '9d653143'],
  [122, 45, 'f8922cd9'],
  [152, 49, '5a80e057'],
  [180, 53, 'dc4d0a54'],
];

describe('QR codes', () => {
  it('are the ones a real scanner read, at the limit of every version', () => {
    for (const [bytes, size, fingerprint] of VERIFIED) {
      const grid = qrCode(`${'A'.repeat(bytes - 1)}z`)!;
      expect(grid.length).toBe(size);
      expect(print(grid), `${bytes} bytes`).toBe(fingerprint);
    }
  });

  it('are refused when the text is too long, counted in bytes', () => {
    expect(qrCode('x'.repeat(181))).toBeUndefined();
    expect(qrCode('é'.repeat(91))).toBeUndefined();
    expect(qrSvg('x'.repeat(181), 'too long')).toBeUndefined();
  });

  it('have room for a player key link on any sensible address', () => {
    const href = withKey(`https://${'long-name.'.repeat(8)}example.com/game/`, 'a'.repeat(32), 'https://x.example/');
    expect(keyInHash(new URL(href).hash)).toBe('a'.repeat(32));
    expect(qrSvg(href, 'link')).toContain('<svg');
  });
});
