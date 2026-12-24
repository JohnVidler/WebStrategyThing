import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, extname, resolve } from 'node:path';
import { assetDirs, readManifest } from './manifest';

/**
 * Where the music files and music_manifest.json live: `assets/core/music` (committed, redistributable) then
 * `assets/licensed/music` (not committed, see assets.lock.json); each has its own manifest and all are served.
 * `MUSIC_DIR` names a single folder instead.
 */
export const MUSIC_DIRS = process.env.MUSIC_DIR ? [resolve(process.env.MUSIC_DIR)] : assetDirs('music');
const MANIFEST = 'music_manifest.json';
/** `credits` tracks play only while the Credits screen is open. */
const TAGS = ['idle', 'combat', 'menu', 'credits'] as const;

const TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.opus': 'audio/ogg',
};

export interface MusicTrack {
  /** File name inside MUSIC_DIR; also the id used in the URL. */
  file: string;
  name: string;
  composer: string;
  url: string;
  license: string;
  licenseUrl: string;
  tags: string[];
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** Manifest entries whose file exists and has a playable type. Missing manifest or folder: no music. */
export async function loadTracks(dirs: string | string[] = MUSIC_DIRS): Promise<MusicTrack[]> {
  const tracks: MusicTrack[] = [];
  for (const dir of Array.isArray(dirs) ? dirs : [dirs]) {
    for (const t of await loadTracksFrom(dir)) if (!tracks.some((m) => m.file === t.file)) tracks.push(t);
  }
  return tracks;
}

async function loadTracksFrom(dir: string): Promise<MusicTrack[]> {
  const raw = await readManifest(dir, MANIFEST);
  const tracks: MusicTrack[] = [];
  for (const item of raw as Record<string, unknown>[]) {
    // Manifest paths are relative to the project root ("music/x.mp3"): only the file name matters here.
    const file = basename(text(item?.filename).replaceAll('\\', '/'));
    const tags = Array.isArray(item.tags) ? item.tags.filter((t): t is string => (TAGS as readonly string[]).includes(t as string)) : [];
    if (!file || !tags.length || !TYPES[extname(file).toLowerCase()]) continue;
    try {
      if (!(await stat(resolve(dir, file))).isFile()) continue;
    } catch {
      continue;
    }
    tracks.push({
      file,
      name: text(item.name) || file,
      composer: text(item.composer),
      url: text(item.url),
      license: text(item.license),
      licenseUrl: text(item.licenseUrl),
      tags,
    });
  }
  return tracks;
}

/** Serves one manifest track (with Range support, so the browser can seek). */
export async function sendTrack(req: IncomingMessage, res: ServerResponse, file: string, dirs: string | string[] = MUSIC_DIRS): Promise<void> {
  // Only files named in a manifest are served: no path can escape the folder.
  let dir = '';
  for (const d of Array.isArray(dirs) ? dirs : [dirs]) {
    if ((await loadTracksFrom(d)).some((t) => t.file === file)) {
      dir = d;
      break;
    }
  }
  if (!dir) {
    res.writeHead(404).end();
    return;
  }
  const path = resolve(dir, file);
  const { size } = await stat(path);
  const headers = {
    'content-type': TYPES[extname(file).toLowerCase()],
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=86400',
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  let start = 0;
  let end = size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else {
      start = Math.max(0, size - Number(range[2])); // suffix range: the last N bytes
    }
    if (start > end || start >= size) {
      res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
      return;
    }
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
  } else {
    res.writeHead(200, { ...headers, 'content-length': size });
  }
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(path, { start, end }).on('error', () => res.destroy()).pipe(res);
}
