/**
 * The optional media fields of campaign.json (epilogue text, music, briefing images), checked in one place for the server,
 * the editor and tests. Names only ever refer to a file inside the campaign's `images/` folder or to a music track id;
 * anything that does not match the patterns is dropped, so no path can climb out of its folder.
 */

export const MEDIA_LIMITS = { epilogueLines: 20, epilogueLine: 2000, nameLength: 100, skip: 200 } as const;

/** A briefing image: a plain file name (no folders) of a web image type. */
export const IMAGE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9_. -]{0,98}\.(png|jpg|jpeg|webp)$/i;
/** A music track id is the file name the server lists (`GET /music`). Plain names only. */
export const MUSIC_ID = /^[A-Za-z0-9_-][A-Za-z0-9_. ()-]{0,98}$/;

export const cleanImageName = (v: unknown): string | undefined => (typeof v === 'string' && IMAGE_NAME.test(v) && !v.includes('..') ? v : undefined);
export const cleanMusicId = (v: unknown): string | undefined => (typeof v === 'string' && MUSIC_ID.test(v) && !v.includes('..') ? v : undefined);

/**
 * Portraits of NPCs (comms and briefing speakers). A level file is untrusted, so a portrait is never a URL: it is either a
 * plain image file name in the campaign's `images/` folder (shown through the campaign images route) or an id from
 * `ENGINE_PORTRAITS`, the pictures the game ships. Anything else (http(s) addresses, paths, data URIs) is rejected.
 */
export const ENGINE_PORTRAITS: readonly string[] = [];
export const PORTRAIT_MAX = 100;

/** The portrait reference if it is safe, else undefined. */
export const cleanPortrait = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length <= PORTRAIT_MAX && (ENGINE_PORTRAITS.includes(v) || (IMAGE_NAME.test(v) && !v.includes('..'))) ? v : undefined;

/** True when the reference names a shipped picture (not a campaign image). */
export const isEnginePortrait = (v: string): boolean => ENGINE_PORTRAITS.includes(v);

export interface LevelMedia {
  readonly image?: string;
  readonly music?: string;
  /** What skipping the level misses, in a sentence. */
  readonly skip?: string;
}

export interface CampaignMedia {
  readonly epilogue: readonly string[];
  readonly music?: string;
  /** By level id. */
  readonly levels: Readonly<Record<string, LevelMedia>>;
}

/** What campaign.json says about media (`epilogue`, `music`, and `levels: { "<level id>": { image, music, skip } }`); invalid parts are left out. */
export function parseCampaignMedia(json: Record<string, unknown>): CampaignMedia {
  const epilogue = Array.isArray(json.epilogue)
    ? json.epilogue.filter((l): l is string => typeof l === 'string').map((l) => l.trim().slice(0, MEDIA_LIMITS.epilogueLine)).filter(Boolean).slice(0, MEDIA_LIMITS.epilogueLines)
    : [];
  const levels: Record<string, LevelMedia> = {};
  const raw = json.levels;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [id, v] of Object.entries(raw as Record<string, unknown>).slice(0, 200)) {
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !v || typeof v !== 'object') continue;
      const image = cleanImageName((v as Record<string, unknown>).image);
      const music = cleanMusicId((v as Record<string, unknown>).music);
      const said = (v as Record<string, unknown>).skip;
      const skip = typeof said === 'string' ? said.trim().slice(0, MEDIA_LIMITS.skip) : '';
      if (image || music || skip) levels[id] = { ...(image && { image }), ...(music && { music }), ...(skip && { skip }) };
    }
  }
  const music = cleanMusicId(json.music);
  return { epilogue, ...(music && { music }), levels };
}

/** Problems with the media fields of a campaign.json, for the validators (empty when fine; absent fields are fine). */
export function mediaProblems(json: Record<string, unknown>): string[] {
  const out: string[] = [];
  const e = json.epilogue;
  if (e !== undefined && (!Array.isArray(e) || e.length > MEDIA_LIMITS.epilogueLines || e.some((l) => typeof l !== 'string' || l.length > MEDIA_LIMITS.epilogueLine))) out.push(`epilogue must be at most ${MEDIA_LIMITS.epilogueLines} paragraphs of at most ${MEDIA_LIMITS.epilogueLine} characters`);
  if (json.music !== undefined && json.music !== '' && !cleanMusicId(json.music)) out.push('music must be a track id (a file name, no folders)');
  const l = json.levels;
  if (l !== undefined) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) out.push('levels must be an object keyed by level id');
    else
      for (const [id, v] of Object.entries(l as Record<string, unknown>)) {
        const m = v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined;
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || !m) out.push(`levels."${id}" is not valid`);
        else {
          if (m.image !== undefined && m.image !== '' && !cleanImageName(m.image)) out.push(`levels."${id}".image must be a png, jpg or webp file name in the images folder`);
          if (m.music !== undefined && m.music !== '' && !cleanMusicId(m.music)) out.push(`levels."${id}".music must be a track id`);
          if (m.skip !== undefined && (typeof m.skip !== 'string' || m.skip.length > MEDIA_LIMITS.skip)) out.push(`levels."${id}".skip must be a text of up to ${MEDIA_LIMITS.skip} characters`);
        }
      }
  }
  return out;
}

/** Which music applies on entering a level: the level's own, else the campaign's; undefined means the usual menu music. Unknown ids are ignored (`known` are the tracks the server lists). */
export function pickMusic(known: readonly string[], level?: string, campaign?: string): string | undefined {
  for (const id of [level, campaign]) if (id && known.includes(id)) return id;
  return undefined;
}
