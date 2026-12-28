import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Module = typeof import('../src/menuDetail');

/** A window, page and clock small enough to drive by hand (the tests run in Node). */
function stubBrowser(data: Map<string, string>) {
  const listeners = new Map<string, (() => void)[]>();
  const attributes = new Map<string, string>();
  const listen = (type: string, fn: () => void) => void listeners.set(type, [...(listeners.get(type) ?? []), fn]);
  const page = { hidden: false, focused: true, frameMs: 16.7, frames: 0, attributes, fire: (type: string) => listeners.get(type)?.forEach((fn) => fn()) };
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) });
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false }),
    addEventListener: listen,
    dispatchEvent: (e: { type: string }) => page.fire(e.type),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: NodeJS.Timeout) => clearTimeout(id),
  });
  vi.stubGlobal('document', {
    get hidden() {
      return page.hidden;
    },
    hasFocus: () => page.focused,
    addEventListener: listen,
    documentElement: { toggleAttribute: () => {}, setAttribute: (k: string, v: string) => void attributes.set(k, v), removeAttribute: (k: string) => void attributes.delete(k) },
  });
  vi.stubGlobal('Event', class { constructor(readonly type: string) {} });
  vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => setTimeout(() => (page.frames++, fn(Date.now())), page.frameMs));
  vi.stubGlobal('cancelAnimationFrame', (id: NodeJS.Timeout) => clearTimeout(id));
  return page;
}

describe('menu background level', () => {
  const data = new Map<string, string>();
  let page: ReturnType<typeof stubBrowser>;
  /** The module keeps what it has read: each visit needs a new one. */
  const visit = async (): Promise<Module> => {
    vi.resetModules();
    page = stubBrowser(data);
    return import('../src/menuDetail');
  };
  beforeEach(() => {
    data.clear();
    vi.useFakeTimers({ now: new Date('2026-12-28T12:00:00Z') });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts automatic at full, and steps down one level at a time to still', async () => {
    const m = await visit();
    expect([m.menuChoice(), m.menuDetail(), m.menuStill()]).toEqual(['auto', 'full', false]);
    m.stepMenuDown();
    expect([m.menuDetail(), m.menuStill(), page.attributes.get('data-menu-background')]).toEqual(['simple', false, 'simple']);
    m.stepMenuDown();
    m.stepMenuDown();
    expect([m.menuDetail(), m.menuStill()]).toEqual(['still', true]);
    m.setMenuChoice('auto'); // picked again: a fresh start
    expect([m.menuDetail(), page.attributes.has('data-menu-background')]).toEqual(['full', false]);
  });

  it('keeps to what the player picked, also on the next visit', async () => {
    let m = await visit();
    m.setMenuChoice('full');
    m.stepMenuDown();
    expect(m.menuDetail()).toBe('full');
    m.setMenuChoice('still');
    m = await visit();
    expect([m.menuChoice(), m.menuDetail()]).toEqual(['still', 'still']);
  });

  it('remembers what automatic settled on for a week, and nothing it does not know', async () => {
    let m = await visit();
    m.stepMenuDown();
    m = await visit();
    expect([m.menuChoice(), m.menuDetail()]).toEqual(['auto', 'simple']);
    vi.setSystemTime(Date.now() + 8 * 24 * 3600 * 1000);
    m = await visit();
    expect(m.menuDetail()).toBe('full');
    for (const junk of [null, '', 'simple', 'fast 5', `simple ${Date.now() + 1e6}`]) expect(m.storedAuto(junk, Date.now())).toBe('full');
  });

  it('is slow under 25 frames a second for most of the time, not for a few long frames', async () => {
    const { isSlow } = await visit();
    expect(isSlow(Array(60).fill(70))).toBe(true);
    expect(isSlow(Array(60).fill(33.4))).toBe(false); // held to 30 by the browser
    expect(isSlow([...Array(40).fill(16), ...Array(10).fill(400)])).toBe(false);
    expect(isSlow([1000, 1000])).toBe(false); // hardly drawing at all
  });

  it('steps down while the menu runs slowly, and stops measuring when there is nothing left to do', async () => {
    const m = await visit();
    page.frameMs = 70;
    m.watchMenuSpeed({ hidden: false } as HTMLElement);
    vi.advanceTimersByTime(9000); // one slow measurement is not enough
    expect(m.menuDetail()).toBe('full');
    vi.advanceTimersByTime(4500);
    expect(m.menuDetail()).toBe('simple');
    vi.advanceTimersByTime(15_000);
    expect(m.menuDetail()).toBe('still');
    const { frames } = page;
    vi.advanceTimersByTime(120_000);
    expect([page.frames, vi.getTimerCount()]).toEqual([frames, 0]);
  });

  it('leaves a fast menu alone, and one the player picked, hid or is not looking at', async () => {
    const m = await visit();
    const host = { hidden: false } as HTMLElement;
    const wake = m.watchMenuSpeed(host);
    vi.advanceTimersByTime(120_000);
    expect(m.menuDetail()).toBe('full');
    page.frameMs = 70;
    page.focused = false;
    vi.advanceTimersByTime(120_000);
    expect(m.menuDetail()).toBe('full');
    page.focused = true;
    host.hidden = true;
    wake();
    expect(vi.getTimerCount()).toBe(0);
    host.hidden = false;
    m.setMenuChoice('full');
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(120_000);
    expect(m.menuDetail()).toBe('full');
  });
});
