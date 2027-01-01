/**
 * Plays a briefing script (`parseBriefingScript`, engine) into an element: the text types out fast, `[wait]`
 * pauses and `[play]` sounds happen at their place in the text. Used by the campaign menu before a mission and
 * by the level editor's preview. `[say Name portrait]` starts a speaker block: the portrait (or the CRT static when there is none)
 * and the name beside the typed text. Timers only run while it plays, and stop when the element leaves the page.
 */
import { briefingBlocks, parseBriefingScript, type BriefingBlock } from '@wst/engine';
import { PortraitBox, type PortraitUrl } from './portraitBox';
import { playSound, sound } from './sound';
import { reduceMotion } from './settings';

/** Characters typed per tick and the tick length: about 125 characters a second. */
const CHARS_PER_TICK = 2;
const TICK_MS = 16;

export interface BriefingPlayback {
  /** Shows all the text at once and skips the waits and sounds still to come; calls `onDone`. */
  skip(): void;
  /** Stops without finishing (the element keeps what is typed so far; `onDone` is not called). */
  stop(): void;
}

export interface BriefingPlayOptions {
  /** Show everything at once. The campaign menu passes `reduceMotion()`; the editor preview never does, as it tests timings. */
  instant?: boolean;
  /** Plays `[play]` sounds (default true). */
  sounds?: boolean;
  /** Where a portrait reference is fetched from (`portraitUrl`); left out, every speaker shows the static. */
  portraitUrl?: PortraitUrl;
  /** The level's speaker table (speaker name to portrait), for `[say Name]` with no portrait. */
  speakers?: Readonly<Record<string, string>>;
  /** Comms text: `[say]` tags are not speaker blocks (the box has its own speaker). */
  plain?: boolean;
  /** A speaker block begins (an empty name is the narrator); `el` is the name written over it. */
  onSpeaker?: (name: string, el?: HTMLElement) => void;
  onDone?: () => void;
  /** Called after text is added, so a scrolling container can follow it. */
  onProgress?: () => void;
}

export function playBriefing(el: HTMLElement, story: readonly string[], options: BriefingPlayOptions = {}): BriefingPlayback {
  const { steps } = parseBriefingScript(story, options.speakers);
  const noPortrait: PortraitUrl = () => undefined;
  const sounds = options.sounds ?? true;
  let timer: number | undefined;
  let finished = false;
  el.replaceChildren();

  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(timer);
    options.onDone?.();
  };
  /** A speaker block: a portrait and a column with the name and then the paragraphs. Returns the column. */
  const speakerBlock = (name: string, portrait: string | undefined): HTMLElement => {
    const block = document.createElement('div');
    block.className = 'brief-speaker';
    const box = new PortraitBox(options.portraitUrl ?? noPortrait);
    box.show(portrait);
    const col = document.createElement('div');
    col.className = 'brief-speech';
    const who = document.createElement('div');
    who.className = 'brief-name';
    who.textContent = name;
    col.append(who);
    block.append(box.el, col);
    el.append(block);
    options.onSpeaker?.(name, who);
    return col;
  };
  const showAll = () => {
    el.replaceChildren();
    const blocks: BriefingBlock[] = options.plain ? [{ speaker: '', paragraphs: briefingBlocks(story).flatMap((b) => b.paragraphs) }] : briefingBlocks(story, options.speakers);
    for (const b of blocks) {
      const into = b.speaker ? speakerBlock(b.speaker, b.portrait) : el;
      if (!b.speaker) options.onSpeaker?.('');
      for (const t of b.paragraphs) into.append(Object.assign(document.createElement('p'), { textContent: t }));
    }
  };

  if (options.instant ?? reduceMotion()) {
    showAll();
    options.onProgress?.();
    finish();
    return { skip() {}, stop() { finished = true; } };
  }

  // Fetch the briefing's sounds ahead of the words that play them.
  const tags = steps.flatMap((s) => (s.kind === 'play' ? [s.sound] : []));
  if (sounds && tags.length) void sound.prepare(tags);

  let step = 0;
  let typed = 0;
  let para: HTMLElement | undefined;
  /** Where paragraphs go: the element, or the open speaker's column. */
  let into: HTMLElement = el;
  const run = (): void => {
    timer = undefined;
    if (finished) return;
    if (!el.isConnected) {
      finished = true;
      return;
    }
    let budget = CHARS_PER_TICK;
    while (step < steps.length) {
      const s = steps[step];
      if (s.kind === 'para') {
        para = undefined;
        step++;
      } else if (s.kind === 'speaker') {
        para = undefined;
        into = s.name && !options.plain ? speakerBlock(s.name, s.portrait) : el;
        if (into === el) options.onSpeaker?.('');
        step++;
      } else if (s.kind === 'play') {
        if (sounds) playSound(s.sound);
        step++;
      } else if (s.kind === 'wait') {
        step++;
        timer = window.setTimeout(run, s.ms);
        return;
      } else {
        if (!para) into.append((para = document.createElement('p')));
        const n = Math.min(budget, s.text.length - typed);
        para.append(s.text.slice(typed, typed + n));
        typed += n;
        budget -= n;
        if (typed >= s.text.length) (step++, (typed = 0));
        if (budget <= 0) break;
      }
    }
    options.onProgress?.();
    if (step >= steps.length) finish();
    else timer = window.setTimeout(run, TICK_MS);
  };
  run();

  return {
    skip() {
      if (finished) return;
      window.clearTimeout(timer);
      showAll();
      options.onProgress?.();
      finish();
    },
    stop() {
      finished = true;
      window.clearTimeout(timer);
    },
  };
}
