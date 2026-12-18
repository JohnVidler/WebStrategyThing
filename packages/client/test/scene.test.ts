import { describe, expect, it } from 'vitest';
import { cueMs, sceneOf, typedChars } from '../src/scene';

describe('cutscene logic', () => {
  it('turns a cue length in ticks into milliseconds at the match tick rate', () => {
    expect(cueMs(20, 10)).toBe(2000);
    expect(cueMs(0, 10)).toBe(0);
    expect(cueMs(5, 0)).toBe(0);
  });

  it('types a line out over time, never beyond its length', () => {
    expect(typedChars(40, 0, 10_000, false)).toBe(0);
    const half = typedChars(40, 400, 10_000, false);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(40);
    expect(typedChars(40, 60_000, 10_000, false)).toBe(40);
  });

  it('finishes a long line within most of its time, so it can be read at the end', () => {
    // 400 characters would take 8.9 s at the natural speed; the line stays up for 4 s.
    expect(typedChars(400, 4000 * 0.7, 4000, false)).toBe(400);
    expect(typedChars(400, 4000 * 0.35, 4000, false)).toBeLessThan(400);
  });

  it('shows the whole line at once with Reduce motion, or when the cue has no length', () => {
    expect(typedChars(40, 0, 10_000, true)).toBe(40);
    expect(typedChars(40, 0, 0, false)).toBe(40);
    expect(typedChars(0, 0, 100, false)).toBe(0);
  });

  it('reads the scene from a mission state message', () => {
    expect(sceneOf({})).toBeUndefined();
    expect(sceneOf({ scene: 'nonsense' })).toBeUndefined();
    expect(sceneOf({ scene: 'paused' })).toEqual({ mode: 'paused', skipping: false });
    expect(sceneOf({ scene: 'running', skipping: true })).toEqual({ mode: 'running', skipping: true });
  });
});

import { choiceKey, hintMs } from '../src/scene';

describe('hint and choice logic', () => {
  it('maps digit keys to the buttons that exist, and nothing else', () => {
    expect(choiceKey('1', 2)).toBe(1);
    expect(choiceKey('2', 2)).toBe(2);
    expect(choiceKey('3', 2)).toBe(0);
    expect(choiceKey('0', 4)).toBe(0);
    expect(choiceKey('a', 4)).toBe(0);
    expect(choiceKey('Enter', 4)).toBe(0);
    expect(choiceKey('4', 4)).toBe(4);
  });

  it('a hint lasts its server length in milliseconds, and a few seconds when it has none', () => {
    expect(hintMs(30, 10)).toBe(3000);
    expect(hintMs(0, 10)).toBe(4000);
    expect(hintMs(30, 0)).toBe(4000);
  });
});
