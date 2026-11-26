/** What the background music should suit. */
export type MusicContext = 'menu' | 'idle' | 'combat';

/**
 * The tracks that may play now (no DOM, so it is tested directly): the campaign's own track when the manifest has it,
 * else those tagged for the context, else the idle ones (when nothing carries the tag, e.g. no combat tracks).
 */
export function musicCandidates<T extends { file: string; tags: readonly string[] }>(tracks: readonly T[], context: MusicContext, campaignFile?: string): T[] {
  const own = campaignFile === undefined ? undefined : tracks.find((t) => t.file === campaignFile);
  if (own) return [own];
  const fit = tracks.filter((t) => t.tags.includes(context));
  return fit.length ? fit : tracks.filter((t) => t.tags.includes('idle'));
}
