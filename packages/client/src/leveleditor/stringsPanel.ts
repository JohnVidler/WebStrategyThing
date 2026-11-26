import type { LevelDoc } from '@wst/engine';
import {
  addString,
  duplicateString,
  filterStrings,
  lengthLabel,
  moveString,
  removeString,
  renameString,
  setStringFields,
  STRING_CAPS,
  stringEntries,
  stringProblems,
  stringUse,
} from './strings';

/**
 * The Strings tab: the level's dialogue lines (key, speaker, text), how long each plays and whether the script uses it. Thin DOM over the
 * tested edits in `strings.ts`: it draws itself into an element, wires its events by delegation and commits each change as one undo step
 * (a field on change, not on every key). Search only hides rows, so typing in it never redraws the page.
 */

export interface StringsCtx {
  doc(): LevelDoc;
  /** Commits `next` as one undo step. */
  commit(next: LevelDoc): void;
  notice(text: string): void;
  confirm(html: string, yes: string): Promise<boolean>;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** What the search box holds; it survives the redraw after each commit. */
let query = '';

export function renderStringsPage(el: HTMLElement, ctx: StringsCtx): void {
  const active = document.activeElement;
  const key = active instanceof HTMLElement && el.contains(active) ? active.dataset.fk : undefined;
  draw(el, ctx);
  if (key) [...el.querySelectorAll<HTMLElement>('[data-fk]')].find((e) => e.dataset.fk === key)?.focus();
}

/** Shows the line `key` (a picked problem): clears the search so it is listed, scrolls to it and puts the cursor in its text. No animation. */
export function revealString(el: HTMLElement, ctx: StringsCtx, key: string): void {
  query = '';
  draw(el, ctx);
  const row = [...el.querySelectorAll<HTMLElement>('.le-string')].find((e) => e.dataset.key === key);
  row?.scrollIntoView({ block: 'nearest' });
  row?.querySelector<HTMLElement>('textarea')?.focus();
}

/** How the line reads in the game's dialogue box (the speaker in capitals over the text). */
const previewHtml = (speaker: string, text: string): string =>
  `<div class="le-say"><div class="le-say-who">${esc(speaker) || '&nbsp;'}</div><div class="le-say-text">${esc(text) || '<span class="muted">(empty)</span>'}</div></div>`;

function draw(el: HTMLElement, ctx: StringsCtx): void {
  const doc = ctx.doc();
  const entries = stringEntries(doc);
  const use = stringUse(doc);
  const shown = new Set(filterStrings(doc, query));
  const warnings = stringProblems(doc);
  const rows = entries.map((e, i) => {
    const k = esc(e.key);
    const tags = [
      use.unused.includes(e.key) ? '<span class="le-tag warn" title="No S_ constant of this key appears in the script">unused</span>' : '',
      use.clashes.includes(e.key) ? '<span class="le-tag bad" title="Another line gives the same constant">clash</span>' : '',
    ].join('');
    return `<div class="le-string" data-key="${k}"${shown.has(e.key) ? '' : ' hidden'}>
      <div class="le-row">
        <label>Key <input value="${k}" maxlength="40" data-fk="key:${k}" data-f="key" class="le-key" /></label>
        <label>Speaker <input value="${esc(e.speaker)}" maxlength="${STRING_CAPS.speaker}" data-fk="speaker:${k}" data-f="speaker" /></label>
        <span class="muted le-len" data-len>${lengthLabel(e.text)}</span>${tags}
      </div>
      <textarea rows="2" maxlength="${STRING_CAPS.text}" data-fk="text:${k}" data-f="text" aria-label="Text of ${k}">${esc(e.text)}</textarea>
      <div class="le-row"><div class="le-previewbox" data-preview>${previewHtml(e.speaker, e.text)}</div>
        <button data-act="up" data-key="${k}" data-fk="up:${k}" title="Move up"${i === 0 ? ' disabled' : ''}>Up</button>
        <button data-act="down" data-key="${k}" data-fk="down:${k}" title="Move down"${i === entries.length - 1 ? ' disabled' : ''}>Down</button>
        <button data-act="dup" data-key="${k}" data-fk="dup:${k}">Duplicate</button>
        <button data-act="del" data-key="${k}" data-fk="del:${k}" class="le-danger">Delete</button></div>
    </div>`;
  });
  el.innerHTML = `<div class="le-panel le-rules">
    <h3>Strings</h3>
    <p class="le-hint">Dialogue lines for <code>say(S_KEY)</code> in the trigger script. A line with the key <code>INTRO</code> is the constant <code>S_INTRO</code>. The length beside each line is how long it stays up when the script says it: a short beat plus reading time.</p>
    <div class="le-row"><input type="search" placeholder="Search keys, speakers and text" value="${esc(query)}" data-fk="search" aria-label="Search lines" /><button data-act="add" data-fk="add">Add a line</button><span class="muted">${entries.length} of ${STRING_CAPS.count}</span></div>
    ${warnings.map((w) => `<p class="le-warn">${esc(w.text)}</p>`).join('')}
    ${rows.join('') || '<p class="le-empty">No dialogue lines yet. Add one, then say it from a trigger.</p>'}
    <p class="le-empty" data-nomatch hidden>No line matches the search.</p>
  </div>`;
  updateNoMatch(el);
  wire(el, ctx);
}

const updateNoMatch = (el: HTMLElement): void => {
  const rows = [...el.querySelectorAll<HTMLElement>('.le-string')];
  const none = el.querySelector<HTMLElement>('[data-nomatch]');
  if (none) none.hidden = rows.length === 0 || rows.some((r) => !r.hidden);
};

function wire(el: HTMLElement, ctx: StringsCtx): void {
  const redraw = (): void => renderStringsPage(el, ctx);
  const apply = (next: LevelDoc): void => {
    if (next !== ctx.doc()) ctx.commit(next);
    else redraw();
  };
  const rowOf = (t: HTMLElement): HTMLElement | null => t.closest<HTMLElement>('.le-string');

  el.oninput = (ev) => {
    const t = ev.target as HTMLInputElement | HTMLTextAreaElement;
    if (t.dataset.fk === 'search') {
      query = t.value;
      const keep = new Set(filterStrings(ctx.doc(), query));
      el.querySelectorAll<HTMLElement>('.le-string').forEach((r) => (r.hidden = !keep.has(r.dataset.key!)));
      updateNoMatch(el);
      return;
    }
    const row = rowOf(t);
    if (!row || (t.dataset.f !== 'text' && t.dataset.f !== 'speaker')) return;
    const text = row.querySelector<HTMLTextAreaElement>('[data-f="text"]')!.value;
    const speaker = row.querySelector<HTMLInputElement>('[data-f="speaker"]')!.value;
    row.querySelector('[data-len]')!.textContent = lengthLabel(text);
    row.querySelector('[data-preview]')!.innerHTML = previewHtml(speaker, text);
  };

  el.onchange = (ev) => {
    const t = ev.target as HTMLInputElement | HTMLTextAreaElement;
    const row = rowOf(t);
    const key = row?.dataset.key;
    if (!row || key === undefined) return;
    const d = ctx.doc();
    switch (t.dataset.f) {
      case 'key': {
        const r = renameString(d, key, t.value);
        if (r.error) ctx.notice(r.error);
        return apply(r.doc);
      }
      case 'speaker': return apply(setStringFields(d, key, { speaker: t.value }));
      case 'text': return apply(setStringFields(d, key, { text: t.value }));
    }
  };

  el.onclick = (ev) => {
    const t = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
    if (!t) return;
    const d = ctx.doc();
    const key = t.dataset.key;
    switch (t.dataset.act) {
      case 'add': {
        const r = addString(d);
        if (r.error) ctx.notice(r.error);
        else query = '';
        return apply(r.doc);
      }
      case 'up': return apply(moveString(d, key!, -1));
      case 'down': return apply(moveString(d, key!, 1));
      case 'dup': {
        const r = duplicateString(d, key!);
        if (r.error) ctx.notice(r.error);
        return apply(r.doc);
      }
      case 'del': {
        const u = stringUse(d);
        const wasUsed = !u.unused.includes(key!) && !u.clashes.includes(key!);
        void (async () => {
          if (wasUsed && !(await ctx.confirm(`<p>The script uses <b>${esc(key!)}</b>. Delete the line anyway? (Undo brings it back.)</p>`, 'Delete'))) return;
          apply(removeString(ctx.doc(), key!));
        })();
        return;
      }
    }
  };
}
