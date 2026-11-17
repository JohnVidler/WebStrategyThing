import { cleanPortrait, portraitOf, type LevelDoc } from '@wst/engine';
import { playBriefing, type BriefingPlayback } from '../briefingPlayer';
import { PortraitBox } from '../portraitBox';
import { esc, type PageHandle, type PageHost } from './pageKit';
import { addString, deleteString, keyError, MAX_SPEAKER, MAX_STRINGS, MAX_TEXT, missingKeys, renameKey, setSpeakerPortrait, setString, speakerNames, stringRows } from './strings';

/**
 * The Strings tab: the level's dialogue lines, keyed, each with a speaker. A key is a constant in the triggers (`say(S_WELCOME)`); the page
 * says which lines no trigger uses and offers to create the ones a trigger uses but the level lacks.
 */
export function mountStrings(host: PageHost): PageHandle {
  let shown: LevelDoc | undefined;
  let preview: BriefingPlayback | undefined;
  /** Portrait boxes drawn in the page (their static stops with the page). */
  let boxes: PortraitBox[] = [];
  const stopAll = (): void => {
    preview?.stop();
    preview = undefined;
    boxes.forEach((b) => b.hide());
    boxes = [];
  };

  const render = (): void => {
    stopAll();
    const doc = host.doc();
    shown = doc;
    const rows = stringRows(doc);
    const missing = missingKeys(doc);
    const speakers = speakerNames(doc);
    host.root.innerHTML = `<div class="le-panel le-strings">
      <h3>Strings</h3>
      <p class="muted">Dialogue and message lines. A trigger shows one with <code>say(S_KEY)</code>; the constant is the key in capitals. ${rows.length} of ${MAX_STRINGS}.</p>
      ${missing.length ? `<div class="le-missing" role="group" aria-label="Keys the triggers use that have no line"><strong>Used by a trigger but not defined:</strong> ${missing.map((k) => `<button type="button" data-create="${esc(k)}" title="Create this line">+ ${esc(k)}</button>`).join(' ')}</div>` : ''}
      <details class="le-s-speakers" ${Object.keys(doc.speakers ?? {}).length ? 'open' : ''}><summary>Speaker portraits (${Object.keys(doc.speakers ?? {}).length})</summary>
        <p class="muted">A portrait set here is used for every line the speaker says, in messages and in the briefing (<code>[say Name]</code>). A line's own portrait wins. The portrait is an image file in the campaign's <code>images</code> folder (png, jpg or webp); with none, the message shows a screen of static.</p>
        ${speakers.map((s) => `<div class="le-s-spk" data-speaker="${esc(s)}"><span class="le-s-pbox"></span><span class="le-s-spkname">${esc(s)}</span><input class="le-s-spkportrait" value="${esc(doc.speakers?.[s] ?? '')}" maxlength="100" placeholder="portrait.png" aria-label="Portrait for ${esc(s)}" spellcheck="false" /></div>`).join('') || '<p class="le-empty">No speakers yet: give a line a speaker.</p>'}
      </details>
      <div class="le-row"><button type="button" id="le-s-add" class="primary">Add line</button></div>
      <datalist id="le-s-speakers">${speakers.map((s) => `<option value="${esc(s)}"></option>`).join('')}</datalist>
      <div class="le-s-list">${rows.length ? rows.map((r) => `<div class="le-s-row" data-key="${esc(r.key)}">
        <div class="le-s-head">
          <input class="le-s-key" value="${esc(r.key)}" maxlength="40" aria-label="Key" spellcheck="false" />
          <code class="muted">${esc(r.constant)}</code>
          ${r.used ? '' : '<span class="le-badge warn" title="No trigger uses this line">unused</span>'}
          <input class="le-s-speaker" value="${esc(r.speaker)}" maxlength="${MAX_SPEAKER}" list="le-s-speakers" placeholder="Speaker" aria-label="Speaker" />
          <span class="le-s-pbox" data-line="${esc(r.key)}"></span>
          <input class="le-s-portrait" value="${esc(r.portrait)}" maxlength="100" placeholder="${esc(doc.speakers?.[r.speaker] ?? 'portrait.png')}" title="Optional picture for this line: an image file in the campaign's images folder. Left empty, the speaker's portrait is used, else a screen of static." aria-label="Portrait" spellcheck="false" />
          <button type="button" class="le-s-prev" title="Show this message as the player will see it">Preview</button>
          <button type="button" class="le-s-del" title="Delete this line" aria-label="Delete line ${esc(r.key)}">Delete</button>
        </div>
        <textarea class="le-s-text" rows="2" maxlength="${MAX_TEXT}" placeholder="What is said (tags: [wait 2s] [play ui.confirm])" aria-label="Text">${esc(r.text)}</textarea>
        <div class="le-s-show campaign-story briefing-text" hidden></div>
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
    const url = host.portraitUrl ?? (() => undefined);
    const addBox = (into: HTMLElement, ref: string | undefined): void => {
      const box = new PortraitBox(url);
      box.show(ref);
      boxes.push(box);
      into.replaceChildren(box.el);
    };
    host.root.querySelectorAll<HTMLElement>('.le-s-spk').forEach((row) => {
      const name = row.dataset.speaker!;
      addBox(row.querySelector<HTMLElement>('.le-s-pbox')!, host.doc().speakers?.[name]);
      const input = row.querySelector<HTMLInputElement>('.le-s-spkportrait')!;
      input.onchange = () => {
        const v = input.value.trim();
        const next = setSpeakerPortrait(host.doc(), name, v);
        if (v && next === host.doc() && !cleanPortrait(v)) {
          host.notice("A portrait is an image file name (png, jpg or webp) in the campaign's images folder: no addresses or folders.");
          input.value = host.doc().speakers?.[name] ?? '';
          return;
        }
        act(next);
      };
    });
    host.root.querySelectorAll<HTMLElement>('.le-s-row').forEach((row) => {
      const key = row.dataset.key!;
      const field = <T extends HTMLElement>(sel: string): T => row.querySelector<T>(sel)!;
      const line = host.doc().strings[key];
      addBox(field<HTMLElement>('.le-s-pbox'), line ? portraitOf(host.doc(), line) : undefined);
      field<HTMLButtonElement>('.le-s-prev').onclick = () => {
        const cur = host.doc().strings[key];
        const into = field<HTMLElement>('.le-s-show');
        if (!cur) return;
        preview?.stop();
        into.hidden = false;
        // The speaker block the message makes: portrait from the line, else the speaker table; the text with its tags.
        const speakers = { ...host.doc().speakers, ...(cur.speaker && cur.portrait && { [cur.speaker]: cur.portrait }) };
        preview = playBriefing(into, [`[say ${(cur.speaker || 'Unknown').replace(/[\[\]]/g, '')}]${cur.text}`], { instant: false, speakers, portraitUrl: url, sounds: false });
      };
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
        if (v && !cleanPortrait(v)) {
          host.notice('A portrait is an image file name (png, jpg or webp) in the campaign\'s images folder: no addresses or folders.');
          portrait.value = host.doc().strings[key]?.portrait ?? '';
          return;
        }
        act(setString(host.doc(), key, { portrait: v }));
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
      stopAll();
      host.root.innerHTML = '';
    },
  };
}
