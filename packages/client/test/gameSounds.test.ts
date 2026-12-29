import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GameSounds } from '../src/gameSounds';
import type { ClientState } from '../src/state';

const mocks = vi.hoisted(() => ({ playSound: vi.fn(), has: vi.fn<(tag: string) => boolean>() }));
vi.mock('../src/sound', () => ({ playSound: mocks.playSound, sound: { has: mocks.has } }));

/** Kills one remembered entity and returns the tags that were played. */
function die(owner: number, structure = false): string[] {
  const sounds = new GameSounds({ myId: 1 } as ClientState);
  const inner = sounds as unknown as { seen: Map<number, object>; onDeath(e: number): void };
  inner.seen.set(7, { owner, structure, footprint: 2, hp: 50, flying: false, x: 3, y: 4 });
  inner.onDeath(7);
  return mocks.playSound.mock.calls.map((c) => c[0] as string);
}

describe('death sounds', () => {
  beforeEach(() => vi.resetAllMocks());

  it('plays only the size sound when there is one', () => {
    mocks.has.mockReturnValue(true);
    expect(die(2)).toEqual(['death.unit_small']);
  });

  it('plays own or enemy when the size tag has nothing', () => {
    mocks.has.mockReturnValue(false);
    expect(die(2)).toEqual(['death.enemy']);
    mocks.playSound.mockClear();
    expect(die(1, true)).toEqual(['death.own', 'alert.building_lost']);
  });
});
