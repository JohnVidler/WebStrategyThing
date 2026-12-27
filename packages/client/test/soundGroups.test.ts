import { CUE_SOUNDS } from '@wst/engine';
import { describe, expect, it } from 'vitest';
import { CommsVoice } from '../src/commsVoice';
import { MATCH_SOUNDS, MENU_SOUNDS } from '../src/soundGroups';

const manifestFiles = import.meta.glob('../../../assets/*/sound/sound_manifest.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const manifest = Object.values(manifestFiles).flatMap((text) => JSON.parse(text) as { tag?: string; tags?: string[] }[]);
const tags = [...new Set(manifest.flatMap((e) => (e.tag ? [e.tag] : (e.tags ?? []))))];
const covers = (groups: readonly string[], tag: string): boolean => groups.some((g) => tag === g || tag.startsWith(`${g}.`));

describe('sound groups', () => {
  it('put every tag but mission lines in a match group', () => {
    expect(tags.filter((t) => !t.startsWith('story.') && !covers(MATCH_SOUNDS, t))).toEqual([]);
    expect(CUE_SOUNDS.filter((t) => !covers(MATCH_SOUNDS, t))).toEqual([]);
  });

  it('keep the menu to its own sounds', () => {
    const atStart = tags.filter((t) => covers(MENU_SOUNDS, t));
    expect(atStart.filter((t) => t.startsWith('story.'))).toEqual([]);
    expect(atStart.filter((t) => t.startsWith('voice.') && t !== 'voice.marine.select')).toEqual([]);
  });
});

describe('a comms line that is still loading', () => {
  const voice = (log: string[], loading: Promise<void>) =>
    new CommsVoice({ play: (tag) => (log.push(tag), undefined), canPlay: () => true, duck() {}, load: () => loading });

  it('plays once it has loaded', async () => {
    const log: string[] = [];
    const loading = Promise.resolve();
    voice(log, loading).speak('story.a');
    expect(log).toEqual([]);
    await loading;
    expect(log).toEqual(['story.a']);
  });

  it('stays quiet if it was stopped first', async () => {
    const log: string[] = [];
    const loading = Promise.resolve();
    const v = voice(log, loading);
    v.speak('story.a');
    v.stop();
    await loading;
    expect(log).toEqual([]);
  });
});
