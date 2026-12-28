import './style.css';
import { applyTick, DEFAULT_MAP_ID, MAX_TERRAIN_PATCH_CELLS, MAX_UNITS_PER_PLAYER, messageAllowed, NOTICE_KINDS, parseGameMode, parseScenario, Terrain, voiceTag, type ClientMessage, type ServerMessage } from '@wst/engine';
import { Connection } from './connection';
import { log, logLine } from './consoleLog';
import { installConsole } from './consoleHost';
import { net } from './netStats';
import { exposeGameToConsole } from './consoleGame';
import { ConnectingScreen, STAGE } from './connecting';
import { checkBuildChanged } from './version';
import { DesignStore } from './designs';
import { noticeDialog } from './dialog';
import { campaignStore, LIBRARY_STORE } from './designStores';
import { GameSounds } from './gameSounds';
import type { Designer } from './designer';
import type { DevTools } from './devTools';
import { Input } from './input';
import { showLobby, TUTORIAL_CAMPAIGN } from './lobby';
import { MusicPlayer } from './music';
import { CombatMusic, LINGER_SECONDS } from './combatMusic';
import { getPlayerKey, takeHandedOverKey } from './playerKey';
import { noticeSeen } from './dataNotice';
import { getPlayerName, getSavedPlayerName } from './playerName';
import { randomHex } from './random';
import { Minimap } from './minimap';
import { ownerColour, Renderer, setOwnerColours } from './renderer';
import { ObjectivesPanel } from './objectivesPanel';
import { SceneView } from './sceneView';
import { playSound, sound } from './sound';
import { MATCH_SOUNDS, MENU_SOUNDS } from './soundGroups';
import { readPois } from './poi';
import { readColours } from './factionColours';
import { playCue } from './cueEffects';
import { portraitUrl } from './portraitBox';
import { readNames, readOverlays } from './overlays';
import { uiPartsOf, UiPointer } from './uiPoint';
import { UiUsage, watchTopBar } from './uiUsed';
import { ClientState } from './state';
import { showToast } from './toast';
import { Ui, type StartDialog } from './ui';
import { askSkip, briefingUrl, canSkip, fetchCampaigns, startCampaignLevel } from './campaignMenu';
import { createRoom, fetchRoom, roomUrl } from './roomApi';
import { completeLevel } from './campaignProgress';
import { levelMusic } from './campaignEnd';
import { hideDropIntro, setDropCaption, showDropIntro } from './dropIntro';
import { initSettings } from './settings';
import { optionsMenuUrl, showFlashingWarning } from './flashingWarning';
import { installUiSounds } from './uiSounds';

async function main(): Promise<void> {
  const handedOver = takeHandedOverKey(); // first, so the key is out of the address before anything reads it
  initSettings();
  installConsole(); // every page that main.ts serves: menus, lobby, match, campaign and the level editor
  await handedOver;
  if (__WST_DEV_TOOLS__) void import('./devUiToggle').then((m) => m.installDevUiToggle());
  log.debug(1, () => `page: loaded ${location.pathname}${location.search}`);
  // Level editor (dev builds only): `?editor` replaces the game page with the editor; `?editor=<campaign>/<level>` is accepted too. The branch is a build-time constant, so other builds drop the editor module.
  if (__WST_DEV_TOOLS__ && new URLSearchParams(location.search).has('editor')) return import('./leveleditor/editor').then(({ openLevelEditor }) => openLevelEditor(`${location.origin}/api/v1`, new URLSearchParams(location.search).get('editor') ?? '')).then(() => undefined);
  // Level editor play-test (dev builds only): `?mode=campaign&test=<id>` opens a campaign room from the editor's temporary level and moves on to it.
  const testId = __WST_DEV_TOOLS__ ? new URLSearchParams(location.search).get('test') : null;
  if (testId) {
    try {
      const q = new URLSearchParams(location.search);
      const seconds = Number(q.get('ff'));
      const marker = q.get('marker');
      location.replace(
        roomUrl(
          await createRoom(`${location.origin}/api/v1`, {
            mode: 'campaign',
            campaign: 'test',
            level: testId,
            index: 0,
            ...(q.get('fog') === 'off' && { testFog: 'off' as const }),
            ...(marker && { testMarker: marker }),
            ...(seconds > 0 && { testSeconds: seconds }),
          }),
        ),
      );
    } catch (err) {
      document.body.textContent = `The test level could not be started: ${(err as Error).message} Press Test in the editor again.`;
    }
    return;
  }
  // index.html paints this cover in advance (dark, with the same box), so the page never flashes white; the screen takes it over
  // here and keeps it going: real steps and the asset download count as they finish, then it fades once the page is ready.
  const connecting = new ConnectingScreen(document.getElementById('connecting')!);
  connecting.show();
  // A new build since this browser last ran: audio is asked for under this build's URLs, and Cache Storage is cleared.
  if (checkBuildChanged()) log.debug(1, 'page: new build detected, refreshing cached assets');
  // The first time any part of the game loads, nothing flashes until the player has read this (it asks only once). Arriving
  // from "Go to Options Menu" skips it, so the settings can be changed in peace.
  const warned = new URLSearchParams(location.search).has('options') ? Promise.resolve('continue' as const) : showFlashingWarning();
  const toOptions = () => location.replace(optionsMenuUrl());
  const apiBase = `${location.origin}/api/v1`;
  const socketProtocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socketBase = import.meta.env.VITE_SERVER_URL ?? `${socketProtocol}//${location.host}/api/v1/ws`;
  // ?room=id picks a match; without it the page shows the room list instead of joining. Nothing else is in the address:
  // the room's title, map, mode and campaign level are asked of the server, which opened the room when it was created.
  const roomParam = new URLSearchParams(location.search).get('room');
  const found = roomParam ? await fetchRoom(apiBase, roomParam) : undefined;
  const info = typeof found === 'object' ? found : undefined;
  const room = info ? roomParam : null;
  let lobbyNotice = '';
  if (roomParam && !info) {
    lobbyNotice = found === 'missing' ? 'That room was not found. It may have closed, or the link may be wrong.' : 'The server could not be reached. Try again in a moment.';
    history.replaceState(null, '', location.pathname);
  }
  log.debug(1, () => `page: room ${room ?? '(none)'}${info ? `, mode ${info.mode}, map ${info.mapId}` : roomParam ? ' (not found)' : ''}`);
  const roomTitle = info?.title ?? '';
  const mapId = info?.mapId ?? DEFAULT_MAP_ID;
  const mode = parseGameMode(info?.mode);
  const scenario = parseScenario(info?.scenario);
  // Campaign levels: which campaign and level (by file name), and its position in the campaign.
  const campaignId = info?.campaign?.id ?? '';
  const levelId = info?.campaign?.level ?? '';
  const levelIndex = info?.campaign?.index ?? 0;
  // A newcomer following a room link meets the welcome form first; someone with a name goes straight in and sees it on their next menu visit.
  const known = noticeSeen() || !!getSavedPlayerName();
  /** The longest joining a match waits for its sounds and panels. */
  const LOAD_WAIT_MS = 45_000;
  // Background music follows the game: menu tracks in the lobby, idle or combat tracks in a match.
  const music = new MusicPlayer(apiBase, !!room && known);
  const musicLoaded = music.load();
  const combatMusic = new CombatMusic();
  // A campaign level plays its own music, or its campaign's (existing tracks only; unknown ids are ignored).
  let levelTrack: string | undefined;
  let missionName = '';
  /** Draws the Start dialog again, while it is up. */
  let showStart: (() => void) | undefined;
  if (mode === 'campaign' && campaignId !== 'test') void musicLoaded.then(() => fetchCampaigns(apiBase)).then((all) => {
    const c = all?.find((x) => x.id === campaignId);
    const level = c?.levels.find((l) => l.id === levelId);
    if (c) music.prefer((levelTrack = levelMusic(music.trackIds, c, level)));
    if (level) missionName = `Mission ${levelIndex + 1}: ${level.name}`;
    showStart?.();
  });
  // Sound effects: the manifest loads in the background, and every button on the page gets its click sound.
  installUiSounds();
  // Only this page's sounds; going between the menu and a match reloads the page.
  const inMatch = !!room && known;
  const soundLoaded = sound.load(apiBase, inMatch ? MATCH_SOUNDS : MENU_SOUNDS, (d, n) => connecting.assets(d, n), (b) => connecting.bytes(b));
  // The menu then quietly downloads a match's sounds into the browser's cache.
  if (!inMatch) void soundLoaded.then(() => sound.prefetch(MATCH_SOUNDS));
  void musicLoaded.then(() => connecting.step(STAGE.music));
  void soundLoaded.then(() => connecting.step(STAGE.sound));
  if (!room || !known) {
    log.debug(1, 'page: showing the menu');
    // The menu has no server link to wait for: the cover finishes (at 100%) once the music and sounds are in, or have failed.
    void Promise.allSettled([musicLoaded, soundLoaded]).then(() => connecting.done('Menu ready'));
    sound.setAmbient('bed', 'ambient.menu');
    playSound('menu.enter');
    showLobby(apiBase, room || undefined, mapId, mode, lobbyNotice, warned.then((choice) => (choice === 'options' ? new Promise(() => {}) : undefined)));
    void warned.then((choice) => choice === 'options' && toOptions());
    return;
  }
  // Joining: nothing connects (or loads further) until the warning is answered; the Options choice stops here.
  log.debug(1, 'page: joining the match, waiting for the flashing-lights answer');
  if ((await warned) === 'options') {
    log.debug(1, 'page: going to Options instead');
    toOptions();
    return;
  }
  // Every sound, and the code of the Designer and its panels, is here before the match is joined, so none loads during
  // play. An empty room is only kept for a minute, so a very slow connection joins anyway and the rest keep arriving.
  // A download that fails is tried again when the panel is opened.
  const panels = Promise.all([import('./designer'), import('./flow/graphView'), import('./designStoresUi')]).catch(() => undefined);
  await Promise.race([Promise.all([soundLoaded, panels]), new Promise((done) => setTimeout(done, LOAD_WAIT_MS))]);

  // The cover from the top of main() stays up until the server has sent the map.

  // The client keeps a mirror of the networked components only; it never runs unit scripts.
  const state = new ClientState();
  const gameSounds = new GameSounds(state);
  // Nothing is ordered before the match starts or while spectating: the server would ignore it anyway.
  const send = (msg: ClientMessage) => {
    if (messageAllowed(state.inLobby ? 'lobby' : state.spectating ? 'spectating' : 'playing', msg.t)) conn.send(msg);
  };

  // What the player does with the interface, told to a mission that asks (`uiUsed`).
  const usage = new UiUsage(send);
  const uiPointer = new UiPointer();
  watchTopBar(document.getElementById('resource-bars')!, usage);

  const ui = new Ui(state, {
    produce: (building, blueprint, count) => {
      for (let i = 0; i < count; i++) send({ t: 'produce', building, blueprint });
      // The server refuses a unit past the cap; say so straight away.
      if (state.ownUnitCount() >= state.unitCap) {
        playSound('produce.rejected');
        playSound('alert.unit_cap');
      } else {
        playSound('produce.queue');
      }
    },
    dequeue: (building, index) => {
      send({ t: 'dequeue', building, index });
      playSound('menu.back');
    },
    setModule: (entity, index, on) => send({ t: 'setModule', units: [entity], index, on }),
    setControl: (units, name, value) => send({ t: 'control', units, name, value }),
    requestControlValues: (units) => send({ t: 'controlValues', units }),
    place: (blueprint) => {
      const bp = state.blueprints.get(blueprint);
      if (bp) input.beginPlacement(bp);
    },
    iconFor: (blueprint) => renderer.iconFor(state.blueprints.get(blueprint)!),
    press: (id, queue) => input.press(id, queue),
    recallGroup: (n) => input.recallGroup(n),
    selectClass: (blueprint, add) => {
      input.selectClass(blueprint, add);
      usage.used('pickClass'); // only the Units list calls this
    },
    startGame: () => send({ t: 'startGame' }),
    addBot: (name, level) => send({ t: 'addBot', name, level }),
    editBot: (id, name, level) => send({ t: 'editBot', id, name, level }),
    removeBot: (id) => send({ t: 'removeBot', id }),
    setTeam: (id, team) => send({ t: 'setTeam', id, team }),
    spectate: () => spectate(),
    leave: () => leave(),
    resume: () => send({ t: 'pause', on: false }),
    requestCpuProfile: (unit) => send({ t: 'cpuProfile', unit }),
  });
  // Designs and scripts persist in this browser and can be downloaded, uploaded or reset.
  // A campaign match keeps its designs in the campaign's own store, never in the library (EDITOR_PLAN M3c); the editor's play-test saves nothing.
  const designs = new DesignStore(state, { send, notify: (text, ok) => ui.showResult(text, ok) }, mode === 'campaign' ? campaignStore(campaignId) : LIBRARY_STORE, { autosave: !(mode === 'campaign' && campaignId === 'test') });
  const fileInput = document.getElementById('designs-file') as HTMLInputElement;
  document.getElementById('designs-download')!.onclick = () => designs.download();
  document.getElementById('designs-upload')!.onclick = () => fileInput.click();
  document.getElementById('designs-reset')!.onclick = () => void designs.reset();
  fileInput.onchange = () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) void designs.upload(file);
  };
  const renderPanel = () => {
    ui.renderSelection(input.selection);
    ui.renderActions(input.actions(), input.aiming, performance.now() < input.demolishArmedUntil);
    ui.renderSelectionTitle(input.hovered, input.selection);
    const only = input.selection.size === 1 ? (input.selection.values().next().value as number) : -1;
    usage.selected(only >= 0 && state.isMine(only) ? only : -1);
  };
  const input = new Input(
    state,
    send,
    renderPanel,
    () => ui.setPlacing(input.placement?.bp.id ?? -1),
    () => ui.renderSelectionTitle(input.hovered, input.selection),
    () => ui.renderActions(input.actions(), input.aiming, performance.now() < input.demolishArmedUntil),
    () => ui.renderGroups(input.groupList()),
    (act) => ui.buildKey(act),
    () => togglePause(),
    () => scene.toggleComms(),
    (action) => usage.used(action),
  );
  // Pausing is for single-player games; the server's `pause` message says whether it is on.
  const canPause = mode === 'solo' || mode === 'campaign';
  let pausedByPlayer = false;
  const togglePause = () => {
    if (canPause) send({ t: 'pause', on: !pausedByPlayer });
  };
  // A voiced mission waits for its Start button: the click is what lets the browser play sound. The button waits for the voices, but not for ever.
  const START_WAIT_MS = 10_000;
  let voicesReady: boolean | undefined;
  const startDialog = (voices: readonly string[]): StartDialog => {
    if (voicesReady === undefined) {
      voicesReady = false;
      void Promise.race([sound.prepare(voices), new Promise((done) => setTimeout(done, START_WAIT_MS))]).catch(() => undefined).then(() => {
        voicesReady = true;
        showStart?.();
      });
    }
    return { title: missionName || 'Ready to begin?', label: campaignId === TUTORIAL_CAMPAIGN ? 'Start tutorial' : 'Start mission', ready: voicesReady };
  };
  const pauseToggle = document.getElementById('pause-toggle') as HTMLButtonElement;
  pauseToggle.hidden = !canPause;
  pauseToggle.onclick = togglePause;
  const renderer = await Renderer.create(document.getElementById('map')!, state, input);
  input.attach(renderer);
  // The minimap at the top of the left pane: the map as the player knows it, with the main view as a rectangle.
  const minimap = new Minimap(document.getElementById('panel')!, state, { viewTiles: (out) => renderer.viewTiles(out), centreOn: (x, y) => renderer.centreOn(x, y) }, ownerColour);
  minimap.element.addEventListener('click', (ev) => {
    const part = (ev.target as HTMLElement).dataset.part;
    if (part === 'sight' || part === 'radar') usage.used('open', part);
  });
  renderer.onViewMoved = () => usage.viewMoved(() => renderer.listener());
  // What the console can reach in a match: `game`, `units`, `weather` and friends, built from the client's mirror (the server still checks everything sent).
  exposeGameToConsole({
    state,
    send,
    selection: () => [...input.selection],
    select: (ids) => {
      input.selection.clear();
      for (const id of ids) input.selection.add(id);
      renderPanel();
    },
    view: () => renderer.listener(),
    tileToScreen: (x, y) => renderer.tileToScreen(x, y),
    screenToTile: (x, y) => renderer.screenToTile(x, y),
    internals: { state, input, ui, renderer, designs, music, sound, get conn() { return conn; } },
    dev: __WST_DEV_TOOLS__,
  });
  connecting.step(STAGE.graphics);

  // Designing and coding live in their own overlay, separate from playing. It (and the
  // code editor) loads on first use, keeping the game itself quick to start.
  let designer: Designer | undefined;
  let loading: Promise<Designer> | undefined;
  const openDesigner = async () => {
    loading ??= import('./designer').then(
      ({ Designer }) =>
        (designer = new Designer(document.getElementById('stage')!, state, {
          defineClass: (name, parts) => send({ t: 'defineBlueprint', name, parts }),
          uploadProgram: (blueprint, source) => send({ t: 'setProgram', blueprint, source }),
          retireClass: (blueprint, retired) => send({ t: 'retireClass', blueprint, retired }),
          preview: (parts, pxPerTile, rival, fit) => renderer.previewImage(parts, pxPerTile, rival ? (state.myId === 1 ? 2 : 1) : state.myId, fit),
          iconFor: (blueprint, size) => renderer.iconFor(state.blueprints.get(blueprint)!, size),
          // Campaign missions: designs are saved for the campaign; the player may copy one to the library or bring some from it (M3c).
          ...(mode === 'campaign' && {
            campaign: {
              saveToLibrary: (blueprint: number) =>
                void import('./designStoresUi').then(async (m) => {
                  const r = await m.saveToLibrary(designs, blueprint);
                  ui.showResult(r.text, r.ok);
                }),
              openPanel: () =>
                void import('./designStoresUi').then((m) =>
                  m.openCampaignDesigns(
                    designs,
                    () => state.blueprints.ownedBy(state.myId).filter((b) => !b.barred).map((b) => ({ id: b.id, name: b.name, level: b.origin === 'level' })),
                    () => state.partLimits && { chassis: state.partLimits.chassis, modules: state.partLimits.modules },
                  ),
                ),
            },
          }),
        })),
    );
    const d = await loading;
    d.onToggle ??= (open) => {
      log.debug(1, () => `designer: ${open ? 'opened' : 'closed'}`);
      send({ t: 'designing', on: open });
    };
    if (state.inputLocked) return; // a cutscene or drop-in holds input: the two pauses never overlap
    d.toggle(true);
  };
  document.getElementById('designer-open')!.onclick = () => void openDesigner();
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'F2' && !designer) {
      ev.preventDefault();
      void openDesigner();
    }
  });

  // Like demolish: the first press arms the button, a second one within 3 s confirms.
  // Resigning gives up the forces and brings up the defeat choice (spectate or leave).
  const resign = document.getElementById('resign') as HTMLButtonElement;
  const idleLabel = () => (state.spectating ? 'Leave' : 'Resign');
  let resignArmedUntil = 0;
  // Campaign levels: retrying starts the same level again, and a win saves progress and offers the next level.
  const retryLevel = () => void startCampaignLevel(apiBase, campaignId, levelId, levelIndex).catch((err: Error) => noticeDialog('Couldn’t start the mission', err.message));
  if (mode === 'campaign') ui.setCampaign({ retry: retryLevel });
  const loadCampaign = async () => (await fetchCampaigns(apiBase))?.find((c) => c.id === campaignId);
  let skipOffered = false;
  /** After a loss: adds "Skip this mission" to the end screens where the campaign allows it (they are already up; the button appears when the answer comes). */
  const offerSkip = async (): Promise<void> => {
    if (skipOffered || mode !== 'campaign') return;
    skipOffered = true;
    const campaign = await loadCampaign();
    const index = campaign?.levels.findIndex((l) => l.id === levelId) ?? -1;
    if (!campaign || !canSkip(campaign, index)) return;
    ui.setCampaign({ retry: retryLevel, skip: () => void askSkip(campaign, index).then((opened) => opened !== undefined && (location.href = briefingUrl(campaignId, opened))) });
  };
  const prepareCampaignEnd = async (winners: readonly number[], chosen?: string): Promise<void> => {
    if (!winners.includes(state.myId)) return void offerSkip();
    const campaign = await loadCampaign();
    const order = campaign?.levels.map((l) => l.id) ?? [];
    // The level's script may have chosen the next level (`next(...)`); the server's answer is checked against the campaign's own list.
    const nextId = completeLevel(campaignId, order, levelId, chosen);
    const nextIndex = nextId ? order.indexOf(nextId) : -1;
    const next = nextIndex >= 0 ? campaign?.levels[nextIndex] : undefined;
    if (next) ui.setCampaign({ retry: retryLevel, next: { label: `Next mission: ${next.name}`, go: () => (location.href = briefingUrl(campaignId, nextIndex)) } });
    else ui.setCampaign({ retry: retryLevel, next: { label: 'Campaign complete: finish the story', go: () => (location.href = location.pathname + '?campaign=' + encodeURIComponent(campaignId) + '&level=-1&end=1') } });
  };
  let resignFallback: number | undefined;
  /** Goes back to the menu: the server frees the seat first, with a fallback if it never answers. */
  const leave = () => {
    log.debug(1, 'match: leaving');
    if (ui.isClosed) return void (location.href = location.pathname); // no server left to answer
    resign.disabled = true;
    resign.textContent = 'Leaving…';
    conn.send({ t: 'leave' });
    resignFallback = window.setTimeout(() => (location.href = location.pathname), 1500);
  };
  resign.onclick = () => {
    if (performance.now() < resignArmedUntil) {
      resignArmedUntil = 0;
      resign.classList.remove('armed');
      if (state.spectating || state.defeated || ui.isClosed) {
        playSound('match.leave');
        leave();
      } else {
        playSound('match.forfeit');
        send({ t: 'forfeit' });
        resign.textContent = idleLabel();
      }
      return;
    }
    playSound('ui.click');
    resignArmedUntil = performance.now() + 3000;
    resign.classList.add('armed');
    resign.textContent = 'Press again to confirm';
    setTimeout(() => {
      if (resign.disabled) return;
      resign.classList.remove('armed');
      resign.textContent = idleLabel();
    }, 3000);
  };
  /** Out of the game but not yet watching or gone: the choice is on screen. */
  const spectate = () => {
    log.debug(1, 'match: spectating');
    send({ t: 'spectate' });
    ui.hideDefeat();
  };

  // Mission objectives (campaign levels only): hidden until the server sends a `missionState` with a visible objective.
  const objectives = new ObjectivesPanel(document.getElementById('map')!, (tag) => playSound(tag));
  // Mission cutscenes: bars, dialogue, fades, the camera cues and Skip; it only shows what the server's `missionState` and `cue` messages say.
  const scene = new SceneView(document.body, {
    skip: () => send({ t: 'skipScene' }),
    camera: (x, y, zoom, ms) => renderer.sceneCamera(x, y, zoom, ms),
    follow: (unit, x, y, zoom, ms) => renderer.sceneCamera(x, y, zoom, ms, unit),
    releaseCamera: () => renderer.releaseSceneCamera(),
    setLocked: (on) => (state.sceneOn = on),
    tickRate: () => state.tickRate,
    choose: (n) => send({ t: 'choice', choice: n }),
    portraitUrl: (ref) => portraitUrl(ref, apiBase, campaignId || undefined),
    tick: () => state.tick,
    historyOpened: () => usage.used('open', 'comms'),
  });
  ui.onEndScreen = (actions) => scene.addMessagesButton(actions);

  // Dev Options: only in a client built with WST_DEV_TOOLS=1. The condition is a build-time constant, so any other build drops the branch and the module.
  let devTools: DevTools | undefined;
  if (__WST_DEV_TOOLS__) {
    void import('./devTools').then(({ DevTools }) => {
      devTools = new DevTools(document.getElementById('map')!, state, { send, view: () => renderer.listener(), drop: () => conn.drop(), hold: (hold) => (conn.hold = hold), canvas: () => renderer.canvas, screenToTile: (sx, sy) => renderer.screenToTile(sx, sy), tileToScreen: (x, y) => renderer.tileToScreen(x, y), effects: () => renderer.devSinks(), selection: () => [...input.selection], designerLabel: (on) => (designer ? (designer.setGamePaused(on), true) : false), feed: (msg) => handle(msg), restyle: () => renderer.restyle() });
    });
  }

  const handle = (msg: ServerMessage) => {
    log.debug(2, () => `server: ${msg.t}`);
    gameSounds.onMessage(msg);
    switch (msg.t) {
      case 'welcome':
        state.myId = msg.playerId;
        state.resetSession();
        objectives.reset();
        scene.reset();
        usage.reset();
        uiPointer.set([]);
        devTools?.setMission(undefined);
        hideDropIntro();
        ui.resetClosing();
        pausedByPlayer = false;
        pauseToggle.textContent = 'Pause game';
        pauseToggle.hidden = !canPause || msg.spectating;
        state.seed = msg.seed;
        log.debug(1, () => `match: welcome: player ${msg.playerId}, map ${msg.width}x${msg.height}, seed ${msg.seed}, ${msg.tickRate} ticks/s${msg.spectating ? ', spectating' : ''}${msg.lobby ? ', in lobby' : ''}`);
        state.setClimate(msg.climate);
        setOwnerColours(readColours(msg.colours));
        state.pois = [];
        state.overlays = [];
        state.unitNames = [];
        state.unitCap = msg.unitCap ?? MAX_UNITS_PER_PLAYER;
        state.partLimits = msg.limits && { ...(msg.limits.chassis && { chassis: new Set(msg.limits.chassis) }), ...(msg.limits.modules && { modules: new Set(msg.limits.modules) }), ...(msg.limits.counts && { counts: msg.limits.counts }), ...(msg.limits.designs !== undefined && { designs: msg.limits.designs }) };
        state.tickRate = msg.tickRate;
        state.terrain = Terrain.decode(msg.width, msg.height, msg.terrain);
        state.fog = msg.fog;
        state.spectating = msg.spectating;
        state.inLobby = msg.lobby;
        ui.setSpectating(msg.spectating);
        if (!msg.lobby) ui.hideWaitingRoom();
        resign.textContent = idleLabel();
        state.refreshStructures();
        ui.setPlayer(getPlayerName(), roomTitle || room);
        send({ t: 'setName', name: getPlayerName() });
        const key = getPlayerKey();
        if (key) send({ t: 'identify', kind: 'key', value: key });
        renderer.configure(msg.tickRate);
        renderer.onManualCamera = () => ui.setSpectatorCamera('free');
        connecting.step(STAGE.map);
        connecting.done();
        break;
      case 'blueprints':
        for (const info of msg.list) state.blueprints.register(info);
        log.debug(2, () => `match: ${msg.list.length} unit class definition(s) received`);
        state.refreshStructures();
        ui.updateClasses();
        designer?.updateClasses();
        renderer.restyle();
        designs.onClassesChanged();
        break;
      case 'program':
        state.programs.set(msg.blueprint, msg.source);
        ui.renderActions(input.actions(), input.aiming, performance.now() < input.demolishArmedUntil); // its buttons may have changed
        designs.onClassesChanged();
        designer?.setSource(msg.blueprint, msg.source);
        break;
      case 'programResult':
        logLine(msg.ok ? 'event' : 'error', msg.ok ? 'Program accepted by the server.' : `Program rejected: ${msg.error ?? 'unknown error'}`);
        designer?.showResult(msg.ok ? 'Program uploaded — all units of this class rebooted.' : msg.error ?? 'Error', msg.ok);
        ui.showResult(msg.ok ? 'Program uploaded.' : 'Program rejected — see the designer.', msg.ok);
        break;
      case 'credits':
        state.pool = msg.amount;
        state.poolCapacity = msg.capacity;
        ui.setCredits(msg.amount);
        ui.renderResourceBars();
        break;
      case 'tasks':
        state.applyTasks(msg.updates);
        break;
      case 'routes':
        state.applyRoutes(msg.updates);
        break;
      case 'controlValues':
        state.applyControlValues(msg.values);
        break;
      case 'cpuProfile':
        state.applyCpuProfile(msg.unit, msg.tick, msg.profile);
        break;
      case 'scoreboard':
        state.setTeams(msg.players);
        ui.setScoreboard(msg.players);
        devTools?.setPlayers(msg.players);
        break;
      case 'pause':
        // A match waiting for another player offers the invite link again.
        designer?.setGamePaused(msg.designing === true);
        logLine('event', msg.reasons.length ? `Game paused: ${msg.reasons.join('; ')}` : 'Game resumed.');
        pausedByPlayer = msg.byPlayer === true;
        pauseToggle.textContent = pausedByPlayer ? 'Resume game' : 'Pause game';
        showStart = () => ui.showPause(msg.reasons, msg.away, msg.reasons.some((reason) => reason.includes('Waiting for another player')) ? location.href : undefined, pausedByPlayer, msg.start && startDialog(msg.start));
        showStart();
        if (!msg.start) showStart = undefined;
        break;
      case 'closing':
        ui.setClosing(msg.why, msg.inMs);
        break;
      case 'closed':
        logLine('warn', 'The server has closed this match.');
        ui.showClosed(msg.why);
        pauseToggle.hidden = true;
        break;
      case 'spectateOffer':
        ui.setSpectateOffer(msg.allowed);
        break;
      case 'lobby':
        ui.showWaitingRoom(msg, location.href);
        break;
      case 'drop': {
        // Where the pod lands and when: show it falling, centre the view on the site and hold input until it has unloaded.
        const tickMs = 1000 / state.tickRate;
        state.drop = { x: msg.x, y: msg.y, size: msg.size, start: msg.start, land: msg.land, deploy: msg.deploy, unlock: msg.unlock, startMs: performance.now() - (msg.tick - msg.start) * tickMs };
        state.tick = Math.max(state.tick, msg.tick);
        renderer.frameSite(msg.x + msg.size / 2, msg.y + msg.size / 2, msg.size);
        usage.viewPlaced(() => renderer.listener());
        if (state.inputLocked) showDropIntro();
        break;
      }
      case 'started':
        logLine('event', 'The match has started.');
        state.inLobby = false;
        ui.hideWaitingRoom();
        break;
      case 'defeated':
        logLine('event', 'You have been defeated.');
        state.defeated = true;
        pauseToggle.hidden = true;
        ui.showDefeat();
        void offerSkip();
        break;
      case 'resigned':
        if (resignFallback !== undefined) window.clearTimeout(resignFallback);
        location.href = location.pathname;
        break;
      case 'matchOver':
        pauseToggle.hidden = true;
        logLine('event', `Match over${msg.reason ? `: ${msg.reason}` : ''}.`);
        if (mode === 'campaign') void prepareCampaignEnd(msg.winners ?? [msg.winner], msg.next).then(() => ui.showStandings(msg.winner, msg.standings, msg.reason, msg.winners));
        else ui.showStandings(msg.winner, msg.standings, msg.reason, msg.winners);
        break;
      case 'radar':
        state.addRadar(msg.x, msg.y, msg.range, msg.contacts);
        break;
      case 'networks':
        state.setNetworks(msg.list);
        ui.renderResourceBars();
        renderer.highlightNetwork();
        break;
      case 'designsLoaded':
        designs.onLoaded(msg);
        break;
      case 'settings':
        state.setClimate(msg.climate);
        state.unitCap = msg.unitCap;
        break;
      case 'weather':
        state.devSun = msg.sun;
        state.devWind = msg.wind;
        state.setSky(msg.sky, msg.intensity, msg.change);
        break;
      case 'terrainPatch': {
        // Cells the server changed (a developer command paints them): apply them exactly and redraw the ground.
        const t = state.terrain;
        if (msg.cells.length % 2 === 0 && msg.cells.length <= 2 * MAX_TERRAIN_PATCH_CELLS) {
          for (let i = 0; i < msg.cells.length; i += 2) {
            const cell = msg.cells[i];
            if (Number.isInteger(cell) && cell >= 0 && cell < t.width * t.height) t.setElevation(cell % t.width, Math.floor(cell / t.width), msg.cells[i + 1]);
          }
          t.version++;
          renderer.terrainChanged();
        }
        break;
      }
      case 'missionState':
        objectives.update(msg.objectives, msg.clock);
        state.pois = readPois(msg.pois);
        state.overlays = readOverlays(msg.overlays).filter((o) => !o.ui);
        state.unitNames = readNames(msg.names, state.unitNames);
        uiPointer.set(uiPartsOf(msg.overlays));
        usage.mission(() => renderer.listener());
        scene.update(msg);
        devTools?.setMission(msg);
        break;
      case 'commsLog':
        scene.commsLog(msg.entries);
        break;
      case 'missionLog':
        devTools?.addMissionLog(msg.from, msg.entries);
        break;
      case 'cue':
        if (!playCue(msg.cue, { sinks: () => renderer.devSinks(), now: () => performance.now(), playSound: (tag) => void playSound(tag), prefer: (track) => music.prefer(track || levelTrack) })) scene.cue(msg.cue);
        break;
      case 'devNote':
        logLine(msg.ok ? 'debug' : 'warn', msg.text);
        devTools?.note(msg.text, msg.ok);
        break;
      case 'notice': {
        const kind = NOTICE_KINDS[msg.kind];
        if (kind) showToast(msg.text, kind);
        break;
      }
      case 'voice': {
        // A line one of our units said: the tag is the line's; the manifest decides what (if anything) it sounds like.
        const tag = voiceTag(msg.speaker, msg.line);
        if (tag) playSound(tag, { x: msg.x, y: msg.y });
        break;
      }
      case 'error':
        ui.showResult(msg.message, false);
        if (designer?.isOpen) designer.showResult(msg.message, false);
        break;
    }
  };

  // The per-tab token lets a dropped connection reclaim its player.
  let token = '';
  try {
    token = sessionStorage.getItem('wst-token') ?? '';
    if (!token) sessionStorage.setItem('wst-token', (token = randomHex()));
  } catch {
    token = randomHex();
  }
  // A count that restarts while somebody is there (a paused game) is told of clicks and keys, now and then.
  let hereSentAt = -Infinity;
  const here = () => {
    if (ui.closingWhy !== 'paused' || performance.now() - hereSentAt < 20_000) return;
    hereSentAt = performance.now();
    send({ t: 'here' });
  };
  window.addEventListener('pointerdown', here, true);
  window.addEventListener('keydown', here, true);
  ui.onCountdown = (text) => designer?.setCountdown(text);
  const url = `${socketBase}${socketBase.includes('?') ? '&' : '?'}room=${encodeURIComponent(room)}&token=${token}`;
  const conn = new Connection(url, {
    open: () => {
      ui.setStatus('connected');
      logLine('event', 'Connected to the server.');
      connecting.step(STAGE.link);
      // A reconnect clears the flag on the server: say again that the Designer is open.
      if (designer?.isOpen) send({ t: 'designing', on: true });
    },
    close: (retrying) => {
      // Closed by the server, or gone while we were away (a sleeping computer): not a lost connection.
      if (!retrying && ui.closingWhy) ui.showClosed(ui.closingWhy);
      if (ui.isClosed) return ui.setStatus('match closed');
      logLine('warn', retrying ? 'Connection to the server lost, retrying.' : 'The server refused the connection.');
      if (retrying) connecting.retrying('Server not answering, retrying');
      else connecting.fail('Server refused the connection (match full or invalid room). Refresh to retry.');
      ui.setStatus(retrying ? 'connection lost — reconnecting…' : 'refused (match full or invalid room) — refresh to retry');
      ui.showPause([retrying ? 'Connection to server lost — reconnecting…' : 'Server refused the connection — refresh to retry']);
    },
    json: handle,
    binary: (data) => {
      state.flushVision();
      const info = applyTick(state.world, data);
      state.tick = info.tick;
      net.tickNumber(info.tick);
      if (state.tick % 100 === 0) log.debug(3, () => `match: tick ${state.tick}, ${state.ownUnitCount()} own units, pool ${state.pool}/${state.poolCapacity}`);
      state.afterTick();
      if (state.drop) {
        if (state.inputLocked) setDropCaption(state.tick >= state.drop.land ? 1 : 0);
        else {
          state.drop = null;
          hideDropIntro();
        }
      }
      const inCombat = state.tick - state.lastCombatTick <= LINGER_SECONDS * state.tickRate;
      const phase = combatMusic.update(state.tick, state.lastCombatTick, state.tickRate);
      music.hold(phase === 'waiting');
      music.setContext(phase === 'fighting' ? 'combat' : 'idle');
      sound.setAmbient('combat', inCombat ? 'ambient.combat' : undefined);
      if (state.fog || state.spectating) state.deferVision(info.full);
      renderer.sync(info);
      const view = renderer.listener();
      sound.setListener(view.x, view.y, view.radius);
      gameSounds.onTick(info);
      input.prune();
      ui.sampleHistory();
      if (state.tick % 5 === 0) ui.renderResourceBars();
      renderPanel();
      state.world.flush();
    },
  });
}

main().catch((err) => {
  console.error(err);
  document.getElementById('connecting')!.hidden = true; // never leave the cover over a page that failed to start
});
