import { plainBriefing, type LevelDoc } from '@wst/engine';
import { playBriefing, type BriefingPlayback } from '../briefingPlayer';
import { hideBrokenImages } from '../campaignEnding';
import { reduceMotion } from '../settings';
import { SaveConflict, levelIdFromName, type DevCampaignFile, type DevServerStore } from './devStore';
import {
  CAMPAIGN_FIELDS,
  addableLevels,
  blocking,
  campaignProblems,
  insertAt,
  isDirty,
  levelIds,
  moveItem,
  newCampaignProblem,
  removeAt,
  toSave,
  withDefaults,
  type CampaignField,
  type CampaignFields,
} from './campaignDoc';

/**
 * The Campaign pane (M8): a full-editor layer for writing campaign.json without touching files. Left: the campaign's fields (a form built
 * from `CAMPAIGN_FIELDS`, so a new field is a row there) and its level list (order, add, remove from the list, Edit). Right: a preview
 * of the campaign page and of each level's briefing, drawn with the menu's own classes and the real briefing player.
 *
 * Nothing here moves or runs on a timer except the briefing player while "Play" is pressed (instant with Reduce motion), which stops
 * whenever the preview is redrawn or the pane closes. Saving checks the file's hash, so a file changed elsewhere is reported, never overwritten silently.
 */

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export interface CampaignPaneHost {
  /** Opens `campaign/level` in the editor; resolves true when it did (the pane then closes), false when the person kept their current level. */
  editLevel(ref: string): Promise<boolean>;
}

export interface CampaignPaneHandle {
  close(): Promise<boolean>;
}

/** Opens the pane over `root` (the editor's element). `startAt` is the campaign to show first. */
export function openCampaignPane(root: HTMLElement, store: DevServerStore, host: CampaignPaneHost, startAt = ''): CampaignPaneHandle {
  const pane = document.createElement('div');
  pane.className = 'le-cp';
  pane.setAttribute('role', 'dialog');
  pane.setAttribute('aria-label', 'Campaigns');
  pane.innerHTML = `
    <header class="le-cp-top">
      <strong>Campaigns</strong>
      <select class="cp-pick" aria-label="Campaign"></select>
      <button type="button" class="cp-new">New campaign…</button>
      <span class="cp-dirty le-dirty" hidden>unsaved</span>
      <span class="le-spacer"></span>
      <button type="button" class="cp-reload" title="Read campaign.json again, dropping the changes made here">Reload</button>
      <button type="button" class="cp-save primary" title="Write campaign.json (Ctrl+S)">Save</button>
      <button type="button" class="cp-close" title="Back to the level (Esc)">Close</button>
    </header>
    <div class="le-cp-msg" role="status" hidden></div>
    <div class="le-cp-body">
      <section class="le-cp-form" aria-label="Campaign settings"></section>
      <section class="le-cp-preview" aria-label="Preview"></section>
    </div>`;
  root.appendChild(pane);
  const q = <T extends HTMLElement>(sel: string): T => pane.querySelector<T>(sel)!;
  const pick = q<HTMLSelectElement>('.cp-pick');
  const dirtyMark = q('.cp-dirty');
  const saveBtn = q<HTMLButtonElement>('.cp-save');
  const msg = q('.le-cp-msg');
  const form = q('.le-cp-form');
  const preview = q('.le-cp-preview');

  let files: DevCampaignFile[] = [];
  let cur: DevCampaignFile | undefined;
  let fields: CampaignFields = {};
  let saved: CampaignFields = {};
  let hash = '';
  /** What the preview shows: -1 the campaign page, otherwise an index into the level list. */
  let showing = -1;
  let playing: BriefingPlayback | undefined;
  let closed = false;
  let token = 0;
  const docs = new Map<string, LevelDoc | string>();

  // --- messages ----------------------------------------------------------------------------
  const say = (text: string, good = false, buttons: readonly { label: string; run: () => void }[] = []): void => {
    msg.hidden = !text;
    msg.className = `le-cp-msg ${good ? 'good' : 'bad'}`;
    msg.replaceChildren();
    if (!text) return;
    const span = document.createElement('span');
    span.textContent = text;
    msg.appendChild(span);
    for (const b of buttons) {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = b.label;
      el.onclick = () => b.run();
      msg.appendChild(el);
    }
  };

  /** Asks a yes/no question in the message bar; resolves false when anything else is done first. */
  const confirm = (text: string, yes: string, no: string): Promise<boolean> =>
    new Promise((resolve) => {
      say(text, false, [
        { label: yes, run: () => (say(''), resolve(true)) },
        { label: no, run: () => (say(''), resolve(false)) },
      ]);
      msg.querySelector<HTMLElement>('button:last-child')?.focus();
    });

  const dirty = (): boolean => !!cur && isDirty(fields, saved);
  const existing = (): string[] => cur?.levels.filter((l) => l.exists).map((l) => l.id) ?? [];
  const problems = (): Record<string, string> => (cur ? campaignProblems(fields, existing()) : {});

  /** Leaves unsaved changes only with the person's say-so. */
  const canLeave = async (): Promise<boolean> => !dirty() || (await confirm('This campaign has changes that are not saved.', 'Discard them', 'Keep editing'));

  // --- loading -----------------------------------------------------------------------------
  const adopt = (file: DevCampaignFile | undefined): void => {
    cur = file;
    hash = file?.hash ?? '';
    fields = withDefaults(file?.fields ?? {});
    saved = clone(fields);
    showing = -1;
    docs.clear();
  };

  const load = async (id = cur?.id ?? ''): Promise<void> => {
    try {
      files = await store.campaignFiles();
    } catch (err) {
      files = [];
      adopt(undefined);
      say(messageOf(err));
      return draw();
    }
    adopt(files.find((f) => f.id === id) ?? files[0]);
    say('');
    draw();
  };

  // --- state refresh (no redraw, so typing keeps its caret) ----------------------------------
  const refresh = (): void => {
    const all = problems();
    const stop = cur ? blocking(all, fields) : {};
    dirtyMark.hidden = !dirty();
    saveBtn.disabled = !cur || Object.keys(stop).length > 0;
    form.querySelectorAll<HTMLElement>('[data-err]').forEach((el) => {
      const text = all[el.dataset.err!] ?? '';
      el.textContent = text;
      el.hidden = !text;
      el.classList.toggle('advice', !!text && !stop[el.dataset.err!]);
    });
    form.querySelectorAll<HTMLElement>('[data-count]').forEach((el) => (el.textContent = `${(fields[el.dataset.count!] as string[]).length}`));
  };

  // --- form --------------------------------------------------------------------------------
  const fieldHtml = (f: CampaignField): string => {
    const hint = f.hint ? `<small class="le-hint">${esc(f.hint)}</small>` : '';
    const err = `<small class="le-ferr" data-err="${esc(f.key)}" role="alert" hidden></small>`;
    if (f.kind === 'paragraphs') {
      const list = fields[f.key] as string[];
      const rows = list
        .map(
          (text, i) => `<div class="le-cp-para"><textarea data-para="${esc(f.key)}" data-i="${i}" rows="3" aria-label="${esc(f.label)} paragraph ${i + 1}" spellcheck="true">${esc(text)}</textarea>
            <div class="le-cp-tools"><button type="button" data-act="para-up" data-key="${esc(f.key)}" data-i="${i}" title="Move up"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" data-act="para-down" data-key="${esc(f.key)}" data-i="${i}" title="Move down"${i === list.length - 1 ? ' disabled' : ''}>↓</button><button type="button" data-act="para-del" data-key="${esc(f.key)}" data-i="${i}" title="Remove this paragraph">✕</button></div></div>`,
        )
        .join('');
      return `<div class="le-cp-field"><h3>${esc(f.label)} <small class="muted">(<span data-count="${esc(f.key)}"></span>)</small></h3>${hint}${rows}<div class="le-row"><button type="button" data-act="para-add" data-key="${esc(f.key)}">Add paragraph</button></div>${err}</div>`;
    }
    const value = fields[f.key] as string | number;
    const input =
      f.kind === 'number'
        ? `<input type="number" data-field="${esc(f.key)}" value="${esc(String(value))}"${f.min !== undefined ? ` min="${f.min}"` : ''}${f.max !== undefined ? ` max="${f.max}"` : ''} />`
        : `<input type="text" data-field="${esc(f.key)}" value="${esc(String(value))}"${f.max !== undefined ? ` maxlength="${f.max + 20}"` : ''} placeholder="${esc(f.placeholder ?? '')}" autocomplete="off" />`;
    return `<div class="le-cp-field"><label>${esc(f.label)}${input}</label>${hint}${err}</div>`;
  };

  const levelsHtml = (): string => {
    const maps = levelIds(fields);
    const info = new Map((cur?.levels ?? []).map((l) => [l.id, l]));
    const rows = maps
      .map((id, i) => {
        const l = info.get(id);
        const ok = l?.exists === true;
        return `<li class="le-cp-level${ok ? '' : ' missing'}"><span class="camp-num">${i + 1}</span><span class="le-cp-lname"><b>${esc(l?.name ?? id)}</b> <small class="muted">${esc(id)}${ok ? '' : ' · no file'}</small></span>
          <span class="le-cp-tools"><button type="button" data-act="lvl-view" data-i="${i}" title="Show its briefing in the preview">Preview</button><button type="button" data-act="lvl-edit" data-i="${i}" title="Open this level in the editor"${ok ? '' : ' disabled'}>Edit</button><button type="button" data-act="lvl-up" data-i="${i}" title="Play earlier"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" data-act="lvl-down" data-i="${i}" title="Play later"${i === maps.length - 1 ? ' disabled' : ''}>↓</button><button type="button" data-act="lvl-del" data-i="${i}" title="Take it off the list (the file stays)">Remove</button></span></li>`;
      })
      .join('');
    const more = addableLevels(existing(), maps);
    const add = more.length
      ? `<div class="le-row"><label>Add a level <select data-add>${more.map((id) => `<option value="${esc(id)}">${esc(info.get(id)?.name ?? id)} (${esc(id)})</option>`).join('')}</select></label><button type="button" data-act="lvl-add">Add to the list</button></div>`
      : '<p class="le-hint">Every level file of this campaign is on the list. Make more with Save as… in the editor.</p>';
    return `<div class="le-cp-field"><h3>Levels <small class="muted">(play order)</small></h3>${maps.length ? `<ol class="le-cp-levels">${rows}</ol>` : '<p class="le-hint">No levels yet.</p>'}${add}<small class="le-ferr" data-err="maps" role="alert" hidden></small></div>`;
  };

  const formHtml = (): string => `<h3>${cur ? `${esc(cur.id)}/campaign.json` : 'No campaign'}</h3>${CAMPAIGN_FIELDS.map(fieldHtml).join('')}${levelsHtml()}`;

  const setList = (key: string, list: string[]): void => {
    fields = { ...fields, [key]: list };
    draw();
  };

  const onAction = async (button: HTMLElement): Promise<void> => {
    const act = button.dataset.act!;
    const key = button.dataset.key ?? 'maps';
    const i = Number(button.dataset.i);
    const list = (key === 'maps' ? levelIds(fields) : (fields[key] as string[])).slice();
    switch (act) {
      case 'para-add':
        return setList(key, [...list, '']);
      case 'para-up':
        return setList(key, moveItem(list, i, i - 1));
      case 'para-down':
        return setList(key, moveItem(list, i, i + 1));
      case 'para-del':
        return setList(key, removeAt(list, i));
      case 'lvl-up':
        showing = showing === i ? i - 1 : showing;
        return setList('maps', moveItem(list, i, i - 1));
      case 'lvl-down':
        showing = showing === i ? i + 1 : showing;
        return setList('maps', moveItem(list, i, i + 1));
      case 'lvl-del':
        showing = -1;
        return setList('maps', removeAt(list, i));
      case 'lvl-add': {
        const id = form.querySelector<HTMLSelectElement>('select[data-add]')?.value;
        if (id) setList('maps', insertAt(list, list.length, id));
        return;
      }
      case 'lvl-view':
        showing = i;
        return drawPreview();
      case 'lvl-edit': {
        const ref = `${cur!.id}/${list[i]}`;
        if (dirty() && !(await confirm('This campaign has changes that are not saved. Open the level anyway?', 'Open it', 'Stay here'))) return;
        say('');
        try {
          if (await host.editLevel(ref)) shut();
        } catch (err) {
          say(messageOf(err));
        }
      }
    }
  };

  const wireForm = (): void => {
    form.querySelectorAll<HTMLInputElement>('input[data-field]').forEach((el) => {
      el.oninput = () => {
        const f = CAMPAIGN_FIELDS.find((x) => x.key === el.dataset.field)!;
        fields = { ...fields, [f.key]: f.kind === 'number' ? (el.value === '' ? NaN : Number(el.value)) : el.value };
        refresh();
        if (showing === -1 || f.key === 'name') drawPreview();
      };
    });
    form.querySelectorAll<HTMLTextAreaElement>('textarea[data-para]').forEach((el) => {
      el.oninput = () => {
        const key = el.dataset.para!;
        const list = (fields[key] as string[]).slice();
        list[Number(el.dataset.i)] = el.value;
        fields = { ...fields, [key]: list };
        refresh();
        if (showing === -1) drawPreview();
      };
    });
    form.querySelectorAll<HTMLButtonElement>('button[data-act]').forEach((b) => (b.onclick = () => void onAction(b)));
  };

  // --- preview -----------------------------------------------------------------------------
  const section = (title: string, items: readonly string[]): string => (items.length ? `<h3>${title}</h3><ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');

  /** A picture from the campaign's images folder as the menu shows it; nothing for a missing or invalid name. */
  const pic = (name: unknown, alt: string): string => {
    const url = cur && typeof name === 'string' ? store.imageUrl(cur.id, name.trim()) : undefined;
    return url ? `<img class="camp-image" src="${esc(url)}" alt="${esc(alt)}" loading="lazy" decoding="async" />` : '';
  };

  async function drawPreview(): Promise<void> {
    playing?.stop();
    playing = undefined;
    const mine = ++token;
    if (!cur) {
      preview.innerHTML = '<p class="le-hint">Nothing to preview.</p>';
      return;
    }
    const maps = levelIds(fields);
    const name = String(fields.name ?? '').trim() || cur.id;
    const info = new Map(cur.levels.map((l) => [l.id, l]));
    const options = [`<option value="-1"${showing === -1 ? ' selected' : ''}>Campaign page</option>`, ...maps.map((id, i) => `<option value="${i}"${showing === i ? ' selected' : ''}>Level ${i + 1}: ${esc(info.get(id)?.name ?? id)}</option>`)].join('');
    const head = `<div class="le-row"><label>Preview <select data-prev>${options}</select></label><small class="muted">as a player sees it</small></div>`;
    const wirePick = (): void => {
      const sel = preview.querySelector<HTMLSelectElement>('select[data-prev]');
      if (sel) sel.onchange = () => ((showing = Number(sel.value)), void drawPreview());
    };
    if (showing < 0 || showing >= maps.length) {
      showing = -1;
      const story = (fields.story as string[]).map((s) => s.trim()).filter(Boolean);
      const rows = maps.map((id, i) => `<li><button type="button" tabindex="-1" disabled><span class="camp-num">${i + 1}</span><b>${esc(info.get(id)?.name ?? id)}</b><small>${i === 0 ? 'Ready' : 'Locked'}</small></button></li>`).join('');
      const endStory = plainBriefing((fields['ending.story'] as string[]).map((s) => s.trim()).filter(Boolean));
      const endTitle = String(fields['ending.title'] ?? '').trim() || 'Campaign complete';
      const music = String(fields.music ?? '').trim();
      const ending = `<h3>Ending</h3><div class="campaign-ending"><h4>${esc(endTitle)}</h4>${pic(fields['ending.image'], endTitle)}<div class="campaign-story">${endStory.map((s) => `<p>${esc(s)}</p>`).join('') || '<p class="muted">(no ending story: players see a short default)</p>'}</div></div>`;
      preview.innerHTML = `${head}<div class="campaign-panel le-cp-sample"><h2>${esc(name)}</h2>${pic(fields.image, name)}${music ? `<p class="muted">Music: ${esc(music)}</p>` : ''}<div class="campaign-story">${story.map((s) => `<p>${esc(s)}</p>`).join('') || '<p class="muted">(no story yet)</p>'}</div><button type="button" class="primary" tabindex="-1" disabled>Start campaign</button><h3>Levels</h3><ol class="campaign-levels">${rows}</ol>${ending}</div>`;
      hideBrokenImages(preview);
      return wirePick();
    }
    const id = maps[showing];
    const ref = `${cur.id}/${id}`;
    preview.innerHTML = `${head}<p class="le-hint">Reading ${esc(id)}…</p>`;
    wirePick();
    let doc = docs.get(ref);
    if (doc === undefined) {
      try {
        doc = await store.peek(ref);
      } catch (err) {
        doc = messageOf(err);
      }
      docs.set(ref, doc);
    }
    if (mine !== token || closed) return;
    if (typeof doc === 'string') {
      preview.innerHTML = `${head}<p class="le-badtext">${esc(doc)}</p>`;
      return wirePick();
    }
    const b = doc.meta.briefing;
    preview.innerHTML = `${head}<div class="campaign-panel le-cp-sample"><div class="briefing">
      <h2>${esc(b.title || doc.meta.name)}</h2>
      ${pic(b.image, b.title || doc.meta.name)}
      <p class="muted">${esc(name)} · Level ${showing + 1} of ${maps.length} · ${esc(doc.meta.name)} · ${doc.terrain.width} × ${doc.terrain.height}</p>
      <div class="campaign-story briefing-text" data-story></div>
      <div>${section('Objectives', b.objectives)}${section('Tips', b.tips)}</div>
      <div class="le-row"><button type="button" data-play>Play the typing</button><small class="muted">${reduceMotion() ? 'Reduce motion is on: shown at once.' : 'Plays as in the game, without sounds.'}</small></div></div></div>`;
    wirePick();
    hideBrokenImages(preview);
    const storyEl = preview.querySelector<HTMLElement>('[data-story]')!;
    playBriefing(storyEl, b.story, { instant: true, sounds: false });
    preview.querySelector<HTMLButtonElement>('[data-play]')!.onclick = () => {
      playing?.stop();
      playing = playBriefing(storyEl, b.story, { instant: reduceMotion(), sounds: false });
    };
  }

  // --- drawing -----------------------------------------------------------------------------
  function draw(): void {
    pick.innerHTML = files.map((f) => `<option value="${esc(f.id)}"${f.id === cur?.id ? ' selected' : ''}>${esc(String(f.fields.name ?? f.id))} (${esc(f.id)})</option>`).join('') || '<option value="">(no campaigns)</option>';
    pick.disabled = files.length === 0;
    form.innerHTML = formHtml();
    wireForm();
    refresh();
    void drawPreview();
  }

  // --- save, reload, new campaign ---------------------------------------------------------------
  const save = async (overwriteHash?: string): Promise<void> => {
    if (!cur || saveBtn.disabled) return;
    const id = cur.id;
    const sending = toSave(fields);
    try {
      const done = await store.saveCampaign(id, sending, overwriteHash ?? hash);
      hash = done.hash;
      fields = withDefaults(done.fields);
      saved = clone(fields);
      files = files.map((f) => (f.id === id ? { ...f, hash, fields: done.fields } : f));
      cur = files.find((f) => f.id === id);
      say(`Saved ${id}/campaign.json.`, true);
      draw();
    } catch (err) {
      if (err instanceof SaveConflict) {
        const theirs = err.currentHash;
        say(theirs === null ? 'campaign.json is gone from the server.' : 'campaign.json changed on the server since you opened it (another tab, or someone editing the file).', false, [
          { label: 'Reload theirs', run: () => void load(id) },
          ...(theirs !== null ? [{ label: 'Overwrite with mine', run: () => void save(theirs) }] : []),
          { label: 'Cancel', run: () => say('') },
        ]);
      } else say(messageOf(err));
    }
  };

  const newCampaign = async (): Promise<void> => {
    if (!(await canLeave())) return;
    say('');
    const box = document.createElement('div');
    box.className = 'le-cp-new';
    box.innerHTML = `<label>Id <input class="n-id" maxlength="40" spellcheck="false" autocomplete="off" /></label><label>Name <input class="n-name" maxlength="60" autocomplete="off" /></label><button type="button" class="primary n-ok">Create</button><button type="button" class="n-no">Cancel</button><small class="le-ferr n-err" role="alert" hidden></small>`;
    msg.hidden = false;
    msg.className = 'le-cp-msg';
    msg.replaceChildren(box);
    const id = box.querySelector<HTMLInputElement>('.n-id')!;
    const name = box.querySelector<HTMLInputElement>('.n-name')!;
    const err = box.querySelector<HTMLElement>('.n-err')!;
    let idTouched = false;
    id.oninput = () => (idTouched = true);
    name.oninput = () => {
      if (!idTouched) id.value = levelIdFromName(name.value);
    };
    box.querySelector<HTMLButtonElement>('.n-no')!.onclick = () => say('');
    box.querySelector<HTMLButtonElement>('.n-ok')!.onclick = async () => {
      const problem = newCampaignProblem(id.value.trim(), name.value, files.map((f) => f.id));
      err.hidden = !problem;
      err.textContent = problem ?? '';
      if (problem) return;
      try {
        await store.createCampaign(id.value.trim(), name.value.trim());
        await load(id.value.trim());
        say(`Made the campaign ${id.value.trim()}. Save a level into it with Save as… in the editor, then add it here.`, true);
      } catch (e) {
        err.hidden = false;
        err.textContent = messageOf(e);
      }
    };
    id.focus();
  };

  // --- closing and keys --------------------------------------------------------------------------
  const shut = (): void => {
    if (closed) return;
    closed = true;
    playing?.stop();
    token++;
    window.removeEventListener('keydown', onKey, true);
    pane.remove();
  };
  const close = async (): Promise<boolean> => {
    if (closed) return true;
    if (!(await canLeave())) return false;
    shut();
    return true;
  };

  /** Keys stay inside the pane: the editor's shortcuts must not act on the map behind it. */
  function onKey(ev: KeyboardEvent): void {
    if (closed) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      ev.stopPropagation();
      void save();
      return;
    }
    if (ev.key === 'Escape' && !(ev.target instanceof HTMLSelectElement)) {
      ev.preventDefault();
      ev.stopPropagation();
      void close();
      return;
    }
    ev.stopPropagation();
  }
  window.addEventListener('keydown', onKey, true);

  pick.onchange = async () => {
    const want = pick.value;
    if (!(await canLeave())) {
      pick.value = cur?.id ?? '';
      return;
    }
    adopt(files.find((f) => f.id === want));
    draw();
  };
  q<HTMLButtonElement>('.cp-new').onclick = () => void newCampaign();
  q<HTMLButtonElement>('.cp-reload').onclick = async () => {
    if (await canLeave()) await load();
  };
  saveBtn.onclick = () => void save();
  q<HTMLButtonElement>('.cp-close').onclick = () => void close();

  void load(startAt);
  return { close };
}
