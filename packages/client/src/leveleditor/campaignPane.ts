import { parseBriefingScript, type LevelMedia } from '@wst/engine';
import { campaignImageUrl } from '../campaignEnd';
import { playBriefing, type BriefingPlayback } from '../briefingPlayer';
import { branchProblems, campaignProblems, campaignText, epilogueOf, levelMediaOf, limitLines, listLevel, LIMITS, moveLevel, nextLevelId, parseCampaignText, unlistLevel, withMedia, type CampaignJson } from './campaignEdit';
import { newLevel } from './doc';
import { missionOf } from './missionScript';
import { SaveConflict, type DevCampaign, type DevServerStore } from './devStore';
import { linesOf, paragraphsOf, textOfLines, textOfParagraphs, withBriefing } from './session';
import { NPC_SAMPLE, richStoryEditor } from './storyEditor';
import { speakerNames } from './strings';
import { portraitUrl } from '../portraitBox';

/**
 * The campaign pane of the level editor (dev only): create a campaign, edit its campaign.json, order its levels, open a level
 * in the editor, add a level and edit a level's briefing with a preview. DOM over the tested pieces `campaignEdit.ts` and
 * `DevServerStore`. It builds its DOM per redraw on user action only; no timers, no animation of its own (the briefing preview
 * plays as in the editor's Briefing tab, always animated because it tests timings).
 */

export interface CampaignPaneHost {
  /** The editor's root element: the pane is a layer over it. */
  readonly root: HTMLElement;
  readonly server: DevServerStore;
  readonly ask: (html: string, buttons: readonly { id: string; label: string; primary?: boolean }[], wire?: (box: HTMLElement) => void) => Promise<string>;
  readonly notice: (text: string, good?: boolean) => void;
  /** Makes a campaign (the editor's New campaign dialog); resolves when it is done. */
  readonly newCampaign: () => Promise<void>;
  /** Opens `campaign/level` in the editor (asking about unsaved changes first); true when it was opened. */
  readonly openLevel: (ref: string) => Promise<boolean>;
  readonly soundTags: () => readonly string[];
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

interface Loaded {
  info: DevCampaign;
  json: CampaignJson;
  hash: string;
}

/** Opens the pane over the editor; resolves to a function that closes it. */
export function openCampaignPane(host: CampaignPaneHost, startAt?: string): () => void {
  const layer = document.createElement('div');
  layer.className = 'le-modal le-camp-layer';
  layer.innerHTML = '<div class="le-camp" role="dialog" aria-modal="true" aria-label="Campaigns"></div>';
  const box = layer.firstElementChild as HTMLElement;
  host.root.appendChild(layer);
  let campaigns: DevCampaign[] = [];
  let loaded: Loaded | undefined;
  let current = startAt ?? '';
  let preview: BriefingPlayback | undefined;
  let closed = false;

  const close = (): void => {
    if (closed) return;
    closed = true;
    preview?.stop();
    window.removeEventListener('keydown', onKey, true);
    layer.remove();
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Escape' || host.root.querySelector('.le-modal:not(.le-camp-layer)')) return;
    ev.stopPropagation();
    close();
  };
  window.addEventListener('keydown', onKey, true);

  const load = async (): Promise<void> => {
    try {
      campaigns = await host.server.campaigns();
      if (!campaigns.some((c) => c.id === current)) current = campaigns[0]?.id ?? '';
      loaded = undefined;
      if (current) {
        const file = await host.server.readCampaign(current);
        const json = parseCampaignText(file.text);
        if (!json) throw new Error(`campaigns/${current}/campaign.json is not a JSON object; fix it by hand first.`);
        loaded = { info: campaigns.find((c) => c.id === current)!, json, hash: file.hash };
      }
    } catch (err) {
      host.notice(messageOf(err));
    }
    draw();
  };

  /** Runs an edit of campaign.json; a stale file is explained and the pane reloaded rather than overwritten. */
  const edit = async (what: string, job: (l: Loaded) => Promise<string>): Promise<void> => {
    if (!loaded) return;
    try {
      loaded.hash = await job(loaded);
      host.notice(what, true);
    } catch (err) {
      host.notice(err instanceof SaveConflict ? 'campaign.json changed on the server since it was opened here. The pane was reloaded; make the change again.' : messageOf(err));
    }
    await load();
  };

  const existingIds = (l: Loaded): string[] => l.info.levels.filter((x) => x.exists).map((x) => x.id);

  function draw(): void {
    if (closed) return;
    const l = loaded;
    const levelRows = l
      ? [...l.json.maps.map((id) => ({ id, listed: true })), ...l.info.levels.filter((x) => !l.json.maps.includes(x.id)).map((x) => ({ id: x.id, listed: false }))]
      : [];
    box.innerHTML = `
      <header class="le-row"><h3>Campaigns</h3><span class="le-spacer"></span><button data-act="close">Close</button></header>
      <div class="le-row">
        <label>Campaign <select data-f="pick">${campaigns.map((c) => `<option value="${esc(c.id)}"${c.id === current ? ' selected' : ''}>${esc(c.name)} (${esc(c.id)})</option>`).join('')}</select></label>
        <button data-act="newcampaign">New campaign…</button>
      </div>
      ${
        l
          ? `<section class="le-camp-meta">
        <label class="block">Name<input data-f="name" maxlength="${LIMITS.name}" value="${esc(l.json.name)}" /></label>
        <label class="block">Summary (menu card)<input data-f="summary" maxlength="${LIMITS.summary}" value="${esc(l.json.summary)}" /></label>
        <label class="block">Order among campaigns (lower comes first)<input data-f="order" type="number" value="${l.json.order}" /></label>
        <label class="block">Intro (paragraphs separated by a blank line)<textarea data-f="story" rows="5">${esc(textOfParagraphs(l.json.story))}</textarea></label>
        <label class="block">Epilogue (shown after the last level; blank line = new paragraph)<textarea data-f="epilogue" rows="4">${esc(textOfParagraphs(epilogueOf(l.json)))}</textarea></label>
        <label class="block">Campaign music (track id, optional)<input data-f="music" maxlength="100" value="${esc(typeof l.json.music === 'string' ? l.json.music : '')}" /></label>
        <details><summary>Campaign-wide limits (read only)</summary>${
          limitLines(l.json).length
            ? `<ul class="le-hint">${limitLines(l.json).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
            : '<p class="le-hint">None set: every part is allowed unless a level limits it.</p>'
        }<p class="le-hint">These are the defaults for every level; a level's own limits (Level tab) override them key by key. Edit them in <code>campaigns/${esc(l.info.id)}/campaign.json</code>.</p></details>
        <details><summary>Level images and music</summary><p class="le-hint">Images are files in <code>campaigns/${esc(l.info.id)}/images/</code> (png, jpg or webp, up to 3 MB); music is a track id.</p>${l.json.maps
          .map((id) => `<div class="le-row"><span class="le-camp-name">${esc(id)}</span><input data-lm="${esc(id)}" data-k="image" placeholder="image.png" maxlength="100" value="${esc(levelMediaOf(l.json, id).image ?? '')}" /><input data-lm="${esc(id)}" data-k="music" placeholder="track id" maxlength="100" value="${esc(levelMediaOf(l.json, id).music ?? '')}" /></div>`)
          .join('')}</details>
        <p class="le-badtext" data-f="problems"></p>
        <div class="le-row"><button class="primary" data-act="savemeta">Save campaign details</button></div>
      </section>
      <section>
        <h4>Levels <small>in play order; an unlisted level is not played</small></h4>
        <ol class="le-camp-levels">${levelRows
          .map((r, i) => {
            const info = l.info.levels.find((x) => x.id === r.id);
            const gone = !info?.exists;
            return `<li data-id="${esc(r.id)}" data-i="${i}"${r.listed ? '' : ' class="unlisted"'}>
              <span class="le-camp-name">${esc(info?.name ?? r.id)} <small>${esc(r.id)}${gone ? ' · file missing' : r.listed ? '' : ' · not listed'}</small></span>
              ${r.listed ? `<button data-act="up" title="Earlier"${i === 0 ? ' disabled' : ''}>↑</button><button data-act="down" title="Later"${i === l.json.maps.length - 1 ? ' disabled' : ''}>↓</button>` : ''}
              ${gone ? '' : '<button data-act="open">Open</button><button data-act="brief">Briefing…</button>'}
              ${r.listed ? '<button data-act="unlist" title="Stop playing it; the file stays">Unlist</button>' : `${gone ? '' : '<button data-act="list">List</button>'}${gone ? '' : '<button data-act="remove" title="Remove the file (kept as .json.removed)">Remove file…</button>'}`}
            </li>`;
          })
          .join('') || '<li class="le-hint">No levels yet.</li>'}</ol>
        <p class="le-badtext" data-f="branches"></p>
        <div class="le-row"><button data-act="addlevel">Add a new level…</button></div>
      </section>`
          : '<p class="le-hint">No campaigns yet. Use New campaign… first.</p>'
      }`;
    wire();
  }

  const read = (f: string): string => box.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-f="${f}"]`)!.value;
  const draft = (): CampaignJson => {
    const levels: Record<string, LevelMedia> = {};
    for (const id of loaded!.json.maps) {
      const field = (k: string): string => box.querySelector<HTMLInputElement>(`[data-lm="${id}"][data-k="${k}"]`)?.value.trim() ?? '';
      // `skip` has no field here: it is kept as the file has it.
      levels[id] = { ...levelMediaOf(loaded!.json, id), image: field('image'), music: field('music') };
    }
    const base = { ...loaded!.json, name: read('name').trim(), summary: read('summary').trim(), order: Number.isFinite(Number(read('order'))) && read('order') !== '' ? Number(read('order')) : 100, story: paragraphsOf(read('story')) };
    // Entries of levels no longer listed are kept as they were.
    const kept = Object.fromEntries(Object.keys((loaded!.json.levels as object) ?? {}).filter((id) => !(id in levels)).map((id) => [id, levelMediaOf(loaded!.json, id)]));
    return withMedia(base, { epilogue: paragraphsOf(read('epilogue')), music: read('music').trim(), levels: { ...kept, ...levels } });
  };

  function wire(): void {
    const l = loaded;
    box.querySelector<HTMLSelectElement>('[data-f="pick"]')?.addEventListener('change', (ev) => {
      current = (ev.target as HTMLSelectElement).value;
      void load();
    });
    box.querySelector<HTMLButtonElement>('[data-act="close"]')!.onclick = close;
    box.querySelector<HTMLButtonElement>('[data-act="newcampaign"]')!.onclick = async () => {
      await host.newCampaign();
      await load();
    };
    if (!l) return;
    const problems = box.querySelector<HTMLElement>('[data-f="problems"]')!;
    const check = (): void => void (problems.textContent = campaignProblems({ ...draft(), maps: l.json.maps }, existingIds(l)).join(' '));
    box.querySelector('.le-camp-meta')!.addEventListener('input', check);
    check();
    box.querySelector<HTMLButtonElement>('[data-act="savemeta"]')!.onclick = () => {
      const next = { ...draft(), maps: l.json.maps };
      const bad = campaignProblems(next, existingIds(l));
      if (bad.length) return host.notice(bad.join(' '));
      void edit('Saved the campaign details.', (cur) => host.server.writeCampaign(cur.info.id, campaignText(next), cur.hash));
    };
    box.querySelector<HTMLButtonElement>('[data-act="addlevel"]')!.onclick = () => void addLevel(l);
    void showBranches(l);
    box.querySelectorAll<HTMLElement>('.le-camp-levels li[data-id]').forEach((li) => {
      const id = li.dataset.id!;
      const i = Number(li.dataset.i);
      const on = (act: string, fn: () => void): void => {
        const b = li.querySelector<HTMLButtonElement>(`[data-act="${act}"]`);
        if (b) b.onclick = fn;
      };
      const ref = `${l.info.id}/${id}`;
      const setMaps = (maps: string[], what: string): void => void edit(what, (cur) => host.server.writeCampaign(cur.info.id, campaignText({ ...cur.json, maps }), cur.hash));
      on('up', () => void edit('Moved it earlier.', (cur) => host.server.reorderLevels(cur.info.id, moveLevel(cur.json.maps, i, i - 1), cur.hash)));
      on('down', () => void edit('Moved it later.', (cur) => host.server.reorderLevels(cur.info.id, moveLevel(cur.json.maps, i, i + 1), cur.hash)));
      on('unlist', () => setMaps(unlistLevel(l.json.maps, id), `${id} is no longer played.`));
      on('list', () => setMaps(listLevel(l.json.maps, id), `${id} added to the end of the order.`));
      on('open', () => void host.openLevel(ref).then((ok) => ok && close()));
      on('brief', () => void editBriefing(ref));
      on('remove', () => void removeFile(l, id));
    });
  }

  /** Reads the listed levels' scripts (a few small requests, on redraw only) and warns about next(...) targets that are not in the campaign and levels no path reaches. */
  async function showBranches(l: Loaded): Promise<void> {
    const scripts = new Map<string, string>();
    const have = existingIds(l);
    for (const id of l.json.maps) {
      if (!have.includes(id)) continue;
      try {
        scripts.set(id, missionOf(await host.server.peek(`${l.info.id}/${id}`)).script);
      } catch {
        // A level that cannot be read is reported elsewhere (its row says the file is missing); skip it here.
      }
    }
    const target = box.querySelector<HTMLElement>('[data-f="branches"]');
    if (closed || loaded !== l || !target) return;
    target.textContent = branchProblems(l.json.maps, scripts).join(' ');
  }

  async function addLevel(l: Loaded): Promise<void> {
    let name = '';
    const choice = await host.ask('<h3>Add a level</h3><div class="le-row"><label>Name <input id="le-al-n" maxlength="60" /></label></div><p class="le-hint">It starts as a small empty map (64 x 64) and goes to the end of the order.</p>', [{ id: 'ok', label: 'Create and open', primary: true }, { id: 'cancel', label: 'Cancel' }], (b) => {
      b.addEventListener('input', () => (name = b.querySelector<HTMLInputElement>('#le-al-n')!.value.trim()));
    });
    if (choice !== 'ok') return;
    const id = nextLevelId(name, existingIds(l));
    try {
      await host.server.saveNew(l.info.id, id, newLevel(64, 64, name || 'Untitled level'));
    } catch (err) {
      return host.notice(messageOf(err));
    }
    host.notice(`Created ${l.info.id}/${id}.`, true);
    if (await host.openLevel(`${l.info.id}/${id}`)) close();
    else await load();
  }

  async function removeFile(l: Loaded, id: string): Promise<void> {
    const choice = await host.ask(`<h3>Remove ${esc(id)}?</h3><p>The file is renamed to <code>${esc(id)}.json.removed</code> in the campaign's maps folder, so it can be put back by hand. This only works for a level the campaign does not list.</p>`, [{ id: 'no', label: 'Keep it', primary: true }, { id: 'yes', label: 'Remove the file' }]);
    if (choice !== 'yes') return;
    try {
      await host.server.removeLevel(l.info.id, id);
      host.notice(`Removed ${id}.`, true);
    } catch (err) {
      host.notice(messageOf(err));
    }
    await load();
  }

  /** The level's briefing in its own dialog (title, story, objectives, tips), with the same preview as the editor's Briefing tab; Save writes the level file. */
  async function editBriefing(ref: string): Promise<void> {
    let opened;
    try {
      opened = await host.server.open(ref);
    } catch (err) {
      return host.notice(messageOf(err));
    }
    const { briefing } = opened.doc.meta;
    const modal = document.createElement('div');
    modal.className = 'le-modal le-brief-layer';
    modal.innerHTML = `<div class="le-brief-edit" role="dialog" aria-modal="true" aria-label="Briefing of ${esc(ref)}">
      <h3>Briefing: ${esc(opened.doc.meta.name)} <small>${esc(ref)}</small></h3>
      <label class="block">Briefing title<input data-b="title" maxlength="80" value="${esc(briefing.title)}" /></label>
      <label class="block">Story <small class="muted"><code>[wait 2s]</code> <code>[play ui.confirm]</code> <code>[[</code> = literal bracket; blank line = new paragraph</small><textarea data-b="story" id="le-bp-story" rows="8">${esc(textOfParagraphs(briefing.story))}</textarea></label>
      <p class="le-badtext" data-b="problems"></p>
      <label class="block">Objectives (one per line)<textarea data-b="objectives" rows="3">${esc(textOfLines(briefing.objectives))}</textarea></label>
      <label class="block">Tips (one per line)<textarea data-b="tips" rows="3">${esc(textOfLines(briefing.tips))}</textarea></label>
      <div class="le-brief-scroll le-bp-preview" tabindex="0" hidden><div class="campaign-story briefing-text le-brief-text" title="Click to skip the typing"></div><div class="le-brief-after" hidden></div></div>
      <div class="le-row"><button data-b="preview">Preview</button><button data-b="npc" title="Dev: adds a sample conversation with and without portraits to the story">Insert NPC sample</button><span class="le-spacer"></span><button data-b="cancel">Close</button><button class="primary" data-b="save">Save level</button></div>
    </div>`;
    host.root.appendChild(modal);
    const f = (n: string) => modal.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-b="${n}"]`)!;
    const btn = (n: string) => modal.querySelector<HTMLButtonElement>(`button[data-b="${n}"]`)!;
    richStoryEditor(modal.querySelector<HTMLTextAreaElement>('#le-bp-story')!, { soundTags: host.soundTags, speakers: () => speakerNames(opened.doc) });
    const check = (): void => void (f('problems').textContent = parseBriefingScript(paragraphsOf(f('story').value)).problems.join(' '));
    check();
    f('story').addEventListener('input', check);
    let stop: BriefingPlayback | undefined;
    const done = (): void => {
      stop?.stop();
      window.removeEventListener('keydown', onEsc, true);
      modal.remove();
    };
    const onEsc = (ev: KeyboardEvent): void => {
      if (ev.key !== 'Escape') return;
      ev.stopPropagation();
      done();
    };
    window.addEventListener('keydown', onEsc, true);
    btn('cancel').onclick = done;
    btn('npc').onclick = () => {
      const area = f('story');
      area.value = `${area.value.trimEnd()}${area.value.trim() ? '\n\n' : ''}${NPC_SAMPLE}`;
      area.dispatchEvent(new Event('input', { bubbles: true }));
    };
    btn('preview').onclick = () => {
      const area = modal.querySelector<HTMLElement>('.le-bp-preview')!;
      const text = area.querySelector<HTMLElement>('.le-brief-text')!;
      const after = area.querySelector<HTMLElement>('.le-brief-after')!;
      const list = (t: string, items: string[]): string => (items.length ? `<h3>${t}</h3><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
      area.hidden = false;
      after.hidden = true;
      area.querySelector('.briefing-image')?.remove();
      const image = loaded && levelMediaOf(loaded.json, ref.split('/')[1]).image;
      if (image) {
        const img = new Image();
        img.className = 'briefing-image';
        img.alt = '';
        img.onerror = () => img.remove();
        img.src = campaignImageUrl(host.server.apiBase, ref.split('/')[0], image);
        area.prepend(img);
      }
      stop?.stop();
      stop = playBriefing(text, paragraphsOf(f('story').value), {
        instant: false,
        speakers: opened.doc.speakers,
        portraitUrl: (r) => portraitUrl(r, host.server.apiBase, ref.split('/')[0]),
        onProgress: () => void (area.scrollTop = area.scrollHeight),
        onDone: () => {
          after.innerHTML = list('Objectives', linesOf(f('objectives').value)) + list('Tips', linesOf(f('tips').value));
          after.hidden = !after.innerHTML;
        },
      });
      text.onclick = () => stop?.skip();
    };
    btn('save').onclick = async () => {
      const next = withBriefing(opened.doc, opened.doc.meta.name, { title: f('title').value.trim(), story: paragraphsOf(f('story').value), objectives: linesOf(f('objectives').value), tips: linesOf(f('tips').value) });
      try {
        await host.server.save(ref, next);
        host.notice(`Saved the briefing of ${ref}. If that level is open in the editor, reopen it to see the change.`, true);
        done();
        await load();
      } catch (err) {
        host.notice(err instanceof SaveConflict ? `${ref} changed on the server since the briefing was opened; close this and open it again.` : messageOf(err));
      }
    };
    f('title').focus();
  }

  void load();
  return close;
}
