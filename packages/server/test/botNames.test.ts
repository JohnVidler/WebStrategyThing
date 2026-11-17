import { describe, expect, it } from 'vitest';
import { BOT_NAMES, pickBotName } from '@wst/engine';

describe('bot names', () => {
  it('has unique names that fit the 16 character limit', () => {
    expect(new Set(BOT_NAMES.map((n) => n.toLowerCase())).size).toBe(BOT_NAMES.length);
    for (const n of BOT_NAMES) expect(n.length).toBeLessThanOrEqual(16);
  });

  it('never repeats a name that is taken, ignoring case', () => {
    const taken = BOT_NAMES.slice(1).map((n) => n.toUpperCase());
    for (let i = 0; i < 20; i++) expect(pickBotName(taken)).toBe(BOT_NAMES[0]);
  });

  it('falls back to numbered names when the list is used up', () => {
    const taken = [...BOT_NAMES, 'Bot 1'];
    expect(pickBotName(taken)).toBe('Bot 2');
  });

  it('picks different names across a game', () => {
    const taken: string[] = [];
    for (let i = 0; i < 10; i++) taken.push(pickBotName(taken));
    expect(new Set(taken).size).toBe(10);
  });
});
