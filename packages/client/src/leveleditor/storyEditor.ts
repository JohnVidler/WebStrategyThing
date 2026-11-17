/**
 * A small rich editor for the briefing story: a plain textarea (so typing, undo and paste behave as usual) with a
 * highlighted copy of the text behind it, and an autocomplete list for `[wait ...]` and `[play <sound>]` tags.
 * It only builds DOM once and updates it on input; no timers, no animation.
 */
import { readTag } from '@wst/engine';

export interface StoryEditorOptions {
  /** Sound event tags to suggest and to check `[play x]` against; empty (not loaded yet) means anything is accepted. */
  soundTags: () => readonly string[];
  /** Speaker names to suggest after `[say ` (the level's speakers and factions). */
  speakers?: () => readonly string[];
}

export { NPC_SAMPLE } from '../npcSample';

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const MAX_SUGGESTIONS = 8;
const WAIT_SUGGESTIONS = ['0.5s', '1s', '2s', '3s', '5s'];
const COMMANDS = ['wait', 'play', 'say'];

/** The text as highlighted HTML (same characters in the same places, so it lines up with the textarea). */
export function highlightStory(text: string, sounds: readonly string[]): string {
  let out = '';
  let last = 0;
  const re = /\[\[|\[([^\]]*)\]|\[/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out += esc(text.slice(last, m.index));
    last = m.index + m[0].length;
    let cls: string;
    if (m[0] === '[[') cls = 'le-hl-lit';
    else if (m[1] === undefined) cls = 'le-hl-bad';
    else {
      const warned: string[] = [];
      const step = readTag(m[1], undefined, warned);
      const cmd = m[1].trim().split(/\s+/)[0]?.toLowerCase();
      if (typeof step === 'string') cls = 'le-hl-bad';
      else if (step.kind === 'speaker') cls = warned.length ? 'le-hl-warn' : 'le-hl-say';
      else if (step.kind === 'play') cls = sounds.length === 0 || sounds.includes(step.sound) ? 'le-hl-play' : 'le-hl-warn';
      else cls = cmd === 'wait' ? 'le-hl-wait' : 'le-hl-bad';
    }
    out += `<span class="${cls}">${esc(m[0])}</span>`;
  }
  return out + esc(text.slice(last));
}

interface Completion {
  /** Where the partial word starts (the text from here to the caret is replaced). */
  from: number;
  items: string[];
  /** Whether to close the tag with `]` after an item (a sound or duration), or leave it open (a command). */
  close: boolean;
}

/** What could be completed at the caret, or undefined when the caret is not inside an open tag. */
export function completionAt(text: string, caret: number, sounds: readonly string[], speakers: readonly string[] = []): Completion | undefined {
  const before = text.slice(0, caret);
  const open = before.lastIndexOf('[');
  if (open < 0 || before.indexOf(']', open) >= 0 || before[open - 1] === '[') return undefined;
  const body = before.slice(open + 1);
  const space = body.search(/\s/);
  if (space < 0) {
    const items = COMMANDS.filter((c) => c.startsWith(body.toLowerCase()) && c !== body.toLowerCase());
    return items.length ? { from: open + 1, items, close: false } : undefined;
  }
  const cmd = body.slice(0, space).toLowerCase();
  const arg = body.slice(space).trimStart();
  const from = caret - arg.length;
  if (cmd === 'play') {
    const a = arg.toLowerCase();
    const starts = sounds.filter((s) => s.toLowerCase().startsWith(a));
    const inside = sounds.filter((s) => !s.toLowerCase().startsWith(a) && s.toLowerCase().includes(a));
    const items = [...starts, ...inside].filter((s) => s !== arg).slice(0, MAX_SUGGESTIONS);
    return items.length ? { from, items, close: true } : undefined;
  }
  if (cmd === 'say') {
    // Only the name is completed (the portrait is an image file name the author knows).
    const a = arg.toLowerCase();
    const items = speakers.filter((s) => s.toLowerCase().startsWith(a) && s !== arg).slice(0, MAX_SUGGESTIONS);
    return items.length ? { from, items, close: false } : undefined;
  }
  if (cmd === 'wait') {
    const items = WAIT_SUGGESTIONS.filter((s) => s.startsWith(arg.toLowerCase()) && s !== arg);
    return items.length ? { from, items, close: true } : undefined;
  }
  return undefined;
}

/** Turns a textarea into the story editor in place; read its `value` as before. */
export function richStoryEditor(textarea: HTMLTextAreaElement, options: StoryEditorOptions): void {
  const wrap = document.createElement('div');
  wrap.className = 'le-rich';
  const hl = document.createElement('div');
  hl.className = 'le-rich-hl';
  hl.setAttribute('aria-hidden', 'true');
  const list = document.createElement('ul');
  list.className = 'le-ac';
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  textarea.replaceWith(wrap);
  wrap.append(hl, textarea, list);
  textarea.classList.add('le-rich-in');
  textarea.spellcheck = false;

  let shown: Completion | undefined;
  let sel = 0;

  const draw = (): void => {
    const text = textarea.value;
    // A trailing newline is not shown by an element unless something follows it.
    hl.innerHTML = highlightStory(text, options.soundTags()) + (text.endsWith('\n') ? ' ' : '');
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  };
  const close = (): void => {
    shown = undefined;
    list.hidden = true;
  };
  const open = (c: Completion): void => {
    shown = c;
    sel = 0;
    list.replaceChildren(
      ...c.items.map((item, i) => {
        const li = document.createElement('li');
        li.textContent = item;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(i === sel));
        // mousedown, not click, so the textarea keeps focus.
        li.onmousedown = (e) => (e.preventDefault(), accept(i));
        return li;
      }),
    );
    // Place the list under the caret: measure a marker in the highlight copy.
    const text = textarea.value;
    const caret = textarea.selectionStart;
    hl.innerHTML = `${highlightStory(text.slice(0, caret), options.soundTags())}<span class="le-caret"></span>${highlightStory(text.slice(caret), options.soundTags())}`;
    const marker = hl.querySelector<HTMLElement>('.le-caret')!;
    list.style.left = `${Math.min(marker.offsetLeft, Math.max(0, wrap.clientWidth - 200))}px`;
    list.style.top = `${marker.offsetTop + 22}px`;
    list.hidden = false;
  };
  const update = (): void => {
    draw();
    const c = completionAt(textarea.value, textarea.selectionStart, options.soundTags(), options.speakers?.() ?? []);
    if (c && textarea.selectionStart === textarea.selectionEnd) open(c);
    else close();
  };
  const accept = (i: number): void => {
    if (!shown) return;
    const item = shown.items[i];
    const caret = textarea.selectionStart;
    const closing = shown.close && textarea.value[caret] !== ']' ? ']' : '';
    textarea.setRangeText(item + (shown.close ? closing : ' '), shown.from, caret, 'end');
    close();
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const mark = (): void => {
    list.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === sel)));
  };

  textarea.addEventListener('input', update);
  textarea.addEventListener('click', update);
  textarea.addEventListener('blur', close);
  textarea.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') update();
  });
  textarea.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key === ' ') {
      e.preventDefault();
      update();
      return;
    }
    if (!shown) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + shown.items.length) % shown.items.length;
      mark();
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      accept(sel);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  new ResizeObserver(draw).observe(wrap); // wrapping changes with the width; also does the first draw
}
