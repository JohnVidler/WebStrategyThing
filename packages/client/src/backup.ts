/*
 * The player's backup: everything this browser keeps about them, as one zip (Player screen). The designs inside are
 * ordinary design files, so each can also be uploaded in the Designer on its own.
 *
 * Restoring replaces what the file holds and leaves everything else alone. The file is untrusted: each part is checked
 * before anything is written, and only the storage keys named here are ever touched.
 */
import { parseDesignFile } from '@wst/engine';
import { CAMPAIGN_STORE_PREFIX, campaignStore, LIBRARY_STORE, readStoreText, STORE_CAPS, writeStoreText, type DesignStoreSpec } from './designStores';
import { codeToKey, getPlayerKey, keyToCode, savePlayerKey } from './playerKey';
import { getSavedPlayerName, NAME_MAX, setPlayerName } from './playerName';
import { GAME_VERSION } from './version';
import { readZip, writeZip, ZipError } from './zip';

const FORMAT = 'wst-player-backup';
const VERSION = 1;

const MANIFEST = 'player.json';
const CODE = 'player-code.txt';
const PROGRESS = 'campaign-progress.json';
const HISTORY = 'program-history.json';
const SETTINGS = 'settings.json';
const LIBRARY = 'designs/library.json';
const CAMPAIGN_FILE = /^designs\/campaign-([A-Za-z0-9_-]{1,40})\.json$/;

const PROGRESS_KEY = 'wst-campaigns';
const HISTORY_KEY = 'wst-program-history-2';

/** The settings and screen choices that travel with the player. Add a new one here. */
export const SETTING_KEYS = [
  'wst-controls',
  'wst-sfx',
  'wst-music',
  'wst-reduce-motion',
  'wst-full-screen-flashes',
  'wst-light-flicker',
  'wst-weather-detail',
  'wst-menu-background',
  'wst-show-alpha-maps',
  'wst.minimap.sight',
  'wst.minimap.radar',
  'wst-code-mode',
  'wst-designer-tab',
  'wst-designer-library',
  'wst-flow-palette',
  'wst-flow-variables',
] as const;

/** A restore never turns flashing or motion back on where this browser has it off. */
const PROTECTIVE: Readonly<Record<string, string>> = { 'wst-reduce-motion': '1', 'wst-full-screen-flashes': '0', 'wst-light-flicker': '0' };

const MAX_SETTING = 20_000;
const MAX_SAVED = 1_500_000;

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string): boolean => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

function campaignIds(): string[] {
  const ids: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      // A store's own safety copy (`-backup`) is not a campaign.
      if (key?.startsWith(CAMPAIGN_STORE_PREFIX) && !key.endsWith('-backup')) ids.push(key.slice(CAMPAIGN_STORE_PREFIX.length));
    }
  } catch {
    // storage unavailable: nothing saved
  }
  return ids.sort();
}

const README = `Digital Chaos player file

To restore it, open the game, choose Player, then "Restore from a file" and pick this zip.
The files in designs/ can also be uploaded one at a time in the Designer.

Keep this file private: if it holds player-code.txt, anyone with it can play as you.
`;

/** The files that go in the zip. */
export function backupFiles(now = new Date()): Map<string, string> {
  const files = new Map<string, string>();
  files.set('README.txt', README);
  files.set(MANIFEST, JSON.stringify({ format: FORMAT, version: VERSION, savedAt: now.toISOString(), game: GAME_VERSION, name: getSavedPlayerName() ?? undefined }, null, 2));
  const key = getPlayerKey();
  if (key) files.set(CODE, `${keyToCode(key)}\n`);
  const library = readStoreText(LIBRARY_STORE);
  if (library) files.set(LIBRARY, library);
  for (const id of campaignIds()) {
    const text = readStoreText(campaignStore(id));
    if (text) files.set(`designs/campaign-${id}.json`, text);
  }
  const progress = read(PROGRESS_KEY);
  if (progress) files.set(PROGRESS, progress);
  const history = read(HISTORY_KEY);
  if (history) files.set(HISTORY, history);
  const settings: Record<string, string> = {};
  for (const k of SETTING_KEYS) {
    const v = read(k);
    if (v !== null) settings[k] = v;
  }
  if (Object.keys(settings).length) files.set(SETTINGS, JSON.stringify(settings, null, 2));
  return files;
}

export const makeBackup = (now = new Date()): Promise<Uint8Array> => writeZip(backupFiles(now), now);

export const backupName = (now = new Date()): string => `digital-chaos-player-${now.toISOString().slice(0, 10)}.zip`;

/** A backup that has been read and checked, ready to be shown to the player and applied. */
export interface Backup {
  readonly savedAt?: Date;
  readonly name?: string;
  /** The player key (not the typed code). */
  readonly key?: string;
  readonly designs: readonly { readonly store: DesignStoreSpec; readonly text: string; readonly count: number }[];
  readonly progress?: string;
  readonly history?: string;
  readonly settings: Readonly<Record<string, string>>;
  /** Parts of the file that could not be read, in plain words. */
  readonly skipped: readonly string[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Throws `ZipError` when the file is not a backup of ours. A part that is broken is left out and named in `skipped`. */
export async function readBackup(bytes: Uint8Array): Promise<Backup> {
  const all = await readZip(bytes);
  // Someone who unpacked and zipped it again may have put everything in a folder.
  const found = [...all.keys()].find((p) => (p === MANIFEST || p.endsWith(`/${MANIFEST}`)) && !p.startsWith('__MACOSX/'));
  const root = found?.slice(0, -MANIFEST.length) ?? '';
  const files = new Map([...all].filter(([p]) => p.startsWith(root)).map(([p, text]) => [p.slice(root.length), text]));
  const manifest = parse(files.get(MANIFEST) ?? '');
  if (!isObject(manifest) || manifest.format !== FORMAT) throw new ZipError('it is not a Digital Chaos player file');
  if (typeof manifest.version !== 'number' || manifest.version > VERSION) throw new ZipError('it was made by a newer version of the game');

  const skipped: string[] = [];
  const designs: Backup['designs'][number][] = [];
  for (const [path, text] of files) {
    const campaign = CAMPAIGN_FILE.exec(path)?.[1];
    const store = path === LIBRARY ? LIBRARY_STORE : campaign && !campaign.endsWith('-backup') ? campaignStore(campaign) : undefined;
    if (!store) continue;
    try {
      if (text.length > STORE_CAPS[store.kind]) throw new Error('too big');
      designs.push({ store, text, count: parseDesignFile(JSON.parse(text)).classes.length });
    } catch {
      skipped.push(store.kind === 'library' ? 'your designs' : `the designs for the “${store.campaign}” campaign`);
    }
  }

  let key: string | undefined;
  const code = files.get(CODE);
  if (code !== undefined) {
    key = codeToKey(code);
    if (!key) skipped.push('the player code');
  }

  const object = (path: string, what: string): string | undefined => {
    const text = files.get(path);
    if (text === undefined) return undefined;
    if (text.length <= MAX_SAVED && isObject(parse(text))) return text;
    skipped.push(what);
    return undefined;
  };

  const settings: Record<string, string> = {};
  const saved = object(SETTINGS, 'your settings');
  if (saved) {
    const values = parse(saved) as Record<string, unknown>;
    for (const k of SETTING_KEYS) {
      const v = values[k];
      if (typeof v === 'string' && v.length <= MAX_SETTING) settings[k] = v;
    }
  }

  const savedAt = typeof manifest.savedAt === 'string' ? new Date(manifest.savedAt) : undefined;
  return {
    savedAt: savedAt && !Number.isNaN(savedAt.getTime()) ? savedAt : undefined,
    name: typeof manifest.name === 'string' ? manifest.name.trim().slice(0, NAME_MAX) || undefined : undefined,
    key,
    designs,
    progress: object(PROGRESS, 'your campaign progress'),
    history: object(HISTORY, 'your program history'),
    settings,
    skipped,
  };
}

/** Writes a checked backup into this browser. Returns what the browser would not save, in plain words. Reload afterwards: settings are cached. */
export function applyBackup(backup: Backup): string[] {
  const failed: string[] = [];
  if (backup.name) setPlayerName(backup.name);
  if (backup.key && !savePlayerKey(backup.key)) failed.push('the player code');
  for (const d of backup.designs) if (!writeStoreText(d.store, d.text).ok) failed.push(d.store.kind === 'library' ? 'your designs' : `the designs for the “${d.store.campaign}” campaign`);
  if (backup.progress && !write(PROGRESS_KEY, backup.progress)) failed.push('your campaign progress');
  if (backup.history && !write(HISTORY_KEY, backup.history)) failed.push('your program history');
  let settingsFailed = false;
  for (const [k, v] of Object.entries(backup.settings)) {
    if (PROTECTIVE[k] !== undefined && read(k) === PROTECTIVE[k]) continue;
    if (!write(k, v)) settingsFailed = true;
  }
  if (settingsFailed) failed.push('some settings');
  return failed;
}
