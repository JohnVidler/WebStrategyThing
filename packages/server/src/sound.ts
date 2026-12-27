import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve } from 'node:path';
import { assetDirs, readManifest } from './manifest';

/**
 * Where the sound effect files and sound_manifest.json live: `assets/core/sound` (committed, redistributable;
 * also holds the tag entries) then `assets/licensed/sound` (not committed, see assets.lock.json). Each folder
 * has its own manifest and the sounds of all of them are served. `SOUND_DIR` names a single folder instead.
 */
export const SOUND_DIRS = process.env.SOUND_DIR ? [resolve(process.env.SOUND_DIR)] : assetDirs('sound');
const MANIFEST = 'sound_manifest.json';
const TAG = /^[a-z0-9_]+(\.[a-z0-9_]+)*$/;

const TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.opus': 'audio/ogg',
};

export interface VolumeRange {
  min: number;
  max: number;
}

/** A sound file that plays on every tag in `tags`. */
export interface SoundFile {
  /** Path inside the sound folder, with `/` separators (`voice-x/neutral/kokoro/a.mp3`, or a flat name); also the id used in the URL. */
  file: string;
  name: string;
  author: string;
  url: string;
  license: string;
  tags: string[];
  /** 0..1, default 1; or a { min, max } range the player draws from at random on each play. */
  volume: number | VolumeRange;
  /** Random pitch spread, 0.05 = up to 5% either way. */
  pitchVariance: number;
  loop: boolean;
}

/**
 * Settings and references for one tag. With `use: []` and no sounds of its own it
 * plays nothing, which is how unfilled events are listed in the manifest.
 */
export interface SoundTag {
  tag: string;
  /** Tags whose sounds this one also plays. */
  use: string[];
  /** Ignore this tag's own sounds and play only what `use` names. */
  only: boolean;
  /** Minimum gap between plays of this tag. */
  cooldownMs: number;
  /** How many of this tag may sound at once (0 = no limit). */
  maxVoices: number;
  /** Attenuated and panned by where it happens; undefined = the client's default for the tag's group. */
  positional?: boolean;
}

export interface SoundBank {
  sounds: SoundFile[];
  tags: SoundTag[];
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
/** A number, or an object with `min` and `max` (either order); anything else gives the fallback. */
export const level = (v: unknown, fallback: number): number | VolumeRange => {
  if (typeof v === 'object' && v !== null) {
    const { min, max } = v as Record<string, unknown>;
    if (typeof min === 'number' && typeof max === 'number' && Number.isFinite(min) && Number.isFinite(max)) {
      const a = num(min, 1, 0, 1);
      const b = num(max, 1, 0, 1);
      return { min: Math.min(a, b), max: Math.max(a, b) };
    }
    return fallback;
  }
  return num(v, fallback, 0, 1);
};
/**
 * `name` if it is a plain relative path that stays inside the folder it is joined to: `/` separators only, no empty,
 * `.` or `..` segment (so nothing absolute), no drive letter, backslash or NUL. Otherwise undefined.
 */
export function soundPath(name: string): string | undefined {
  if (/[\\\0]|^[a-z]:/i.test(name)) return undefined;
  return name.split('/').every((part) => part !== '' && part !== '.' && part !== '..') ? name : undefined;
}

/** A manifest's `filename` as a sound id. It may be written from the asset root ("sound/x.mp3") or with backslashes. */
const manifestPath = (filename: unknown) => soundPath(text(filename).replaceAll('\\', '/').replace(/^(\.\/)?(sound\/)?/, ''));

const tagList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string' && TAG.test(t)) : []);

/**
 * The manifest is an array of two kinds of entry: sound files (with `filename`) and
 * tag entries (with `tag`). Sound entries whose file is missing are dropped; a missing
 * manifest or folder means no sounds at all.
 */
export async function loadSounds(dirs: string | string[] = SOUND_DIRS): Promise<SoundBank> {
  const merged: SoundBank = { sounds: [], tags: [] };
  const seen = new Set<string>();
  for (const dir of Array.isArray(dirs) ? dirs : [dirs]) {
    const bank = await loadSoundsFrom(dir);
    merged.sounds.push(...bank.sounds.filter((s) => !merged.sounds.some((m) => m.file === s.file)));
    // The first folder to define a tag wins, so the licensed folder cannot override the core tag settings.
    for (const t of bank.tags) {
      if (seen.has(t.tag)) continue;
      seen.add(t.tag);
      merged.tags.push(t);
    }
  }
  return merged;
}

async function loadSoundsFrom(dir: string): Promise<SoundBank> {
  const bank: SoundBank = { sounds: [], tags: [] };
  const raw = await readManifest(dir, MANIFEST);
  for (const item of raw as Record<string, unknown>[]) {
    if (typeof item !== 'object' || item === null) continue;
    if (typeof item.tag === 'string') {
      if (!TAG.test(item.tag)) continue;
      bank.tags.push({
        tag: item.tag,
        use: tagList(item.use),
        only: item.only === true,
        cooldownMs: num(item.cooldownMs, 0, 0, 60_000),
        maxVoices: Math.floor(num(item.maxVoices, 0, 0, 64)),
        positional: typeof item.positional === 'boolean' ? item.positional : undefined,
      });
      continue;
    }
    const file = manifestPath(item.filename);
    const tags = tagList(item.tags);
    if (!file || !tags.length || !TYPES[extname(file).toLowerCase()]) continue;
    try {
      if (!(await stat(resolve(dir, file))).isFile()) continue;
    } catch {
      continue;
    }
    bank.sounds.push({
      file,
      name: text(item.name) || file,
      author: text(item.author),
      url: text(item.url),
      license: text(item.license) || text(item.License),
      tags,
      volume: level(item.volume, 1),
      pitchVariance: num(item.pitchVariance, 0, 0, 0.5),
      loop: item.loop === true,
    });
  }
  return bank;
}

/** The file names each folder's manifest lists, kept until that manifest changes (see `namedSounds`). */
const namesCache = new Map<string, { stamp: string; names: Set<string> }>();

/**
 * The sound file names `dir`'s manifest lists. A browser asks for hundreds of files in a row, so the names are kept and
 * only rebuilt when the manifest's size or modified time changes (one `stat` per request), instead of parsing the manifest
 * and checking every listed file on disk for each file served. A listed file that is missing is found when it is read.
 */
async function namedSounds(dir: string): Promise<Set<string>> {
  let stamp = '';
  try {
    const m = await stat(resolve(dir, MANIFEST));
    stamp = `${m.size}:${m.mtimeMs}`;
  } catch {
    namesCache.delete(dir);
    return new Set();
  }
  const have = namesCache.get(dir);
  if (have?.stamp === stamp) return have.names;
  const names = new Set<string>();
  for (const item of (await readManifest(dir, MANIFEST)) as Record<string, unknown>[]) {
    if (typeof item !== 'object' || item === null || typeof item.tag === 'string') continue;
    const file = manifestPath(item.filename);
    if (file && tagList(item.tags).length && TYPES[extname(file).toLowerCase()]) names.add(file);
  }
  namesCache.set(dir, { stamp, names });
  return names;
}

/** Serves one manifest sound. Effects are short, so the whole file is sent and cached. */
export async function sendSound(req: IncomingMessage, res: ServerResponse, file: string, dirs: string | string[] = SOUND_DIRS): Promise<void> {
  // Only files named in a manifest are served, and a listed name is a `soundPath`: no request can escape the folder.
  let dir = '';
  for (const d of Array.isArray(dirs) ? dirs : [dirs]) {
    if (soundPath(file) && (await namedSounds(d)).has(file)) {
      dir = d;
      break;
    }
  }
  let body: Buffer | undefined;
  if (dir) body = await readFile(resolve(dir, file)).catch(() => undefined);
  if (!body) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    'content-type': TYPES[extname(file).toLowerCase()],
    'content-length': body.length,
    'cache-control': 'public, max-age=86400',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}
