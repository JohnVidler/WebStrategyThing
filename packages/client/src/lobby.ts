/** Room list shown when the page is opened without ?room=: pick a match or create one. */
import { GAME_BRANCH, GAME_TAG, GAME_VERSION } from './version';
import { checkSavedDesignsOnMenu, dialog } from './designs';
import { noticeDialog } from './dialog';
import { storedProgress } from './campaignProgress';
import { getPlayerName } from './playerName';
import { onboard } from './onboarding';
import { renderPlayer } from './playerView';
import { showNews } from './newsMenu';
import { CHANGELOG } from './changelog';
import { playSound, sound } from './sound';
import { fadeOutMusic, musicPlayer, placeMusic } from './music';
import { fadeIn, growRow, isShown, setShown, shrinkRow, swapContent } from './transition';
import { blastPlanet, glitchMenuBackground, setMenuCentre, setMenuVeil, searchMothership, sendFighters, sendPatrol, sendPod, sendWreck, startMenuBackground, stepMothership, zoomMothership } from './menuBackground';
import { menuChoice, menuDetail, onMenuDetailChange, setMenuChoice, stepMenuDown, type MenuChoice } from './menuDetail';
import { watchMenuIdle, type MenuGhost } from './menuGhost';
import { glitchBuildUp } from './glitch';
import { crtOff } from './crtOff';
import { chatterNow, followRadioChatter } from './radioChatter';
import { AUTHOR_URL, REPO_URL } from './links';
import { ALSO_BUILT_WITH, BUILT_WITH, VOICES_MADE_WITH } from './builtWith';
import { mountControlsEditor } from './controlsMenu';
import { flashesAllowed, fullScreenFlashes, lightFlicker, reduceMotion, setFullScreenFlashes, setLightFlicker, setReduceMotion, setShowAlphaMaps, setWeatherDetail, showAlphaMaps, weatherDetail } from './settings';
import type { HubGames, HubRecords, RemoteGame } from '@wst/hub/protocol';
import { noticeSeen, resetNotice } from './dataNotice';
import { recordsHtml, remoteRooms } from './hubView';
import { getPlayerKey, withKey } from './playerKey';
import { closeBriefingRoom, devMode, fetchCampaigns, showCampaigns, startCampaignLevel } from './campaignMenu';
import { createRoom, roomUrl, type RoomSpec } from './roomApi';
import { BOT_SKILLS, createMapTerrain, MAP_SIZES, mapSizeOf, DEFAULT_BOT_LEVEL, DEFAULT_MAP_ID, GAME_MODES, MAPS, parseGameMode, pickBotName, parseScenario, SCENARIOS, type GameMode, type MapDefinition, type Scenario } from '@wst/engine';
import type { LobbyDevTools } from './lobbyDevTools';
import { log } from './consoleLog';

export interface RoomInfo {
  /** The room's id (what ?room= takes). */
  readonly name: string;
  /** What its creator called it, any characters; shown instead of the id when present. */
  readonly title?: string;
  readonly mapId: string;
  readonly mapName: string;
  readonly mode: GameMode;
  /** Co-op Horde and Surrounded rooms; absent from older servers. */
  readonly scenario?: Scenario;
  readonly width: number;
  readonly height: number;
  readonly players: number;
  readonly capacity: number;
  readonly over: boolean;
  /** Game time so far, in seconds (it stops while the game is paused). */
  readonly elapsed: number;
  readonly paused: boolean;
  /** Still gathering players: the host has not started the match. */
  readonly lobby: boolean;
  readonly scores: readonly { name: string; score: number; connected: boolean; eliminated: boolean }[];
  /** A made-up room from the dev tools (development builds only): it cannot be joined. */
  readonly example?: boolean;
  /** A room on another server: joining goes to that server's page. */
  remote?: { href: string; host: string; dev: boolean; trusted: boolean };
}

const clock = (seconds: number): string => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};

/** The longest room title the create form accepts (the server cuts at the same length). */
const TITLE_MAX = 40;
const REFRESH_MS = 3000;
const ONLINE_REFRESH_MS = 5000;

interface CreditTrack {
  name: string;
  composer: string;
  url: string;
  license: string;
  licenseUrl: string;
}

interface CreditSound {
  name: string;
  author: string;
  url: string;
  license: string;
}

const CREDIT_PEOPLE = [
  { name: 'Dr John Vidler', role: 'Game design, direction and testing' },
  { name: 'Claude Opus 5.5 and 5.6', role: 'Chief Engineer: simulation engine and the flow language' },
  { name: 'Claude Sonnet 5.5 and 5.6', role: 'Sound Engineer and Keeper of the Credits' },
];

/** On the credits screen the mouse pointer hides after this long without moving. */
const CURSOR_IDLE_MS = 2500;

/** Credits roll speed, in pixels a second. */
const CREDITS_SPEED = 41;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The main menu's news pane: just the latest update, with a button to the full list. */
function newsPane(): string {
  const latest = CHANGELOG[0];
  // The date and headline stay put; only the text under them scrolls when the pane is too tall.
  const head = latest ? `<small class="news-date">${esc(latest.date)}</small><h2>${esc(latest.title || 'Latest update')}</h2>` : '<h2>News and Updates</h2>';
  const body = latest
    ? latest.summary.split('\n\n').filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('')
    : '<p class="muted">Nothing to report yet.</p>';
  return `<section class="menu-news"><div class="menu-news-head">${head}</div><div class="menu-news-body">${body}</div><button data-go="news" data-sound="menu.click">All news and updates →</button><button type="button" class="news-tab" aria-expanded="false" aria-controls="menu-news" data-sound="menu.click">Latest News</button></section>`;
}

const previews = new Map<string, string>();
/** A campaign level offered as a multiplayer map; the server does not send its terrain, so it has no preview. */
interface CampaignMap {
  readonly id: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly description: string;
}
let campaignMaps: CampaignMap[] = [];
const preview = (id: string): string => {
  const cached = previews.get(id);
  if (cached) return cached;
  if (campaignMaps.some((item) => item.id === id)) return '';
  const map = MAPS.find((item) => item.id === id) ?? MAPS[0];
  const terrain = createMapTerrain(map);
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 200;
  const context = canvas.getContext('2d');
  if (!context) return '';
  const tile = Math.min(canvas.width / map.width, canvas.height / map.height);
  const ox = (canvas.width - map.width * tile) / 2;
  const oy = (canvas.height - map.height * tile) / 2;
  context.fillStyle = '#182522';
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const index = y * map.width + x;
      const depth = terrain.depth[index];
      context.fillStyle = depth
        ? depth <= 2 ? '#3f8a96' : depth <= 5 ? '#245a85' : depth <= 8 ? '#c0501a' : '#0a0c10' // shallow water, deep water, lava, void
        : terrain.passable[index]
          ? (x * 13 + y * 7) % 3 === 0 ? '#426b55' : '#365c4a'
          : (x + y) % 2 ? '#667166' : '#56635d';
      context.fillRect(ox + x * tile, oy + y * tile, Math.ceil(tile), Math.ceil(tile));
    }
  }
  const corners = [
    [8, 9, '#a8dd83'],
    [map.width - 9, map.height - 10, '#e77e72'],
    [map.width - 9, 9, '#e6c46e'],
    [8, map.height - 10, '#76b8df'],
  ] as const;
  for (const [x, y, color] of corners) {
    context.fillStyle = color;
    context.fillRect(ox + x * tile - 2, oy + y * tile - 2, Math.max(5, tile * 3), Math.max(5, tile * 3));
  }
  context.fillStyle = '#d8cf82';
  context.beginPath();
  context.arc(ox + (map.width / 2) * tile, oy + (map.height / 2) * tile, Math.max(2, tile * 1.3), 0, Math.PI * 2);
  context.fill();
  const image = canvas.toDataURL('image/png');
  previews.set(id, image);
  return image;
};

let presence: WebSocket | undefined;
/** Holds an idle socket open while this tab is on the menu, so it counts as "online". Joining reloads the page, which drops it. */
const announceMenuPresence = (apiBase: string) => {
  if (presence && presence.readyState <= WebSocket.OPEN) return;
  try {
    presence = new WebSocket(`${apiBase.replace(/^http/, 'ws')}/ws?menu=1`);
  } catch {
    presence = undefined;
  }
};

/** Keeps the main menu's activity panel up to date while it is on screen and the tab is visible; hidden until the server answers. */
const watchOnline = (apiBase: string, box: HTMLElement) => {
  /** Fills one line, or hides it when the server does not report that figure (an older one). */
  const line = (id: string, count: number | undefined, label: string) => {
    const row = box.querySelector<HTMLElement>(id)!;
    row.hidden = !Number.isFinite(count);
    row.querySelector('b')!.textContent = String(count);
    row.querySelector('span')!.textContent = label;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const poll = async () => {
    timer = undefined;
    if (!box.isConnected) return;
    if (!document.hidden) {
      try {
        const res = await fetch(`${apiBase}/menu`, { cache: 'no-store' });
        const stats = (await res.json()) as { playing?: number; solo?: number; online?: number };
        if (res.ok && Number.isFinite(stats.online)) {
          line('#menu-online-total', stats.online, stats.online === 1 ? 'player online' : 'players online');
          line('#menu-online-solo', stats.solo, stats.solo === 1 ? 'single-player game' : 'single-player games');
          line('#menu-online-multi', stats.playing, 'playing multiplayer');
          box.hidden = false;
        }
      } catch {
        box.hidden = true;
      }
    }
    if (box.isConnected) timer = setTimeout(() => void poll(), ONLINE_REFRESH_MS);
  };
  void poll();
  const wake = () => {
    if (!box.isConnected) document.removeEventListener('visibilitychange', wake);
    else if (!document.hidden && timer === undefined) void poll();
  };
  document.addEventListener('visibilitychange', wake);
};

/** Goes to an existing room; the page address carries only its id. */
const join = (room: string) => {
  log.debug(1, () => `menu: joining room ${room}`);
  void fadeOutMusic().then(() => (location.href = roomUrl(room)));
};

/** Starts a campaign level: a private room whose map comes from the campaign folder. */
const joinCampaign = (apiBase: string, campaign: string, level: string, index: number) => {
  void startCampaignLevel(apiBase, campaign, level, index).catch((err: Error) => noticeDialog('Couldn’t start the mission', err.message));
};

/** The campaign new players are offered on their first visit (its folder under `campaigns/`); no offer where the server has none. */
export const TUTORIAL_CAMPAIGN = 'training';

/** "?campaign=id&level=n" opens that level's briefing (where "Continue" after a won mission lands). */
const campaignTarget = (): { campaign: string; level: number; end?: boolean } | undefined => {
  const params = new URLSearchParams(location.search);
  const campaign = params.get('campaign');
  return campaign ? { campaign, level: Number(params.get('level') ?? 0) || 0, ...(params.get('end') === '1' && { end: true }) } : undefined;
};

type View = 'main' | 'multi' | 'solo' | 'credits' | 'options' | 'campaigns' | 'news' | 'player';
/** The views that are a room list / map picker. */
type RoomView = 'multi' | 'solo';

const modeName = (mode: GameMode): string => GAME_MODES.find((m) => m.id === mode)?.name ?? mode;

/** What a room is called in the list: its game type, and the scenario when it has one (a co-op Horde). */
const roomTypeName = (mode: GameMode, scenario?: Scenario): string => {
  const scenarioName = scenario && scenario !== 'standard' ? SCENARIOS.find((s) => s.id === scenario)?.name : undefined;
  return scenarioName && mode === 'coop' ? `Co-op ${scenarioName}` : modeName(mode);
};

/**
 * The game types of the Create a room form. Horde and Surrounded are co-op rooms (every human on one team) on
 * maps made for them, where the players start close together.
 */
type GameType = 'versus' | 'coop' | 'coop:horde' | 'coop:surrounded';
const GAME_TYPES: readonly { id: GameType; mode: GameMode; scenario: Scenario; name: string; description: string }[] = [
  { id: 'versus', mode: 'versus', scenario: 'standard', name: 'Free for all', description: 'Up to four players, every one against all the others' },
  { id: 'coop', mode: 'coop', scenario: 'standard', name: 'Co-op vs bots', description: 'Up to two players on one team, against a bot each that churns out waves of units' },
  ...SCENARIOS.filter((s) => s.id !== 'standard').map((s) => ({
    id: `coop:${s.id}` as GameType,
    mode: 'coop' as GameMode,
    scenario: s.id,
    name: `Co-op ${s.name}`,
    description: s.id === 'horde' ? 'Up to four players side by side against one endless horde, on maps made for it' : 'Up to four players in the middle of the map, with a bot in every corner, on maps made for it',
  })),
];
const gameTypeById = (id: string | null | undefined) => GAME_TYPES.find((t) => t.id === id) ?? GAME_TYPES[0];

/** The maps a game type offers: Horde and Surrounded (Single Player or Co-op) only use the maps made for them; every other type uses the general maps. */
const mapFilter = (type: { mode: GameMode; scenario: Scenario }): ((map: MapDefinition) => boolean) =>
  type.scenario !== 'standard' ? (map) => map.scenario === type.scenario : (map) => !map.scenario;

/** What each room-based section is called and offers. */
const SECTIONS: Record<RoomView, { title: string; blurb: string }> = {
  multi: { title: 'Multiplayer', blurb: 'Join a game from the list, or create your own: a free-for-all, or co-op against bots.' },
  solo: { title: 'Single Player', blurb: 'You against a bot that never needs to mine and sends waves of units at you. A private game; good for testing designs.' },
};

const mapCaption = (id: string): string => {
  const extra = campaignMaps.find((item) => item.id === id);
  if (extra) return `<b>${esc(extra.label)}</b> · ${extra.width} × ${extra.height}<br>${esc(extra.description)}`;
  const map = MAPS.find((item) => item.id === id) ?? MAPS[0];
  return `<b>${esc(map.name)}</b> · ${map.width} × ${map.height}<br>${esc(map.description)}`;
};

/** One map in the list: its group is a size group (`mapSizeOf`) or, for campaign levels, 'campaign'. */
interface MapEntry {
  readonly id: string;
  readonly name: string;
  readonly dims: string;
  readonly group: string;
}
const CAMPAIGN_GROUP = 'campaign';
/** The maps on offer; multiplayer also lists campaign levels after the built-in maps. */
const mapEntries = (withCampaign: boolean, filter: (map: MapDefinition) => boolean = (map) => !map.scenario): MapEntry[] => [
  ...MAPS.filter(filter).map((map) => ({ id: map.id, name: map.name, dims: `${map.width}×${map.height}`, group: mapSizeOf(map) })),
  ...(withCampaign ? campaignMaps.map((map) => ({ id: map.id, name: map.label, dims: `${map.width}×${map.height}`, group: CAMPAIGN_GROUP })) : []),
];

/** The map list's options (the form's value; the visible list is `mapGroupList`). */
const mapOptions = (selectedId: string, withCampaign: boolean, filter?: (map: MapDefinition) => boolean): string =>
  mapEntries(withCampaign, filter)
    .map((entry) => ({ id: entry.id, label: `${entry.name} (${entry.dims})` }))
    .map((option) => `<option value="${esc(option.id)}"${option.id === selectedId ? ' selected' : ''}>${esc(option.label)}</option>`)
    .join('');

/** The size group that is expanded in the map list (at most one: opening a group folds the others); kept while the menu is open. */
const openMapGroups = new Set<string>();
/** The visible map list: one expandable group per size (and one for campaign levels), each holding a button per map. */
const mapGroupList = (selectedId: string, withCampaign: boolean, filter?: (map: MapDefinition) => boolean, reveal = false): string => {
  const entries = mapEntries(withCampaign, filter);
  const chosen = entries.find((entry) => entry.id === selectedId);
  // `reveal` (the panel opening) always opens the chosen map's group so it can be seen; a rebuild while the panel is open
  // keeps the group the player opened as long as it is still listed.
  if (chosen && (reveal || !entries.some((entry) => openMapGroups.has(entry.group)))) {
    openMapGroups.clear();
    openMapGroups.add(chosen.group);
  }
  return [...MAP_SIZES, { id: CAMPAIGN_GROUP, name: 'Campaign levels' }]
    .map((group) => {
      const items = entries.filter((entry) => entry.group === group.id);
      if (!items.length) return '';
      const buttons = items
        .map((e) => `<button type="button" class="map-pick${e.id === selectedId ? ' selected' : ''}" data-map="${esc(e.id)}" aria-pressed="${e.id === selectedId}">${esc(e.name)} <small>${e.dims}</small></button>`)
        .join('');
      return `<details class="map-group" data-group="${group.id}"${openMapGroups.has(group.id) ? ' open' : ''}><summary>${esc(group.name)} <small>${items.length}</small></summary>${buttons}</details>`;
    })
    .join('');
};

/** A list of maps, in expandable size groups, with one preview for the selected map only. */
const mapPicker = (selectedId: string, withCampaign: boolean, filter?: (map: MapDefinition) => boolean): string =>
  `<fieldset class="map-picker">
    <legend>Map</legend>
    <div class="map-layout">
      <div class="map-groups" role="group" aria-label="Map">${mapGroupList(selectedId, withCampaign, filter, true)}</div>
      <select name="map" hidden tabindex="-1" aria-hidden="true">${mapOptions(selectedId, withCampaign, filter)}</select>
      <div class="map-preview"><img${preview(selectedId) ? '' : ' hidden'} src="${preview(selectedId)}" alt="Terrain preview"><small>${mapCaption(selectedId)}</small></div>
    </div>
  </fieldset>`;

let refreshTimer: ReturnType<typeof setInterval> | undefined;
let rememberedMap = DEFAULT_MAP_ID;
let rememberedType: GameType = 'versus';
/** The open tab of Options (kept while the menu is open). */
let optionsTab = 'general';
const MENU_CHOICES: readonly (readonly [MenuChoice, string])[] = [['auto', 'Automatic'], ['full', 'Full'], ['simple', 'Simple'], ['still', 'Still']];
/** Automatic, with what it shows now once that is chosen. */
const autoLabel = (): string => (menuChoice() === 'auto' ? `Automatic (now ${MENU_CHOICES.find(([value]) => value === menuDetail())![1]})` : 'Automatic');
const OPTION_TABS: readonly (readonly [string, string])[] = [['general', 'General'], ['graphics', 'Graphics'], ['sound', 'Sound'], ['controls', 'Controls']];
let rememberedScenario: Scenario = 'standard';
/** Single Player: the computer opponents (a name, blank for the default, and a level). */
/** A computer opponent in the single-player setup: `hint` is the random name shown (and used) while the name box is left empty. */
type RememberedBot = { name: string; level: number; hint: string };
const newBot = (others: RememberedBot[]): RememberedBot => ({ name: '', level: DEFAULT_BOT_LEVEL, hint: pickBotName(others.flatMap((b) => [b.name, b.hint])) });
let rememberedBots: RememberedBot[] = [newBot([])];
/** Surrounded: the level of all four corner bots. */
let rememberedDifficulty = DEFAULT_BOT_LEVEL;
/** Most opponents on the Single Player form: a base each, besides the player's own. */
const MAX_SOLO_BOTS = 3;
let designs: import('./localdesigns').LocalDesigns | undefined;
let savedDesignsChecked = false;
/** Set once the player dismisses the touch-device warning, so it stays away until the page reloads. */
let touchWarningDismissed = false;
/** True on phones and tablets: the main input is a finger, not a mouse. `?mobile` in the page URL forces it, for testing. */
/** A dimmed, blurred modal telling touch users the game needs a mouse and keyboard. It sits on the body: the menu slides with a transform, which would break fixed positioning inside it. */
function showTouchWarning(): void {
  showMenuWarning('Best played with a mouse and keyboard', 'This game is not made for phones or tablets. You are welcome to try, but it will not work very well. For the best experience, please play with a mouse and keyboard.', () => (touchWarningDismissed = true));
}
/** Below this window size (in either direction) the menu warns that the game needs more room. */
const MIN_SCREEN_WIDTH = 900;
const MIN_SCREEN_HEIGHT = 800;
/** Set once the player dismisses the small-window warning, so it stays away until the page reloads. */
let smallScreenWarningDismissed = false;
const smallScreen = () => window.innerWidth < MIN_SCREEN_WIDTH || window.innerHeight < MIN_SCREEN_HEIGHT;
function showSmallScreenWarning(): void {
  showMenuWarning('You may need more screen space', `The game works best in a window at least ${MIN_SCREEN_WIDTH} by ${MIN_SCREEN_HEIGHT} pixels, and yours is ${window.innerWidth} by ${window.innerHeight}. You may find it hard to get around. Try a bigger window, full screen (F11) or zooming the page out (Ctrl and minus).`, () => (smallScreenWarningDismissed = true));
}
function showMenuWarning(title: string, text: string, onDismiss: () => void): void {
  if (document.querySelector('.touch-warning')) return;
  const back = document.createElement('div');
  back.className = 'modal-back touch-warning';
  back.innerHTML = `<div class="modal" role="alertdialog" aria-labelledby="touch-warning-title"><h2 id="touch-warning-title"></h2>
    <div class="modal-body"><p></p></div>
    <div class="modal-actions"><button class="primary" data-sound="menu.click">Got it</button></div></div>`;
  back.querySelector('h2')!.textContent = title;
  back.querySelector('p')!.textContent = text;
  const close = () => {
    onDismiss();
    back.remove();
    window.removeEventListener('keydown', onKey, true);
  };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' || ev.key === 'Enter') {
      ev.preventDefault();
      close();
    }
  };
  window.addEventListener('keydown', onKey, true);
  const ok = back.querySelector<HTMLButtonElement>('button')!;
  ok.onclick = close;
  document.body.append(back);
  ok.focus();
}
const touchDevice = () => new URLSearchParams(location.search).has('mobile') || window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
let popHandler: ((ev: PopStateEvent) => void) | undefined;

/**
 * Browser history for the lobby: each sub-menu or overlay is one history entry,
 * so the Back button steps up a level instead of leaving the page.
 */
interface LobbyState {
  lobby: true;
  view: View;
  depth: number;
  overlay?: 'docs' | 'designer';
}
const lobbyState = (): LobbyState | undefined => {
  const st = history.state as Partial<LobbyState> | null;
  return st?.lobby ? (st as LobbyState) : undefined;
};

/** `apiBase` is the same-origin API root, e.g. /api/v1. `ready` is when the first-visit form may open (after the flashing-lights warning). */
export function showLobby(apiBase: string, joinRoom?: string, preferredMapId = DEFAULT_MAP_ID, preferredMode: GameMode = 'versus', notice = '', ready: Promise<unknown> = Promise.resolve()): void {
  const root = document.getElementById('lobby')!;
  // A tagged build shows its tag and branch (left out if the build could not name one); the hash stays on hover, for bug reports.
  const VERSION_TAG = GAME_TAG
    ? `<div class="lobby-version" title="Build ${esc(GAME_VERSION)}">Version: ${esc(GAME_TAG)}${['unknown', 'HEAD'].includes(GAME_BRANCH) ? '' : ` / ${esc(GAME_BRANCH)}`}</div>`
    : `<div class="lobby-version">Version: ${esc(GAME_BRANCH)} / ${esc(GAME_VERSION)}</div>`;
  /** Shown at the top of the menu, e.g. when a link led to a room that no longer exists. */
  const noticeHtml = notice ? `<p class="lobby-notice" role="alert">${esc(notice)}</p>` : '';
  document.getElementById('panel')!.hidden = true;
  document.getElementById('stage')!.hidden = true;
  root.hidden = false;
  startMenuBackground(root);
  followRadioChatter(root);
  announceMenuPresence(apiBase);
  rememberedMap = preferredMapId;
  rememberedType = preferredMode === 'coop' ? 'coop' : 'versus';

  if (!savedDesignsChecked) {
    savedDesignsChecked = true; // the menu re-renders often; ask once per page load
    void checkSavedDesignsOnMenu();
  }

  root.innerHTML = `
    <h1>Digital Chaos</h1>
    ${VERSION_TAG}${noticeHtml}
    <div id="lobby-view" class="lobby-view"></div>
    <div id="lobby-docs" hidden>
      <div class="docs-bar">
        <span>Manual &amp; API reference</span>
        <span>
          <span class="docs-music"></span>
          <button id="lobby-docs-back" data-sound="menu.back" title="Back to the previous manual page">← Back</button>
          <a class="button" href="docs.html" target="_blank" rel="noopener">Open in new tab ↗</a>
          <button id="lobby-docs-close" data-sound="ui.panel_close" title="Close (Esc)">✕</button>
        </span>
      </div>
      <iframe id="lobby-docs-frame" title="Script API documentation"></iframe>
    </div>`;
  const view = root.querySelector<HTMLDivElement>('#lobby-view')!;
  const docs = root.querySelector<HTMLDivElement>('#lobby-docs')!;
  let current: View = 'main';
  let lobbyDev: LobbyDevTools | undefined;
  /** Moves one step up the history stack if this level was pushed, else runs `fallback`. */
  const up = (fallback: () => void) => {
    if ((lobbyState()?.depth ?? 0) > 0) history.back();
    else fallback();
  };
  const push = (view: View, overlay?: LobbyState['overlay']) => {
    history.pushState({ lobby: true, view, depth: (lobbyState()?.depth ?? 0) + 1, overlay } satisfies LobbyState, '');
  };
  const showDocs = (open: boolean) => {
    const frame = root.querySelector<HTMLIFrameElement>('#lobby-docs-frame')!;
    if (open && !frame.src.endsWith('docs.html')) frame.src = 'docs.html';
    setShown(docs, open);
    placeMusic(open ? docs.querySelector<HTMLElement>('.docs-music') : null); // the player sits in the docs bar meanwhile
  };
  // Closes the manual itself. Pages visited inside it add browser history entries of their own, so a
  // history.back() here would only step back a page: the open entry is rewritten instead.
  const closeDocs = () => {
    log.debug(1, 'menu: manual closed');
    const st = lobbyState();
    if (st?.overlay === 'docs') history.replaceState({ ...st, overlay: undefined } satisfies LobbyState, '');
    showDocs(false);
  };
  root.querySelector<HTMLButtonElement>('#lobby-docs-back')!.onclick = () => root.querySelector<HTMLIFrameElement>('#lobby-docs-frame')!.contentWindow?.history.back();
  const openDocs = () => {
    log.debug(1, 'menu: manual opened');
    playSound('ui.panel_open');
    push(current, 'docs');
    showDocs(true);
  };
  root.querySelector<HTMLButtonElement>('#lobby-docs-close')!.onclick = closeDocs;
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && isShown(docs)) {
      playSound('ui.panel_close');
      closeDocs();
    }
  });

  let menuGhost: MenuGhost | undefined;
  let stopCursorHiding = (): void => undefined;
  /** Hides the pointer once it has been still for CURSOR_IDLE_MS, and shows it again when it moves; undone by `stopCursorHiding`. */
  const hideCursorWhenIdle = () => {
    stopCursorHiding();
    const html = document.documentElement;
    let timer: number | undefined;
    let x = -1;
    let y = -1;
    const arm = () => {
      html.classList.remove('cursor-idle');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => html.classList.add('cursor-idle'), CURSOR_IDLE_MS);
    };
    const moved = (ev: MouseEvent) => {
      if (ev.clientX === x && ev.clientY === y) return; // content moving under a still pointer is not the player moving it
      x = ev.clientX;
      y = ev.clientY;
      arm();
    };
    window.addEventListener('mousemove', moved);
    arm();
    stopCursorHiding = () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousemove', moved);
      html.classList.remove('cursor-idle');
      stopCursorHiding = () => undefined;
    };
  };
  /** First visit only: the welcome form, then on to the room a link pointed at, or whatever the screen itself has to say. */
  const welcome = (again = false) => {
    void ready
      .then(() => (current === 'options' ? undefined : onboard(apiBase, !!joinRoom).then(async (first) => {
        if (joinRoom) return join(joinRoom);
        view.querySelectorAll('.player-button-name').forEach((el) => (el.textContent = getPlayerName()));
        if (first && current === 'main' && (await offerTutorial(again))) return;
        if (current === 'main') showMenuWarnings();
      })));
  };
  /** The briefing the Campaigns screen opens on next, when the tutorial offer was taken up. */
  let tutorialAt: { campaign: string; level: number } | undefined;
  let offering = false;
  /** New players are asked once whether to start with the tutorial; true when they do. Not on touch devices, nor (unless `again`) for anyone who has played a campaign. */
  const offerTutorial = async (again: boolean): Promise<boolean> => {
    if (offering || touchDevice() || (!again && storedProgress() !== null)) return false;
    offering = true;
    try {
      const tutorial = (await fetchCampaigns(apiBase))?.find((c) => c.id === TUTORIAL_CAMPAIGN);
      if (!tutorial || current !== 'main' || lobbyState()?.overlay) return false;
      const { value } = await dialog('New to Digital Chaos?', `<p>The ${esc(tutorial.name)} teaches you to command, one short mission at a time. You can stop, skip a mission or come back whenever you like: it is always under Campaigns.</p>`, [
        { label: 'Not now', value: 'cancel' },
        { label: 'Start the tutorial', value: 'start', kind: 'primary' },
      ]);
      if (value !== 'start') return false;
      tutorialAt = { campaign: tutorial.id, level: 0 };
      go('campaigns');
      return true;
    } finally {
      offering = false;
    }
  };
  const showMenuWarnings = () => {
    if (touchDevice()) {
      if (!touchWarningDismissed) showTouchWarning();
    } else if (smallScreen() && !smallScreenWarningDismissed) showSmallScreenWarning();
  };
  /** Newest navigation; an older one still playing its intro gives up when it sees this has moved on. */
  let navTicket = 0;
  /** The backdrop is blacked out for the credits and must fade back when they are left. */
  let creditsBlack = false;
  const go = (to: View, pushEntry = true) => {
    log.debug(1, () => `menu: ${current} -> ${to}`);
    const from = current;
    const ticket = ++navTicket;
    stopCursorHiding(); // only the credits hide the pointer
    closeBriefingRoom();
    /** Resolves when the credits intro is over and the roll may start. */
    let ready: Promise<void> = Promise.resolve();
    if (to !== 'credits' && creditsBlack) {
      creditsBlack = false;
      setMenuVeil(0, 3500); // the picture comes slowly back
      setMenuCentre(0, 3500);
    }
    if (pushEntry && to !== current) push(to);
    else if (!lobbyState()) history.replaceState({ lobby: true, view: to, depth: 0 } satisfies LobbyState, '');
    current = to;
    musicPlayer()?.setContext(to === 'credits' ? 'credits' : 'menu'); // the credits have their own track
    lobbyDev?.dispose();
    lobbyDev = undefined;
    menuGhost?.stop();
    // Only the main menu ghosts, and not while the Designer or manual is over it.
    menuGhost = to === 'main' ? watchMenuIdle(() => !root.hidden && !lobbyState()?.overlay) : undefined;
    clearInterval(refreshTimer);
    refreshTimer = undefined;
    // Going back to the main menu slides the other way from going deeper into it.
    const render = () => {
      root.classList.toggle('credits-mode', to === 'credits'); // the credits use the whole window
      if (to === 'main') renderMain();
      else if (to === 'credits') void renderCredits(ready);
      else if (to === 'options') renderOptions();
      else if (to === 'player') renderPlayer({ view, apiBase, back: () => up(() => go('main', false)) });
      else if (to === 'news') showNews({ view, back: () => up(() => go('main', false)) });
      else if (to === 'campaigns') {
        const target = tutorialAt ?? campaignTarget();
        tutorialAt = undefined;
        void showCampaigns({ view, apiBase, back: () => up(() => go('main', false)), play: (campaign, level, index) => joinCampaign(apiBase, campaign, level, index) }, target);
      }
      else renderSection(to);
    };
    if (to === 'credits' && from !== 'credits') {
      void enterCredits(ticket, render, (p) => (ready = p));
      return;
    }
    void swapContent(view, render, to === 'main' ? -1 : 1);
    // Not over Options: a player sent there by the flashing-lights warning gets to change those first.
    if (to !== 'options') welcome();
  };

  /**
   * Opening the credits: the menu glitches harder and harder, a CRT switches off (line, then dot), the backdrop is black,
   * and the roll starts with the buttons fading back in. Without full-screen flashes it is a plain fade to black; with
   * Reduce motion, a cut.
   */
  const enterCredits = async (ticket: number, render: () => void, setReady: (p: Promise<void>) => void): Promise<void> => {
    const alive = () => ticket === navTicket;
    let open!: () => void;
    setReady(new Promise<void>((done) => (open = done)));
    creditsBlack = true;
    root.style.pointerEvents = 'none';
    try {
      if (flashesAllowed()) {
        await glitchBuildUp([root, ...document.querySelectorAll('#menu-bg .menu-bg-view')], 1000);
        if (!alive()) return; // left again during the glitch: no white flash
        await crtOff(() => {
          if (!alive()) return;
          setMenuVeil(1, 0);
          setMenuCentre(1, 0);
          render();
        });
      } else if (!reduceMotion()) {
        setMenuVeil(1, 800);
        setMenuCentre(1, 800);
        await new Promise((done) => window.setTimeout(done, 800));
        if (alive()) render();
      } else {
        setMenuVeil(1, 0);
        setMenuCentre(1, 0);
        render();
      }
    } finally {
      root.style.pointerEvents = '';
      open();
      // The roll is under way: the backdrop slowly shows again down both sides, the middle staying black.
      if (alive()) setMenuVeil(0, 5000);
    }
  };

  const renderMain = () => {
    view.innerHTML = `
      <div class="menu-columns">
      <div class="menu-main">
        <section class="menu-panel"><nav class="menu-buttons" aria-label="Play">
          <button data-go="campaigns" data-sound="menu.click"><b>Campaigns</b><small>Story missions and the tutorial</small></button>
          ${devMode() ? '<button id="menu-level-editor" data-sound="menu.click"><b>Level editor</b><small>Build and edit campaign levels (developer builds)</small></button>' : ''}
          <button data-go="solo" data-sound="menu.click"><b>Single Player</b><small>You against a bot that sends waves of units</small></button>
          <button data-go="multi" data-sound="menu.click"><b>Multiplayer</b><small>Free-for-all, or co-op against bots</small></button>
          <button id="menu-designer" data-sound="none"><b>Designer</b><small>Design units and buildings and write their programs</small></button>
        </nav></section>
        <section class="menu-online" aria-label="Players right now" aria-live="polite" hidden><ul>
          <li id="menu-online-total"><b></b> <span></span></li>
          <li id="menu-online-solo"><b></b> <span></span></li>
          <li id="menu-online-multi"><b></b> <span></span></li>
        </ul></section>
        <section class="menu-panel"><nav class="menu-buttons menu-links" aria-label="Player">
          <button data-go="player" data-sound="menu.click"><b>Player</b><small class="player-button-name">${esc(noticeSeen() ? getPlayerName() : '')}</small></button>
        </nav><nav class="menu-buttons menu-links" aria-label="Options, manual and credits">
          <button data-go="options" data-sound="menu.click"><b>Options</b></button>
          <button id="menu-docs" data-sound="none"><b>Manual</b></button>
          <button data-go="credits" data-sound="menu.click"><b>Credits</b></button>
        </nav></section>
      </div>
      ${newsPane()}
      </div>`;
    const news = view.querySelector<HTMLElement>('.menu-news')!;
    news.id = 'menu-news';
    const tab = view.querySelector<HTMLButtonElement>('.news-tab')!;
    const showNewsPane = (open: boolean) => {
      news.classList.toggle('open', open);
      tab.setAttribute('aria-expanded', String(open));
    };
    tab.onclick = () => showNewsPane(!news.classList.contains('open'));
    const closeOnEsc = (ev: KeyboardEvent) => {
      if (!tab.isConnected) window.removeEventListener('keydown', closeOnEsc);
      else if (ev.key === 'Escape' && news.classList.contains('open')) showNewsPane(false);
    };
    window.addEventListener('keydown', closeOnEsc);
    view.querySelectorAll<HTMLButtonElement>('button[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go as View)));
    view.querySelector<HTMLButtonElement>('#menu-docs')!.onclick = () => openDocs();
    const levelEditor = view.querySelector<HTMLButtonElement>('#menu-level-editor');
    if (levelEditor) levelEditor.onclick = () => (location.href = `${location.pathname}?editor`);
    watchOnline(apiBase, view.querySelector<HTMLElement>('.menu-online')!);
    // Dev builds only: a collapsed panel for the design library, deck and campaign stores (the Designer's storage). A separate chunk.
    if (__WST_DEV_TOOLS__) {
      const devHost = document.createElement('div');
      devHost.className = 'dev-only';
      view.append(devHost);
      void import('./devStoresPanel').then((m) => devHost.isConnected && m.mountStoresPanel(devHost));
      const glitchBtn = document.createElement('button');
      glitchBtn.textContent = 'Dev: glitch the background now';
      glitchBtn.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:5;font-size:11px;opacity:.7';
      glitchBtn.onclick = () => glitchMenuBackground();
      const firstVisit = document.createElement('button');
      firstVisit.textContent = 'Dev: first visit again';
      firstVisit.style.cssText = 'position:fixed;left:8px;bottom:204px;z-index:5;font-size:11px;opacity:.7';
      firstVisit.onclick = () => {
        resetNotice();
        welcome(true);
      };
      const shipBtn = document.createElement('button');
      shipBtn.textContent = 'Dev: next view of the mothership';
      shipBtn.style.cssText = 'position:fixed;left:8px;bottom:36px;z-index:5;font-size:11px;opacity:.7';
      shipBtn.onclick = () => stepMothership();
      const zoomBtn = document.createElement('button');
      zoomBtn.textContent = 'Dev: zoom on the mothership';
      zoomBtn.style.cssText = 'position:fixed;left:8px;bottom:64px;z-index:5;font-size:11px;opacity:.7';
      zoomBtn.onclick = () => zoomMothership();
      const searchBtn = document.createElement('button');
      searchBtn.textContent = 'Dev: search, then zoom on the mothership';
      searchBtn.style.cssText = 'position:fixed;left:8px;bottom:232px;z-index:5;font-size:11px;opacity:.7';
      searchBtn.onclick = () => searchMothership();
      const blastBtn = document.createElement('button');
      blastBtn.textContent = 'Dev: next explosion on the planet';
      blastBtn.style.cssText = 'position:fixed;left:8px;bottom:260px;z-index:5;font-size:11px;opacity:.7';
      blastBtn.onclick = () => blastPlanet();
      const patrolBtn = document.createElement('button');
      patrolBtn.textContent = 'Dev: distant patrol, picked out';
      patrolBtn.style.cssText = 'position:fixed;left:8px;bottom:288px;z-index:5;font-size:11px;opacity:.7';
      patrolBtn.onclick = () => sendPatrol();
      const slowBtn = document.createElement('button');
      slowBtn.textContent = 'Dev: menu runs slowly (step the background down)';
      slowBtn.style.cssText = 'position:fixed;left:8px;bottom:316px;z-index:5;font-size:11px;opacity:.7';
      slowBtn.onclick = () => {
        if (menuChoice() !== 'auto' || menuDetail() === 'still') setMenuChoice('auto'); // round again from Full
        else stepMenuDown();
      };
      const chatterBtn = document.createElement('button');
      chatterBtn.textContent = 'Dev: radio chatter now';
      chatterBtn.style.cssText = 'position:fixed;left:8px;bottom:148px;z-index:5;font-size:11px;opacity:.7';
      chatterBtn.onclick = () => chatterNow();
      const ghostBtn = document.createElement('button');
      ghostBtn.textContent = 'Dev: ghost the menu (hold still 2s)';
      ghostBtn.style.cssText = 'position:fixed;left:8px;bottom:176px;z-index:5;font-size:11px;opacity:.7';
      ghostBtn.onclick = () => menuGhost?.ghostIn(2000);
      const wingBtn = document.createElement('button');
      wingBtn.textContent = 'Dev: fighters past the mothership';
      wingBtn.style.cssText = 'position:fixed;left:8px;bottom:92px;z-index:5;font-size:11px;opacity:.7';
      wingBtn.onclick = () => sendFighters();
      const podBtn = document.createElement('button');
      podBtn.textContent = 'Dev: pod leaves or returns to the mothership';
      podBtn.style.cssText = 'position:fixed;left:8px;bottom:120px;z-index:5;font-size:11px;opacity:.7';
      podBtn.onclick = () => sendPod();
      const wreckBtn = document.createElement('button');
      wreckBtn.textContent = 'Dev: a damaged pod comes home';
      wreckBtn.style.cssText = 'position:fixed;left:8px;bottom:344px;z-index:5;font-size:11px;opacity:.7';
      wreckBtn.onclick = () => sendWreck();
      devHost.append(glitchBtn, shipBtn, zoomBtn, wingBtn, podBtn, chatterBtn, ghostBtn, firstVisit, searchBtn, blastBtn, patrolBtn, slowBtn, wreckBtn);
    }
    const designer = view.querySelector<HTMLButtonElement>('#menu-designer')!;
    designer.onclick = async () => {
      designer.disabled = true;
      try {
        designs ??= new (await import('./localdesigns')).LocalDesigns();
        push(current, 'designer');
        designs.onClose = () => {
          if (lobbyState()?.overlay === 'designer') history.back();
        };
        await designs.open();
      } finally {
        designer.disabled = false;
      }
    };
  };

  onMenuDetailChange(() => {
    const option = view.querySelector<HTMLOptionElement>('#opt-menu option[value="auto"]');
    if (option) option.textContent = autoLabel();
  });

  const renderOptions = () => {
    const music = musicPlayer();
    const row = (id: string, label: string, value: number) =>
      `<label class="option-row">${label}<input id="${id}" type="range" min="0" max="1" step="0.05" value="${value}" /></label>`;
    view.innerHTML = `
      <div class="section-head"><button id="lobby-back" data-sound="menu.back">← Main menu</button><h2>Options</h2></div>
      <div class="glass-tabs options-tabs"><div class="glass-tab-list" role="tablist" aria-label="Options">
        ${OPTION_TABS.map(
          ([id, title]) => `<button type="button" role="tab" id="opt-tab-${id}" data-tab="${id}" aria-selected="${id === optionsTab}" aria-controls="opt-panel-${id}"${id === optionsTab ? '' : ' tabindex="-1"'} data-sound="menu.click">${title}</button>`,
        ).join('')}
      </div>
      <div id="opt-panel-general" class="glass-tab-panel options-panel" role="tabpanel" aria-labelledby="opt-tab-general"${optionsTab === 'general' ? '' : ' hidden'}>
        <div class="options">
          <label class="option-row">Reduce motion (stops the menu background moving)<input id="opt-motion" type="checkbox"${reduceMotion() ? ' checked' : ''} /></label>
          <label class="option-row">Full-screen flashes (lightning flashes across the whole view)<input id="opt-flashes" type="checkbox"${fullScreenFlashes() ? ' checked' : ''} /></label>
          <label class="option-row">Light flicker (lamps stutter as units and buildings switch them on and off)<input id="opt-flicker" type="checkbox"${lightFlicker() ? ' checked' : ''} /></label>
          <label class="option-row">Show alpha maps (unfinished campaign maps in the Multiplayer map list)<input id="opt-alpha" type="checkbox"${showAlphaMaps() ? ' checked' : ''} /></label>
        </div>
      </div>
      <div id="opt-panel-graphics" class="glass-tab-panel options-panel" role="tabpanel" aria-labelledby="opt-tab-graphics"${optionsTab === 'graphics' ? '' : ' hidden'}>
        <div class="options">
          <label class="option-row">Menu background (Simple: the same view with fewer effects, for slower computers. Still: a picture that does not move. Automatic: Full, stepping down if the menu runs slowly. Reduce motion always keeps it still)
            <select id="opt-menu" aria-label="Menu background">${MENU_CHOICES.map(([value, title]) => `<option value="${value}"${menuChoice() === value ? ' selected' : ''}>${value === 'auto' ? autoLabel() : title}</option>`).join('')}</select></label>
          <label class="option-row">Weather effects (Simple: just the basic effect. Fancy: splashes, grit, mist banks, heat shimmer and lightning bolts)
            <select id="opt-weather" aria-label="Weather effects"><option value="simple"${weatherDetail() === 'simple' ? ' selected' : ''}>Simple</option><option value="fancy"${weatherDetail() === 'fancy' ? ' selected' : ''}>Fancy</option></select></label>
        </div>
      </div>
      <div id="opt-panel-sound" class="glass-tab-panel options-panel" role="tabpanel" aria-labelledby="opt-tab-sound"${optionsTab === 'sound' ? '' : ' hidden'}>
        <div class="options">
          ${music ? row('opt-music', 'Music volume', music.volume) : ''}
          ${row('opt-effects', 'Effects volume', sound.volume)}
          ${row('opt-voice', 'Unit voices volume (what your units say, on top of the effects volume)', sound.voiceVolume)}
          ${row('opt-operator', 'Operator voice volume (alerts and announcements, on top of the effects volume)', sound.operatorVolume)}
          ${music ? `<label class="option-row">Mute all sound<input id="opt-mute" type="checkbox"${music.muted ? ' checked' : ''} /></label>` : ''}
        </div>
      </div>
      <div id="opt-panel-controls" class="glass-tab-panel options-panel" role="tabpanel" aria-labelledby="opt-tab-controls"${optionsTab === 'controls' ? '' : ' hidden'}>
        <div class="options controls-editor"></div>
      </div></div>`;
    const tabs = [...view.querySelectorAll<HTMLButtonElement>('.glass-tab-list[aria-label="Options"] > [role="tab"]')];
    const pick = (id: string, focus = false) => {
      optionsTab = id;
      for (const tab of tabs) {
        const on = tab.dataset.tab === id;
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
        if (on && focus) tab.focus();
      }
      for (const panel of view.querySelectorAll<HTMLElement>('.options-panel')) {
        const open = panel.id === `opt-panel-${id}`;
        const wasHidden = panel.hidden;
        panel.hidden = !open;
        if (open && wasHidden) fadeIn(panel);
      }
    };
    tabs.forEach((tab, i) => {
      tab.onclick = () => pick(tab.dataset.tab!);
      tab.onkeydown = (ev) => {
        if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
        ev.preventDefault();
        pick(tabs[(i + (ev.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length].dataset.tab!, true);
      };
    });
    mountControlsEditor(view.querySelector<HTMLElement>('.controls-editor')!);
    view.querySelector<HTMLButtonElement>('#lobby-back')!.onclick = () => up(() => go('main', false));
    view.querySelector<HTMLInputElement>('#opt-music')?.addEventListener('input', (ev) => music?.setVolume(Number((ev.target as HTMLInputElement).value)));
    const effects = view.querySelector<HTMLInputElement>('#opt-effects')!;
    effects.oninput = () => sound.setVolume(Number(effects.value));
    // A sample on release, so the level can be judged.
    effects.onchange = () => playSound('ui.confirm');
    const voice = view.querySelector<HTMLInputElement>('#opt-voice')!;
    voice.oninput = () => sound.setVoiceVolume(Number(voice.value));
    voice.onchange = () => playSound('voice.marine.select');
    const operator = view.querySelector<HTMLInputElement>('#opt-operator')!;
    operator.oninput = () => sound.setOperatorVolume(Number(operator.value));
    operator.onchange = () => playSound('alert.power_restored');
    view.querySelector<HTMLInputElement>('#opt-motion')!.onchange = (ev) => setReduceMotion((ev.target as HTMLInputElement).checked);
    view.querySelector<HTMLInputElement>('#opt-flashes')!.onchange = (ev) => setFullScreenFlashes((ev.target as HTMLInputElement).checked);
    view.querySelector<HTMLInputElement>('#opt-flicker')!.onchange = (ev) => setLightFlicker((ev.target as HTMLInputElement).checked);
    view.querySelector<HTMLSelectElement>('#opt-menu')!.onchange = (ev) => setMenuChoice(MENU_CHOICES.find(([value]) => value === (ev.target as HTMLSelectElement).value)?.[0] ?? 'auto');
    view.querySelector<HTMLSelectElement>('#opt-weather')!.onchange = (ev) => setWeatherDetail((ev.target as HTMLSelectElement).value === 'simple' ? 'simple' : 'fancy');
    view.querySelector<HTMLInputElement>('#opt-alpha')!.onchange = (ev) => setShowAlphaMaps((ev.target as HTMLInputElement).checked);
    view.querySelector<HTMLInputElement>('#opt-mute')?.addEventListener('change', (ev) => music?.setMuted((ev.target as HTMLInputElement).checked));
  };

  /** A scrolling credits roll: the people, then every music track and sound effect with its licence. */
  const renderCredits = async (ready: Promise<void>) => {
    view.innerHTML = `
      <div class="section-head credits-hold"><button id="lobby-back" data-sound="menu.back">← Main menu</button><h2>Credits</h2></div>
      <div id="credits-view" class="muted" aria-label="Credits">Loading…</div>`;
    view.querySelector<HTMLButtonElement>('#lobby-back')!.onclick = () => up(() => go('main', false));
    const box = view.querySelector<HTMLDivElement>('#credits-view')!;
    const load = async <T>(path: string, pick: (json: unknown) => T[] | undefined): Promise<T[]> => {
      try {
        const res = await fetch(`${apiBase}/${path}`);
        if (res.ok) return pick(await res.json()) ?? [];
      } catch {
        // Left out of the roll.
      }
      return [];
    };
    const [tracks, effects] = await Promise.all([
      load<CreditTrack>('music', (j) => (Array.isArray(j) ? (j as CreditTrack[]) : undefined)),
      load<CreditSound>('sound', (j) => (j as { sounds?: CreditSound[] }).sounds),
    ]);
    // A sound listed under several tags is one credit.
    const seen = new Set<string>();
    const sounds = effects.filter((s) => {
      const key = `${s.name}|${s.author}|${s.url}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const link = (href: string, text: string) => (/^https?:\/\//i.test(href) ? `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));
    // Sound credits are grouped by author and licence: one "By X under Y" line, then the sounds. Sounds that share
    // a source page (e.g. generated voice lines from one model) beyond a few are counted under that single link.
    const SOUND_LIST_MAX = 3;
    const soundGroups = () => {
      const groups = new Map<string, CreditSound[]>();
      for (const s of sounds) {
        const key = `${s.author}|${s.license}`;
        const list = groups.get(key);
        if (list) list.push(s);
        else groups.set(key, [s]);
      }
      return [...groups.values()]
        .map((list) => {
          const { author, license } = list[0];
          const lead = !author ? '' : /^generated/i.test(author) ? esc(author) : `By <b>${esc(author)}</b>`;
          const head = lead && license ? `${lead} under ${esc(license)}` : lead || esc(license);
          const byUrl = new Map<string, CreditSound[]>();
          for (const s of list) byUrl.set(s.url, [...(byUrl.get(s.url) ?? []), s]);
          const names: string[] = [];
          const counted: string[] = [];
          for (const [url, items] of byUrl) {
            if (items.length > SOUND_LIST_MAX) counted.push(`${items.length} sounds from ${link(url, url)}`);
            else for (const s of items) names.push(url ? link(url, s.name) : esc(s.name));
          }
          return `<div class="credit-group"><div class="credit-head">${head}</div><div class="credit-names">${[...names, ...counted].join(' · ')}</div></div>`;
        })
        .join('');
    };
    // Music credits are grouped by composer and licence: one "By X under Y" heading, then each title (linked to its page).
    // A page shared by every title in the group (e.g. a composer's home page) is shown once under the heading.
    const trackGroups = () => {
      const groups = new Map<string, CreditTrack[]>();
      for (const t of tracks) {
        const key = `${t.composer}|${t.license}|${t.licenseUrl}`;
        const list = groups.get(key);
        if (list) list.push(t);
        else groups.set(key, [t]);
      }
      return [...groups.values()]
        .map((list) => {
          const { composer, license, licenseUrl } = list[0];
          const lead = composer ? `By <b>${esc(composer)}</b>` : '';
          const lic = license ? (licenseUrl ? link(licenseUrl, license) : esc(license)) : '';
          const head = lead && lic ? `${lead} under ${lic}` : lead || lic;
          const shared = list.length > 1 && list.every((t) => t.url === list[0].url) ? list[0].url : '';
          const titles = list.map((t) => `<div>${t.url ? link(t.url, t.name) : esc(t.name)}</div>`).join('');
          return `<div class="credit-group"><div class="credit-head">${head}</div><div class="credit-titles">${titles}</div>${shared ? `<div class="credit-names">${link(shared, shared)}</div>` : ''}</div>`;
        })
        .join('');
    };
    const person = (name: string, role: string) => `<div class="credit-person"><b>${esc(name)}</b><span>${esc(role)}</span></div>`;
    const builtWith =
      '<h3>Built with</h3><div class="credit-tech">' +
      BUILT_WITH.map(
        (p) => `<div class="credit-tech-item"><span class="credit-logo">${p.logo ? `<img src="${esc(p.logo)}" alt="">` : ''}</span><b>${link(p.url, p.name)}</b><span>${esc(p.use)}</span><small>${esc(p.license)}</small></div>`,
      ).join('') +
      '</div>' +
      `<div class="credit-group"><div class="credit-head">And also</div><div class="credit-names">${ALSO_BUILT_WITH.map((p) => `${link(p.url, p.name)} (${esc(p.license)})`).join(' · ')}</div>` +
      '<div class="credit-names">Names and logos belong to their projects, which do not endorse this game.</div>' +
      // Written by the build (see client/notices.ts).
      `<div class="credit-names"><a href="${import.meta.env.BASE_URL}third-party-notices.txt" target="_blank" rel="noopener">Third-party licence notices</a></div></div>`;
    const voices = `<h3>Voices</h3><div class="credit-group"><div class="credit-head">The voices are computer generated</div>${VOICES_MADE_WITH.map(
      (p) => `<div class="credit-names">${link(p.url, p.name)} ${esc(p.use)} (${esc(p.license)})</div>`,
    ).join('')}</div>`;
    const html =
      '<div class="credits-about">' +
      '<p>Digital Chaos is a fully experimental game, made to see how far a design like this can be taken with this technology stack, using modern AI methods.</p>' +
      `<p>It is released for free and is open source:<br>${link(REPO_URL, REPO_URL)}</p>` +
      '<p>Anyone can contribute. Please open a pull request, or reach out through GitHub.</p>' +
      `<p>Author contact details and more of my work:<br>${link(AUTHOR_URL, AUTHOR_URL)}</p>` +
      '</div>' +
      '<h3>Made by</h3>' +
      CREDIT_PEOPLE.map((p) => person(p.name, p.role)).join('') +
      builtWith +
      voices +
      '<h3>Font</h3><div class="credit-group"><div class="credit-head"><b>Electrolize</b>, copyright 2011 <a href="http://www.cyreal.org" target="_blank" rel="noopener">Cyreal</a>, under the <a href="/fonts/Electrolize-OFL.txt" target="_blank" rel="noopener">SIL Open Font License 1.1</a></div></div>' +
      (tracks.length ? '<h3>Music</h3>' + trackGroups() : '') +
      (sounds.length ? '<h3>Sound effects</h3>' + soundGroups() : '');
    // A plea to support the musicians: each composer once, linked to their site.
    const artists = new Map<string, string>();
    for (const t of tracks) {
      if (!t.composer || artists.has(t.composer)) continue;
      try {
        artists.set(t.composer, new URL(t.url).origin);
      } catch {
        artists.set(t.composer, '');
      }
    }
    const support = artists.size
      ? `<div class="credits-support"><h3>Please support the artists</h3><p>The music in this game is the work of independent composers who share it for free. Their amazing work helps set the scene for so much of the game. If you enjoyed it, please, please consider donating to them or buying their music.</p>${[...artists].map(([name, url]) => `<div class="credit-person"><b>${url ? link(url, name) : esc(name)}</b></div>`).join('')}</div>`
      : '';
    box.className = '';
    // The roll starts below the window and ends on the finale, which comes to rest in the middle.
    box.innerHTML = `<div class="credits-roll"><div class="credits-gap"></div><div class="credits-title small">Digital Chaos</div>${html}${support}<div class="credits-finale"><div class="credits-title">Digital Chaos</div><p class="credits-end">Thank you for playing.</p></div></div>`;
    const roll = box.querySelector<HTMLDivElement>('.credits-roll')!;
    const finale = roll.querySelector<HTMLDivElement>('.credits-finale')!;
    const pause = view.querySelector<HTMLButtonElement>('#credits-pause') ?? document.createElement('button');
    pause.id = 'credits-pause';
    pause.textContent = 'Pause';
    pause.onclick = () => {
      pause.textContent = box.classList.toggle('paused') ? 'Resume' : 'Pause';
    };
    hideCursorWhenIdle();
    const head = view.querySelector<HTMLElement>('.section-head')!;
    head.append(pause);
    // The roll and the buttons wait for the intro (if there is one), then the buttons fade in slowly.
    box.classList.add('holding');
    void ready.then(() => {
      box.classList.remove('holding');
      requestAnimationFrame(() => head.classList.remove('credits-hold'));
    });
    const size = () => {
      box.style.setProperty('--view-h', `${box.clientHeight}px`);
      roll.style.setProperty('--roll-dist', `${-finale.offsetTop}px`);
    };
    size();
    new ResizeObserver(size).observe(box);
    // A steady pace however long the list grows; it plays once and stops with the finale centred.
    roll.style.setProperty('--roll-s', `${Math.max(30, finale.offsetTop / CREDITS_SPEED)}s`);
    roll.addEventListener('animationend', () => pause.classList.add('done'));
  };

  const renderSection = (which: RoomView) => {
    // Campaign levels are offered only for the general game types.
    const withCampaign = which === 'multi' && showAlphaMaps();
    const section = SECTIONS[which];
    /** The game type now chosen on the form, which decides the maps on offer. */
    const typeNow = () =>
      which === 'solo'
        ? { mode: 'solo' as GameMode, scenario: rememberedScenario }
        : gameTypeById(view.querySelector<HTMLInputElement>('input[name="mode"]:checked')?.value ?? rememberedType);
    const offered = (map: MapDefinition) => mapFilter(typeNow())(map);
    const campaignsNow = () => withCampaign && typeNow().scenario === 'standard';
    if (!(campaignsNow() && campaignMaps.some((item) => item.id === rememberedMap)) && !MAPS.some((map) => map.id === rememberedMap && mapFilter(typeNow())(map))) {
      rememberedMap = MAPS.find(mapFilter(typeNow()))?.id ?? DEFAULT_MAP_ID;
    }
    const form = `
      <form id="lobby-create">
        ${
          which === 'solo'
            ? `<fieldset class="mode-picker"><legend>Scenario</legend>${SCENARIOS.map(
                (s) => `<label><input type="radio" name="scenario" value="${s.id}"${s.id === rememberedScenario ? ' checked' : ''}> <b>${esc(s.name)}</b> <small>${esc(s.description)}</small></label>`,
              ).join('')}</fieldset><h3>Choose a map</h3>`
            : `<input id="lobby-name" maxlength="${TITLE_MAX}" placeholder="Room name (optional)" autocomplete="off" />
        <fieldset class="mode-picker"><legend>Game type</legend>${GAME_TYPES
          .map((m) => `<label><input type="radio" name="mode" value="${m.id}"${m.id === rememberedType ? ' checked' : ''}> <b>${esc(m.name)}</b> <small>${esc(m.description)}</small></label>`)
          .join('')}</fieldset>`
        }
        <div id="bot-options"></div>
        ${mapPicker(rememberedMap, campaignsNow(), offered)}
        <button type="submit" class="primary" data-sound="ui.confirm">${which === 'solo' ? 'Start game' : 'Create room'}</button>
      </form>
      <div id="lobby-error" class="muted"></div>`;
    view.innerHTML = `
      <div class="section-head"><button id="lobby-back" data-sound="menu.back">← Main menu</button><h2>${esc(section.title)}</h2>${which === 'multi' ? `<button id="lobby-player-button" data-sound="menu.click">Player: <b class="player-button-name">${esc(getPlayerName())}</b></button>` : ''}</div>
      <p class="muted section-blurb">${esc(section.blurb)}</p>
      ${
        which === 'solo'
          ? form
          : `<div class="glass-tabs"><div class="glass-tab-list" role="tablist" aria-label="Multiplayer">
          <button type="button" role="tab" id="tab-games" data-tab="games" aria-selected="true" aria-controls="panel-games" data-sound="menu.click">Games</button>
          <button type="button" role="tab" id="tab-create" data-tab="create" aria-selected="false" aria-controls="panel-create" tabindex="-1" data-sound="menu.click">Create a room</button>
          <button type="button" role="tab" id="tab-records" data-tab="records" aria-selected="false" aria-controls="panel-records" tabindex="-1" data-sound="menu.click" hidden>Stats</button>
        </div>
        <div id="panel-games" class="glass-tab-panel lobby-panel" role="tabpanel" aria-labelledby="tab-games"><p id="lobby-online" class="lobby-online muted">Counting players…</p><div class="lobby-games"><p id="lobby-rooms-note" class="muted">Looking for rooms…</p><div id="lobby-rooms"></div></div></div>
        <div id="panel-create" class="glass-tab-panel lobby-panel" role="tabpanel" aria-labelledby="tab-create" hidden>${form}</div>
        <div id="panel-records" class="glass-tab-panel lobby-panel" role="tabpanel" aria-labelledby="tab-records" hidden><div id="lobby-records" class="lobby-games"><p class="muted">Loading stats…</p></div></div></div>`
      }`;
    view.querySelector<HTMLButtonElement>('#lobby-back')!.onclick = () => up(() => go('main', false));
    view.querySelector<HTMLButtonElement>('#lobby-player-button')?.addEventListener('click', () => go('player'));
    const tabs = [...view.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    const panels = [...view.querySelectorAll<HTMLElement>('.lobby-panel')];
    const pick = (id: string, focus = false) => {
      for (const tab of tabs) {
        const on = tab.dataset.tab === id;
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
        if (on && focus) tab.focus();
      }
      for (const panel of panels) {
        const open = panel.id === `panel-${id}`;
        const wasHidden = panel.hidden;
        panel.hidden = !open;
        if (open && wasHidden) fadeIn(panel);
      }
      if (id === 'records') onRecordsOpen();
    };
    /** Set once the list below exists: opening the Stats tab loads it without waiting for the next refresh. */
    let onRecordsOpen = (): void => {};
    tabs.forEach((tab, i) => {
      tab.onclick = () => pick(tab.dataset.tab!);
      tab.onkeydown = (ev) => {
        if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
        ev.preventDefault();
        // The Stats tab is hidden on a server with no hub.
        const shown = tabs.filter((t) => !t.hidden);
        pick(shown[(shown.indexOf(tabs[i]) + (ev.key === 'ArrowRight' ? 1 : shown.length - 1)) % shown.length].dataset.tab!, true);
      };
    });
    const error = view.querySelector<HTMLDivElement>('#lobby-error')!;
    const input = view.querySelector<HTMLInputElement>('#lobby-name');
    const createForm = view.querySelector<HTMLFormElement>('#lobby-create')!;
    createForm.onsubmit = (ev) => {
      ev.preventDefault();
      // The server chooses the room's id; what the player typed is only its title, so any characters will do.
      const title = which === 'solo' ? '' : input!.value.trim();
      const mapId = view.querySelector<HTMLSelectElement>('select[name="map"]')?.value ?? DEFAULT_MAP_ID;
      const type = which === 'solo' ? undefined : gameTypeById(view.querySelector<HTMLInputElement>('input[name="mode"]:checked')?.value);
      const mode: GameMode = type?.mode ?? 'solo';
      const scenario = type ? type.scenario : parseScenario(view.querySelector<HTMLInputElement>('input[name="scenario"]:checked')?.value);
      error.textContent = '';
      // The opponents' skill travels with the room request (the server clamps it); Co-op and Free for all set theirs in the waiting room.
      const spec: RoomSpec = { title, mapId, mode, scenario };
      if (scenario === 'surrounded') spec.difficulty = rememberedDifficulty;
      else if (which === 'solo' && scenario === 'standard') spec.bots = rememberedBots.map((b) => ({ n: b.name.trim() || b.hint, l: b.level }));
      const submit = createForm.querySelector<HTMLButtonElement>('button[type="submit"]');
      if (submit) submit.disabled = true;
      createRoom(apiBase, spec)
        .then((id) => join(id))
        .catch((err: Error) => {
          error.textContent = err.message;
          if (submit) submit.disabled = false;
        });
    };
    const levelOptions = (level: number) => BOT_SKILLS.map((k, i) => `<option value="${i}"${i === level ? ' selected' : ''}>${k.name}</option>`).join('');
    const botBox = view.querySelector<HTMLDivElement>('#bot-options')!;
    /** Who the player faces: Surrounded has one difficulty for all four bots, Single Player a list of opponents; the rest are chosen in the waiting room. */
    const renderBotOptions = () => {
      const t = typeNow();
      if (t.scenario === 'surrounded') {
        botBox.innerHTML = `<fieldset class="mode-picker bot-options"><legend>Difficulty</legend><label>All four bots play at <select id="bot-difficulty" aria-label="Difficulty of the bots">${levelOptions(rememberedDifficulty)}</select></label></fieldset>`;
        botBox.querySelector<HTMLSelectElement>('#bot-difficulty')!.onchange = (ev) => (rememberedDifficulty = Number((ev.target as HTMLSelectElement).value));
      } else if (which === 'solo' && t.scenario === 'standard') {
        botBox.innerHTML = `<fieldset class="mode-picker bot-options"><legend>Opponents</legend>${rememberedBots
          .map(
            (b, i) =>
              `<div class="bot-row" data-i="${i}"><input class="bot-name" maxlength="16" placeholder="${esc(b.hint)}" aria-label="Opponent name" value="${esc(b.name)}"><select class="bot-level" aria-label="Difficulty of opponent ${i + 1}">${levelOptions(b.level)}</select><button type="button" class="bot-remove" aria-label="Remove opponent ${i + 1}"${rememberedBots.length <= 1 ? ' disabled' : ''}>✕</button></div>`,
          )
          .join('')}<button type="button" id="bot-add"${rememberedBots.length >= MAX_SOLO_BOTS ? ' disabled' : ''}>Add opponent</button></fieldset>`;
        for (const row of botBox.querySelectorAll<HTMLDivElement>('.bot-row')) {
          const i = Number(row.dataset.i);
          row.querySelector<HTMLInputElement>('.bot-name')!.oninput = (ev) => (rememberedBots[i].name = (ev.target as HTMLInputElement).value);
          row.querySelector<HTMLSelectElement>('.bot-level')!.onchange = (ev) => (rememberedBots[i].level = Number((ev.target as HTMLSelectElement).value));
          row.querySelector<HTMLButtonElement>('.bot-remove')!.onclick = () => {
            rememberedBots.splice(i, 1);
            renderBotOptions();
          };
        }
        botBox.querySelector<HTMLButtonElement>('#bot-add')!.onclick = () => {
          rememberedBots.push(newBot(rememberedBots));
          renderBotOptions();
        };
      } else botBox.innerHTML = '';
    };
    renderBotOptions();
    const select = view.querySelector<HTMLSelectElement>('select[name="map"]')!;
    const mapGroups = view.querySelector<HTMLDivElement>('.map-groups')!;
    /** Rebuilds the visible map list after the options changed (a new game type, or the campaign levels arriving). */
    const renderMapGroups = (reveal = false) => {
      mapGroups.innerHTML = mapGroupList(select.value, campaignsNow(), mapFilter(typeNow()), reveal);
    };
    mapGroups.onclick = (ev) => {
      const pick = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-map]');
      if (!pick) return;
      select.value = pick.dataset.map!;
      showMap();
    };
    // 'toggle' does not bubble, so listen in the capture phase to remember which group the player opened.
    mapGroups.addEventListener(
      'toggle',
      (ev) => {
        const group = ev.target instanceof HTMLDetailsElement ? ev.target : null;
        if (!group?.dataset.group) return;
        if (group.open) {
          // Opening a group folds the others.
          openMapGroups.clear();
          openMapGroups.add(group.dataset.group);
          mapGroups.querySelectorAll<HTMLDetailsElement>('details.map-group').forEach((other) => {
            if (other !== group) other.open = false;
          });
        } else openMapGroups.delete(group.dataset.group);
      },
      true,
    );
    /** A new game type or scenario changes which maps suit it: refill the list, keeping the chosen map if it still fits. */
    const refillMaps = () => {
      const filter = mapFilter(typeNow());
      const fits = MAPS.some((map) => map.id === rememberedMap && filter(map)) || (campaignsNow() && campaignMaps.some((item) => item.id === rememberedMap));
      if (!fits) rememberedMap = MAPS.find(filter)?.id ?? DEFAULT_MAP_ID;
      select.innerHTML = mapOptions(rememberedMap, campaignsNow(), filter);
      renderMapGroups();
      showMap();
    };
    view.querySelectorAll<HTMLInputElement>('input[name="scenario"]').forEach((radio) => {
      radio.onchange = () => {
        rememberedScenario = parseScenario(radio.value);
        renderBotOptions();
        refillMaps();
      };
    });
    view.querySelectorAll<HTMLInputElement>('input[name="mode"]').forEach((radio) => {
      radio.onchange = () => {
        rememberedType = gameTypeById(radio.value).id;
        renderBotOptions();
        refillMaps();
      };
    });
    const showMap = () => {
      rememberedMap = select.value;
      const src = preview(select.value);
      const img = view.querySelector<HTMLImageElement>('.map-preview img')!;
      img.src = src;
      img.hidden = !src;
      view.querySelector('.map-preview small')!.innerHTML = mapCaption(select.value);
      mapGroups.querySelectorAll<HTMLButtonElement>('button[data-map]').forEach((pick) => {
        const on = pick.dataset.map === select.value;
        pick.classList.toggle('selected', on);
        pick.setAttribute('aria-pressed', String(on));
      });
    };
    select.onchange = showMap;
    if (withCampaign) {
      void fetchCampaigns(apiBase).then((campaigns) => {
        if (!campaigns || !select.isConnected) return;
        campaignMaps = campaigns.flatMap((c) =>
          c.levels.map((l) => ({ id: `${c.id}/${l.id}`, label: `${c.name}/${l.name}`, width: l.width, height: l.height, description: l.briefing.title })),
        );
        select.innerHTML = mapOptions(rememberedMap, campaignsNow(), mapFilter(typeNow()));
        renderMapGroups(true); // the levels arrive just after the panel opens: the chosen map may be one of them
        showMap();
      });
    }
    if (which === 'solo') return;

    const list = view.querySelector<HTMLDivElement>('#lobby-rooms')!;
    const note = view.querySelector<HTMLElement>('#lobby-rooms-note')!;
    const online = view.querySelector<HTMLElement>('#lobby-online')!;
    /** "N players online" with a per-mode breakdown of matches and players, solo included. */
    const renderOnline = (all: RoomInfo[], inMenu: number) => {
      const live = all.filter((r) => r.players > 0);
      const inMatches = live.reduce((n, r) => n + r.players, 0);
      const total = inMatches + inMenu;
      if (!total) {
        online.textContent = 'No players online right now.';
        return;
      }
      const parts = GAME_MODES.map((m) => {
        const rooms = live.filter((r) => r.mode === m.id);
        if (!rooms.length) return '';
        const people = rooms.reduce((n, r) => n + r.players, 0);
        const matches = `${rooms.length} ${rooms.length === 1 ? 'match' : 'matches'}`;
        return `${esc(m.name)}: ${people} ${people === 1 ? 'player' : 'players'} in ${matches}`;
      }).filter(Boolean);
      if (inMenu) parts.push(`In the menu: ${inMenu}`);
      online.innerHTML = `<strong>${total} ${total === 1 ? 'player' : 'players'} online</strong><br>${parts.join(' · ')}`;
    };
    const roomHtml = (r: RoomInfo): string => {
      const full = r.players >= r.capacity;
      const locked = full || r.example === true;
      const state = r.over ? 'finished' : r.lobby ? 'in lobby' : full ? 'full' : 'open';
      // A game that is already under way is easy to spot: its clock is running or has run.
      const time = r.lobby ? 'waiting to start' : r.elapsed > 0 ? `${clock(r.elapsed)} in${r.paused ? ' (paused)' : ''}` : 'not started';
      const scores = r.scores
        .map((p) => `${esc(p.name)} ${p.score}${p.connected ? '' : ' (away)'}${p.eliminated ? ' (out)' : ''}`)
        .join(' · ');
      const away = r.remote ? ` <span class="mode-tag">${esc(r.remote.host)}</span>${r.remote.dev ? ' <span class="mode-tag unstable" title="This server is running in developer mode: you may not be able to reach it">may be unavailable</span>' : ''}` : '';
      return `<span class="name">${esc(r.title || r.name)} <span class="mode-tag ${esc(r.mode)}">${esc(roomTypeName(r.mode, r.scenario))}</span>${away}<small>${esc(r.mapName)} · ${r.width} × ${r.height}<br>${r.remote ? 'on another server' : scores || 'no players yet'}</small></span><span class="muted">${r.players}/${r.capacity} · ${state} · ${time}</span><button data-sound="ui.confirm" data-room="${esc(r.name)}" data-title="${esc(r.title ?? '')}" data-map="${esc(r.mapId)}" data-mode="${esc(r.mode)}"${r.remote ? ` data-href="${esc(r.remote.href)}"${r.remote.trusted ? ' data-trusted' : ''}` : ''}${locked ? ' disabled' : ''}${r.example ? ' title="Example room from the dev tools: not a real match"' : ''}>Join</button>`;
    };
    // One element per room, kept between refreshes: a new room grows in, a room that has gone collapses away.
    const rows = new Map<string, { el: HTMLElement; html: string }>();
    const syncRooms = (active: RoomInfo[]) => {
      const seen = new Set<string>();
      let prev: ChildNode | null = null;
      let added = 0;
      for (const r of active) {
        seen.add(r.name);
        const html = roomHtml(r);
        let row = rows.get(r.name);
        const isNew = !row;
        if (!row) {
          const el = document.createElement('div');
          el.className = 'lobby-room';
          row = { el, html: '' };
          rows.set(r.name, row);
        }
        if (row.html !== html) {
          row.el.innerHTML = html;
          row.html = html;
        }
        const at: ChildNode | null = prev ? prev.nextSibling : list.firstChild;
        if (row.el !== at) list.insertBefore(row.el, at);
        if (isNew) growRow(row.el, Math.min(added++, 8) * 60);
        prev = row.el;
      }
      for (const [name, row] of rows) {
        if (seen.has(name)) continue;
        rows.delete(name);
        row.el.querySelectorAll('button').forEach((b) => (b.disabled = true));
        void shrinkRow(row.el);
      }
    };
    list.onclick = (ev) => {
      const b = (ev.target as Element).closest<HTMLButtonElement>('button[data-room]');
      if (!b || b.disabled) return;
      const href = b.dataset.href;
      if (!href) return join(b.dataset.room!);
      void fadeOutMusic().then(() => (location.href = b.dataset.trusted === undefined ? href : withKey(href, getPlayerKey(), location.href)));
    };
    let devRooms: () => RoomInfo[] = () => [];
    let lastReal: RoomInfo[] = [];
    let lastInMenu = 0;
    let hubGames: RemoteGame[] = [];
    let hubConfigured = false;
    let devHub: () => { games: RemoteGame[]; records: HubRecords } | undefined = () => undefined;
    const recordsTab = view.querySelector<HTMLButtonElement>('#tab-records')!;
    const recordsBox = view.querySelector<HTMLElement>('#lobby-records')!;
    let records: HubRecords | undefined;
    let recordsShown = '';
    const renderRecords = () => {
      const sample = devHub();
      recordsTab.hidden = !hubConfigured && !sample;
      const data = sample?.records ?? records;
      const html = data ? recordsHtml(data) : '<p class="muted">Loading stats…</p>';
      if (html !== recordsShown) recordsBox.innerHTML = recordsShown = html;
    };
    const render = (real: RoomInfo[], inMenu: number) => {
      lastReal = real;
      lastInMenu = inMenu;
      const here = [...real, ...devRooms()];
      // The head count is this server's own; other servers' rooms only join the list.
      renderOnline(here, inMenu);
      const sample = devHub();
      const all = [...here, ...remoteRooms(hubGames), ...(sample ? remoteRooms(sample.games, true) : [])];
      const active = all.filter((r) => r.players > 0 && r.mode !== 'solo');
      note.textContent = 'No active games. Create a room to invite others.';
      note.hidden = active.length > 0;
      syncRooms(active);
    };
    const refresh = async () => {
      try {
        const [res, menu] = await Promise.all([fetch(`${apiBase}/rooms`), fetch(`${apiBase}/menu`).catch(() => undefined)]);
        const inMenu = menu?.ok ? ((await menu.json()) as { players: number }).players : 0;
        render((await res.json()) as RoomInfo[], inMenu);
      } catch {
        syncRooms([]);
        note.textContent = 'Can’t reach the server.';
        note.hidden = false;
        online.textContent = '';
      }
    };
    /** Apart from `refresh`, so a slow or missing hub never holds up this server's own rooms. */
    const refreshHub = async () => {
      try {
        const answer = (await (await fetch(`${apiBase}/hub/games`)).json()) as HubGames;
        hubConfigured = answer.configured;
        hubGames = answer.games;
        if (hubConfigured && !view.querySelector<HTMLElement>('#panel-records')?.hidden) records = (await (await fetch(`${apiBase}/hub/records`)).json()) as HubRecords;
      } catch {
        hubGames = [];
      }
      renderRecords();
      render(lastReal, lastInMenu);
    };
    onRecordsOpen = () => void refreshHub();
    void refresh();
    void refreshHub();
    if (__WST_DEV_TOOLS__) {
      void import('./lobbyDevTools').then(({ LobbyDevTools, exampleRooms, exampleHub }) => {
        if (current !== 'multi') return;
        lobbyDev?.dispose();
        lobbyDev = new LobbyDevTools(() => {
          renderRecords();
          render(lastReal, lastInMenu);
        });
        devRooms = exampleRooms;
        devHub = exampleHub;
        renderRecords();
        render(lastReal, lastInMenu);
      });
    }
    refreshTimer = setInterval(() => {
      void refresh();
      void refreshHub();
    }, REFRESH_MS);
  };

  if (popHandler) window.removeEventListener('popstate', popHandler);
  popHandler = () => {
    const st = lobbyState();
    if (!st) return;
    showDocs(st.overlay === 'docs');
    if (st.overlay !== 'designer') designs?.close();
    if (st.view !== current) go(st.view, false);
  };
  window.addEventListener('popstate', popHandler);
  const startView: View = preferredMode === 'solo' ? 'solo' : 'multi';
  history.replaceState({ lobby: true, view: 'main', depth: 0 } satisfies LobbyState, '');
  // `?options` (from the flashing-lights warning's "Go to Options Menu") opens straight on Options.
  const wantOptions = new URLSearchParams(location.search).has('options');
  if (wantOptions) history.replaceState(null, '', location.pathname);
  go(joinRoom ? startView : wantOptions ? 'options' : campaignTarget() ? 'campaigns' : 'main', false);
}
