/**
 * Plays a briefing script (`parseBriefingScript`, engine) into an element: the text types out fast, `[wait]`
 * pauses and `[play]` sounds happen at their place in the text. Used by the campaign menu before a mission and
 * by the level editor's preview. Timers only run while it plays, and stop when the element leaves the page.
 */
import { parseBriefingScript, plainBriefing } from '@wst/engine';
import { playSound } from './sound';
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
  onDone?: () => void;
  /** Called after text is added, so a scrolling container can follow it. */
  onProgress?: () => void;
}

export function playBriefing(el: HTMLElement, story: readonly string[], options: BriefingPlayOptions = {}): BriefingPlayback {
  const { steps } = parseBriefingScript(story);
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
  const showAll = () => {
    el.replaceChildren(...plainBriefing(story).map((t) => Object.assign(document.createElement('p'), { textContent: t })));
  };

  if (options.instant ?? reduceMotion()) {
    showAll();
    options.onProgress?.();
    finish();
    return { skip() {}, stop() { finished = true; } };
  }

  let step = 0;
  let typed = 0;
  let para: HTMLElement | undefined;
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
      } else if (s.kind === 'play') {
        if (sounds) playSound(s.sound);
        step++;
      } else if (s.kind === 'wait') {
        step++;
        timer = window.setTimeout(run, s.ms);
        return;
      } else {
        if (!para) el.append((para = document.createElement('p')));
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
