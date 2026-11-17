import type { LevelDoc } from '@wst/engine';

/** What the Triggers and Strings pages need from the editor: the document, a way to change it as one undo step, and a notice. */
export interface PageHost {
  /** The element the page draws into (the editor's page area). */
  readonly root: HTMLElement;
  doc(): LevelDoc;
  /** Makes `next` the document (one undo step); the editor then calls `sync` on the page. */
  commit(next: LevelDoc): void;
  notice(text: string, good?: boolean): void;
  /** Where a portrait picture comes from (the campaign's images route); left out, previews show the CRT static. */
  portraitUrl?: (ref: string | undefined) => string | undefined;
}

export interface PageHandle {
  /** Draws the page from scratch. */
  render(): void;
  /** The document changed somewhere (a commit, undo, a rename on the map): redraw what is out of date, unless the user is typing in the page. */
  sync(): void;
  /** Applies anything typed but not yet committed (before the page is left or the level saved). */
  flush(): void;
  /** The page is going away (tab left, editor closed). */
  dispose(): void;
}

export const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
