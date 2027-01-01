/** The Campaigns screens of the main menu: campaign list, a campaign's levels, and the briefing shown before each level. */
import type { CampaignInfo, CampaignLevelInfo } from '@wst/engine';
import { completedCount, continueLevel, readProgress, resetCampaign, skipLevel } from './campaignProgress';
import { clearStore, campaignStore, storedEntries } from './designStores';
import { dialog } from './designs';
import { portraitUrl } from './portraitBox';
import { playBriefing, type BriefingPlayback } from './briefingPlayer';
import { campaignImageUrl, endScreen } from './campaignEnd';
import { fadeOutMusic, musicPlayer } from './music';
import { createRoom, roomUrl } from './roomApi';
import { revealScreen, swapContent } from './transition';
import { devRoomChoice, roomFor } from './briefing/rooms';
import type { LayoutName } from './briefing/layouts';
import { log } from './consoleLog';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const paragraphs = (lines: readonly string[]) => lines.map((l) => `<p>${esc(l)}</p>`).join('');

/** The campaign's level ids in order (what saved progress is keyed by). */
const idsOf = (c: CampaignInfo): string[] => c.levels.map((l) => l.id);

/** How many designs the player has saved for a campaign. */
const campaignDesigns = (campaign: string): number => storedEntries(campaignStore(campaign)).filter((e) => !e.levelClass).length;

/** The briefing's "how do you start" choice (EDITOR_PLAN decision 15): the campaign's own designs, or designs brought from the library. */
async function showDesignChoice(box: HTMLElement, campaign: string, limits: CampaignLevelInfo['limits']): Promise<void> {
  const { pickFromLibrary } = await import('./designStoresUi');
  const store = campaignStore(campaign);
  const draw = () => {
    const n = campaignDesigns(campaign);
    box.innerHTML = `<h3>Your designs</h3>
      <label><input type="radio" name="camp-start" value="own"${n ? '' : ' checked'}> <b>Use the campaign’s designs</b> <small class="muted">${n ? `and the ${n} you have saved for this campaign` : 'you start with the units this mission provides'}</small></label>
      <label><input type="radio" name="camp-start" value="library"${n ? ' checked' : ''}> <b>Bring designs from my library…</b> <small class="muted">copies them into this campaign; your library keeps its own</small></label>`;
    box.querySelector<HTMLInputElement>('input[value="library"]')!.onclick = async () => {
      const pick = await pickFromLibrary(limits, storedEntries(store));
      if (pick?.names.length) {
        const { copyBetween, LIBRARY_STORE } = await import('./designStores');
        const out = copyBetween(LIBRARY_STORE, store, pick.names, { deck: true, replace: pick.replace });
        if (!out.result.ok) await dialog('Designs not saved', `<p>${out.result.message}</p>`, [{ label: 'OK', value: 'ok', kind: 'primary' }]);
      }
      draw();
    };
  };
  draw();
}

/** Reset progress for a campaign, offering to clear the designs saved for it too (never the library). True when it went ahead. */
async function resetProgress(c: CampaignInfo): Promise<boolean> {
  const n = campaignDesigns(c.id);
  const { value, form } = await dialog(
    `Reset progress in ${c.name}?`,
    `<p>You will start again from the first level.</p>${n ? `<label><input type="checkbox" id="camp-clear-designs"> Also clear my ${n} design(s) saved for this campaign <small class="muted">(your library is not touched)</small></label>` : ''}`,
    [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Reset progress', value: 'reset', kind: 'danger' },
    ],
  );
  if (value !== 'reset') return false;
  resetCampaign(c.id);
  if (form.querySelector<HTMLInputElement>('#camp-clear-designs')?.checked) clearStore(campaignStore(c.id));
  return true;
}

/** Whether level `index` can be skipped: the campaign allows it, another level follows, and it has not been won. */
export const canSkip = (c: CampaignInfo, index: number): boolean =>
  !!c.skippable && index >= 0 && index < c.levels.length - 1 && !readProgress(c.id, idsOf(c)).done.includes(c.levels[index].id);

/** Says what skipping level `index` misses and, if the player goes ahead, records it. Returns the index of the level it opened, or undefined when they changed their mind. */
export async function askSkip(c: CampaignInfo, index: number): Promise<number | undefined> {
  const level = c.levels[index];
  const { value } = await dialog(`Skip ${level.name}?`, `${level.skip ? `<p>${esc(level.skip)}</p>` : ''}<p>The next mission opens, and you can come back and play this one at any time.</p>`, [
    { label: 'Cancel', value: 'cancel' },
    { label: 'Skip this mission', value: 'skip', kind: 'primary' },
  ]);
  if (value !== 'skip') return undefined;
  log.debug(1, () => `campaign: skipped ${c.id}/${level.id}`);
  return idsOf(c).indexOf(skipLevel(c.id, idsOf(c), level.id));
}

let leaveRoom: (() => void) | undefined;
/** Closes the briefing room if one is open or on its way: it covers the whole window, so whatever leaves a briefing must call this. */
export function closeBriefingRoom(): void {
  leaveRoom?.();
  leaveRoom = undefined;
}

export interface CampaignHost {
  /** The element the screens are drawn into. */
  readonly view: HTMLElement;
  readonly apiBase: string;
  /** Back to the main menu. */
  back(): void;
  /** Starts a level (leaves the menu for the match). */
  play(campaign: string, level: string, index: number): void;
}

/** The level editor and the dev panels only show in a client built with WST_DEV_TOOLS=1 (`npm run dev`); campaigns themselves show in every build. */
export const devMode = (): boolean => __WST_DEV_TOOLS__;

/** Starts a campaign level in a fresh private room (the server opens it) and goes there; rejects with a message for the player. */
export async function startCampaignLevel(apiBase: string, campaign: string, level: string, index: number): Promise<void> {
  log.debug(1, () => `campaign: starting ${campaign}/${level} (level ${index + 1})`);
  const url = roomUrl(await createRoom(apiBase, { mode: 'campaign', campaign, level, index }));
  await fadeOutMusic();
  location.href = url;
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
export async function showCampaigns(host: CampaignHost, target?: { campaign: string; level: number; end?: boolean }): Promise<void> {
  const { view } = host;
  /** A campaign's or level's music plays while its screens are open; the usual menu music returns on leaving. */
  const music = (c: CampaignInfo | undefined, level?: CampaignLevelInfo) => {
    const player = musicPlayer();
    player?.prefer(c ? (level?.music && player.trackIds.includes(level.music) ? level.music : c.music) : undefined);
  };
  const leave = () => (music(undefined), host.back());
  view.innerHTML = `<div class="section-head"><button id="lobby-back" data-sound="menu.back">← Main menu</button><h2>Campaigns</h2></div><div class="muted">Loading…</div>`;
  view.querySelector<HTMLButtonElement>('#lobby-back')!.onclick = leave;
  const campaigns = await fetchCampaigns(host.apiBase);

  // The first screen replaces the "Loading…" placeholder in place (a second slide would look like a glitch);
  // later screens slide as usual.
  let first = true;
  const screen = (html: string, dir: 1 | -1, wire: () => void) => {
    closeBriefingRoom();
    const draw = () => ((view.innerHTML = html), wire());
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
    music(undefined);
    if (!campaigns?.length) {
      screen(`${head('← Main menu', 'Campaigns')}<section class="campaign-panel"><p class="muted">${campaigns ? 'No campaigns are installed on this server.' : 'Can’t reach the server.'}</p>${editorButton}</section>`, dir, () => {
        view.querySelector<HTMLButtonElement>('#camp-back')!.onclick = leave;
        openEditor();
      });
      return;
    }
    const wasFirst = first;
    const cards = campaigns
      .map((c, i) => {
        const p = readProgress(c.id, idsOf(c));
        const done = completedCount(p);
        const left = p.skipped?.length ?? 0;
        const progress = p.ended && left ? `Finished · ${done} of ${c.levels.length} levels completed` : p.ended ? 'Completed' : done ? `${done} of ${c.levels.length} levels completed` : left ? `${left} of ${c.levels.length} levels skipped` : `${c.levels.length} levels`;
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

  /** After the last level: the epilogue, what was done, and a way to replay or leave. */
  const end = (c: CampaignInfo, dir: 1 | -1, completed = completedCount(readProgress(c.id, idsOf(c))), back?: () => void) => {
    music(c);
    const { paragraphs, stats } = endScreen(c, completed);
    screen(
      `${head(`← ${c.name}`, 'Campaign complete')}
       <section class="campaign-panel campaign-end"><div class="campaign-story" tabindex="-1" id="camp-epilogue">${paragraphs.map((l) => `<p>${esc(l)}</p>`).join('')}</div>
       <p class="muted">${stats.map(esc).join(' · ')}</p>
       <p><button id="camp-replay" class="primary" data-sound="ui.confirm">Replay campaign</button> <button id="camp-menu" data-sound="menu.back">Back to menu</button></p></section>`,
      dir,
      () => {
        view.querySelector<HTMLButtonElement>('#camp-back')!.onclick = back ?? (() => overview(c, -1));
        view.querySelector<HTMLButtonElement>('#camp-replay')!.onclick = () => briefing(c, 0, 1);
        view.querySelector<HTMLButtonElement>('#camp-menu')!.onclick = leave;
        view.querySelector<HTMLElement>('#camp-epilogue')!.focus();
      },
    );
  };

  const overview = (c: CampaignInfo, dir: 1 | -1) => {
    music(c);
    const progress = readProgress(c.id, idsOf(c));
    const done = completedCount(progress);
    const next = Math.max(0, c.levels.findIndex((l) => l.id === continueLevel(progress, idsOf(c))));
    const finished = progress.ended;
    const begun = done > 0 || !!progress.skipped?.length;
    const rows = c.levels
      .map((l, i) => {
        const isOpen = progress.open.includes(l.id);
        // A level no win has led to is "not reached" (a branch the script may or may not send the player down), never plain "locked".
        const state = progress.done.includes(l.id) ? 'Completed' : progress.skipped?.includes(l.id) ? 'Skipped' : isOpen ? 'Ready' : finished ? 'Not reached' : 'Not reached yet';
        // Dev builds only: Edit opens the level in the level editor (a sibling of the level button, which fills the row).
        const edit = devMode() ? `<button class="camp-edit" data-edit="${esc(l.id)}" data-sound="menu.click" title="Open in the level editor">Edit</button>` : '';
        const skip = isOpen && !progress.skipped?.includes(l.id) && canSkip(c, i) ? `<button class="camp-skip" data-skip="${i}" data-sound="menu.click" aria-label="Skip ${esc(l.name)}">Skip</button>` : '';
        return `<li><button data-i="${i}" data-sound="menu.click"${isOpen ? '' : ' disabled'}><span class="camp-num">${i + 1}</span><b>${esc(l.name)}</b>${l.description ? `<small class="camp-about">${esc(l.description)}</small>` : ''}<small class="camp-state">${l.width} × ${l.height} · ${state}</small></button>${skip}${edit}</li>`;
      })
      .join('');
    screen(
      `${head('← Campaigns', c.name)}
       <section class="campaign-panel">
       <div class="campaign-story">${paragraphs(c.story)}</div>
       <button id="camp-continue" class="primary" data-sound="ui.confirm">${finished ? 'Replay from the last level you won' : begun ? `Continue: ${esc(c.levels[next].name)}` : 'Start campaign'}</button>
       <h3>Levels</h3><ol class="campaign-levels">${rows}</ol>
       ${begun || campaignDesigns(c.id) > 0 ? '<p><button id="camp-reset" class="link" data-sound="menu.click">Reset progress…</button></p>' : ''}
       ${devMode() ? '<div id="camp-dev"></div>' : ''}</section>`,
      dir,
      () => {
        // Dev builds only: the end screen, progress and design-store controls (a separate chunk, absent from production builds).
        const devHost = __WST_DEV_TOOLS__ ? view.querySelector<HTMLElement>('#camp-dev') : null;
        if (devHost) void import('./campaignDevPanel').then((m) => devHost.isConnected && m.mountOverviewDev(devHost, c, { showEnd: (sample, completed) => end(sample, 1, completed, () => overview(c, -1)), refresh: () => overview(c, -1) }));
        view.querySelector<HTMLButtonElement>('#camp-back')!.onclick = () => list(-1);
        view.querySelector<HTMLButtonElement>('#camp-continue')!.onclick = () => briefing(c, next, 1);
        view.querySelectorAll<HTMLButtonElement>('.campaign-levels button[data-i]').forEach((b) => (b.onclick = () => briefing(c, Number(b.dataset.i), 1)));
        view.querySelectorAll<HTMLButtonElement>('.campaign-levels button[data-skip]').forEach((b) => (b.onclick = () => void askSkip(c, Number(b.dataset.skip)).then((opened) => opened !== undefined && overview(c, 1))));
        const reset = view.querySelector<HTMLButtonElement>('#camp-reset');
        if (reset) reset.onclick = () => void resetProgress(c).then((did) => did && overview(c, -1));
        view.querySelectorAll<HTMLButtonElement>('.campaign-levels button[data-edit]').forEach((b) => (b.onclick = () => (location.href = `${location.pathname}?${new URLSearchParams({ editor: `${c.id}/${b.dataset.edit}` })}`)));
      },
    );
  };

  /** The briefing in a room of the mothership, over the whole window; the plain screen if the room cannot be loaded. */
  const roomBriefing = (layout: LayoutName, c: CampaignInfo, index: number, dir: 1 | -1) => {
    const level = c.levels[index];
    screen('', dir, () => {
      let gone = false;
      let close: (() => void) | undefined;
      leaveRoom = () => ((gone = true), close?.());
      import('./briefing/campaignRoom').then(
        (m) => {
          if (gone) return;
          close = m.openBriefingRoom({
            layout, campaign: c, level, index,
            menu: view.closest<HTMLElement>('#lobby'),
            back: () => overview(c, -1),
            begin: () => host.play(c.id, level.id, index),
            skip: canSkip(c, index) ? () => void askSkip(c, index).then((opened) => opened !== undefined && briefing(c, opened, 1)) : undefined,
            designs: (box) => void showDesignChoice(box, c.id, level.limits),
            dev: __WST_DEV_TOOLS__ ? (box) => void import('./campaignDevPanel').then((d) => d.mountRoomDev(box, () => briefing(c, index, 1))) : undefined,
          });
        },
        (err: unknown) => {
          console.warn('The briefing room could not be loaded:', err);
          if (!gone) briefing(c, index, dir, true);
        },
      );
    });
  };

  const briefing = (c: CampaignInfo, index: number, dir: 1 | -1, plain = false) => {
    const level = c.levels[index];
    const room = plain ? undefined : roomFor(c.id, __WST_DEV_TOOLS__ ? devRoomChoice() : '');
    if (room) {
      music(c, level);
      roomBriefing(room, c, index, dir);
      return;
    }
    const b = level.briefing;
    music(c, level);
    const section = (title: string, items: readonly string[]) => (items.length ? `<h3>${title}</h3><ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');
    screen(
      `${head(`← ${c.name}`, b.title)}
       <section class="campaign-panel"><div class="briefing">
         <p class="muted">${esc(c.name)} · Level ${index + 1} of ${c.levels.length} · ${esc(level.name)} · ${level.width} × ${level.height}</p>
         <div class="briefing-scroll">
           ${level.image ? `<img class="briefing-image" alt="" src="${esc(campaignImageUrl(host.apiBase, c.id, level.image))}" onerror="this.remove()">` : ''}
           <div class="campaign-story briefing-text" id="camp-story" title="Click to skip the typing"></div>
           <div id="camp-after" hidden>${section('Objectives', b.objectives)}${section('Tips', b.tips)}</div>
           <div class="camp-designs" id="camp-designs"></div>
           ${devMode() ? '<div id="camp-dev"></div>' : ''}
         </div>
         <div class="briefing-go"><button id="camp-begin" class="primary" data-sound="ui.confirm">Begin mission</button>${canSkip(c, index) ? '<button id="camp-skip" data-sound="menu.click">Skip this mission</button>' : ''}</div>
       </div></section>`,
      dir,
      () => {
        let playing: BriefingPlayback | undefined;
        const story = view.querySelector<HTMLElement>('#camp-story')!;
        const after = view.querySelector<HTMLElement>('#camp-after')!;
        view.querySelector<HTMLButtonElement>('#camp-back')!.onclick = () => (playing?.stop(), overview(c, -1));
        view.querySelector<HTMLButtonElement>('#camp-begin')!.onclick = () => (playing?.stop(), host.play(c.id, level.id, index));
        const skip = view.querySelector<HTMLButtonElement>('#camp-skip');
        if (skip) skip.onclick = () => void askSkip(c, index).then((opened) => opened !== undefined && (playing?.stop(), briefing(c, opened, 1)));
        story.onclick = () => playing?.skip();
        // Dev builds only: play this briefing with or without an image, music and an NPC speaker block (a separate chunk).
        const devHost = __WST_DEV_TOOLS__ ? view.querySelector<HTMLElement>('#camp-dev') : null;
        if (devHost) {
          void import('./campaignDevPanel').then((m) => {
            m.mountRoomDev(devHost, () => briefing(c, index, 1));
            m.mountBriefingDev(devHost, level, {
              trackId: () => level.music ?? c.music ?? musicPlayer()?.trackIds[0],
              preview: (sample) => {
                playing?.stop();
                view.querySelector('.briefing-image')?.remove();
                if (sample.image) story.insertAdjacentHTML('beforebegin', `<img class="briefing-image" alt="" src="${esc(sample.image)}">`);
                musicPlayer()?.prefer(sample.level.music);
                after.hidden = true;
                playing = playBriefing(story, sample.story, { speakers: level.speakers, portraitUrl: (ref) => portraitUrl(ref, host.apiBase, c.id), onDone: () => (after.hidden = false) });
              },
              limits: level.limits,
              campaign: c.id,
            });
          });
        }
        void showDesignChoice(view.querySelector<HTMLElement>('#camp-designs')!, c.id, level.limits);
        playing = playBriefing(story, b.story, { speakers: level.speakers, portraitUrl: (ref) => portraitUrl(ref, host.apiBase, c.id), onDone: () => (after.hidden = false) });
      },
    );
  };

  const wanted = target && campaigns?.find((c) => c.id === target.campaign);
  const wantedProgress = wanted ? readProgress(wanted.id, idsOf(wanted)) : undefined;
  if (wanted && wantedProgress?.ended && target.end) {
    end(wanted, 1);
  } else if (wanted && target.level >= 0 && target.level < wanted.levels.length && wantedProgress?.open.includes(wanted.levels[target.level].id)) {
    briefing(wanted, target.level, 1);
  } else if (wanted) {
    overview(wanted, 1);
  } else {
    list(1);
  }
}
