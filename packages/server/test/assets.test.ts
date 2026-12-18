import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The audio files are not in the repository; assets.lock.json (see scripts/assets.mjs) says what the
// manifests need and where it comes from. These checks keep the three in step.
const root = resolve(import.meta.dirname, '../../..');
const json = (p: string) => JSON.parse(readFileSync(resolve(root, p), 'utf8'));

interface LockEntry {
  kind: 'sound' | 'music';
  file: string;
  page: string;
  license: string;
  download: string | null;
  sha256: string | null;
}
const lock: LockEntry[] = json('assets.lock.json').files;
const manifests = {
  sound: json('sound/sound_manifest.json') as Record<string, unknown>[],
  music: json('music/music_manifest.json') as Record<string, unknown>[],
};

describe('assets.lock.json', () => {
  it('lists every audio file the manifests name (run npm run assets:lock after editing a manifest)', () => {
    const locked = new Set(lock.map((e) => `${e.kind}/${e.file}`));
    for (const kind of ['sound', 'music'] as const) {
      for (const item of manifests[kind]) {
        if (typeof item.filename !== 'string') continue;
        expect(locked.has(`${kind}/${basename(item.filename.replaceAll('\\', '/'))}`), String(item.filename)).toBe(true);
      }
    }
  });

  it('records a source page and licence for each file, and no credit points at the wrong site', () => {
    for (const e of lock) {
      expect(e.page, e.file).toMatch(/^https?:\/\//);
      expect(e.license, e.file).not.toBe('');
      // Pixabay downloads are credited to Pixabay, not to the Freesound page they once pointed at.
      if (/pixabay/i.test(e.license)) expect(e.page, e.file).toMatch(/pixabay\.com/);
    }
  });

  it('commits only CC0 audio: any audio file tracked by git must be listed with a CC0 licence', () => {
    let tracked: string[] = [];
    try {
      tracked = execFileSync('git', ['ls-files', 'sound', 'music'], { cwd: root, encoding: 'utf8' })
        .split('\n')
        .filter((f) => /\.(mp3|ogg|oga|wav|flac|m4a|opus)$/i.test(f));
    } catch {
      return; // not a git checkout
    }
    for (const f of tracked) {
      const e = lock.find((x) => x.kind === f.split('/')[0] && x.file === basename(f));
      expect(e?.license, f).toMatch(/CC0/);
    }
  });

  it('has a hash for every file with a download URL, and only HTTPS downloads', () => {
    for (const e of lock) {
      if (!e.download) continue;
      expect(e.download, e.file).toMatch(/^https:\/\//);
      expect(e.sha256, e.file).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
