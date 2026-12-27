import { describe, expect, it } from 'vitest';
import { cleanImageName, cleanPortrait, cleanMusicId, mediaProblems, parseCampaignMedia, pickMusic } from '../src/game/campaignMedia';

describe('campaign media fields', () => {
  it('accepts plain names and refuses paths and odd types', () => {
    expect(cleanImageName('cover.png')).toBe('cover.png');
    expect(cleanImageName('My Pic 2.WEBP')).toBe('My Pic 2.WEBP');
    for (const bad of ['../x.png', 'a/b.png', 'a\\b.png', '..png', 'x.svg', 'x.png/', '', '.png', 5, undefined, 'a'.repeat(120) + '.png']) expect(cleanImageName(bad)).toBeUndefined();
    expect(cleanMusicId('Track 1.mp3')).toBe('Track 1.mp3');
    for (const bad of ['../a.mp3', 'a/b', '..', '', 3, '.hidden']) expect(cleanMusicId(bad)).toBeUndefined();
  });

  it('parses and drops invalid parts', () => {
    const m = parseCampaignMedia({ epilogue: [' The end. ', 4, ''], music: 'a.mp3', levels: { one: { image: 'p.png', music: '../x', skip: ' Teaches power. ' }, three: { skip: 5 }, 'bad id': { image: 'q.png' }, two: 'x' } });
    expect(m).toEqual({ epilogue: ['The end.'], music: 'a.mp3', levels: { one: { image: 'p.png', skip: 'Teaches power.' } } });
    expect(parseCampaignMedia({})).toEqual({ epilogue: [], levels: {} });
  });

  it('reports problems for the validators, and none for absent fields', () => {
    expect(mediaProblems({})).toEqual([]);
    expect(mediaProblems({ epilogue: ['x'], music: '', levels: { a: { image: 'p.png', music: '' } } })).toEqual([]);
    expect(mediaProblems({ epilogue: 'x', music: '../m', levels: { a: { image: '../p.png' } } })).toHaveLength(3);
    expect(mediaProblems({ levels: { a: { skip: 5 }, b: { skip: 'x'.repeat(201) }, c: { skip: 'Fine.' } } })).toHaveLength(2);
    expect(mediaProblems({ levels: [] })).toHaveLength(1);
  });

  it('picks the level track, then the campaign track, ignoring unknown ids', () => {
    const known = ['a.mp3', 'b.mp3'];
    expect(pickMusic(known, 'b.mp3', 'a.mp3')).toBe('b.mp3');
    expect(pickMusic(known, 'zzz', 'a.mp3')).toBe('a.mp3');
    expect(pickMusic(known, undefined, 'zzz')).toBeUndefined();
  });

  it('accepts only same-origin portrait references', () => {
    expect(cleanPortrait('mara.png')).toBe('mara.png');
    for (const bad of ['http://x/a.png', 'https://x/a.png', '//x/a.png', 'javascript:alert(1)', 'data:image/png;base64,AA', '../a.png', 'a/b.png', 'a.svg', 'a.png?x=1', 'plain', '', 4, undefined, 'a'.repeat(120) + '.png']) expect(cleanPortrait(bad)).toBeUndefined();
  });
});
