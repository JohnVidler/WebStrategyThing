/** The Campaigns screens of the main menu: campaign list, a campaign's levels, and the briefing shown before each level. */
import type { CampaignInfo } from '@wst/engine';
import { completedLevels, unlockedLevels } from './campaignProgress';
import { playBriefing, type BriefingPlayback } from './briefingPlayer';
import { bringFromLibrary, campaignDeck, libraryNow, missionRefusal, resetCampaign } from './campaignDesigns';
import { openLibraryPicker, pickerRows } from './designer/libraryPicker';
import { dialog } from './designs';
import { hideBrokenImages, imageHtml, endingView, mayShowEnding } from './campaignEnding';
import { musicPlayer } from './music';
import { createRoom, roomUrl } from './roomApi';
import { revealScreen, swapContent } from './transition';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const paragraphs = (lines: readonly string[]) => lines.map((l) => `<p>${esc(l)}</p>`).join('');

export interface CampaignHost {
  /** The element the screens are drawn into. */
  readonly view: HTMLElement;
  readonly apiBase: string;
  /** Back to the main menu. */
  back(): void;
  /** Starts a level (leaves the menu for the match). */
  play(campaign: string, level: string, index: number): void;
}

/** Campaigns are unfinished, so their menu button only shows in a client built with WST_DEV_TOOLS=1 (`npm run dev`). */
export const devMode = (): boolean => __WST_DEV_TOOLS__;

/** Starts a campaign level in a fresh private room (the server opens it) and goes there; rejects with a message for the player. */
export async function startCampaignLevel(apiBase: string, campaign: string, level: string, index: number): Promise<void> {
  location.href = roomUrl(await createRoom(apiBase, { mode: 'campaign', campaign, level, index }));
}

/** The page address of a level's briefing in the menu. */
export const briefingUrl = (campaign: string, index: number): string => `${location.pathname}?${new URLSearchParams({ campaign, level: String(index) })}`;

export async function fetchCampaigns(apiBase: string): Promise<CampaignInfo[] | undefined> {
  try {
    const res = await fetch(`${apiBase}/campaigns`);
    if (res.ok) return (await res.json()) as CampaignInfo[];
  } catch {
    // Reported by the caller.
  }
  return undefined;
}

/**
 * Draws the campaign list, or goes straight to a level's briefing when `target` is given (the
 * "Continue" after a won mission). The caller has already swapped the page in; later steps animate themselves.
 */
export async function showCampaigns(host: CampaignHost, target?: { campaign: string; level: number; ending?: boolean }): Promise<void> {
  const { view } = host;
  // A campaign's own music plays on its screens; the usual choice returns on the list and the main menu.
  const campaignMusic = (c: CampaignInfo | undefined) => musicPlayer()?.setCampaignTrack(c?.music);
  const leave = () => (campaignMusic(undefined), host.back());
  view.innerHTML = `<div class="section-head"><button id="lobby-back" data-sound="menu.back">← Main menu</button><h2>Campaigns</h2></div><div class="muted">Loading…</div>`;
  view.querySelector<HTMLButtonElement>('#lobby-back')!.onclick = leave;
  const campaigns = await fetchCampaigns(host.apiBase);

  // The first screen replaces the "Loading…" placeholder in place (a second slide would look like a glitch);
  // later screens slide as usual.
  let first = true;
  const screen = (html: string, dir: 1 | -1, wire: () => void) => {
    const draw = () => ((view.innerHTML = html), wire(), hideBrokenImages(view));
    if (first) draw();
    else void swapContent(view, draw, dir);
    first = false;
  };
  const head = (backLabel: string, title: string) => `<div class="section-head"><button id="camp-back" data-sound="menu.back">${esc(backLabel)}</button><h2>${esc(title)}</h2></div>`;

  // Dev builds only (this whole screen is): the level editor opens as its own page.
  const editorButton = devMode() ? '<button id="camp-editor" data-sound="menu.click"><b>Level editor</b><small>Build and edit levels</small></button>' : '';
  const openEditor = () => {
    const b = view.querySelector<HTMLButtonElement>('#camp-editor');
    if (b) b.onclick = () => (location.href = `${location.pathname}?editor`);
  };
  const list = (dir: 1 | -1) => {
    if (!campaigns?.length) {
      campaignMusic(undefined);
      screen(`${head('← Main menu', 'Campaigns')}<section class="campaign-panel"><p class="muted">${campaigns ? 'No campaigns are installed on this server.' : 'Can’t reach the server.'}</p>${editorButton}</section>`, dir, () => {
        view.querySelector<HTMLButtonElement>('#camp-back')!.onclick = leave;
        openEditor();
      });
      return;
    }
    const wasFirst = first;
    campaignMusic(undefined);
    const cards = campaigns
      .map((c, i) => {
        const done = Math.min(completedLevels(c.id), c.levels.length);
        const progress = done >= c.levels.length ? 'Completed' : done ? `${done} of ${c.levels.length} levels completed` : `${c.levels.length} levels`;
        return `<button data-i="${i}" data-sound="menu.click"><b>${esc(c.name)}</b><small>${esc(c.summary)}</small><small class="camp-progress">${progress}</small></button>`;
      })
      .join('');
    screen(`${head('← Main menu', 'Campaigns')}<section class="campaign-panel"><nav class="menu-buttons campaign-list" aria-label="Campaigns">${cards}${editorButton}</nav></section>`, dir, () => {
      view.querySelector<HTMLButtonElement>('#camp-back')!.onclick = leave;
      openEditor();
      view.querySelectorAll<HTMLButtonElement>('.campaign-list button[data-i]').forEach((b) => (b.onclick = () => overview(campaigns[Number(b.dataset.i)], 1)));
      if (wasFirst) revealScreen(view);
    });
  };

  const overview = (c: CampaignInfo, dir: 1 | -1) => {
    const done = completedLevels(c.id);
    const open = unlockedLevels(c.id, c.levels.length);
    const next = Math.min(done, c.levels.length - 1);
    const finished = mayShowEnding(c, done);
    campaignMusic(c);
    const rows = c.levels
      .map((l, i) => {
        const state = i < done ? 'Completed' : i < open ? 'Ready' : 'Locked';
        // Dev builds only: Edit opens the level in the level editor (a sibling of the level button, which fills the row).
        const edit = devMode() ? `<button class="camp-edit" data-edit="${esc(l.id)}" data-sound="menu.click" style="width:auto;display:block;flex:none" title="Open in the level editor">Edit</button>` : '';
        return `<li${edit ? ' style="display:flex;gap:6px;align-items:stretch"' : ''}><button data-i="${i}" data-sound="menu.click"${i >= open ? ' disabled' : ''}><span class="camp-num">${i + 1}</span><b>${esc(l.name)}</b>${l.description ? `<small>${esc(l.description)}</small>` : ''}<small>${l.width} × ${l.height} · ${state}</small></button>${edit}</li>`;
      })
      .join('');
    screen(
      `${head('← Campaigns', c.name)}
       <section class="campaign-panel">
       ${imageHtml(host.apiBase, c.id, c.image, c.name)}
       ${finished ? '<p class="camp-progress">Completed</p>' : ''}
       <div class="campaign-story">${paragraphs(c.story)}</div>
       <button id="camp-continue" class="primary" data-sound="ui.confirm">${finished ? 'Replay from the last level' : done ? `Continue: ${esc(c.levels[next].name)}` : 'Start campaign'}</button>
       ${finished ? '<button id="camp-ending" data-sound="menu.click">Watch the ending</button>' : ''}
       <h3>Levels</h3><ol class="campaign-levels">${rows}</ol>
       <button id="camp-reset" data-sound="menu.click" title="Start this campaign again">Reset progress…</button></section>`,
      dir,
      () => {
        view.querySelector<HTMLButtonElement>('#camp-back')!.onclick = () => list(-1);
        view.querySelector<HTMLButtonElement>('#camp-continue')!.onclick = () => briefing(c, next, 1);
        const watch = view.querySelector<HTMLButtonElement>('#camp-ending');
        if (watch) watch.onclick = () => ending(c, 1);
        view.querySelector<HTMLButtonElement>('#camp-reset')!.onclick = async () => {
          const { value, form } = await dialog(
            'Reset campaign progress?',
            `<p>${esc(c.name)} starts again from level 1.</p><label><input type="checkbox" id="camp-reset-designs"> Also clear my designs for this campaign</label><p class="muted">Your library is never touched.</p>`,
            [{ label: 'Cancel', value: 'cancel' }, { label: 'Reset progress', value: 'reset', kind: 'danger' }],
          );
          if (value !== 'reset') return;
          resetCampaign(c.id, form.querySelector<HTMLInputElement>('#camp-reset-designs')?.checked === true);
          overview(c, 1);
        };
        view.querySelectorAll<HTMLButtonElement>('.campaign-levels button[data-i]').forEach((b) => (b.onclick = () => briefing(c, Number(b.dataset.i), 1)));
        view.querySelectorAll<HTMLButtonElement>('.campaign-levels button[data-edit]').forEach((b) => (b.onclick = () => (location.href = `${location.pathname}?${new URLSearchParams({ editor: `${c.id}/${b.dataset.edit}` })}`)));
      },
    );
  };

  const briefing = (c: CampaignInfo, index: number, dir: 1 | -1) => {
    const level = c.levels[index];
    const b = level.briefing;
    campaignMusic(c);
    const section = (title: string, items: readonly string[]) => (items.length ? `<h3>${title}</h3><ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');
    screen(
      `${head(`← ${c.name}`, b.title)}
       <section class="campaign-panel"><div class="briefing">
         <p class="muted">${esc(c.name)} · Level ${index + 1} of ${c.levels.length} · ${esc(level.name)} · ${level.width} × ${level.height}</p>
         ${imageHtml(host.apiBase, c.id, b.image, b.title)}
         <div class="campaign-story briefing-text" id="camp-story" title="Click to skip the typing"></div>
         <div id="camp-after" hidden>${section('Objectives', b.objectives)}${section('Tips', b.tips)}</div>
         <div class="briefing-designs">
           <h3>Your designs</h3>
           <p class="muted" id="camp-designs-note"></p>
           <div class="briefing-designs-choice">
             <button id="camp-use-campaign" aria-pressed="true" data-sound="menu.click">Use the campaign's designs</button>
             <button id="camp-bring" aria-pressed="false" data-sound="menu.click">Bring designs from my library…</button>
           </div>
         </div>
         <button id="camp-begin" class="primary" data-sound="ui.confirm">Begin mission</button>
       </div></section>`,
      dir,
      () => {
        let playing: BriefingPlayback | undefined;
        const story = view.querySelector<HTMLElement>('#camp-story')!;
        const after = view.querySelector<HTMLElement>('#camp-after')!;
        view.querySelector<HTMLButtonElement>('#camp-back')!.onclick = () => (playing?.stop(), overview(c, -1));
        view.querySelector<HTMLButtonElement>('#camp-begin')!.onclick = () => (playing?.stop(), host.play(c.id, level.id, index));
        story.onclick = () => playing?.skip();
        const note = view.querySelector<HTMLElement>('#camp-designs-note')!;
        const useCampaign = view.querySelector<HTMLButtonElement>('#camp-use-campaign')!;
        const bring = view.querySelector<HTMLButtonElement>('#camp-bring')!;
        const describe = () => {
          const n = campaignDeck(c.id).size;
          note.textContent = n ? `${n} design${n === 1 ? ' is' : 's are'} saved for this campaign.` : 'You start with the campaign’s default designs.';
        };
        describe();
        const pressed = (bringing: boolean) => (useCampaign.setAttribute('aria-pressed', String(!bringing)), bring.setAttribute('aria-pressed', String(bringing)));
        useCampaign.onclick = () => pressed(false);
        bring.onclick = async () => {
          const rows = pickerRows(libraryNow().list(), (d) => missionRefusal(d, level), new Set(campaignDeck(c.id).list().map((d) => d.name)));
          const names = await openLibraryPicker(rows, level.name);
          if (!names?.length) return;
          const { brought } = bringFromLibrary(c.id, names);
          describe();
          note.textContent += ` Brought ${brought.length} from your library.`;
          pressed(false);
        };
        playing = playBriefing(story, b.story, { onDone: () => (after.hidden = false) });
      },
    );
  };

  /** "Campaign complete": the ending, typed out like a briefing (all at once with Reduce motion). Only reachable once every level is done. */
  const ending = (c: CampaignInfo, dir: 1 | -1) => {
    if (!mayShowEnding(c, completedLevels(c.id))) return overview(c, dir);
    const v = endingView(c);
    campaignMusic(c);
    screen(
      `${head(`← ${c.name}`, v.title)}
       <section class="campaign-panel"><div class="briefing campaign-ending">
         <p class="muted">${esc(c.name)} · ${esc(v.summary)}</p>
         ${imageHtml(host.apiBase, c.id, v.image, v.title)}
         <div class="campaign-story briefing-text" id="camp-end-story" title="Click to skip the typing"></div>
         <button id="camp-end-back" class="primary" data-sound="ui.confirm">Back to campaigns</button>
         <button id="camp-end-replay" data-sound="menu.click">Replay the last level</button>
       </div></section>`,
      dir,
      () => {
        const story = view.querySelector<HTMLElement>('#camp-end-story')!;
        let playing: BriefingPlayback | undefined;
        view.querySelector<HTMLButtonElement>('#camp-back')!.onclick = () => (playing?.stop(), overview(c, -1));
        view.querySelector<HTMLButtonElement>('#camp-end-back')!.onclick = () => (playing?.stop(), list(-1));
        view.querySelector<HTMLButtonElement>('#camp-end-replay')!.onclick = () => (playing?.stop(), briefing(c, c.levels.length - 1, 1));
        story.onclick = () => playing?.skip();
        playing = playBriefing(story, v.story);
      },
    );
  };

  const wanted = target && campaigns?.find((c) => c.id === target.campaign);
  if (wanted && target.ending) {
    ending(wanted, 1);
  } else if (wanted && target.level >= 0 && target.level < wanted.levels.length && target.level < unlockedLevels(wanted.id, wanted.levels.length)) {
    briefing(wanted, target.level, 1);
  } else if (wanted) {
    overview(wanted, 1);
  } else {
    list(1);
  }
}
