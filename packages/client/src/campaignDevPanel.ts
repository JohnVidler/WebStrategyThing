/**
 * Dev panels of the campaign screens (dev builds only; loaded by a dynamic `import()` behind `devMode()` in `campaignMenu.ts`):
 * on a campaign's overview, the end screen (sample stats, with or without an epilogue and music), progress (set a level done, open, skipped or
 * locked, mark ended, reset, the stored JSON) and the design stores; on the briefing, a preview with or without an image, music and
 * an NPC speaker block, and the start choice's library picker. The logic is in `campaignDevLogic.ts`.
 */
import type { CampaignInfo, CampaignLevelInfo } from '@wst/engine';
import { markLevel, sampleBriefing, sampleEnd, withEnded, type BriefingOptions, type LevelMark } from './campaignDevLogic';
import { readProgress, resetCampaign, setProgress, storedProgress } from './campaignProgress';
import { campaignStore, LIBRARY_STORE, storedEntries } from './designStores';
import { devButton, devCheck, devNumber, devOut, devPanel, devRow, devSelect } from './devPanel';
import { fillStore } from './devStoresLogic';
import { mountStoresPanel } from './devStoresPanel';
import { musicPlayer } from './music';
import type { PartLimits } from './designStores';
import { LAYOUTS } from './briefing/layouts';
import { devRoomChoice, isRoomChoice, setDevRoomChoice } from './briefing/rooms';

export interface OverviewDevApi {
  /** Opens the end screen for a campaign (the sample) with this many levels shown as completed. */
  showEnd(sample: CampaignInfo, completed: number): void;
  /** Redraws the overview after progress changed. */
  refresh(): void;
}

export function mountOverviewDev(host: HTMLElement, c: CampaignInfo, api: OverviewDevApi): void {
  const order = c.levels.map((l) => l.id);
  host.append(
    devPanel('end screen', (body) => {
      const ep = devCheck('Epilogue', true);
      const mu = devCheck('Music', true);
      const done = devNumber(c.levels.length, 0, c.levels.length);
      body.append(
        devRow(ep.label, mu.label, 'Levels completed', done),
        devRow(devButton('Show end screen', () => api.showEnd(sampleEnd(c, { epilogue: ep.input.checked, music: mu.input.checked }, musicPlayer()?.trackIds[0]), Math.max(0, Math.min(c.levels.length, Number(done.value) || 0))), 'Opens the campaign end screen with these options; Back returns here. Progress is not changed')),
      );
    }),
    devPanel('progress', (body) => {
      const level = devSelect(c.levels.map((l, i) => ({ value: l.id, label: `${i + 1}. ${l.name}` })));
      const out = devOut();
      const show = () => (out.textContent = storedProgress() ?? '(nothing stored)');
      const mark = (m: LevelMark) => () => (setProgress(c.id, order, markLevel(readProgress(c.id, order), order, level.value, m)), show(), api.refresh());
      body.append(
        devRow(level, devButton('Done', mark('done')), devButton('Open', mark('open')), devButton('Skipped', mark('skipped')), devButton('Locked', mark('locked'))),
        devRow(
          devButton('Mark ended', () => (setProgress(c.id, order, withEnded(readProgress(c.id, order), true)), show(), api.refresh())),
          devButton('Clear ended', () => (setProgress(c.id, order, withEnded(readProgress(c.id, order), false)), show(), api.refresh())),
          devButton('Reset progress', () => (resetCampaign(c.id), show(), api.refresh()), 'Forgets progress without asking and without touching designs'),
        ),
        out,
      );
      show();
    }),
  );
  mountStoresPanel(host, campaignStore(c.id));
}

/** Picks where briefings are held, here and in every campaign, until it is set back to "As players see it". */
export function mountRoomDev(host: HTMLElement, redraw: () => void): void {
  const pick = devSelect([{ value: '', label: 'As players see it' }, ...Object.keys(LAYOUTS).map((name) => ({ value: name, label: name })), { value: 'plain', label: 'plain (no room)' }]);
  pick.value = devRoomChoice();
  pick.setAttribute('aria-label', 'Briefing view');
  pick.onchange = () => {
    if (isRoomChoice(pick.value)) setDevRoomChoice(pick.value);
    redraw();
  };
  const strip = devRow(Object.assign(document.createElement('b'), { textContent: 'Dev' }), 'briefing view', pick);
  strip.classList.add('dev-panel-inline', 'dev-strip');
  host.append(strip);
}

export interface BriefingDevApi {
  /** A track id the music player has (the level's, the campaign's, else the first one). */
  trackId(): string | undefined;
  /** Replays the briefing with the sample's image, music and story. */
  preview(sample: ReturnType<typeof sampleBriefing>): void;
  readonly limits: PartLimits | undefined;
  readonly campaign: string;
}

export function mountBriefingDev(host: HTMLElement, level: CampaignLevelInfo, api: BriefingDevApi): void {
  host.append(
    devPanel('briefing', (body) => {
      const image = devCheck('Image', !!level.image);
      const music = devCheck('Music', true);
      const npc = devCheck('NPC speaker block', false);
      const run = () => {
        const o: BriefingOptions = { image: image.input.checked, music: music.input.checked, npc: npc.input.checked };
        api.preview(sampleBriefing(level, o, api.trackId()));
      };
      body.append(
        devRow(image.label, music.label, npc.label, devButton('Preview briefing', run, 'Replays this screen’s story with these options: a sample picture, the level or campaign music (or the first track), and a sample conversation with a speaker with no portrait and one whose picture is missing (both show the CRT static)')),
        devRow(
          devButton('Open library picker', () => void import('./designStoresUi').then((m) => m.pickFromLibrary(api.limits, storedEntries(campaignStore(api.campaign)))), 'The start choice’s “Bring designs from my library” dialog, without picking the radio button'),
          devButton('Fill library with 6 samples', () => void fillStore(LIBRARY_STORE, 6), 'So the picker has something to list'),
        ),
      );
    }),
  );
}
