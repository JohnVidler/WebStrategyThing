import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAYOUTS } from '../src/briefing/layouts';
import { devRoomChoice, isRoomChoice, roomFor, setDevRoomChoice } from '../src/briefing/rooms';

describe('where a campaign’s briefings are held', () => {
  beforeEach(() => {
    const held = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => held.set(k, v), removeItem: (k: string) => held.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('gives the training campaign a room and leaves the others on the plain screen', () => {
    expect(LAYOUTS).toHaveProperty(roomFor('training')!);
    expect(roomFor('storyline')).toBeUndefined();
    expect(roomFor('constructor')).toBeUndefined();
  });

  it('lets the dev choice stand in for every campaign', () => {
    expect(roomFor('training', 'ring')).toBe('ring');
    expect(roomFor('storyline', 'command')).toBe('command');
    expect(roomFor('training', 'plain')).toBeUndefined();
  });

  it('remembers the dev choice until it is set back, and ignores one it does not know', () => {
    expect(devRoomChoice()).toBe('');
    setDevRoomChoice('commandFive');
    expect(devRoomChoice()).toBe('commandFive');
    setDevRoomChoice('');
    expect(devRoomChoice()).toBe('');
    localStorage.setItem('wst-dev-briefing-room', 'vault');
    expect(devRoomChoice()).toBe('');
    expect(isRoomChoice('toString')).toBe(false);
  });
});
