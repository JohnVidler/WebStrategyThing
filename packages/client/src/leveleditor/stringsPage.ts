import { PORTRAIT_ID, type LevelDoc } from '@wst/engine';
import { esc, type PageHandle, type PageHost } from './pageKit';
import { addString, deleteString, keyError, MAX_SPEAKER, MAX_STRINGS, MAX_TEXT, missingKeys, renameKey, setString, stringRows } from './strings';

/**
 * The Strings tab: the level's dialogue lines, keyed, each with a speaker. A key is a constant in the triggers (`say(S_WELCOME)`); the page
 * says which lines no trigger uses and offers to create the ones a trigger uses but the level lacks.
 */
export function mountStrings(host: PageHost): PageHandle {
  let shown: LevelDoc | undefined;

  const render = (): void => {
    const doc = host.doc();
    shown = doc;
    const rows = stringRows(doc);
    const missing = missingKeys(doc);
    const speakers = [...new Set([...doc.factions.map((f) => f.name), ...rows.map((r) => r.speaker).filter(Boolean)])];
    host.root.innerHTML = `<div class="le-panel le-strings">
      <h3>Strings</h3>
      <p class="muted">Dialogue and message lines. A trigger shows one with <code>say(S_KEY)</code>; the constant is the key in capitals. ${rows.length} of ${MAX_STRINGS}.</p>
      ${missing.length ? `<div class="le-missing" role="group" aria-label="Keys the triggers use that have no line"><strong>Used by a trigger but not defined:</strong> ${missing.map((k) => `<button type="button" data-create="${esc(k)}" title="Create this line">+ ${esc(k)}</button>`).join(' ')}</div>` : ''}
      <div class="le-row"><button type="button" id="le-s-add" class="primary">Add line</button></div>
      <datalist id="le-s-speakers">${speakers.map((s) => `<option value="${esc(s)}"></option>`).join('')}</datalist>
      <div class="le-s-list">${rows.length ? rows.map((r) => `<div class="le-s-row" data-key="${esc(r.key)}">
        <div class="le-s-head">
          <input class="le-s-key" value="${esc(r.key)}" maxlength="40" aria-label="Key" spellcheck="false" />
          <code class="muted">${esc(r.constant)}</code>
          ${r.used ? '' : '<span class="le-badge warn" title="No trigger uses this line">unused</span>'}
          <input class="le-s-speaker" value="${esc(r.speaker)}" maxlength="${MAX_SPEAKER}" list="le-s-speakers" placeholder="Speaker" aria-label="Speaker" />
          <input class="le-s-portrait" value="${esc(r.portrait)}" maxlength="40" placeholder="Portrait id" title="Optional picture id for this speaker (letters, digits, _ . -). Saved with the level; the game does not show portraits yet." aria-label="Portrait id" spellcheck="false" />
          <button type="button" class="le-s-del" title="Delete this line" aria-label="Delete line ${esc(r.key)}">Delete</button>
        </div>
        <textarea class="le-s-text" rows="2" maxlength="${MAX_TEXT}" placeholder="What is said" aria-label="Text">${esc(r.text)}</textarea>
      </div>`).join('') : '<p class="le-empty">No lines yet.</p>'}</div>
    </div>`;
    wire();
  };

  const wire = (): void => {
    const q = <T extends HTMLElement>(sel: string, from: ParentNode = host.root): T | null => from.querySelector<T>(sel);
    const act = (next: LevelDoc): void => {
      host.commit(next);
      render();
    };
    q('#le-s-add')!.onclick = () => {
      const next = addString(host.doc());
      if (next === host.doc()) host.notice(`A level can hold ${MAX_STRINGS} lines.`);
      else act(next);
    };
    host.root.querySelectorAll<HTMLButtonElement>('[data-create]').forEach((b) => (b.onclick = () => act(addString(host.doc(), b.dataset.create!))));
    host.root.querySelectorAll<HTMLElement>('.le-s-row').forEach((row) => {
      const key = row.dataset.key!;
      const field = <T extends HTMLElement>(sel: string): T => row.querySelector<T>(sel)!;
      const keyInput = field<HTMLInputElement>('.le-s-key');
      keyInput.onchange = () => {
        const r = renameKey(host.doc(), key, keyInput.value);
        if (r.error) {
          host.notice(r.error);
          keyInput.value = key;
        } else act(r.doc);
      };
      const speaker = field<HTMLInputElement>('.le-s-speaker');
      speaker.onchange = () => {
        host.commit(setString(host.doc(), key, { speaker: speaker.value.trim() }));
        shown = host.doc();
      };
      const portrait = field<HTMLInputElement>('.le-s-portrait');
      portrait.onchange = () => {
        const v = portrait.value.trim();
        if (v && !PORTRAIT_ID.test(v)) {
          host.notice('A portrait id uses letters, digits, _ . and - (up to 40).');
          portrait.value = host.doc().strings[key]?.portrait ?? '';
          return;
        }
        host.commit(setString(host.doc(), key, { portrait: v }));
        shown = host.doc();
      };
      const text = field<HTMLTextAreaElement>('.le-s-text');
      text.onchange = () => {
        host.commit(setString(host.doc(), key, { text: text.value }));
        shown = host.doc();
      };
      field<HTMLButtonElement>('.le-s-del').onclick = () => act(deleteString(host.doc(), key));
      keyInput.oninput = () => keyInput.classList.toggle('bad', keyInput.value.trim() !== key && keyError(host.doc(), keyInput.value.trim(), key) !== undefined);
    });
  };

  return {
    render,
    sync() {
      if (host.doc() !== shown && !host.root.contains(document.activeElement)) render();
    },
    flush() {
      // Typed text is committed on `change`, which fires when the field loses focus; make that happen now.
      const active = document.activeElement;
      if (active instanceof HTMLElement && host.root.contains(active)) active.blur();
    },
    dispose() {
      host.root.innerHTML = '';
    },
  };
}
