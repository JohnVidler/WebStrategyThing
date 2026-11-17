import { CAMPAIGN_ID, serialiseLevel, type LevelDoc } from '@wst/engine';
import { readLevelText, type LevelRef, type LevelStore, type OpenedLevel } from './store';

/**
 * The level store for dev builds: the repo's `campaigns/` folder through the server's dev-only endpoints
 * (`server/src/devLevels.ts`, only present when the server runs with WST_DEV_TOOLS=1). A level's id here is `<campaign>/<level>`.
 *
 * Every write names the hash of the file as this store last read or wrote it (`baseHash`). If the file has changed since, the server
 * answers 409 and `save` rejects with a `SaveConflict`; the editor then offers "reload theirs" (`open` again) or "overwrite"
 * (`overwrite`, which retries against the newest hash). Nothing here ever overwrites silently.
 */

/** Campaign and level ids: the same rule the server and the campaign loader apply. */
export const isLevelId = (text: string): boolean => CAMPAIGN_ID.test(text);

/** `<campaign>/<level>` split into its two valid ids, or undefined. */
export function splitRef(ref: string): { campaign: string; level: string } | undefined {
  const parts = ref.split('/');
  return parts.length === 2 && isLevelId(parts[0]) && isLevelId(parts[1]) ? { campaign: parts[0], level: parts[1] } : undefined;
}

/** A name for a new level's id: lower case, anything but letters, digits and dashes turned into dashes, at most 40 characters; '' if nothing is left. */
export const levelIdFromName = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');

/** What is wrong with a level id chosen in Save as (or undefined when it is fine). `existing` are the ids already in that campaign. */
export function validateNewLevelId(id: string, existing: readonly string[]): string | undefined {
  if (!id) return 'Give the level an id.';
  if (!isLevelId(id)) return 'A level id uses letters, digits, - and _ (up to 40), with no spaces or slashes.';
  if (existing.includes(id)) return `There is already a level "${id}" in that campaign. Pick another id, or open it and use Save.`;
  return undefined;
}

export interface DevLevelEntry {
  readonly id: string;
  /** The level's own name, or null when its file is missing or unreadable. */
  readonly name: string | null;
  /** Whether the campaign's `campaign.json` lists it (a level that is not listed is not played). */
  readonly listed: boolean;
  readonly exists: boolean;
}

export interface DevCampaign {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly levels: DevLevelEntry[];
}

/** The file changed on the server since it was opened here. `currentHash` is null when it has gone. */
export class SaveConflict extends Error {
  constructor(
    message: string,
    readonly currentHash: string | null,
  ) {
    super(message);
    this.name = 'SaveConflict';
  }
}

type Fetch = (input: string, init?: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

export class DevServerStore implements LevelStore {
  readonly label = 'Campaigns folder';
  /** Hash of each level's file as last read or written here. */
  private readonly hashes = new Map<string, string>();

  /** `apiBase` is the server's API root (`<origin>/api/v1`). */
  constructor(
    readonly apiBase: string,
    private readonly fetcher: Fetch = (input, init) => fetch(input, init),
  ) {}

  /** Makes the next save of `id` check against `hash` (a restored draft keeps the hash of the file it began from, so a newer file is reported, not overwritten). */
  rebase(id: string, hash: string): void {
    this.hashes.set(id, hash);
  }

  /** The hash the next save of `id` will be checked against, if it has been opened or saved. */
  hashOf(id: string): string | undefined {
    return this.hashes.get(id);
  }

  private async call(method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    let res: Awaited<ReturnType<Fetch>>;
    try {
      res = await this.fetcher(`${this.apiBase}${path}`, {
        method,
        ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
        cache: 'no-store',
      });
    } catch {
      throw new Error('The server could not be reached.');
    }
    let json: Record<string, unknown> = {};
    try {
      const parsed: unknown = await res.json();
      if (parsed && typeof parsed === 'object') json = parsed as Record<string, unknown>;
    } catch {
      // No JSON body: the status says enough.
    }
    return { status: res.status, json };
  }

  /** The message to show for a failed call. */
  private failure(status: number, json: Record<string, unknown>): Error {
    if (status === 404 && json.error === undefined) return new Error('The server has no level editor endpoints: start it with WST_DEV_TOOLS=1 (npm run dev does).');
    const errors = Array.isArray(json.errors) ? json.errors.filter((e): e is string => typeof e === 'string') : [];
    const base = typeof json.error === 'string' ? json.error : `The server answered ${status}.`;
    return new Error(errors.length ? `${base}: ${errors.join(' ')}` : base);
  }

  /** Every campaign in the folder, with its levels. */
  async campaigns(): Promise<DevCampaign[]> {
    const { status, json } = await this.call('GET', '/dev/levels');
    if (status !== 200 || !Array.isArray(json)) throw this.failure(status, json);
    return (json as unknown[]).flatMap((c): DevCampaign[] => {
      const rec = c as Partial<DevCampaign> | null;
      if (!rec || typeof rec.id !== 'string' || !Array.isArray(rec.levels)) return [];
      return [{ id: rec.id, name: typeof rec.name === 'string' ? rec.name : rec.id, summary: typeof rec.summary === 'string' ? rec.summary : '', levels: rec.levels.filter((l) => l && typeof l.id === 'string') }];
    });
  }

  async list(): Promise<LevelRef[]> {
    return (await this.campaigns()).flatMap((c) => c.levels.filter((l) => l.exists).map((l) => ({ id: `${c.id}/${l.id}`, name: l.name ?? l.id })));
  }

  async open(id: string): Promise<OpenedLevel> {
    const at = splitRef(id);
    if (!at) throw new Error(`"${id}" is not a level: use campaign/level, with letters, digits, - and _.`);
    const { status, json } = await this.call('GET', `/dev/levels/${at.campaign}/${at.level}`);
    if (status === 404 && json.error === 'No such level') throw new Error(`There is no level "${id}" in the campaigns folder.`);
    if (status === 404 && json.error === 'No such campaign') throw new Error(`There is no campaign "${at.campaign}" in the campaigns folder.`);
    if (status !== 200 || typeof json.text !== 'string' || typeof json.hash !== 'string') throw this.failure(status, json);
    const { doc, warnings } = readLevelText(json.text);
    this.hashes.set(id, json.hash);
    return { ref: { id, name: doc.meta.name }, doc, warnings };
  }

  /** The level's document, read without remembering its file hash (for looking at a level that is not the one being edited). */
  async peek(id: string): Promise<LevelDoc> {
    const at = splitRef(id);
    if (!at) throw new Error(`"${id}" is not a level.`);
    const { status, json } = await this.call('GET', `/dev/levels/${at.campaign}/${at.level}`);
    if (status !== 200 || typeof json.text !== 'string') throw this.failure(status, json);
    return readLevelText(json.text).doc;
  }

  /** Sends the in-memory document to the server for a play-test; resolves to the temporary level id to play (`?mode=campaign&test=<id>`). */
  async playTest(doc: LevelDoc, ref?: string): Promise<string> {
    const at = ref ? splitRef(ref) : undefined;
    const { status, json } = await this.call('POST', '/dev/test-levels', { text: serialiseLevel(doc), ...(at && { campaign: at.campaign, level: at.level }) });
    if (status === 201 && typeof json.id === 'string') return json.id;
    throw this.failure(status, json);
  }

  /** Writes the document over `id`, if the file is still the one that was opened. */
  async save(id: string, doc: LevelDoc): Promise<LevelRef> {
    const base = this.hashes.get(id);
    if (base === undefined) throw new Error('This level has not been opened from the server; use Save as.');
    return this.write(id, doc, base);
  }

  /** Writes the document over `id` although the file changed: `theirHash` is the server's current hash from the conflict. */
  async overwrite(id: string, doc: LevelDoc, theirHash: string): Promise<LevelRef> {
    return this.write(id, doc, theirHash);
  }

  /** Writes a new level file (the server refuses if one with that id exists). */
  async saveNew(campaign: string, level: string, doc: LevelDoc): Promise<LevelRef> {
    return this.write(`${campaign}/${level}`, doc, undefined);
  }

  /** Not supported without a place to put it: use `saveNew` (Save as). */
  async create(): Promise<LevelRef> {
    throw new Error('Choose a campaign and a level id: use Save as.');
  }

  private async write(id: string, doc: LevelDoc, baseHash: string | undefined): Promise<LevelRef> {
    const at = splitRef(id);
    if (!at) throw new Error(`"${id}" is not a valid campaign/level id.`);
    const { status, json } = await this.call('PUT', `/dev/levels/${at.campaign}/${at.level}`, { text: serialiseLevel(doc), ...(baseHash !== undefined && { baseHash }) });
    if (status === 409) {
      const current = typeof json.currentHash === 'string' ? json.currentHash : null;
      throw new SaveConflict(baseHash === undefined ? `A level "${id}" already exists.` : 'The level file changed on the server since you opened it.', current);
    }
    if (status !== 200 || typeof json.hash !== 'string') throw this.failure(status, json);
    this.hashes.set(id, json.hash);
    return { id, name: doc.meta.name };
  }

  /** Makes a campaign folder (the server refuses an id that exists). */
  async createCampaign(id: string, name: string, summary = ''): Promise<void> {
    if (!isLevelId(id)) throw new Error('A campaign id uses letters, digits, - and _ (up to 40).');
    const { status, json } = await this.call('POST', '/dev/campaigns', { id, name, summary });
    if (status === 409) throw new Error(`A campaign "${id}" already exists.`);
    if (status !== 201) throw this.failure(status, json);
  }

  /** campaign.json as stored, with the hash to send back with an edit. */
  async readCampaign(id: string): Promise<{ text: string; hash: string }> {
    if (!isLevelId(id)) throw new Error('A campaign id uses letters, digits, - and _ (up to 40).');
    const { status, json } = await this.call('GET', `/dev/campaigns/${id}`);
    if (status !== 200 || typeof json.text !== 'string' || typeof json.hash !== 'string') throw this.failure(status, json);
    return { text: json.text, hash: json.hash };
  }

  /** Writes campaign.json (`text`) if it is still the version with `baseHash`; resolves to the new hash. A stale hash rejects with a `SaveConflict`. */
  async writeCampaign(id: string, text: string, baseHash: string): Promise<string> {
    return this.campaignEdit('PUT', `/dev/campaigns/${id}`, { text, baseHash });
  }

  /** Puts the listed levels in a new order (the same levels, as the server checks). */
  async reorderLevels(id: string, maps: readonly string[], baseHash: string): Promise<string> {
    return this.campaignEdit('POST', `/dev/campaigns/${id}/reorder`, { maps, baseHash });
  }

  private async campaignEdit(method: string, path: string, body: unknown): Promise<string> {
    const { status, json } = await this.call(method, path, body);
    if (status === 409) throw new SaveConflict('campaign.json changed on the server since it was opened.', typeof json.currentHash === 'string' ? json.currentHash : null);
    if (status !== 200 || typeof json.hash !== 'string') throw this.failure(status, json);
    return json.hash;
  }

  /** Removes a level file that campaign.json no longer lists (the server refuses while it is listed). */
  async removeLevel(campaign: string, level: string): Promise<void> {
    if (!isLevelId(campaign) || !isLevelId(level)) throw new Error('Not a valid campaign or level id.');
    const { status, json } = await this.call('DELETE', `/dev/levels/${campaign}/${level}`, { confirm: `${campaign}/${level}` });
    if (status !== 200) throw this.failure(status, json);
    this.hashes.delete(`${campaign}/${level}`);
  }
}
