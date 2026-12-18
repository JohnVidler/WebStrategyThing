/**
 * The briefing script: the text of a level's briefing story with inline `[tags]` that the player never
 * sees. A tag runs in order as the text types out:
 *
 *   [wait 2s]       pause (`2s`, `1.5s`, `400ms`; a bare number is seconds; at most 10 s); also ends the
 *                   current paragraph, so it reads as a blank line as well as a delay
 *   [play name]     play the sound with that event tag (for example `ui.confirm`)
 *   [say Name pic.png]  a speaker: the text that follows is Name speaking, shown with the portrait (an image file
 *                   in the campaign's images folder, or a shipped portrait id). The portrait may be left out (the
 *                   level's speaker table fills it in). `[say]` alone goes back to plain narration. A speaker
 *                   starts a new paragraph and lasts until the next `[say]`.
 *   [[              a literal `[`
 *
 * Each story paragraph is parsed on its own. The parser never throws: a bad tag is dropped from the
 * steps and reported in `problems` (the level editor shows them; the player just sees clean text).
 */

import { cleanPortrait } from '../game/campaignMedia';

export type BriefingStep =
  | { kind: 'text'; text: string }
  | { kind: 'wait'; ms: number }
  | { kind: 'play'; sound: string }
  /** Who speaks the text that follows; an empty name is the narrator again. `portrait` is a safe reference (`cleanPortrait`). */
  | { kind: 'speaker'; name: string; portrait?: string }
  /** Starts a new paragraph. */
  | { kind: 'para' };

export interface BriefingScript {
  steps: BriefingStep[];
  problems: string[];
}

export const BRIEFING_MAX_WAIT_MS = 10_000;
export const BRIEFING_SPEAKER_LENGTH = 40;
/** Looks like a file or address rather than part of a name: a slash, a colon or a short extension. */
const LOOKS_LIKE_FILE = /[/:\\]|\.[A-Za-z0-9]{2,5}$/;
const SOUND_TAG = /^[A-Za-z0-9._-]{1,40}$/;
const DURATION = /^(\d+(?:\.\d+)?)\s*(ms|s)?$/i;

/** Parses one tag body (the text between the brackets); a string is the problem. */
export function readTag(body: string, speakers?: Readonly<Record<string, string>>, warn?: string[]): BriefingStep | string {
  const [cmd = '', ...rest] = body.trim().split(/\s+/);
  const arg = rest.join(' ');
  switch (cmd.toLowerCase()) {
    case 'wait': {
      const m = DURATION.exec(arg);
      if (!m) return `[${body.trim()}]: wait needs a time such as 2s or 500ms.`;
      const ms = Math.round(Number(m[1]) * (m[2]?.toLowerCase() === 'ms' ? 1 : 1000));
      return { kind: 'wait', ms: Math.min(ms, BRIEFING_MAX_WAIT_MS) };
    }
    case 'play':
      return SOUND_TAG.test(arg) ? { kind: 'play', sound: arg } : `[${body.trim()}]: play needs a sound name such as ui.confirm.`;
    case 'say': {
      if (!rest.length) return { kind: 'speaker', name: '' };
      let portrait: string | undefined;
      let bad = false;
      const last = rest[rest.length - 1];
      if (rest.length > 1 && LOOKS_LIKE_FILE.test(last)) {
        rest.pop();
        portrait = cleanPortrait(last);
        bad = !portrait;
      }
      const name = rest.join(' ').slice(0, BRIEFING_SPEAKER_LENGTH);
      if (bad) warn?.push(`[${body.trim()}]: the portrait must be an image file name in the campaign's images folder (png, jpg or webp), not an address or a path; the speaker is shown without it.`);
      portrait ??= speakers?.[name] ? cleanPortrait(speakers[name]) : undefined;
      return { kind: 'speaker', name, ...(portrait && { portrait }) };
    }
    default:
      return `[${body.trim()}]: unknown tag "${cmd}" (use wait, play or say).`;
  }
}

/** The steps for a list of story paragraphs. Adjacent text pieces are merged; empty paragraphs vanish. */
export function parseBriefingScript(paragraphs: readonly string[], speakers?: Readonly<Record<string, string>>): BriefingScript {
  const steps: BriefingStep[] = [];
  const problems: string[] = [];
  /** True at the very start, or when the last text-bearing step is already a paragraph break (waits and sounds do not count). */
  const atBreak = (): boolean => {
    for (let i = steps.length - 1; i >= 0; i--) if (steps[i].kind === 'para') return true;
      else if (steps[i].kind === 'text') return false;
    return true;
  };
  for (const para of paragraphs) {
    const start = steps.length;
    const addedBreak = start > 0 && !atBreak();
    if (addedBreak) steps.push({ kind: 'para' });
    const from = steps.length;
    let buf = '';
    const flush = () => {
      if (buf) steps.push({ kind: 'text', text: buf });
      buf = '';
    };
    for (let i = 0; i < para.length; ) {
      const c = para[i];
      if (c !== '[') {
        buf += c;
        i++;
      } else if (para[i + 1] === '[') {
        buf += '[';
        i += 2;
      } else {
        const end = para.indexOf(']', i + 1);
        if (end < 0) {
          problems.push('A [ has no closing ]; the rest of the paragraph is shown as it is.');
          buf += para.slice(i);
          break;
        }
        const tag = readTag(para.slice(i + 1, end), speakers, problems);
        if (typeof tag === 'string') problems.push(tag);
        else {
          flush();
          // A wait doubles as a blank line: whatever follows starts a new paragraph.
          if ((tag.kind === 'wait' || tag.kind === 'speaker') && !atBreak()) steps.push({ kind: 'para' });
          steps.push(tag);
        }
        i = end + 1;
      }
    }
    flush();
    // A paragraph that is only tags still keeps its steps; one with nothing at all leaves no stray break.
    if (steps.length === from && addedBreak) steps.pop();
  }
  return { steps, problems };
}

/** The story with every tag removed (what the briefing says once it has finished typing). */
export const plainBriefing = (paragraphs: readonly string[]): string[] => {
  const out: string[] = [];
  let cur = '';
  for (const s of parseBriefingScript(paragraphs).steps) {
    if (s.kind === 'text') cur += s.text;
    else if (s.kind === 'para') (out.push(cur), (cur = ''));
  }
  out.push(cur);
  return out.filter(Boolean);
};

export interface BriefingBlock {
  /** Empty for narration. */
  speaker: string;
  portrait?: string;
  paragraphs: string[];
}

/** The finished briefing as blocks (narration and speakers) with every tag removed: what the text says once typed out. */
export function briefingBlocks(paragraphs: readonly string[], speakers?: Readonly<Record<string, string>>): BriefingBlock[] {
  const out: BriefingBlock[] = [];
  let cur: BriefingBlock = { speaker: '', paragraphs: [] };
  let text = '';
  const endPara = (): void => {
    if (text) cur.paragraphs.push(text);
    text = '';
  };
  const endBlock = (): void => {
    endPara();
    if (cur.paragraphs.length) out.push(cur);
  };
  for (const s of parseBriefingScript(paragraphs, speakers).steps) {
    if (s.kind === 'text') text += s.text;
    else if (s.kind === 'para') endPara();
    else if (s.kind === 'speaker') {
      endBlock();
      cur = { speaker: s.name, ...(s.portrait && { portrait: s.portrait }), paragraphs: [] };
    }
  }
  endBlock();
  return out;
}

/** The plain length of tagged text in characters plus its waits in milliseconds (for how long a comms message should stay up). */
export function briefingLength(text: string): { chars: number; waitMs: number } {
  let chars = 0;
  let waitMs = 0;
  for (const s of parseBriefingScript([text]).steps) {
    if (s.kind === 'text') chars += s.text.length;
    else if (s.kind === 'wait') waitMs += s.ms;
  }
  return { chars, waitMs };
}
