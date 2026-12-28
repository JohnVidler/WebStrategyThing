import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultDesigns, makeDesignFile } from '@wst/engine';
import { applyBackup, backupFiles, makeBackup, readBackup } from '../src/backup';
import { readZip, writeZip } from '../src/zip';

const KEY = '0123456789abcdef0123456789abcdef';
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

const designs = JSON.stringify(makeDesignFile(defaultDesigns(), 'abc'));

const manifest = JSON.stringify({ format: 'wst-player-backup', version: 1 });

describe('zip', () => {
  it('reads back what it wrote, packed or not', async () => {
    const files = new Map([
      ['a.txt', 'x'],
      ['designs/b.json', 'héllo '.repeat(500)],
    ]);
    const bytes = await writeZip(files);
    expect(await readZip(bytes)).toEqual(files);
    expect(bytes.length).toBeLessThan(1000);
  });

  it('refuses what is not a whole zip', async () => {
    await expect(readZip(new TextEncoder().encode('{}'))).rejects.toThrow('not a zip');
    const bytes = await writeZip(new Map([['a.txt', 'abc']]));
    bytes[30 + 'a.txt'.length] ^= 1; // a byte of the file's contents
    await expect(readZip(bytes)).rejects.toThrow('damaged');
  });

  it('stops a file that unpacks to far more than it looks', async () => {
    const bytes = await writeZip(new Map([['bomb', '0'.repeat(9_000_000)]]));
    expect(bytes.length).toBeLessThan(100_000);
    await expect(readZip(bytes)).rejects.toThrow('more than');
  });
});

describe('player backup', () => {
  it('restores a player into an empty browser', async () => {
    store.set('wst-name', 'Ada');
    store.set('wst-name-set', '1');
    store.set('wst-player-key', KEY);
    store.set('wst-designs', designs);
    store.set('wst-campaign-designs-training', designs);
    store.set('wst-campaigns', '{"training":2}');
    store.set('wst-controls', '{"v":1,"bindings":{}}');
    store.set('wst-build', 'not the player’s');
    const before = new Map(store);
    const bytes = await makeBackup();
    store.clear();
    const backup = await readBackup(bytes);
    expect(backup.skipped).toEqual([]);
    expect(applyBackup(backup)).toEqual([]);
    before.delete('wst-build');
    expect(store).toEqual(before);
  });

  it('leaves a safety copy of the designs out', () => {
    store.set('wst-campaign-designs-training-backup', designs);
    expect([...backupFiles().keys()]).toEqual(['README.txt', 'player.json']);
  });

  it('skips broken parts and never writes a key it does not know', async () => {
    const bytes = await writeZip(
      new Map([
        ['folder/player.json', manifest],
        ['folder/designs/library.json', 'not json'],
        ['folder/player-code.txt', 'nope'],
        ['folder/settings.json', JSON.stringify({ 'wst-sfx': '{}', 'wst-build': 'x', 'wst-music': 5 })],
      ]),
    );
    const backup = await readBackup(bytes);
    expect(backup.skipped).toEqual(['your designs', 'the player code']);
    applyBackup(backup);
    expect([...store]).toEqual([['wst-sfx', '{}']]);
  });

  it('does not turn flashing or motion back on', async () => {
    const bytes = await writeZip(new Map([['player.json', manifest], ['settings.json', JSON.stringify({ 'wst-reduce-motion': '0', 'wst-full-screen-flashes': '1' })]]));
    store.set('wst-reduce-motion', '1');
    store.set('wst-full-screen-flashes', '0');
    applyBackup(await readBackup(bytes));
    expect(store.get('wst-reduce-motion')).toBe('1');
    expect(store.get('wst-full-screen-flashes')).toBe('0');
  });

  it('refuses a zip that is not a player file, or is from a newer game', async () => {
    await expect(readBackup(await writeZip(new Map([['a.txt', 'x']])))).rejects.toThrow('not a Digital Chaos');
    await expect(readBackup(await writeZip(new Map([['player.json', '{"format":"wst-player-backup","version":2}']])))).rejects.toThrow('newer');
  });
});
