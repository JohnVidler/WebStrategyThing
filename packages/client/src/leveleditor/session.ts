import { parseLevel, serialiseLevel, type LevelBriefing, type LevelDoc } from '@wst/engine';
import { History } from './history';

/**
 * The editor's document state without any DOM: the current document, undo and redo, and what was last saved (for the
 * "unsaved changes" guard). Every change goes through `commit`, which records the document as it was before.
 */
export class EditorSession {
  readonly history = new History<LevelDoc>();
  private saved: string;

  constructor(
    private current: LevelDoc,
    /** Text of the document last written to a file; a fresh or restored document counts as unsaved when it differs. */
    savedText?: string,
  ) {
    this.saved = savedText ?? serialiseLevel(current);
  }

  get doc(): LevelDoc {
    return this.current;
  }

  /** Makes `next` the document (one undo step). A change that returns the same object is ignored. */
  commit(next: LevelDoc): boolean {
    if (next === this.current) return false;
    this.history.push(this.current);
    this.current = next;
    this.burst = false;
    return true;
  }

  /** True while the last change was a burst step (arrow-key nudges), so the next one may join it. */
  private burst = false;

  /** Like `commit`, but when `join` and the last change was a burst step too, it replaces that step instead of adding one (one undo per burst). */
  commitBurst(next: LevelDoc, join: boolean): boolean {
    if (next === this.current) return false;
    if (join && this.burst && this.history.canUndo) {
      this.current = next;
      return true;
    }
    this.history.push(this.current);
    this.current = next;
    this.burst = true;
    return true;
  }

  undo(): boolean {
    const back = this.history.undo(this.current);
    if (!back) return false;
    this.current = back;
    this.burst = false;
    return true;
  }

  redo(): boolean {
    const next = this.history.redo(this.current);
    if (!next) return false;
    this.current = next;
    this.burst = false;
    return true;
  }

  /** Replaces the document outright (New, Open): no undo across it. */
  replace(doc: LevelDoc, saved = true): void {
    this.current = doc;
    this.burst = false;
    this.history.clear();
    this.saved = saved ? serialiseLevel(doc) : '';
  }

  markSaved(): void {
    this.saved = serialiseLevel(this.current);
  }

  get dirty(): boolean {
    return serialiseLevel(this.current) !== this.saved;
  }
}

/** Runs a document through the parser, so a hand-edited document is canonical (capped strings, no stray fields). Returns it unchanged if the parser would refuse it. */
export function normalise(doc: LevelDoc): LevelDoc {
  return parseLevel(JSON.parse(serialiseLevel(doc))).doc ?? doc;
}

/** Text of a list, one entry per line; blank lines dropped. */
export const linesOf = (text: string): string[] => text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);

/** Story paragraphs: separated by blank lines, line breaks inside a paragraph kept as spaces. */
export const paragraphsOf = (text: string): string[] =>
  text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(' '))
    .filter((p) => p.length > 0);

export const textOfParagraphs = (p: readonly string[]): string => p.join('\n\n');
export const textOfLines = (l: readonly string[]): string => l.join('\n');

/** The document with its name and briefing replaced (canonicalised). */
export function withBriefing(doc: LevelDoc, name: string, briefing: LevelBriefing, description = doc.meta.description ?? ''): LevelDoc {
  return normalise({ ...doc, meta: { name, description, briefing } });
}
