import { describe, expect, it } from 'vitest';
import { completionAt, highlightStory } from '../src/leveleditor/storyEditor';

const sounds = ['ui.confirm', 'ui.back', 'combat.explosion'];

describe('story editor', () => {
  it('highlights tags and keeps the text unchanged', () => {
    const html = highlightStory('Hi [wait 2s] [play ui.confirm] [play nope] [dance] [[ <b> [open', sounds);
    expect(html).toContain('<span class="le-hl-wait">[wait 2s]</span>');
    expect(html).toContain('<span class="le-hl-play">[play ui.confirm]</span>');
    expect(html).toContain('<span class="le-hl-warn">[play nope]</span>');
    expect(html).toContain('<span class="le-hl-bad">[dance]</span>');
    expect(html).toContain('<span class="le-hl-lit">[[</span>');
    expect(html).toContain('&lt;b&gt;');
    expect(html).toContain('<span class="le-hl-bad">[</span>open');
    expect(html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>')).toBe('Hi [wait 2s] [play ui.confirm] [play nope] [dance] [[ <b> [open');
  });

  it('accepts any sound while the sound list is not loaded', () => {
    expect(highlightStory('[play whatever]', [])).toContain('le-hl-play');
  });

  it('suggests commands, sounds and durations at the caret', () => {
    const at = (t: string) => completionAt(t, t.length, sounds);
    expect(at('a [')?.items).toEqual(['wait', 'play', 'say']);
    expect(at('a [pl')?.items).toEqual(['play']);
    expect(at('[play ')?.items).toEqual(sounds);
    expect(at('[play ui.')).toMatchObject({ from: 6, items: ['ui.confirm', 'ui.back'], close: true });
    expect(at('[play explo')?.items).toEqual(['combat.explosion']);
    expect(at('[wait ')?.items).toContain('2s');
    expect(at('[play ui.confirm]')).toBeUndefined();
    expect(at('[[pl')).toBeUndefined();
    expect(at('no tag here')).toBeUndefined();
  });
});
