import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ART_WAIT_MS, layGround } from '../src/groundPaint';

describe('the ground behind the menu', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const after = <T>(ms: number, value: T): Promise<T> => new Promise((done) => setTimeout(() => done(value), ms));
  /** Lays the ground with art that behaves as given; `log` is what was painted and shown, `ready` when the menu may show itself. */
  const run = (art: Promise<string | undefined>, paint = async (a?: string): Promise<string | undefined> => a ?? 'bare') => {
    const log: string[] = [];
    let ready = false;
    void layGround(art, (a) => (log.push(`paint ${a ?? 'bare'}`), paint(a)), (p) => log.push(`show ${p}`)).then(() => (ready = true));
    return { log, ready: () => ready };
  };

  it('is painted once, with its structures, when they come in time', async () => {
    const { log, ready } = run(after(300, 'art'));
    await vi.advanceTimersByTimeAsync(200);
    expect(ready()).toBe(false);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(log).toEqual(['paint art', 'show art']);
    expect(ready()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('comes without them when they are slow, and with them later', async () => {
    const { log, ready } = run(after(9000, 'art'));
    await vi.advanceTimersByTimeAsync(ART_WAIT_MS);
    expect(log).toEqual(['paint bare', 'show bare']);
    expect(ready()).toBe(true);
    await vi.advanceTimersByTimeAsync(9000);
    expect(log).toEqual(['paint bare', 'show bare', 'paint art', 'show art']);
  });

  it('comes without them when they cannot be drawn, or never come', async () => {
    for (const art of [async () => undefined, () => Promise.reject(new Error('no pictures')), () => new Promise<undefined>(() => {})]) {
      const { log, ready } = run(art());
      await vi.advanceTimersByTimeAsync(20_000);
      expect(log).toEqual(['paint bare', 'show bare']);
      expect(ready()).toBe(true);
    }
  });

  it('comes without them when painting them fails, and never holds the menu back', async () => {
    const some = run(Promise.resolve('art'), async (a) => {
      if (a) throw new Error('broken picture');
      return 'bare';
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(some.log).toEqual(['paint art', 'paint bare', 'show bare']);
    expect(some.ready()).toBe(true);
    const none = run(Promise.resolve('art'), async () => undefined);
    await vi.advanceTimersByTimeAsync(10);
    expect(none.log).toEqual(['paint art', 'paint bare']);
    expect(none.ready()).toBe(true);
  });
});
