import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignInfo } from '@wst/engine';
import { campaignImageUrl, endingView, imageHtml, isCampaignComplete, mayShowEnding } from '../src/campaignEnding';
import { completeLevel, completedLevels } from '../src/campaignProgress';
import { musicCandidates } from '../src/musicChoice';

const level = (id: string) => ({ id, name: id, description: '', briefing: { title: id, story: [], objectives: [], tips: [] }, width: 8, height: 8, layout: 'open' as const });
const campaign = (extra: Partial<CampaignInfo> = {}): CampaignInfo => ({ id: 'c1', name: 'First Steps', summary: '', story: [], levels: [level('a'), level('b'), level('c')], ...extra });

const store: Record<string, string> = {};
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k] });
});

describe('campaign pictures', () => {
  it('build a URL only from a plain image file name', () => {
    expect(campaignImageUrl('/api/v1', 'c1', 'banner.png')).toBe('/api/v1/campaigns/c1/images/banner.png');
    expect(campaignImageUrl('/api/v1', 'c1', 'My_pic-2.JPEG')).toBe('/api/v1/campaigns/c1/images/My_pic-2.JPEG');
    for (const bad of ['../x.png', 'a/b.png', 'a\\b.png', 'x.gif', 'x.png.exe', '.png', 'a..b.png', '', undefined, 'x.svg', '%2e%2e.png'] as const) expect(campaignImageUrl('/api/v1', 'c1', bad)).toBeUndefined();
    expect(campaignImageUrl('/api/v1', '../c', 'x.png')).toBeUndefined();
  });

  it('draw a lazy, sized image with alt text, and nothing for a bad name', () => {
    const html = imageHtml('/api/v1', 'c1', 'x.webp', 'The "gate" <b>');
    expect(html).toContain('class="camp-image"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('alt="The &quot;gate&quot; &lt;b&gt;"');
    expect(imageHtml('/api/v1', 'c1', '../x.png', 'x')).toBe('');
  });
});

describe('the ending screen', () => {
  it('shows only once every level is complete', () => {
    const c = campaign();
    expect(isCampaignComplete(0, 0)).toBe(false);
    completeLevel('c1', 0);
    expect(mayShowEnding(c, completedLevels('c1'))).toBe(false);
    completeLevel('c1', 1);
    expect(mayShowEnding(c, completedLevels('c1'))).toBe(false); // after a middle level there is a next mission instead
    completeLevel('c1', 2);
    expect(mayShowEnding(c, completedLevels('c1'))).toBe(true); // the last win
    completeLevel('c1', 0); // replaying an earlier level never un-completes it
    expect(mayShowEnding(c, completedLevels('c1'))).toBe(true);
  });

  it('uses the campaign ending when it has one', () => {
    const v = endingView(campaign({ ending: { title: 'The End', story: ['One', 'Two'], image: 'end.jpg' } }));
    expect(v).toMatchObject({ title: 'The End', story: ['One', 'Two'], image: 'end.jpg', summary: '3 of 3 levels completed' });
  });

  it('falls back to a short default when there is no ending', () => {
    const v = endingView(campaign());
    expect(v.title).toBe('Campaign complete');
    expect(v.story).toHaveLength(1);
    expect(v.story[0]).toContain('First Steps');
    expect(v.image).toBeUndefined();
    expect(endingView(campaign({ ending: { title: '', story: [] } })).story[0]).toContain('First Steps');
    expect(endingView({ ...campaign(), levels: [level('a')] }).summary).toBe('1 of 1 level completed');
  });
});

describe('campaign music', () => {
  const tracks = [
    { file: 'calm.mp3', tags: ['idle', 'menu'] },
    { file: 'battle.mp3', tags: ['combat'] },
    { file: 'theme.ogg', tags: [] as string[] },
  ];
  it('plays the campaign track when set and known, whatever the context', () => {
    expect(musicCandidates(tracks, 'combat', 'theme.ogg').map((t) => t.file)).toEqual(['theme.ogg']);
    expect(musicCandidates(tracks, 'menu', 'theme.ogg').map((t) => t.file)).toEqual(['theme.ogg']);
  });
  it('ignores an unknown id and goes back to the usual choice when unset', () => {
    expect(musicCandidates(tracks, 'combat', 'missing.mp3').map((t) => t.file)).toEqual(['battle.mp3']);
    expect(musicCandidates(tracks, 'combat').map((t) => t.file)).toEqual(['battle.mp3']);
    expect(musicCandidates(tracks, 'menu', undefined).map((t) => t.file)).toEqual(['calm.mp3']);
  });
});
