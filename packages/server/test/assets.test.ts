import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The audio files are not in the repository; assets.lock.json (see scripts/assets.mjs) says what the
// manifests need and where it comes from. These checks keep the three in step.
const root = resolve(import.meta.dirname, '../../..');
const json = (p: string) => JSON.parse(readFileSync(resolve(root, p), 'utf8'));

interface LockEntry {
  tier: 'core' | 'licensed';
  kind: 'sound' | 'music';
  file: string;
  page: string;
  license: string;
  download: string | null;
  sha256: string | null;
}
/** Licences that allow redistributing the file (CC BY needs only the credit the manifests already carry). */
const redistributable = (licence: string) => /CC0|Creative Commons: By Attribution/.test(licence);
const lock: LockEntry[] = json('assets.lock.json').files;
const manifest = (tier: string, kind: string) => json(`assets/${tier}/${kind}/${kind}_manifest.json`) as Record<string, unknown>[];

describe('assets.lock.json', () => {
  it('lists every audio file the manifests name (run npm run assets:lock after editing a manifest)', () => {
    const locked = new Set(lock.map((e) => `${e.tier}/${e.kind}/${e.file}`));
    for (const tier of ['core', 'licensed']) {
      for (const kind of ['sound', 'music']) {
        for (const item of manifest(tier, kind)) {
          if (typeof item.filename !== 'string') continue;
          expect(locked.has(`${tier}/${kind}/${basename(item.filename.replaceAll('\\', '/'))}`), String(item.filename)).toBe(true);
        }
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

  it('keeps redistributable audio in core and nothing else there', () => {
    for (const e of lock) {
      expect(e.tier, `${e.file} (${e.license})`).toBe(redistributable(e.license) ? 'core' : 'licensed');
    }
  });

  it('commits only core audio: any audio file tracked by git must be under assets/core and listed under a redistributable licence', () => {
    let tracked: string[] = [];
    try {
      tracked = execFileSync('git', ['ls-files', 'assets'], { cwd: root, encoding: 'utf8' })
        .split('\n')
        .filter((f) => /\.(mp3|ogg|oga|wav|flac|m4a|opus)$/i.test(f));
    } catch {
      return; // not a git checkout
    }
    for (const f of tracked) {
      const e = lock.find((x) => f === `assets/${x.tier}/${x.kind}/${x.file}`);
      expect(e?.tier, f).toBe('core');
      expect(redistributable(e?.license ?? ''), `${f} (${e?.license})`).toBe(true);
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
