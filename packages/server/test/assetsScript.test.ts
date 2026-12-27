import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// scripts/assets.mjs writes the lock beside itself, so it runs from a copy in a folder of its own.
describe('assets.mjs', () => {
  it('locks and checks sounds in subfolders by their path, and music by name', () => {
    const root = mkdtempSync(join(tmpdir(), 'wst-assets-'));
    const script = join(root, 'scripts/assets.mjs');
    mkdirSync(join(root, 'scripts'));
    copyFileSync(resolve(import.meta.dirname, '../../../scripts/assets.mjs'), script);
    const manifest = (kind: string, names: string[]) => {
      mkdirSync(join(root, 'assets/core', kind), { recursive: true });
      writeFileSync(join(root, 'assets/core', kind, `${kind}_manifest.json`), JSON.stringify(names.map((filename) => ({ filename }))));
    };
    manifest('sound', ['sound/voice/a/b/c/d.mp3', 'sound\\flat.mp3', 'sound/../../escape.mp3']);
    manifest('music', ['music/old/Tune.mp3']);
    mkdirSync(join(root, 'assets/core/sound/voice/a/b/c'), { recursive: true });
    for (const file of ['sound/voice/a/b/c/d.mp3', 'sound/flat.mp3', 'music/Tune.mp3']) writeFileSync(join(root, 'assets/core', file), file);

    const run = (cmd: string) => execFileSync(process.execPath, [script, cmd], { env: { ...process.env, ASSETS_DIR: '' + join(root, 'assets') }, encoding: 'utf8', stdio: 'pipe' });
    run('lock');
    const lock = JSON.parse(readFileSync(join(root, 'assets.lock.json'), 'utf8')) as { files: { file: string; sha256: string | null }[] };
    expect(lock.files.map((f) => f.file).sort()).toEqual(['Tune.mp3', 'flat.mp3', 'voice/a/b/c/d.mp3']);
    expect(lock.files.every((f) => f.sha256)).toBe(true);
    expect(run('check')).toContain('3 of 3 files present');
    rmSync(join(root, 'assets/core/sound/voice/a/b/c/d.mp3'));
    expect(() => run('check')).toThrow(/Command failed/);
  });
});
