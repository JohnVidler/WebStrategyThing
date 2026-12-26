import { afterEach, expect, it, vi } from 'vitest';
import { markNoticeSeen, noticeSeen, resetNotice } from '../src/dataNotice';

afterEach(() => vi.unstubAllGlobals());

it('is shown until seen, and again when the notice has changed since', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  expect(noticeSeen()).toBe(false);
  markNoticeSeen();
  expect(noticeSeen()).toBe(true);
  store.set('wst-data-notice', '0');
  expect(noticeSeen()).toBe(false);
  markNoticeSeen();
  resetNotice();
  expect(noticeSeen()).toBe(false);
});
