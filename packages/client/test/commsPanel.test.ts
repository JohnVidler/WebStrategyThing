import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UI_PARTS, type CommsEntry } from '@wst/engine';
import { CommsHistory, HISTORY_MAX, cutsOff, missionTime, plainText, readCommsLog, speakerColour } from '../src/commsState';
import { CommsVoice, DUCK_AFTER_MS, FADE_MS } from '../src/commsVoice';
import { currentBinding, keyTags } from '../src/keyTags';
import { NAMES_MAX, readNames, readOverlays } from '../src/overlays';
import { heldBack } from '../src/soundbank';
import type { SoundHandle } from '../src/sound';
import { UI_SELECTORS, UiPointer, uiPartsOf, type PointHost } from '../src/uiPoint';

const line = (id: number, extra: Partial<CommsEntry> = {}): CommsEntry => ({ id, tick: id * 10, kind: 'line', speaker: 'Marlow', text: `line ${id}`, ...extra });

describe('comms history', () => {
  it('keeps id order and never doubles a message sent again', () => {
    const h = new CommsHistory();
    h.add(line(5), true);
    expect(h.add(line(3), false).index).toBe(0);
    const again = h.add(line(5, { text: 'other' }), true);
    expect(again.added).toBe(false);
    expect(again.entry.text).toBe('line 5');
    expect(h.entries.map((e) => e.id)).toEqual([3, 5]);
  });

  it('counts what was not seen until it is', () => {
    const h = new CommsHistory();
    h.add(line(1), false);
    h.add(line(2), false);
    h.add(line(3), true);
    expect(h.unseenCount).toBe(2);
    h.add(line(2), true); // shown after all
    expect(h.unseenCount).toBe(1);
    h.markAllSeen();
    expect(h.unseenCount).toBe(0);
  });

  it('drops the oldest past the cap', () => {
    const h = new CommsHistory();
    for (let i = 0; i < HISTORY_MAX; i++) h.add(line(i), false);
    const r = h.add(line(HISTORY_MAX), false);
    expect(r.dropped?.id).toBe(0);
    expect(r.index).toBe(HISTORY_MAX - 1);
    expect(h.entries).toHaveLength(HISTORY_MAX);
    expect(h.unseenCount).toBe(HISTORY_MAX);
  });

  it('marks a line that was cut off, and only one it holds', () => {
    const h = new CommsHistory();
    for (const e of [line(1), line(2)]) h.add(e, true);
    expect(h.markCut(2)?.cut).toBe(true);
    expect(h.markCut(99)).toBeUndefined();
  });

  it('reads a commsLog defensively', () => {
    expect(readCommsLog('x')).toEqual([]);
    const read = readCommsLog([null, { id: 1 }, { id: 2, tick: 3, speaker: 'A', text: '<b>', kind: 'odd', cut: true, voice: 'story.a', extra: 1 }]);
    expect(read).toEqual([{ id: 2, tick: 3, kind: 'line', speaker: 'A', text: '<b>', voice: 'story.a', cut: true }]);
    expect(readCommsLog(Array.from({ length: HISTORY_MAX + 20 }, (_, i) => line(i)))).toHaveLength(HISTORY_MAX);
  });

  it('knows a cut line from one that had finished', () => {
    expect(cutsOff(1000, 5000)).toBe(true);
    expect(cutsOff(4800, 5000)).toBe(false);
    expect(cutsOff(6000, 5000)).toBe(false);
  });

  it('formats times, plain text and name colours', () => {
    expect(missionTime(0, 10)).toBe('0:00');
    expect(missionTime(754, 10)).toBe('1:15');
    expect(plainText('Hello. [wait 1s]Again.[play mission.ping]')).toBe('Hello. \nAgain.'); // a wait is a paragraph break, as it is when typed
    expect(speakerColour('Pip')).toBe(speakerColour('Pip'));
    expect(speakerColour('Pip')).not.toBe(speakerColour('Marlow'));
    expect(speakerColour('Pip')).toMatch(/^hsl\(\d+ 70% 74%\)$/);
  });
});

describe('key tags', () => {
  it('write the current binding', () => {
    expect(keyTags('Press [key orderAttack].')).toBe('Press Ctrl + A.');
    expect(keyTags('[key order] the ground, then [key commsLog]')).toBe('Right button the ground, then L');
    expect(currentBinding('select')).toBe('Left button');
    expect(keyTags('Hold [key queue]')).toBe('Hold Ctrl');
  });

  it('show nothing odd for an unknown control, and name an unbound one', () => {
    expect(keyTags('Press [key nonsense] now.')).toBe('Press now.');
    expect(keyTags('Press[key].')).toBe('Press.');
    expect(keyTags('Press [key pause]', () => '')).toBe('Press (Pause / resume: no key set)');
    expect(keyTags('plain [wait 1s] text')).toBe('plain [wait 1s] text');
  });
});

describe('comms voice', () => {
  const handle = (log: string[], tag: string): SoundHandle => ({ duration: 1, ended: false, setLevel() {}, stop: (ms) => void log.push(`stop ${tag} ${ms}`) });

  it('stops the last line with a fade before the next, and on stop', () => {
    const log: string[] = [];
    const v = new CommsVoice({ play: (tag) => (log.push(`play ${tag}`), handle(log, tag)), canPlay: () => true, duck() {} });
    v.speak('a');
    v.speak('b');
    v.speak(undefined);
    v.stop();
    expect(log).toEqual(['play a', `stop a ${FADE_MS}`, 'play b', `stop b ${FADE_MS}`]);
  });

  it('is harmless when a tag has no recording', () => {
    const ducks: boolean[] = [];
    const v = new CommsVoice({ play: () => undefined, canPlay: () => false, duck: (on) => void ducks.push(on) });
    v.speak('story.none');
    v.stop();
    expect(ducks).toEqual([]);
  });

  describe('timing', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const rig = () => {
      const log: string[] = [];
      const ends: (() => void)[] = [];
      const v = new CommsVoice({ play: (tag, onEnd) => (log.push(`play ${tag}`), ends.push(onEnd), handle(log, tag)), canPlay: () => true, duck: (on) => void log.push(on ? 'down' : 'up') });
      return { log, ends, v };
    };

    it('turns the music down first, speaks after the pause, and brings the music back a second after the voice ends', () => {
      const { log, ends, v } = rig();
      v.speak('a', 500);
      vi.advanceTimersByTime(499);
      expect(log).toEqual(['down']);
      vi.advanceTimersByTime(1);
      expect(log).toEqual(['down', 'play a', 'down']);
      ends[0]();
      vi.advanceTimersByTime(DUCK_AFTER_MS - 1);
      expect(log).not.toContain('up');
      vi.advanceTimersByTime(1);
      expect(log.at(-1)).toBe('up');
    });

    it('keeps the music down through a back and forth, and never speaks a line stopped in its pause', () => {
      const { log, ends, v } = rig();
      v.speak('a', 500);
      vi.advanceTimersByTime(500);
      ends[0]();
      vi.advanceTimersByTime(500);
      v.speak('b', 500);
      vi.advanceTimersByTime(300);
      v.speak('c', 500);
      vi.advanceTimersByTime(5000);
      expect(log).not.toContain('up');
      expect(log.filter((l) => l.startsWith('play'))).toEqual(['play a', 'play c']);
      ends[1]();
      ends[0](); // the end of an old line changes nothing
      vi.advanceTimersByTime(DUCK_AFTER_MS);
      expect(log.filter((l) => l === 'up')).toEqual(['up']);
    });
  });

  it('holds voices back, not effects', () => {
    expect(heldBack('voice.scout.move', 'x.mp3')).toBe(true);
    expect(heldBack('alert.low_power', 'voice-op-1.mp3')).toBe(true);
    expect(heldBack('ambient.x', 'chatter-3.mp3')).toBe(true);
    expect(heldBack('combat.shot.gun', 'gun.mp3')).toBe(false);
    expect(heldBack('story.m1.a', 'story-m1-a.mp3')).toBe(false);
    // In folders, by the path inside the sound folder.
    expect(heldBack('alert.low_power', 'voice/op/neutral/kokoro/operator.flat.1.mp3')).toBe(true);
    expect(heldBack('chatter.call', 'chatter/a/neutral/kokoro/control.flat.1.mp3')).toBe(true);
    expect(heldBack('story.tutorial.m1.welcome', 'campaign/training/01-first-orders/welcome.warm.kokoro.marlow.flat.1.mp3')).toBe(false);
  });
});

describe('pointing at the interface', () => {
  it('has an element for every part', () => {
    for (const p of UI_PARTS) expect(UI_SELECTORS[p], p).toBeTruthy();
  });

  it('reads the parts from overlays, which the map leaves out', () => {
    const list = [{ id: 1, x: 0, y: 0, w: 0, h: 0, unit: -1, ui: 'units' }, { id: 2, x: 1, y: 1, w: 2, h: 2, unit: -1 }, { id: 3, ui: 'nope' }, null];
    expect(uiPartsOf(list)).toEqual(['units']);
    expect(readOverlays(list).filter((o) => !o.ui).map((o) => o.id)).toEqual([2]);
    expect(uiPartsOf(undefined)).toEqual([]);
  });

  it('reads the names shown on units, dropping anything malformed', () => {
    expect(readNames([{ unit: 4, name: ' Pip ' }, { unit: -1, name: 'x' }, { unit: 1.5, name: 'x' }, { unit: 2, name: '  ' }, { unit: 3, name: 5 }, null, 'x', { unit: 9, name: 'y'.repeat(99) }])).toEqual([{ unit: 4, name: 'Pip' }, { unit: 9, name: 'y'.repeat(32) }]);
    expect(readNames(undefined)).toEqual([]);
    const before = readNames([{ unit: 4, name: 'Pip' }]);
    expect(readNames([{ unit: 4, name: 'Pip' }], before)).toBe(before);
    expect(readNames([{ unit: 5, name: 'Pip' }], before)).toEqual([{ unit: 5, name: 'Pip' }]);
    expect(readNames(undefined, before)).toEqual([]);
    expect(readNames(Array.from({ length: 200 }, (_, unit) => ({ unit, name: 'n' })))).toHaveLength(NAMES_MAX);
  });

  it('marks what is there, marks rebuilt elements, and clears up', () => {
    const fake = () => {
      const attrs = new Map<string, string>();
      return { attrs, setAttribute: (n: string, v: string) => void attrs.set(n, v), removeAttribute: (n: string) => void attrs.delete(n) };
    };
    let page = [] as ReturnType<typeof fake>[];
    let changed: (() => void) | undefined;
    let watching = 0;
    const host: PointHost = {
      find: (s) => (s === UI_SELECTORS.orders ? page : []),
      watch: (f) => ((changed = f), watching++, () => watching--),
    };
    const pointer = new UiPointer(host);
    pointer.set(['orders']);
    const first = fake();
    page = [first];
    changed!();
    expect(first.attrs.get('data-ui-point')).toBe('orders');
    pointer.set(['orders']);
    expect(watching).toBe(1);
    pointer.set([]);
    expect(first.attrs.size).toBe(0);
    expect(watching).toBe(0);
  });
});
