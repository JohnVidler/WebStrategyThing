import type { TerrainLayout } from './terrain';

/** What the player reads before a level starts. */
export interface Briefing {
  readonly title: string;
  readonly story: readonly string[];
  readonly objectives: readonly string[];
  readonly tips: readonly string[];
}

/** One level as the client sees it (the server keeps the triggers to itself). */
export interface CampaignLevelInfo {
  /** The map file's name, unique within the campaign. */
  readonly id: string;
  readonly name: string;
  /** Static text for the campaign menu; the briefing is the timed text shown before the mission. */
  readonly description: string;
  readonly briefing: Briefing;
  readonly width: number;
  readonly height: number;
  readonly layout: TerrainLayout;
  /** The player's part limits for this level (names of allowed chassis, modules and starter classes; a list left out means no limit on that), so the briefing can say which of the player's designs fit. */
  readonly limits?: { readonly chassis?: readonly string[]; readonly modules?: readonly string[]; readonly starters?: readonly string[]; readonly counts?: Readonly<Record<string, number>>; readonly designs?: number };
  /** Briefing picture: a file name served at `/campaigns/<campaign>/images/<name>` (campaign.json `levels.<id>.image`). */
  readonly image?: string;
  /** Portrait per speaker name, for the briefing's `[say Name]` tags (the level's `speakers` table). */
  readonly speakers?: Readonly<Record<string, string>>;
  /** Music track id for this level (campaign.json `levels.<id>.music`). */
  readonly music?: string;
  /** In a skippable campaign: one sentence on what the player misses by skipping this level (campaign.json `levels.<id>.skip`). */
  readonly skip?: string;
}

/** `GET /api/v1/campaigns`: every campaign in order, with its levels in play order. */
export interface CampaignInfo {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly story: readonly string[];
  /** Shown after the last level is won (campaign.json `epilogue`). */
  readonly epilogue?: readonly string[];
  /** The player may skip a level to open the next one (campaign.json `skippable`). */
  readonly skippable?: boolean;
  /** Music track id for the campaign's menus and levels (campaign.json `music`). */
  readonly music?: string;
  /** The campaign-wide part limits (campaign.json `limits`); each level's own `limits` override them key by key and its info already carries the merged result. */
  readonly limits?: CampaignLevelInfo['limits'];
  readonly levels: readonly CampaignLevelInfo[];
}

/** Level ids are file names; campaign ids are folder names. */
export const CAMPAIGN_ID = /^[A-Za-z0-9_-]{1,40}$/;
