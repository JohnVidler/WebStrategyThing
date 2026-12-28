import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmDialog } from '../src/dialog';
import { codeToKey, getPlayerKey, keyInHash, keyToCode, newPlayerKey, savePlayerKey, takeHandedOverKey, withKey } from '../src/playerKey';

const KEY = '0123456789abcdef0123456789abcdef';
const OTHER = 'ffffffffffffffffffffffffffffffff';
afterEach(() => vi.unstubAllGlobals());
vi.mock('../src/dialog', () => ({ confirmDialog: vi.fn() }));

describe('player codes', () => {
  it('carry a key both ways', () => {
    for (const key of [KEY, OTHER, '0'.repeat(32), newPlayerKey()]) {
      expect(keyToCode(key)).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
      expect(codeToKey(keyToCode(key))).toBe(key);
    }
  });

  it('forgive how they were typed, but not a wrong character', () => {
    const code = keyToCode(KEY);
    expect(codeToKey(` ${code.toLowerCase().replace(/-/g, ' ')} `)).toBe(KEY);
    expect(codeToKey(code.replace(/0/g, 'o').replace(/1/g, 'l'))).toBe(KEY);
    expect(codeToKey(code.slice(0, -1))).toBeUndefined();
    expect(codeToKey((code[0] === '7' ? '6' : '7') + code.slice(1))).toBeUndefined();
    expect(codeToKey('')).toBeUndefined();
  });
});

describe('handing a key to another server', () => {
  it('uses the part of the address that is not sent, and never leaves https for http', () => {
    const href = withKey('https://eu.example/?room=a', KEY, 'https://us.example/');
    expect(new URL(href).search).toBe('?room=a');
    expect(keyInHash(new URL(href).hash)).toBe(KEY);
    expect(withKey('http://eu.example/?room=a', KEY, 'https://us.example/')).toBe('http://eu.example/?room=a');
    expect(withKey('https://eu.example/?room=a', null, 'https://us.example/')).toBe('https://eu.example/?room=a');
    expect(keyInHash('#player-key=<script>')).toBeUndefined();
  });

  async function arrive(hash: string, saved: string | null, answer = false) {
    const store = new Map<string, string>(saved ? [['wst-player-key', saved]] : []);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    vi.stubGlobal('location', { hash, pathname: '/', search: '?room=a' });
    const replaceState = vi.fn();
    vi.stubGlobal('history', { state: null, replaceState });
    const confirm = vi.mocked(confirmDialog);
    confirm.mockReset().mockResolvedValue(answer);
    const done = takeHandedOverKey();
    // The key is out of the address straight away, before any question is answered.
    if (hash.startsWith('#player-key=')) expect(replaceState).toHaveBeenCalledOnce();
    await done;
    return { replaceState, confirm };
  }

  it('takes the key out of the address and keeps it', async () => {
    const { replaceState, confirm } = await arrive(`#player-key=${KEY}`, null);
    expect(replaceState).toHaveBeenCalledWith(null, '', '/?room=a');
    expect(confirm).not.toHaveBeenCalled();
    expect(getPlayerKey()).toBe(KEY);
  });

  it('asks before replacing a different one', async () => {
    expect((await arrive(`#player-key=${KEY}`, OTHER, false)).confirm).toHaveBeenCalledOnce();
    expect(getPlayerKey()).toBe(OTHER);
    await arrive(`#player-key=${KEY}`, OTHER, true);
    expect(getPlayerKey()).toBe(KEY);
  });

  it('drops a broken key and leaves other addresses alone', async () => {
    expect((await arrive('#player-key=nope', null)).replaceState).toHaveBeenCalledOnce();
    expect(getPlayerKey()).toBeNull();
    expect((await arrive('#elsewhere', null)).replaceState).not.toHaveBeenCalled();
  });

  it('says when the browser will not save it', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('full'); } });
    expect(savePlayerKey(KEY)).toBe(false);
  });
});
