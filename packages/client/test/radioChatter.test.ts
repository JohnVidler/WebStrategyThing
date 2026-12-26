import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('window', { addEventListener: () => undefined });
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
const { planExchange } = await import('../src/radioChatter');

const manifest = Object.values(import.meta.glob('../../../assets/core/sound/sound_manifest.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).flatMap(
  (text) => JSON.parse(text) as { filename?: string; tags?: string[] }[],
);
const onDisk = new Set(Object.keys(import.meta.glob('../../../assets/core/sound/chatter-*.mp3', { query: '?url', eager: false })).map((p) => p.split('/').pop()));

/** A repeatable random: the given values in turn, then `rest`. */
const draws = (values: number[], rest = 0.5): (() => number) => () => values.shift() ?? rest;

describe('radio chatter', () => {
  it('has clips on every tag it plays, and their files exist', () => {
    for (const tag of ['chatter.call', 'chatter.reply', 'chatter.aside']) {
      const clips = manifest.filter((e) => e.tags?.includes(tag));
      expect(clips.length, tag).toBeGreaterThan(5);
      for (const c of clips) expect(onDisk.has(c.filename!.split('/').pop()), c.filename).toBe(true);
    }
  });

  it('plans a lone aside, or a call that may be answered and talked over', () => {
    expect(planExchange(draws([0.1])).map((t) => t.tag)).toEqual(['chatter.aside']);
    expect(planExchange(draws([0.9], 0.99)).map((t) => t.tag)).toEqual(['chatter.call']);
    const busy = planExchange(draws([0.9], 0));
    expect(busy.map((t) => t.tag)).toEqual(['chatter.call', 'chatter.reply', 'chatter.aside']);
    expect(busy[2].after).toBeLessThan(0);
  });

  it('keeps every transmission quiet, within the stereo field and muffled', () => {
    for (const r of [0, 0.35, 0.99]) {
      for (const t of planExchange(() => r)) {
        expect(t.volume).toBeGreaterThan(0);
        expect(t.volume).toBeLessThanOrEqual(0.5);
        expect(Math.abs(t.pan)).toBeLessThanOrEqual(0.8);
        expect(t.muffle).toBeGreaterThanOrEqual(900);
        expect(t.muffle).toBeLessThanOrEqual(3600);
      }
    }
  });
});
