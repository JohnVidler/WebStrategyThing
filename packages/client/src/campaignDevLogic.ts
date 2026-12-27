/**
 * Pure logic of the campaign dev panels (dev builds only; imported through `campaignDevPanel.ts`, itself loaded by a dynamic
 * `import()` behind `devMode()`): progress edits, sample campaigns for the end screen and sample levels for the briefing.
 */
import type { CampaignInfo, CampaignLevelInfo } from '@wst/engine';
import { NPC_SAMPLE } from './npcSample';
import type { Progress } from './campaignProgress';

export type LevelMark = 'done' | 'open' | 'locked' | 'skipped';

/** Progress with level `id` set done (won and open), open (startable, not won), skipped (open, and passed over) or locked (none of these); `ended` and `last` are kept, except that `last` goes when its level is no longer won. */
export function markLevel(p: Progress, order: readonly string[], id: string, mark: LevelMark): Progress {
  if (!order.includes(id)) return p;
  const without = (ids: readonly string[]) => ids.filter((x) => x !== id);
  const done = mark === 'done' ? order.filter((x) => x === id || p.done.includes(x)) : without(p.done);
  const open = mark === 'locked' ? without(p.open) : order.filter((x) => x === id || p.open.includes(x));
  const last = mark === 'done' ? id : p.last === id ? done[done.length - 1] : p.last;
  const skipped = mark === 'skipped' ? order.filter((x) => x === id || p.skipped?.includes(x)) : without(p.skipped ?? []);
  return { done, open, ended: p.ended, ...(last && { last }), ...(skipped.length && { skipped }) };
}

export const withEnded = (p: Progress, ended: boolean): Progress => ({ ...p, ended });

export interface EndOptions {
  readonly epilogue: boolean;
  readonly music: boolean;
}

/** The campaign as the end screen should see it: with or without an epilogue, with or without a music track (`track` is a known id). */
export function sampleEnd(c: CampaignInfo, o: EndOptions, track: string | undefined): CampaignInfo {
  const { epilogue: _e, music: _m, ...rest } = c;
  return { ...rest, ...(o.epilogue && { epilogue: c.epilogue?.length ? c.epilogue : ['Sample epilogue. The last base is quiet, and the long road is behind you.', 'A second paragraph, to see how the screen sets them.'] }), ...(o.music && (c.music ?? track) && { music: c.music ?? track }) };
}

export interface BriefingOptions {
  readonly image: boolean;
  readonly music: boolean;
  readonly npc: boolean;
}

/** A small picture (a data URI, so no file is needed) for trying a briefing image. */
export const SAMPLE_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="200" viewBox="0 0 480 200"><rect width="480" height="200" fill="#1b2430"/><circle cx="360" cy="70" r="40" fill="#4ea1ff"/><path d="M0 200 L120 100 L200 160 L320 80 L480 200 Z" fill="#2a313c"/></svg>')}`;

/** What the briefing screen shows for a level in a dev preview: the level without or with an image and music track, and the story (the NPC sample replaces it). */
export function sampleBriefing(level: CampaignLevelInfo, o: BriefingOptions, track: string | undefined): { level: CampaignLevelInfo; story: readonly string[]; image: string | undefined } {
  const { music: _m, image: _i, ...rest } = level;
  return {
    level: { ...rest, ...(o.music && (level.music ?? track) && { music: level.music ?? track }) },
    story: o.npc ? NPC_SAMPLE.split('\n\n') : level.briefing.story,
    image: o.image ? SAMPLE_IMAGE : undefined,
  };
}
