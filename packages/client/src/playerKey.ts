/*
 * The player key: a random secret kept in this browser that makes someone the same player on every linked server. It
 * exists only once the player asks for their stats to be kept. Whoever holds it is that player, so it is never logged,
 * never put in a request address, and handed only to servers the hub says are ours.
 */
import { PLAYER_KEY } from '@wst/engine';
import { confirmDialog } from './dialog';
import { randomHex } from './random';

const STORAGE_KEY = 'wst-player-key';
const HANDOFF = '#player-key=';
/** Digits and capitals without the ones people misread (I, L, O, U). */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 28;
const CHECK_BITS = 12n;

export function getPlayerKey(): string | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved && PLAYER_KEY.test(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** False when the browser will not store it (private windows, full or blocked storage). */
export function savePlayerKey(key: string): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, key);
  } catch {
    return false;
  }
  return getPlayerKey() === key;
}

export function clearPlayerKey(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage unavailable: there was nothing saved
  }
}

export const newPlayerKey = (): string => randomHex(16);

/** Catches typing mistakes (FNV-1a, 12 bits); it is not a security check. */
function checksum(key: string): bigint {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193);
  return BigInt((hash >>> 0) & 0xfff);
}

/** The key as a player copies it to another machine: seven groups of four characters. */
export function keyToCode(key: string): string {
  let value = (BigInt(`0x${key}`) << CHECK_BITS) | checksum(key);
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code = ALPHABET[Number(value & 31n)] + code;
    value >>= 5n;
  }
  return code.match(/.{4}/g)!.join('-');
}

/** The key in a typed or pasted code (case, spaces and dashes do not matter); undefined when it is not a whole, correct one. */
export function codeToKey(typed: string): string | undefined {
  const code = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (code.length !== CODE_LENGTH) return undefined;
  let value = 0n;
  for (const c of code) {
    const digit = ALPHABET.indexOf(c);
    if (digit < 0) return undefined;
    value = (value << 5n) | BigInt(digit);
  }
  const key = (value >> CHECK_BITS).toString(16).padStart(32, '0');
  return checksum(key) === (value & ((1n << CHECK_BITS) - 1n)) ? key : undefined;
}

/**
 * The address of another server's page with the key after the `#`, which browsers do not send in the request. Never
 * from a secure page to an insecure one.
 */
export function withKey(href: string, key: string | null, from: string): string {
  if (!key || (from.startsWith('https:') && !href.startsWith('https:'))) return href;
  return `${href.replace(/#.*$/, '')}${HANDOFF}${key}`;
}

/** The key handed over in an address, if there is a sound one. */
export function keyInHash(hash: string): string | undefined {
  const key = hash.startsWith(HANDOFF) ? hash.slice(HANDOFF.length) : '';
  return PLAYER_KEY.test(key) ? key : undefined;
}

/**
 * Run before anything reads or shares the page address: takes a handed-over key out of it (at once, before the first
 * await) and keeps it. Await it before anything uses the player key, as it may have to ask which one to keep.
 */
export async function takeHandedOverKey(): Promise<void> {
  if (!location.hash.startsWith(HANDOFF)) return;
  const key = keyInHash(location.hash);
  history.replaceState(history.state, '', location.pathname + location.search);
  if (!key) return;
  const mine = getPlayerKey();
  if (mine === key) return;
  // Any link can carry a key, so one never replaces another unasked.
  if (mine && !(await confirmDialog('A different player code', 'The server you came from uses a different player code from the one saved here. Use that one here from now on?', 'Use that one', 'Keep mine'))) return;
  savePlayerKey(key);
}
