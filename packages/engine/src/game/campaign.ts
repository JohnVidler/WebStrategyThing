import type { TerrainLayout } from './terrain';

/** What the player reads before a level starts. */
export interface Briefing {
  readonly title: string;
  readonly story: readonly string[];
  readonly objectives: readonly string[];
  readonly tips: readonly string[];
  /** An image file name (see `isImageName`) in the campaign's `images/` folder, shown above the briefing text. */
  readonly image?: string;
}

/** An image file name: letters, digits, `_` and `-`, then `.png`, `.jpg`, `.jpeg` or `.webp`. No folders, no dots but the last (so no `..`). */
export const IMAGE_NAME = /^[A-Za-z0-9_-]{1,60}\.(png|jpe?g|webp)$/i;
export const isImageName = (v: unknown): v is string => typeof v === 'string' && IMAGE_NAME.test(v);

/** A music track id: the track's file name in the client's music manifest. Only the shape is checked here; a client ignores ids it does not know. */
export const isMusicId = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 80 && !/[\\/\u0000-\u001f]/.test(v) && !v.startsWith('.');

/** What a campaign shows after its last level is won. */
export interface CampaignEnding {
  readonly title: string;
  /** At most `ENDING_CAPS.paragraphs` paragraphs of `ENDING_CAPS.paragraph` characters (typed out like a briefing, so the script tags work). */
  readonly story: readonly string[];
  readonly image?: string;
}

export const ENDING_CAPS = { title: 80, paragraphs: 12, paragraph: 1000 } as const;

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
  /** The part limits and starter classes of the player in this level (absent: none), so the briefing can say which saved designs the mission allows. */
  readonly limits?: { readonly chassis?: readonly string[]; readonly modules?: readonly string[]; readonly starters?: readonly string[] };
  /** Names of the level's own classes the player owns (a saved design with such a name is not used). Names only: programs stay on the server. */
  readonly missionClasses?: readonly string[];
}

/** `GET /api/v1/campaigns`: every campaign in order, with its levels in play order. */
export interface CampaignInfo {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly story: readonly string[];
  /** A track (file name) of the client's music manifest that plays while the campaign is on screen; clients ignore an unknown one. */
  readonly music?: string;
  /** A banner image file name in the campaign's `images/` folder. */
  readonly image?: string;
  readonly ending?: CampaignEnding;
  readonly levels: readonly CampaignLevelInfo[];
}

/** Level ids are file names; campaign ids are folder names. */
export const CAMPAIGN_ID = /^[A-Za-z0-9_-]{1,40}$/;
