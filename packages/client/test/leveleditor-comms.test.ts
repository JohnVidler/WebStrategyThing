import { describe, expect, it } from 'vitest';
import { parseLevel, serialiseLevel } from '@wst/engine';
import { newLevel } from '../src/leveleditor/doc';
import { stringProblems, missionProblems } from '../src/leveleditor/missionCheck';
import { setScript } from '../src/leveleditor/missionScript';
import { completionAt, highlightStory } from '../src/leveleditor/storyEditor';
import { addString, setSpeakerPortrait, speakerNames } from '../src/leveleditor/strings';

describe('speaker table and comms problems', () => {
  it('sets, replaces and clears a speaker portrait; unsafe references are refused', () => {
    let d = addString(newLevel(40, 40), 'hi', 'Mara', 'Hello');
    d = setSpeakerPortrait(d, 'Mara', 'mara.png');
    expect(d.speakers).toEqual({ Mara: 'mara.png' });
    expect(setSpeakerPortrait(d, 'Mara', 'https://x.example/a.png')).toBe(d);
    expect(setSpeakerPortrait(d, 'Mara', '../a.png')).toBe(d);
    expect(setSpeakerPortrait(d, '  ', 'a.png')).toBe(d);
    expect(setSpeakerPortrait(d, 'Mara', '').speakers).toBeUndefined();
    expect(speakerNames(d)).toContain('Mara');
    const back = parseLevel(JSON.parse(serialiseLevel(d))).doc!;
    expect(back.speakers).toEqual({ Mara: 'mara.png' });
  });

  it('a comms string with no portrait is a note, not an error; a portrait from the table clears it', () => {
    let d = addString(newLevel(40, 40), 'hi', 'Mara', 'Hello');
    d = setScript(d, 'on(Start, () => {\n  comms(S_HI, BOTTOM);\n});');
    const notes = (doc: typeof d) => missionProblems(doc).filter((p) => p.level === 'note');
    expect(notes(d)).toHaveLength(1);
    expect([...stringProblems(d)].some((p) => p.level === 'error')).toBe(false);
    expect(notes(setSpeakerPortrait(d, 'Mara', 'm.png'))).toHaveLength(0);
    // A string used only by say() is not a comms string.
    expect(notes(setScript(d, 'on(Start, () => {\n  say(S_HI);\n});'))).toHaveLength(0);
  });
});

describe('briefing speaker tags in the story editor', () => {
  it('highlights say tags, flags a rejected portrait, and completes speaker names', () => {
    const html = highlightStory('[say Mara m.png] [say] [say Mara http://x/a.png]', []);
    expect(html).toContain('<span class="le-hl-say">[say Mara m.png]</span>');
    expect(html).toContain('<span class="le-hl-say">[say]</span>');
    expect(html).toContain('<span class="le-hl-warn">[say Mara http://x/a.png]</span>');
    expect(completionAt('[sa', 3, [])?.items).toEqual(['say']);
    expect(completionAt('[say Ma', 7, [], ['Mara', 'Joe'])).toMatchObject({ from: 5, items: ['Mara'] });
  });
});
