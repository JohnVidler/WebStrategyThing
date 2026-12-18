/** Pure helpers for the end-of-campaign screen and the campaign media (images, music); no DOM, so they are tested directly. */
import { pickMusic, type CampaignInfo, type CampaignLevelInfo } from '@wst/engine';

/** Address of a briefing image (served from the campaign's `images/` folder). */
export const campaignImageUrl = (apiBase: string, campaign: string, name: string): string => `${apiBase}/campaigns/${encodeURIComponent(campaign)}/images/${encodeURIComponent(name)}`;

export interface EndScreen {
  /** The epilogue paragraphs, or a plain closing line when the campaign has none. */
  readonly paragraphs: readonly string[];
  /** The facts shown under the story (all that is known client-side: the levels played). */
  readonly stats: readonly string[];
}

/** `completed` is how many levels the player won; a campaign with branches may be finished having played fewer than it has (the default is all of them). */
export function endScreen(c: CampaignInfo, completed: number = c.levels.length): EndScreen {
  const paragraphs = c.epilogue?.length ? c.epilogue : [`You have completed ${c.name}.`];
  const of = completed < c.levels.length ? ` of ${c.levels.length}` : '';
  return { paragraphs, stats: [`${completed}${of} ${c.levels.length === 1 ? 'level' : 'levels'} completed`] };
}

/** The track id for a campaign level (its own, else the campaign's), or undefined for the usual music. `known` are the ids the music player has. */
export const levelMusic = (known: readonly string[], c: Pick<CampaignInfo, 'music'>, level?: Pick<CampaignLevelInfo, 'music'>): string | undefined => pickMusic(known, level?.music, c.music);
