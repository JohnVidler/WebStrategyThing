/** The pure parts of a campaign's pictures and ending screen (no DOM, so they are tested directly). */
import { isImageName, type CampaignInfo } from '@wst/engine';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The address of a campaign picture, or undefined when the name is not a plain image file name (so a URL is only ever built from a checked name). */
export function campaignImageUrl(apiBase: string, campaign: string, name: string | undefined): string | undefined {
  if (!isImageName(name) || !/^[A-Za-z0-9_-]{1,40}$/.test(campaign)) return undefined;
  return `${apiBase}/campaigns/${encodeURIComponent(campaign)}/images/${encodeURIComponent(name)}`;
}

/** A picture block, sized by CSS (`.camp-image`, 16:9) so the page does not jump when it arrives; empty when there is no valid image. Call `hideBrokenImages` after inserting it. */
export function imageHtml(apiBase: string, campaign: string, name: string | undefined, alt: string): string {
  const url = campaignImageUrl(apiBase, campaign, name);
  return url ? `<img class="camp-image" src="${esc(url)}" alt="${esc(alt)}" loading="lazy" decoding="async" />` : '';
}

/** A picture that fails to load is hidden, not left as a broken icon. */
export function hideBrokenImages(root: ParentNode): void {
  root.querySelectorAll<HTMLImageElement>('img.camp-image').forEach((img) => {
    img.onerror = () => (img.hidden = true);
  });
}

/** True once every level of the campaign has been completed. */
export const isCampaignComplete = (done: number, levels: number): boolean => levels > 0 && done >= levels;

export interface EndingView {
  readonly title: string;
  readonly story: readonly string[];
  readonly image: string | undefined;
  readonly summary: string;
}

/** What the "Campaign complete" screen shows: the campaign's ending, or a short default one when it has none. */
export function endingView(c: CampaignInfo): EndingView {
  const e = c.ending;
  const n = c.levels.length;
  return {
    title: e?.title || 'Campaign complete',
    story: e?.story.length ? e.story : [`You have completed ${c.name}. Well done, commander.`],
    image: e?.image,
    summary: `${n} of ${n} level${n === 1 ? '' : 's'} completed`,
  };
}

/** Whether the ending may be shown for a campaign: only once all its levels are done (the screen is reached after the last win, or from "Watch the ending"). */
export const mayShowEnding = (c: CampaignInfo, done: number): boolean => isCampaignComplete(done, c.levels.length);
