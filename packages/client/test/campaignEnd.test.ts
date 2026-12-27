import { describe, expect, it } from 'vitest';
import type { CampaignInfo } from '@wst/engine';
import { campaignImageUrl, endScreen, levelMusic } from '../src/campaignEnd';
import { campaignProblems, epilogueOf, levelMediaOf, limitLines, parseCampaignText, withMedia } from '../src/leveleditor/campaignEdit';

const camp = (extra: Partial<CampaignInfo> = {}): CampaignInfo => ({ id: 'c', name: 'Camp', summary: '', story: [], levels: [{ id: 'a' }, { id: 'b' }] as never, ...extra });

describe('end screen and media helpers', () => {
  it('uses the epilogue, or a closing line, and counts levels', () => {
    expect(endScreen(camp({ epilogue: ['Done.', 'Peace.'] })).paragraphs).toEqual(['Done.', 'Peace.']);
    expect(endScreen(camp()).paragraphs).toEqual(['You have completed Camp.']);
    expect(endScreen(camp()).stats).toEqual(['2 levels completed']);
    expect(endScreen(camp(), 1).stats).toEqual(['1 of 2 levels completed']);
  });
  it('escapes names in image addresses and picks music by id', () => {
    expect(campaignImageUrl('/api/v1', 'c', 'my pic.png')).toBe('/api/v1/campaigns/c/images/my%20pic.png');
    expect(levelMusic(['x', 'y'], { music: 'x' }, { music: 'y' })).toBe('y');
    expect(levelMusic(['x'], { music: 'x' }, { music: 'nope' })).toBe('x');
    expect(levelMusic([], { music: 'x' })).toBeUndefined();
  });
  it('lists the campaign-wide limits for the read-only pane, skipping anything malformed', () => {
    expect(limitLines(parseCampaignText('{"name":"A","maps":[]}')!)).toEqual([]);
    expect(limitLines(parseCampaignText('{"limits":[1]}')!)).toEqual([]);
    const c = parseCampaignText('{"limits":{"chassis":["a","b"],"modules":[],"counts":{"laser":2,"bad":"x"},"designs":5,"starters":[3]}}')!;
    expect(limitLines(c)).toEqual(['Chassis and frames allowed: a, b', 'Modules allowed: none', 'Starter classes allowed: none', 'At most per design: laser 2', 'Designs the player may hold: 5']);
  });
  it('edits media fields in campaign.json, dropping empties and keeping the rest', () => {
    const c = parseCampaignText('{"name":"A","maps":["a"],"extra":1,"epilogue":["E"],"levels":{"a":{"image":"p.png"}}}')!;
    expect(epilogueOf(c)).toEqual(['E']);
    expect(levelMediaOf(c, 'a')).toEqual({ image: 'p.png' });
    const out = withMedia(c, { epilogue: [], music: 'm.mp3', levels: { a: { image: '', music: '' }, b: { music: 't.mp3' } } });
    expect(out.epilogue).toBeUndefined();
    expect(out).toMatchObject({ extra: 1, music: 'm.mp3', levels: { b: { music: 't.mp3' } } });
    expect(out.levels).not.toHaveProperty('a');
    expect(campaignProblems({ ...c, music: '../x' }, ['a'])).toHaveLength(1);
    // The skip sentence has no field in the pane, and survives an edit.
    expect(withMedia(c, { epilogue: [], music: '', levels: { a: { ...levelMediaOf({ ...c, levels: { a: { skip: 'S.' } } }, 'a'), image: '' } } }).levels).toEqual({ a: { skip: 'S.' } });
  });
});
