import { describe, expect, it, vi } from 'vitest';
import { FLOW_HOST, MISSION_API, MISSION_CONSTANTS, missionHostFor, parseText, UNIT_API } from '@wst/engine';

/** Minimal DOM stand-in: the docs module only needs innerHTML, a search box and hash routing. */
function stubDom() {
  const els = new Map<string, { innerHTML: string; scrollIntoView(): void }>();
  const get = (id: string) => {
    if (!els.has(id)) els.set(id, { innerHTML: '', scrollIntoView() {} });
    return els.get(id)!;
  };
  const search = { value: '', oninput: null, focus() {}, setSelectionRange() {} };
  const handlers: Record<string, () => void> = {};
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('window', { addEventListener: (n: string, f: () => void) => (handlers[n] = f), scrollTo() {} });
  vi.stubGlobal('document', {
    title: '',
    getElementById: (id: string) => {
      const el = get(id);
      return id === 'nav' ? { ...el, set innerHTML(v: string) { el.innerHTML = v; }, get innerHTML() { return el.innerHTML; }, querySelector: () => search } : el;
    },
    querySelector: () => search,
  });
  return {
    page: () => get('page').innerHTML,
    nav: () => get('nav').innerHTML,
    go(hash: string) {
      (globalThis.location as { hash: string }).hash = hash;
      handlers.hashchange();
    },
  };
}

describe('script docs', () => {
  it('renders every page and documents every builtin', async () => {
    const dom = stubDom();
    await import('../src/docs');
    const links = [...dom.nav().matchAll(/href="(#\/[^"]+)"/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(10);
    let all = '';
    let mission = '';
    for (const href of links) {
      dom.go(href);
      expect(dom.page()).toMatch(/<h1>/);
      if (href.startsWith('#/mission')) mission += dom.page();
      else all += dom.page();
    }
    for (const b of UNIT_API) expect(all).toContain(`id="${b.name}"`);
    // The mission script pages document every mission call, and the unit pages hold none of the mission-only ones.
    for (const b of MISSION_API) expect(mission).toContain(`id="${b.name}"`);
    const unitNames = new Set(UNIT_API.map((b) => b.name));
    for (const b of MISSION_API) if (!unitNames.has(b.name)) expect(all).not.toContain(`id="${b.name}"`);
    // Every program shown in the guide is a real program: it parses and checks cleanly.
    const unescape = (c: string) => c.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const samples = [...all.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => unescape(m[1])).filter((c) => c.includes('on('));
    expect(samples.length).toBeGreaterThan(10);
    for (const sample of samples) {
      const { errors } = parseText(sample, FLOW_HOST);
      expect(errors.map((e) => e.message), sample).toEqual([]);
    }
    // The mission example is a real trigger script for a level that has the names it uses.
    const names = new Map(MISSION_CONSTANTS);
    ['O_FIND_THE_RELAY', 'S_WELCOME', 'R_GATE', 'F_PLAYER', 'C_SCOUT', 'F_ENEMY', 'MK_AMBUSH'].forEach((n, i) => names.set(n, i));
    const missionSamples = [...mission.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map((m) => unescape(m[1]));
    expect(missionSamples.length).toBeGreaterThan(0);
    for (const sample of missionSamples) expect(parseText(sample, missionHostFor(names)).errors.map((e) => e.message), sample).toEqual([]);
    dom.go('#/constants');
    expect(dom.page()).toContain('URGENT');
  });
});
