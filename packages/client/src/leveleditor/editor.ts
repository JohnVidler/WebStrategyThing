import './editor.css';
import { parseBriefingScript, serialiseLevel, type TerrainLayout } from '@wst/engine';
import { Renderer, type ViewState } from '../renderer';
import { reduceMotion } from '../settings';
import { ClientState } from '../state';
import { installUiSounds } from '../uiSounds';
import { sound } from '../sound';
import { clampSize, newLevel } from './doc';
import { DevServerStore, isLevelId, levelIdFromName, SaveConflict, splitRef, validateNewLevelId } from './devStore';
import { clearDraft, draftChoice, loadDraft, loadDraftBase, saveDraft } from './draft';
import { feedLevel } from './feed';
import { onPaletteChange, PALETTE, sectionsHtml, wirePalette, type PaletteItem } from './palette';
import { afterEscape, afterMapPress, afterPick, clampRail, parseRail, RAIL_STORAGE_KEY, serialiseRail, togglePin, toggleSection, type RailState } from './rail';
import { setClassIconSource } from './paletteIcons';
import { drawFactions, drawOwnerStrip, drawSelection, type Host } from './inspector';
import { ObjectTools } from './objectTools';
import { scatterObjects } from './scatter';
import { editFaction, factionOf, hexOfColour, itemAt, itemBox, type Item } from './objects';
import { levelProblems, type Problem } from './problems';
import { constantOfItem } from './pick';
import { followRenames } from './rename';
import { MIN_HANDLE_SIZE } from './handles';
import { applyPreview, NO_PREVIEW, type SkyPreview } from './weatherPreview';
import { mountStrings } from './stringsPage';
import { mountTriggers, type TriggersHandle } from './triggersPage';
import type { PageHandle } from './pageKit';
import { ClassDesigner } from './classDesigner';
import { openCampaignPane } from './campaignPane';
import { mountEditorDev } from './devPanel';
import { parseCampaignText } from './campaignEdit';
import { setCampaignContext } from './missionCheck';
import { drawRulesTab, syncClassPalette, type RulesHost } from './rulesTab';
import { playBriefing, type BriefingPlayback } from '../briefingPlayer';
import { portraitUrl } from '../portraitBox';
import { NPC_SAMPLE, richStoryEditor } from './storyEditor';
import { speakerNames } from './strings';
import { EditorSession, linesOf, paragraphsOf, textOfLines, textOfParagraphs, withBriefing } from './session';
import { browserFileHost, FileStore } from './store';
import { TerrainStroke, type TerrainBrush, type TerrainToolId } from './strokes';
import { ANCHORS, generateLevel, inDisc, LAYOUTS, LIQUID_PRESETS, MAX_BRUSH, brushRadius, featherCore, inFeatherCore, mirrorPoints, resizeLevel, type Anchor, type MirrorMode } from './terrainTools';

/**
 * The level editor's page (dev builds only; reached by `?editor`, see `main.ts`). Thin DOM over the tested modules: `session.ts`
 * (document, undo, unsaved state), `strokes.ts` and `terrainTools.ts` (the tools), `palette.ts` (what the palette lists),
 * `feed.ts` (the document to a `ClientState` the game's renderer draws), `problems.ts`, `draft.ts` and `store.ts` (files).
 */

const TABS = [
  ['map', 'Map'],
  ['triggers', 'Triggers'],
  ['strings', 'Strings'],
  ['briefing', 'Briefing'],
  ['rules', 'Level rules'],
  ['test', 'Test'],
] as const;
type TabId = (typeof TABS)[number][0];
const NOT_BUILT: Partial<Record<TabId, string>> = {
  test: 'Play-testing from the editor is not built yet.',
};
const ANCHOR_ARROWS: Record<Anchor, string> = { nw: '↖', n: '↑', ne: '↗', w: '←', c: '•', e: '→', sw: '↙', s: '↓', se: '↘' };
const TOOLS: readonly { id: TerrainToolId; label: string; key: string; title: string }[] = [
  { id: 'brush', label: 'Brush', key: 'B', title: 'Paint the chosen terrain (B). Drag to paint.' },
  { id: 'eraser', label: 'Eraser', key: 'E', title: 'Paint open ground (E)' },
  { id: 'fill', label: 'Fill', key: 'F', title: 'Flood fill the joined area of the same terrain (F)' },
  { id: 'rect', label: 'Rectangle', key: 'R', title: 'Drag out a filled rectangle (R)' },
];
const TERRAIN_PATCH_MS = 60;
const DRAFT_DELAY_MS = 800;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** True when keys belong to a text box, so shortcuts stay out of the way. */
const typing = (t: EventTarget | null): boolean => {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
  return t instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'file'].includes(t.type);
};

export interface LevelEditorHandle {
  dispose(): void;
}

/** Opens the editor over the page. `named` is the `?editor=<campaign>/<level>` value, if any. */
export async function openLevelEditor(apiBase: string, named = ''): Promise<LevelEditorHandle> {
  installUiSounds();
  void sound.load(apiBase, ['ui', 'menu']);

  const root = document.createElement('div');
  root.id = 'level-editor';
  root.innerHTML = `
    <header class="le-top">
      <button id="le-back" data-sound="menu.back" title="Back to the main menu">← Menu</button>
      <input id="le-name" class="le-name" maxlength="60" aria-label="Level name" />
      <span id="le-dirty" class="le-dirty" hidden>unsaved</span>
      <span id="le-where" class="le-where" hidden></span>
      <nav class="le-tabs" role="tablist" aria-label="Editor sections">
        ${TABS.map(([id, label]) => `<button type="button" role="tab" id="le-tab-${id}" data-tab="${id}" aria-selected="${id === 'map'}"${NOT_BUILT[id] ? ' class="le-soon" title="Not built yet"' : ''}>${label}</button>`).join('')}
      </nav>
      <span class="le-spacer"></span>
      <button id="le-undo" title="Undo (Ctrl+Z)">↶ Undo</button>
      <button id="le-redo" title="Redo (Ctrl+Y or Ctrl+Shift+Z)">↷ Redo</button>
      <button id="le-new" title="Start a new level">New…</button>
      <button id="le-server-open" title="Open a level from the campaigns folder">Open…</button>
      <button id="le-test" title="Play this level as it is now, in a new tab (nothing is saved)">▶ Test</button>
      <details id="le-testopts" class="le-testopts"><summary title="Options for the next Test">Test options</summary><div class="le-testopts-body">
        <label><input type="checkbox" id="le-test-fog" /> Fog off</label>
        <label>Start at <select id="le-test-marker"><option value="">the level's start</option></select></label>
        <label>Fast-forward <input type="number" id="le-test-ff" min="0" max="1800" step="10" value="0" title="Seconds of game time to run before the test shows" /> s</label>
      </div></details>
      <button id="le-save" class="primary" title="Save into the campaigns folder (Ctrl+S)">Save</button>
      <button id="le-saveas" title="Save under a new campaign and level id (Ctrl+Shift+S)">Save as…</button>
      <button id="le-newcampaign" title="Make a new campaign folder">New campaign…</button>
      <button id="le-campaigns" title="Edit campaigns: details, level order, briefings">Campaigns…</button>
      <button id="le-open" title="Open a level file from disk">Open file</button>
      <button id="le-download" title="Download the level as a file">Download</button>
      <input id="le-file" type="file" accept=".json,application/json" hidden />
    </header>
    <div class="le-body" id="le-body">
      <nav class="le-rail" id="le-rail" aria-label="Palette sections"></nav>
      <div class="le-fly" id="le-fly" role="region" aria-label="Palette" hidden>
        <div class="le-fly-head"><h3 id="le-fly-title"></h3><button id="le-fly-pin" aria-pressed="false" title="Keep the panel open while you paint or place">Pin</button><button id="le-fly-close" aria-label="Close the panel" title="Close the panel (Esc)">Close</button></div>
        <div class="le-fly-body" id="le-palette"></div>
      </div>
      <div class="le-map" id="le-map"><div class="le-status" id="le-status"></div></div>
      <aside class="le-side right" id="le-inspector" aria-label="Inspector"></aside>
      <div class="le-page" id="le-page" hidden></div>
    </div>`;
  document.body.appendChild(root);
  const q = <T extends HTMLElement>(id: string): T => root.querySelector<T>(`#${id}`)!;
  const mapHost = q('le-map');
  const status = q('le-status');

  // --- state -----------------------------------------------------------------------------
  const store = new FileStore(browserFileHost);
  /** The campaigns folder through the dev server; `serverId` (`campaign/level`) is the level in it that the document came from or was saved as. */
  const server = new DevServerStore(apiBase);
  let serverId: string | undefined;
  let fileId: string | undefined;
  let fileWarnings: string[] = [];
  let buildProblems: string[] = [];
  let tab: TabId = 'map';
  let tool: TerrainToolId = 'brush';
  let kind: PaletteItem = PALETTE[0].items[3]; // rock 3
  let size = 3;
  let mirror: MirrorMode = 'off';
  let feather = 0;
  let stroke: TerrainStroke | null = null;
  const tools = new ObjectTools();
  tools.mode = 'terrain';
  /** A faction whose start (slot) or bot home (-1 - slot) the next map click sets. */
  let picking: number | undefined;
  let hover: { x: number; y: number } | null = null;
  let panning: { x: number; y: number } | null = null;
  let spaceHeld = false;
  let draftTimer: number | undefined;
  let lastTerrainDraw = 0;
  let overlayDirty = true;
  let raf = 0;
  let disposed = false;
  let noticeTimer: number | undefined;
  const cells: number[] = [];

  let session = new EditorSession(newLevel(64, 64, 'Untitled level'));
  const state = new ClientState();
  feedLevel(session.doc, state); // the terrain exists before the renderer is made
  const view: ViewState = { selection: new Set<number>(), band: null, pings: [], placement: null, orderPath: null };
  const renderer = await Renderer.create(mapHost, state, view);
  renderer.configure(10);

  const overlay = document.createElement('canvas');
  overlay.className = 'le-overlay';
  mapHost.appendChild(overlay);
  const octx = overlay.getContext('2d');

  // --- notices and modals ----------------------------------------------------------------
  const notice = (text: string, good = false): void => {
    root.querySelector('.le-notice')?.remove();
    const n = document.createElement('div');
    n.className = `le-notice ${good ? 'good' : 'bad'}`;
    n.setAttribute('role', 'status');
    n.textContent = text;
    root.appendChild(n);
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => n.remove(), good ? 4000 : 9000);
  };

  /** A small modal with buttons; resolves with the chosen id (Escape picks the last). */
  const ask = (html: string, buttons: readonly { id: string; label: string; primary?: boolean }[], wire?: (box: HTMLElement) => void): Promise<string> =>
    new Promise((resolve) => {
      const modal = document.createElement('div');
      modal.className = 'le-modal';
      modal.innerHTML = `<div role="dialog" aria-modal="true">${html}<div class="le-row">${buttons.map((b) => `<button data-id="${b.id}"${b.primary ? ' class="primary"' : ''}>${esc(b.label)}</button>`).join('')}</div></div>`;
      const done = (id: string) => {
        window.removeEventListener('keydown', onKey, true);
        modal.remove();
        resolve(id);
      };
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape') return;
        ev.stopPropagation();
        done(buttons[buttons.length - 1].id);
      };
      window.addEventListener('keydown', onKey, true);
      modal.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => (b.onclick = () => done(b.dataset.id!)));
      root.appendChild(modal);
      wire?.(modal.firstElementChild as HTMLElement);
      modal.querySelector<HTMLElement>('button.primary, input, button')?.focus();
    });

  /** True when it is fine to throw the current document away. */
  const canDiscard = async (): Promise<boolean> => !session.dirty || (await ask('<p>This level has changes that are not saved to a file. Discard them?</p>', [{ id: 'no', label: 'Keep editing', primary: true }, { id: 'yes', label: 'Discard changes' }]).then((c) => c === 'yes'));

  // --- view ------------------------------------------------------------------------------
  const problems = (): Problem[] => levelProblems(session.doc, buildProblems, fileWarnings);

  /** Builds the world from the document and shows it; the camera resets only when asked (a new map or size). */
  /** The weather preview on the editor's map (client side only; set from the Level settings). */
  let skyPreview: SkyPreview = NO_PREVIEW;
  const rebuild = (resetCamera: boolean): void => {
    try {
      const fed = feedLevel(session.doc, state);
      applyPreview(state, session.doc, skyPreview, reduceMotion());
      buildProblems = fed.problems;
      if (resetCamera) renderer.configure(10);
      renderer.terrainChanged();
      renderer.sync(fed.info);
      state.world.flush();
    } catch (err) {
      notice(`The level could not be shown: ${err instanceof Error ? err.message : String(err)}`);
    }
    refresh();
  };

  const patch = (): void => {
    if (cells.length === 0) return;
    const t = state.terrain;
    for (let i = 0; i < cells.length; i += 2) t.setElevation(cells[i] % t.width, (cells[i] / t.width) | 0, cells[i + 1]);
    t.version++;
    const now = performance.now();
    if (now - lastTerrainDraw >= TERRAIN_PATCH_MS) {
      lastTerrainDraw = now;
      renderer.terrainChanged();
    }
  };

  /** Drafts are kept per level in the campaigns folder (slot `campaign/level`), and one slot ('') for a level with no file yet. A server level's draft remembers the hash of the file it began from. */
  const slotNow = (): string => serverId ?? '';
  const keepDraft = (): void => void saveDraft(session.doc, undefined, slotNow(), serverId ? (server.hashOf(serverId) ?? '') : '');
  const scheduleDraft = (): void => {
    clearTimeout(draftTimer);
    draftTimer = window.setTimeout(() => (session.dirty ? keepDraft() : clearDraft(undefined, slotNow())), DRAFT_DELAY_MS);
  };

  /** After the document changed (a commit, undo, redo, new, open). */
  const changed = (resetCamera: boolean): void => {
    rebuild(resetCamera);
    scheduleDraft();
  };

  const commit = (next: Parameters<EditorSession['commit']>[0], resetCamera = false): void => {
    if (session.commit(followRenames(session.doc, next))) changed(resetCamera);
  };

  const sizeOf = () => `${session.doc.terrain.width}x${session.doc.terrain.height}`;
  const undoRedo = (redo: boolean): void => {
    const before = sizeOf();
    if (redo ? session.redo() : session.undo()) changed(before !== sizeOf());
  };

  // --- palette (left) --------------------------------------------------------------------
  const palette = q('le-palette');
  const fly = q('le-fly');
  const rail = q('le-rail');
  // The rail of section buttons and the panel that opens beside it; the rules are in `rail.ts`.
  const railIds = (): string[] => PALETTE.map((s) => s.id);
  const remembered = parseRail(((): string | null => { try { return localStorage.getItem(RAIL_STORAGE_KEY); } catch { return null; } })(), railIds());
  let railState: RailState = { open: remembered.last, pinned: remembered.pinned };
  let lastSection: string | undefined = remembered.last;
  const setRail = (next: RailState): void => {
    railState = clampRail(next, railIds());
    if (railState.open) lastSection = railState.open;
    try { localStorage.setItem(RAIL_STORAGE_KEY, serialiseRail(railState, lastSection)); } catch { /* not kept; fine */ }
    drawRail();
  };
  const drawRail = (): void => {
    const open = railState.open;
    rail.innerHTML = PALETTE.map((s) => `<button data-rail="${esc(s.id)}" aria-expanded="${open === s.id}" aria-controls="le-fly" title="${esc(s.label)}"><b aria-hidden="true">${esc(s.label.slice(0, 1))}</b><small>${esc(s.label)}</small></button>`).join('') + `<div class="le-rail-cur" id="le-cur" aria-live="polite"></div>`;
    rail.querySelectorAll<HTMLButtonElement>('[data-rail]').forEach((b) => (b.onclick = () => setRail(toggleSection(railState, b.dataset.rail!))));
    fly.hidden = !open;
    fly.dataset.open = open ?? '';
    q('le-fly-title').textContent = PALETTE.find((s) => s.id === open)?.label ?? '';
    const pin = q('le-fly-pin');
    pin.setAttribute('aria-pressed', String(railState.pinned));
    pin.title = railState.pinned ? 'Pinned: stays open while you paint or place (click to unpin)' : 'Keep the panel open while you paint or place';
    palette.querySelectorAll<HTMLElement>('.le-sect').forEach((d) => d.classList.toggle('cur', d.dataset.section === open));
    syncCurrent();
  };
  /** The rail shows what is picked now, so the map stays clear with the panel closed. */
  const syncCurrent = (): void => {
    const cur = rail.querySelector<HTMLElement>('#le-cur');
    if (!cur) return;
    const item = tools.mode === 'terrain' ? kind : PALETTE.flatMap((s) => s.items).find((i) => itemOn(i));
    cur.textContent = item ? item.label : '';
    cur.title = tools.mode === 'terrain' ? `${TOOLS.find((t) => t.id === tool)?.label ?? ''}: ${kind.label}` : (item?.title ?? '');
  };
  q('le-fly-pin').onclick = () => setRail(togglePin(railState));
  q('le-fly-close').onclick = () => setRail(afterEscape(railState));
  // Clicking the map closes an unpinned panel; the panel is not inside the map element, so nothing under it is ever painted or selected through it.
  mapHost.addEventListener('pointerdown', () => railState.open && !railState.pinned && setRail(afterMapPress(railState)));
  // Escape closes the panel first (before the map's own Escape handling), unless a dialog is up or the search box has text to clear.
  window.addEventListener(
    'keydown',
    (ev) => {
      if (ev.key !== 'Escape' || !railState.open || root.querySelector('.le-modal')) return;
      if ((ev.target as HTMLElement | null)?.id === 'le-find' && (ev.target as HTMLInputElement).value) return;
      ev.stopPropagation();
      setRail(afterEscape(railState));
    },
    true,
  );
  /** Is a palette item the chosen one? */
  const itemOn = (i: PaletteItem): boolean => (i.place ? tools.mode === 'place' && tools.placing?.name === i.place.name && tools.placing.type === i.place.type : i.mode ? tools.mode === i.mode : tools.mode === 'terrain' && i.id === kind.id);
  const setOwner = (slot: number): void => {
    tools.setOwner(slot);
    drawOwnerStrip(palette.querySelector<HTMLElement>('#le-owners')!, session.doc, slot, setOwner);
    drawInspector();
    overlayDirty = true;
  };
  const buildPalette = (): void => {
    palette.innerHTML = `
      <section class="le-section le-brush"><h3>Tools</h3>
        <div class="le-row le-tools">${TOOLS.map((t) => `<button data-tool="${t.id}" title="${esc(t.title)}" aria-pressed="${tools.mode === 'terrain' && t.id === tool}">${t.label}</button>`).join('')}</div>
        <div class="le-row"><label>Size <input id="le-size" type="range" min="1" max="${MAX_BRUSH + 1}" value="${size}" /></label><span id="le-size-n" class="muted">${size}</span></div>
        <div class="le-row"><label title="Rings of fall-off at the edge of the brush: the chosen height in the middle, stepping down to 1 at the rim. Never lowers rock that is already higher.">Feather <input id="le-feather" type="range" min="0" max="${MAX_BRUSH}" value="${feather}" /></label><span id="le-feather-n" class="muted">${feather}</span></div>
        <div class="le-row"><label>Mirror <select id="le-mirror"><option value="off">Off</option><option value="2way">2-way (left/right)</option><option value="4way">4-way</option></select></label></div>
      </section>
      <section class="le-section le-owner"><h3>Owner</h3><div class="le-owners" id="le-owners"></div></section>
      ${sectionsHtml(itemOn, { markup: `<div class="le-row le-layers">${(['objects', 'regions', 'markers', 'paths'] as const).map((l) => `<label><input type="checkbox" data-layer="${l}"${tools.layers[l] ? ' checked' : ''} /> ${l}</label>`).join('')}</div>` })}`;
    wirePalette(palette);
    drawRail();
    drawOwnerStrip(palette.querySelector<HTMLElement>('#le-owners')!, session.doc, tools.owner, setOwner);
    palette.querySelectorAll<HTMLInputElement>('[data-layer]').forEach((c) => (c.onchange = () => {
      tools.layers[c.dataset.layer as keyof typeof tools.layers] = c.checked;
      overlayDirty = true;
    }));
    palette.querySelector<HTMLSelectElement>('#le-mirror')!.value = mirror;
    palette.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => (b.onclick = () => selectTool(b.dataset.tool as TerrainToolId)));
    palette.querySelectorAll<HTMLButtonElement>('[data-item]').forEach(
      (b) =>
        (b.onclick = () => {
          const item = PALETTE.flatMap((s) => s.items).find((i) => i.id === b.dataset.item);
          if (!item) return;
          if (item.place) tools.setMode('place', item.place);
          else if (item.mode) tools.setMode(item.mode);
          else {
            kind = item;
            tools.setMode('terrain');
            if (tool === 'eraser') tool = 'brush';
          }
          picking = undefined;
          syncPalette();
          drawInspector();
          setRail(afterPick(railState));
        }),
    );
    const sizeInput = palette.querySelector<HTMLInputElement>('#le-size')!;
    sizeInput.oninput = () => {
      size = Number(sizeInput.value);
      palette.querySelector('#le-size-n')!.textContent = String(size);
      overlayDirty = true;
    };
    const featherInput = palette.querySelector<HTMLInputElement>('#le-feather')!;
    featherInput.oninput = () => {
      feather = Number(featherInput.value);
      palette.querySelector('#le-feather-n')!.textContent = String(feather);
      overlayDirty = true;
    };
    const mirrorSel = palette.querySelector<HTMLSelectElement>('#le-mirror')!;
    mirrorSel.onchange = () => {
      mirror = mirrorSel.value as MirrorMode;
      overlayDirty = true;
    };
  };
  const syncPalette = (): void => {
    palette.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(tools.mode === 'terrain' && b.dataset.tool === tool)));
    palette.querySelectorAll<HTMLButtonElement>('[data-item]').forEach((b) => b.setAttribute('aria-pressed', String(itemOn(PALETTE.flatMap((s) => s.items).find((i) => i.id === b.dataset.item)!))));
    syncCurrent();
    overlayDirty = true;
  };
  const selectTool = (t: TerrainToolId): void => {
    tool = t;
    tools.setMode('terrain');
    syncPalette();
  };
  setClassIconSource((parts) => renderer.previewImage(parts, 0, undefined, 40));
  onPaletteChange(() => buildPalette()); // items added from outside (level classes)
  buildPalette();

  // --- inspector (right) -----------------------------------------------------------------
  const inspector = q('le-inspector');
  let anchor: Anchor = 'c';
  inspector.innerHTML = `
    <section class="le-section"><h3>Selection</h3><div id="le-selection" class="le-fields"></div></section>
    <section class="le-section"><h3>Factions</h3><div id="le-factions"></div></section>
    <section class="le-section"><h3>Canvas</h3>
      <div class="le-row"><label>Width <input id="le-w" type="number" min="24" max="192" /></label><label>Height <input id="le-h" type="number" min="24" max="192" /></label></div>
      <div class="le-row"><div class="le-anchors" role="group" aria-label="Keep the map at">${ANCHORS.map((a) => `<button data-anchor="${a}" title="Hold the map at ${a}" aria-pressed="${a === anchor}">${ANCHOR_ARROWS[a]}</button>`).join('')}</div>
        <button id="le-resize" title="Resize the canvas (24 to 192 tiles each way)">Resize</button></div>
    </section>
    <section class="le-section"><h3>Generate</h3>
      <div class="le-row"><label>Layout <select id="le-layout">${LAYOUTS.map((l) => `<option value="${l.id}">${l.label}</option>`).join('')}</select></label></div>
      <div class="le-row"><label>Liquids <select id="le-liquid">${LIQUID_PRESETS.map((l) => `<option value="${l.id}">${l.label}</option>`).join('')}</select></label></div>
      <div class="le-row"><label>Seed <input id="le-seed" type="number" value="1" /></label><button id="le-dice" title="A random seed">Random</button></div>
      <label class="le-check"><input id="le-scatter" type="checkbox" checked /> Also scatter resource fields and scenery (replaces the ones placed)</label>
      <button id="le-generate" title="Replace the ground with a generated map; units and buildings stay. One undo step.">Generate terrain</button>
    </section>
    <section class="le-section"><h3>Problems</h3><ul id="le-problems" class="le-problems"></ul></section>`;
  const wInput = q<HTMLInputElement>('le-w');
  const hInput = q<HTMLInputElement>('le-h');
  inspector.querySelectorAll<HTMLButtonElement>('[data-anchor]').forEach(
    (b) =>
      (b.onclick = () => {
        anchor = b.dataset.anchor as Anchor;
        inspector.querySelectorAll<HTMLButtonElement>('[data-anchor]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
      }),
  );
  q('le-resize').onclick = () => commit(resizeLevel(session.doc, clampSize(Number(wInput.value)), clampSize(Number(hInput.value)), anchor), true);
  const seedInput = q<HTMLInputElement>('le-seed');
  q('le-dice').onclick = () => (seedInput.value = String(1 + Math.floor(Math.random() * 99999)));
  q('le-generate').onclick = () => {
    const seed = Number(seedInput.value) || 1;
    const ground = generateLevel(session.doc, q<HTMLSelectElement>('le-layout').value as TerrainLayout, seed, q<HTMLSelectElement>('le-liquid').value);
    commit(q<HTMLInputElement>('le-scatter').checked ? scatterObjects(ground, seed) : ground);
  };

  // Object panels (selection and factions).
  const host: Host = {
    doc: () => session.doc,
    commit: (next) => commit(next),
    selection: () => tools.selection,
    owner: () => tools.owner,
    setOwner,
    pickStart: (slot) => {
      picking = picking === slot ? undefined : slot;
      drawInspector();
    },
    pickingStart: () => picking,
    say: (text) => notice(text),
    confirm: async (html, yes) => (await ask(html, [{ id: 'no', label: 'Cancel', primary: true }, { id: 'yes', label: yes }])) === 'yes',
  };
  function drawInspector(): void {
    drawSelection(q('le-selection'), host);
    drawFactions(q('le-factions'), host);
  }

  const problemList = q('le-problems');
  const drawProblems = (): void => {
    const list = problems();
    problemList.innerHTML = list.length
      ? list.map((p, i) => `<li class="${p.level}"${p.x !== undefined ? ` data-x="${p.x}" data-y="${p.y}" title="Show on the map"` : p.tab ? ` data-p="${i}" title="Show in the ${p.tab === 'strings' ? 'Strings' : 'Triggers'} tab"` : ''}>${esc(p.text)}</li>`).join('')
      : '<li class="ok">No problems found.</li>';
    problemList.querySelectorAll<HTMLElement>('li[data-x]').forEach((li) => (li.onclick = () => renderer.centreOn(Number(li.dataset.x) + 0.5, Number(li.dataset.y) + 0.5)));
    problemList.querySelectorAll<HTMLElement>('li[data-p]').forEach((li) => {
      const p = list[Number(li.dataset.p)];
      li.onclick = () => {
        setTab(p.tab!);
        if (p.tab === 'triggers' && p.trigger !== undefined) triggers.select(p.trigger, p.at);
      };
    });
  };

  // --- briefing and other tabs -----------------------------------------------------------
  let preview: BriefingPlayback | undefined;
  const page = q('le-page');
  const classDesigner = new ClassDesigner();
  const rulesHost: RulesHost = {
    skyPreview: {
      get: () => skyPreview,
      set: (p) => {
        skyPreview = p;
        applyPreview(state, session.doc, p, reduceMotion());
      },
    },
    doc: () => session.doc,
    commit: (next) => commit(next),
    say: (text) => notice(text),
    previewImage: (parts, pxPerTile, owner, fit) => renderer.previewImage(parts, pxPerTile, owner, fit),
  };
  /** The Triggers and Strings pages: what is on show, and what the map shows for it. */
  let pageHandle: PageHandle | undefined;
  let highlighted: readonly Item[] = [];
  const flushPages = (): void => pageHandle?.flush();
  const pageHost = {
    root: page,
    doc: () => session.doc,
    commit: (next: Parameters<EditorSession['commit']>[0]) => commit(next),
    notice,
    portraitUrl: (ref: string | undefined) => portraitUrl(ref, apiBase, serverId ? splitRef(serverId)?.campaign : undefined),
  };
  const triggers: TriggersHandle = mountTriggers({
    ...pageHost,
    highlight: (items) => {
      highlighted = items;
      overlayDirty = true;
    },
  });
  const drawPage = (): void => {
    preview?.stop();
    if (tab === 'map') {
      page.hidden = true;
      return;
    }
    page.hidden = false;
    page.classList.toggle('docked', tab === 'triggers');
    if (tab === 'triggers' || tab === 'strings') {
      pageHandle?.dispose();
      pageHandle = tab === 'triggers' ? triggers : mountStrings(pageHost);
      pageHandle.render();
      return;
    }
    if (tab === 'rules') {
      drawRulesTab(page, rulesHost, classDesigner);
      return;
    }
    if (tab !== 'briefing') {
      page.innerHTML = `<div class="le-panel"><h3>${TABS.find((t) => t[0] === tab)![1]}</h3><p class="muted">${esc(NOT_BUILT[tab] ?? '')}</p></div>`;
      return;
    }
    const { briefing } = session.doc.meta;
    page.innerHTML = `<div class="le-panel">
      <h3>Briefing</h3>
      <label class="block">Level name<input id="le-b-name" maxlength="60" value="${esc(session.doc.meta.name)}" /></label>
      <label class="block">Briefing title<input id="le-b-title" maxlength="80" value="${esc(briefing.title)}" /></label>
      <label class="block">Description (static text on the campaign menu)<input id="le-b-desc" maxlength="300" value="${esc(session.doc.meta.description ?? "")}" /></label>
      <label class="block">Story <small class="muted">typed out before the mission: <code>[wait 2s]</code> <code>[play ui.confirm]</code> <code>[[</code> = literal bracket; blank line = new paragraph; <code>[wait]</code> also starts a new paragraph. Type <code>[</code> for suggestions.</small><textarea id="le-b-story" rows="8">${esc(textOfParagraphs(briefing.story))}</textarea></label>
      <p class="muted" id="le-b-problems"></p>
      <div class="le-row"><button id="le-b-preview" data-sound="menu.click">Preview briefing</button><button id="le-b-npc" data-sound="menu.click" title="Dev: adds a sample conversation with and without portraits to the story, to try the NPC briefing">Insert NPC sample</button></div>
      <label class="block">Objectives (one per line)<textarea id="le-b-objectives" rows="4">${esc(textOfLines(briefing.objectives))}</textarea></label>
      <label class="block">Tips (one per line)<textarea id="le-b-tips" rows="4">${esc(textOfLines(briefing.tips))}</textarea></label>
    </div>`;
    const v = (id: string) => page.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!.value;
    const apply = () => {
      preview?.stop();
      commit(withBriefing(session.doc, v('le-b-name').trim() || 'Untitled level', { title: v('le-b-title').trim(), story: paragraphsOf(v('le-b-story')), objectives: linesOf(v('le-b-objectives')), tips: linesOf(v('le-b-tips')) }, v('le-b-desc').trim()));
    };
    page.querySelectorAll('input, textarea').forEach((e) => e.addEventListener('change', apply));

    // Preview: plays the story as the campaign menu will, from the text as typed (not yet applied), always
    // animated (Reduce motion does not apply: the point is to test timings). It sits in a fixed-size modal that
    // scrolls as the text types in; Continue (the in-game "Begin mission" button) just closes it.
    const problems = q('le-b-problems');
    richStoryEditor(q<HTMLTextAreaElement>('le-b-story'), { soundTags: () => sound.tags(), speakers: () => speakerNames(session.doc) });
    q('le-b-npc').onclick = () => {
      const area = q<HTMLTextAreaElement>('le-b-story');
      area.value = `${area.value.trimEnd()}${area.value.trim() ? '\n\n' : ''}${NPC_SAMPLE}`;
      area.dispatchEvent(new Event('input', { bubbles: true }));
      area.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const check = () => (problems.textContent = parseBriefingScript(paragraphsOf(v('le-b-story'))).problems.join(' '));
    check();
    page.querySelector('#le-b-story')!.addEventListener('input', check);
    q('le-b-preview').onclick = () => {
      const modal = document.createElement('div');
      modal.className = 'le-modal';
      modal.innerHTML = `<div class="le-brief-modal" role="dialog" aria-modal="true" aria-label="Briefing preview">
        <h4>${esc(v('le-b-title').trim() || 'Briefing')}</h4>
        <div class="le-brief-scroll" tabindex="0"><div class="campaign-story briefing-text le-brief-text" title="Click to skip the typing"></div><div class="le-brief-after" hidden></div></div>
        <div class="le-row"><button class="primary" data-sound="ui.confirm">Continue</button></div>
      </div>`;
      const scroll = modal.querySelector<HTMLElement>('.le-brief-scroll')!;
      const text = modal.querySelector<HTMLElement>('.le-brief-text')!;
      const after = modal.querySelector<HTMLElement>('.le-brief-after')!;
      const list = (title: string, items: string[]) => (items.length ? `<h3>${title}</h3><ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '');
      const close = (): void => {
        window.removeEventListener('keydown', onKey, true);
        preview?.stop();
        modal.remove();
      };
      const onKey = (ev: KeyboardEvent): void => {
        if (ev.key !== 'Escape') return;
        ev.stopPropagation();
        close();
      };
      window.addEventListener('keydown', onKey, true);
      modal.querySelector<HTMLButtonElement>('button')!.onclick = close;
      text.onclick = () => preview?.skip();
      root.appendChild(modal);
      // Follow the typing while the reader is at the bottom; once they scroll up to re-read, leave them be.
      const atBottom = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 24;
      preview?.stop();
      preview = playBriefing(text, paragraphsOf(v('le-b-story')), {
        instant: false,
        speakers: session.doc.speakers,
        portraitUrl: (ref) => portraitUrl(ref, apiBase, serverId ? splitRef(serverId)?.campaign : undefined),
        onProgress: () => {
          if (atBottom()) scroll.scrollTop = scroll.scrollHeight;
        },
        onDone: () => {
          after.innerHTML = list('Objectives', linesOf(v('le-b-objectives'))) + list('Tips', linesOf(v('le-b-tips')));
          after.hidden = !after.innerHTML;
        },
      });
      modal.querySelector<HTMLElement>('button')!.focus();
    };
  };

  const nameInput = q<HTMLInputElement>('le-name');
  nameInput.onchange = () => commit(withBriefing(session.doc, nameInput.value.trim() || 'Untitled level', session.doc.meta.briefing));

  const setTab = (t: TabId): void => {
    if (t === tab) return;
    if (stroke) cancelStroke();
    tools.escape();
    pageHandle?.dispose();
    pageHandle = undefined;
    page.classList.remove('docked');
    tab = t;
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    drawPage();
    overlayDirty = true;
  };
  root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => (b.onclick = () => setTab(b.dataset.tab as TabId)));
  root.querySelector('.le-tabs')!.addEventListener('keydown', (ev) => {
    const e = ev as KeyboardEvent;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = TABS.findIndex((t) => t[0] === tab) + (e.key === 'ArrowRight' ? 1 : -1);
    const next = TABS[(i + TABS.length) % TABS.length][0];
    setTab(next);
    q(`le-tab-${next}`).focus();
  });

  // --- refresh ---------------------------------------------------------------------------
  const refresh = (): void => {
    q<HTMLButtonElement>('le-undo').disabled = !session.history.canUndo;
    q<HTMLButtonElement>('le-redo').disabled = !session.history.canRedo;
    q('le-dirty').hidden = !session.dirty;
    q('le-where').hidden = !serverId;
    q('le-where').textContent = serverId ?? '';
    if (document.activeElement !== nameInput) nameInput.value = session.doc.meta.name;
    if (document.activeElement !== wInput && document.activeElement !== hInput) {
      wInput.value = String(session.doc.terrain.width);
      hInput.value = String(session.doc.terrain.height);
    }
    tools.setDoc(session.doc);
    if (!factionOf(session.doc, tools.owner)) tools.setOwner(1);
    drawOwnerStrip(palette.querySelector<HTMLElement>('#le-owners')!, session.doc, tools.owner, setOwner);
    drawInspector();
    drawProblems();
    syncClassPalette(session.doc);
    if ((tab === 'briefing' || tab === 'rules') && !page.contains(document.activeElement)) drawPage();
    pageHandle?.sync();
    overlayDirty = true;
  };

  // --- files -----------------------------------------------------------------------------
  const load = (doc: Parameters<EditorSession['replace']>[0], warnings: string[], id?: string, from?: string): void => {
    clearDraft(undefined, slotNow()); // the document being left was discarded or saved
    session = new EditorSession(doc);
    tools.reset();
    picking = undefined;
    fileId = id;
    serverId = from;
    fileWarnings = warnings;
    changed(true);
    if (!from) clearDraft();
    void syncCampaign();
  };

  /** Tells the script checker which campaign the level belongs to (its levels become the L_ constants of `next(...)`); read from campaign.json. */
  const syncCampaign = async (): Promise<void> => {
    const asked = serverId;
    const at = asked ? splitRef(asked) : undefined;
    let context: { level: string; levels: string[] } | undefined;
    if (at) {
      try {
        const json = parseCampaignText((await server.readCampaign(at.campaign)).text);
        if (json) context = { level: at.level, levels: json.maps };
      } catch {
        // No campaign information: next(L_...) then reports an unknown name, which is true as far as the editor can tell.
      }
    }
    if (asked !== serverId) return;
    setCampaignContext(context);
    refresh();
  };

  /**
   * Offers the slot's autosaved draft, if there is one worth offering (see `draftChoice` in draft.ts): the file the editor loaded is `loaded`
   * (undefined for a level with no file). A restored draft of a server level keeps the hash it began from, so Save reports a newer file.
   */
  const offerDraft = async (slot: string, loaded?: { text: string; hash: string }): Promise<void> => {
    const draft = loadDraft(undefined, slot);
    if (!draft) return;
    const base = loadDraftBase(undefined, slot);
    const verdict = draftChoice(serialiseLevel(draft), base, loaded);
    if (verdict === 'none') return clearDraft(undefined, slot);
    const warn = verdict === 'stale' ? '<p><b>The saved file has changed since this draft was started</b> (another tab, or someone editing the file). If you restore it, Save will ask before replacing their version.</p>' : '';
    const choice = await ask(`<p>An unsaved draft of "${esc(draft.meta.name)}" (${draft.terrain.width} × ${draft.terrain.height}) was found from an earlier session${slot ? ` for ${esc(slot)}` : ''}. Restore it?</p>${warn}`, [{ id: 'restore', label: 'Restore draft', primary: true }, { id: 'discard', label: slot ? 'Use the saved file' : 'Start fresh' }]);
    if (choice === 'restore') {
      session = new EditorSession(draft, loaded?.text ?? '');
      if (slot && loaded) server.rebase(slot, base);
      changed(true);
    } else clearDraft(undefined, slot);
  };

  /** Opens `campaign/level` from the campaigns folder, then offers its draft. */
  const openFromServer = async (ref: string): Promise<void> => {
    const opened = await server.open(ref);
    load(opened.doc, opened.warnings, undefined, ref);
    notice(opened.warnings.length ? `Opened ${ref}. The parser said:\n${opened.warnings.join('\n')}` : `Opened ${ref}.`, opened.warnings.length === 0);
    await offerDraft(ref, { text: serialiseLevel(opened.doc), hash: server.hashOf(ref) ?? '' });
  };

  const afterSave = (ref: string, what: string): void => {
    serverId = ref;
    void syncCampaign();
    fileId = undefined;
    session.markSaved();
    clearDraft();
    clearDraft(undefined, ref);
    refresh();
    const errors = problems().filter((p) => p.level === 'error').length;
    notice(errors ? `${what}, but the level has problems (see the list on the right).` : `${what}.`, errors === 0);
  };

  const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

  /** The file changed on the server since it was opened: never overwrite without asking. */
  const resolveConflict = async (ref: string, conflict: SaveConflict): Promise<void> => {
    const gone = conflict.currentHash === null;
    const choice = await ask(
      `<h3>The saved file has changed</h3><p>${gone ? `<b>${esc(ref)}</b> is no longer in the campaigns folder.` : `<b>${esc(ref)}</b> was changed on the server since you opened it (another tab, or someone editing the file).`} Your edits here are still in the editor.</p>`,
      [...(gone ? [] : [{ id: 'theirs', label: 'Reload theirs (discard my edits)' }, { id: 'mine', label: 'Overwrite with mine' }]), { id: 'cancel', label: 'Cancel', primary: true }],
    );
    try {
      if (choice === 'theirs') {
        const opened = await server.open(ref);
        load(opened.doc, opened.warnings, undefined, ref);
        notice(`Reloaded ${ref} from the server.`, true);
      } else if (choice === 'mine' && conflict.currentHash !== null) {
        await server.overwrite(ref, session.doc, conflict.currentHash);
        afterSave(ref, `Saved ${ref}, replacing the version on the server`);
      }
    } catch (err) {
      if (err instanceof SaveConflict) notice('The file changed again while you were deciding. Save again to see what is there now.');
      else notice(messageOf(err));
    }
  };

  /** Save (Ctrl+S): over the server level this document came from, else Save as. */
  const saveToServer = async (): Promise<void> => {
    flushPages();
    if (!serverId) return saveAsServer();
    try {
      await server.save(serverId, session.doc);
      afterSave(serverId, `Saved ${serverId}`);
    } catch (err) {
      if (err instanceof SaveConflict) await resolveConflict(serverId, err);
      else notice(messageOf(err));
    }
  };

  /** Save as: choose a campaign and a new level id (checked against the id rule and the campaign's existing levels). */
  const saveAsServer = async (): Promise<void> => {
    flushPages();
    let campaigns;
    try {
      campaigns = await server.campaigns();
    } catch (err) {
      return notice(messageOf(err));
    }
    if (!campaigns.length) return notice('There are no campaigns yet. Use New campaign… first.');
    let campaign = serverId ? (splitRef(serverId)?.campaign ?? campaigns[0].id) : campaigns[0].id;
    let level = serverId ? '' : levelIdFromName(session.doc.meta.name);
    let problem = '';
    for (;;) {
      const choice = await ask(
        `<h3>Save as</h3>
         <div class="le-row"><label>Campaign <select id="le-sa-c">${campaigns.map((c) => `<option value="${esc(c.id)}"${c.id === campaign ? ' selected' : ''}>${esc(c.name)} (${esc(c.id)})</option>`).join('')}</select></label></div>
         <div class="le-row"><label>Level id <input id="le-sa-l" maxlength="40" value="${esc(level)}" spellcheck="false" /></label></div>
         <p class="le-hint">Saved as campaigns/&lt;campaign&gt;/maps/&lt;level id&gt;.json and added to the campaign's list.</p>${problem ? `<p class="le-badtext">${esc(problem)}</p>` : ''}`,
        [{ id: 'ok', label: 'Save', primary: true }, { id: 'cancel', label: 'Cancel' }],
        (box) => {
          const read = () => {
            campaign = box.querySelector<HTMLSelectElement>('#le-sa-c')!.value;
            level = box.querySelector<HTMLInputElement>('#le-sa-l')!.value.trim();
          };
          box.addEventListener('input', read);
          box.addEventListener('change', read);
        },
      );
      if (choice !== 'ok') return;
      problem = validateNewLevelId(level, campaigns.find((c) => c.id === campaign)?.levels.map((l) => l.id) ?? []) ?? '';
      if (problem) continue;
      try {
        await server.saveNew(campaign, level, session.doc);
        return afterSave(`${campaign}/${level}`, `Saved as ${campaign}/${level}`);
      } catch (err) {
        if (err instanceof SaveConflict) problem = `There is already a level "${level}" in that campaign.`;
        else return notice(messageOf(err));
      }
    }
  };

  /** Open…: every campaign's levels from the server. */
  const openServerList = async (): Promise<void> => {
    if (!(await canDiscard())) return;
    let campaigns;
    try {
      campaigns = await server.campaigns();
    } catch (err) {
      return notice(messageOf(err));
    }
    const html = campaigns.length
      ? campaigns
          .map(
            (c) =>
              `<h4>${esc(c.name)} <small>${esc(c.id)}</small></h4>` +
              (c.levels.filter((l) => l.exists).map((l) => `<button data-id="open:${esc(c.id)}/${esc(l.id)}" class="le-wide">${esc(l.name ?? l.id)} <small>${esc(l.id)}${l.listed ? '' : ' · not in campaign.json'}</small></button>`).join('') || '<p class="le-hint">No levels yet.</p>'),
          )
          .join('')
      : '<p>There are no campaigns yet. Use New campaign… first.</p>';
    const choice = await ask(`<h3>Open a level</h3><div class="le-list">${html}</div>`, [{ id: 'cancel', label: 'Cancel' }]);
    if (!choice.startsWith('open:')) return;
    try {
      await openFromServer(choice.slice(5));
    } catch (err) {
      notice(messageOf(err));
    }
  };

  /** New campaign…: a folder with a campaign.json (id, name, summary). */
  const newCampaign = async (): Promise<void> => {
    let id = '';
    let name = '';
    let summary = '';
    let problem = '';
    for (;;) {
      const choice = await ask(
        `<h3>New campaign</h3>
         <div class="le-row"><label>Id <input id="le-nc-i" maxlength="40" value="${esc(id)}" spellcheck="false" /></label><label>Name <input id="le-nc-n" maxlength="60" value="${esc(name)}" /></label></div>
         <div class="le-row"><label>Summary <input id="le-nc-s" maxlength="200" value="${esc(summary)}" /></label></div>${problem ? `<p class="le-badtext">${esc(problem)}</p>` : ''}`,
        [{ id: 'ok', label: 'Create', primary: true }, { id: 'cancel', label: 'Cancel' }],
        (box) => {
          const read = () => {
            id = box.querySelector<HTMLInputElement>('#le-nc-i')!.value.trim();
            name = box.querySelector<HTMLInputElement>('#le-nc-n')!.value.trim();
            summary = box.querySelector<HTMLInputElement>('#le-nc-s')!.value.trim();
          };
          box.addEventListener('input', read);
        },
      );
      if (choice !== 'ok') return;
      if (!isLevelId(id)) problem = 'A campaign id uses letters, digits, - and _ (up to 40).';
      else if (!name) problem = 'Give the campaign a name.';
      else {
        try {
          await server.createCampaign(id, name, summary);
          return notice(`Made the campaign ${id}. Save a level into it with Save as….`, true);
        } catch (err) {
          problem = messageOf(err);
        }
      }
    }
  };

  /** Test: the document as it is in memory goes to the server and plays in a new tab; this tab keeps the document. The tab is opened first, inside the click, so the browser does not take it for a pop-up. */
  // The marker list follows the document each time the options open.
  q('le-testopts').addEventListener('toggle', () => {
    const pick = q('le-test-marker') as HTMLSelectElement;
    const keep = pick.value;
    pick.replaceChildren(new Option("the level's start", ''), ...session.doc.markers.map((m) => new Option(m.name, m.name)));
    if (session.doc.markers.some((m) => m.name === keep)) pick.value = keep;
  });
  q('le-test').onclick = () => {
    flushPages();
    const tab = window.open('', '_blank');
    server
      .playTest(session.doc, serverId)
      .then((id) => {
        const params = new URLSearchParams({ mode: 'campaign', test: id });
        if ((q('le-test-fog') as HTMLInputElement).checked) params.set('fog', 'off');
        const at = (q('le-test-marker') as HTMLSelectElement).value;
        if (at) params.set('marker', at);
        const ff = Math.trunc((q('le-test-ff') as HTMLInputElement).valueAsNumber);
        if (ff > 0) params.set('ff', String(Math.min(1800, ff)));
        const url = `${location.pathname}?${params}`;
        if (tab) tab.location.href = url;
        else notice('The browser blocked the new tab. Allow pop-ups for this page and press Test again.');
      })
      .catch((err: unknown) => {
        tab?.close();
        notice(messageOf(err));
      });
  };
  q('le-save').onclick = () => void saveToServer();
  q('le-saveas').onclick = () => void saveAsServer();
  q('le-server-open').onclick = () => void openServerList();
  q('le-newcampaign').onclick = () => void newCampaign();
  q('le-campaigns').onclick = () =>
    void openCampaignPane(
      {
        root,
        server,
        ask,
        notice,
        newCampaign,
        soundTags: () => sound.tags(),
        openLevel: async (ref) => {
          if (!(await canDiscard())) return false;
          try {
            await openFromServer(ref);
            return true;
          } catch (err) {
            notice(messageOf(err));
            return false;
          }
        },
      },
      serverId ? splitRef(serverId)?.campaign : undefined,
    );

  q('le-new').onclick = async () => {
    if (!(await canDiscard())) return;
    let values = { w: 64, h: 64, layout: '', seed: 1 };
    const choice = await ask(
      `<h3>New level</h3>
       <div class="le-row"><label>Width <input id="le-nw" type="number" min="24" max="192" value="64" /></label><label>Height <input id="le-nh" type="number" min="24" max="192" value="64" /></label></div>
       <div class="le-row"><label>Layout <select id="le-nl"><option value="">Blank</option>${LAYOUTS.map((l) => `<option value="${l.id}">${l.label}</option>`).join('')}</select></label>
       <label>Seed <input id="le-ns" type="number" value="1" /></label></div>`,
      [{ id: 'ok', label: 'Create', primary: true }, { id: 'cancel', label: 'Cancel' }],
      (box) => {
        const read = () => (values = { w: Number(box.querySelector<HTMLInputElement>('#le-nw')!.value), h: Number(box.querySelector<HTMLInputElement>('#le-nh')!.value), layout: box.querySelector<HTMLSelectElement>('#le-nl')!.value, seed: Number(box.querySelector<HTMLInputElement>('#le-ns')!.value) || 1 });
        box.addEventListener('input', read);
        box.addEventListener('change', read);
      },
    );
    if (choice !== 'ok') return;
    let doc = newLevel(values.w, values.h);
    if (values.layout) doc = generateLevel(doc, values.layout as TerrainLayout, values.seed);
    load(doc, []);
  };

  const fileInput = q<HTMLInputElement>('le-file');
  q('le-open').onclick = async () => {
    if (await canDiscard()) fileInput.click();
  };
  fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const opened = await store.openText(file.name, await file.text());
      load(opened.doc, opened.warnings, opened.ref.id);
      notice(opened.warnings.length ? `Opened ${file.name}. The parser said:\n${opened.warnings.join('\n')}` : `Opened ${file.name}.`, opened.warnings.length === 0);
    } catch (err) {
      notice(err instanceof Error ? err.message : String(err));
    }
  };

  q('le-download').onclick = async () => {
    flushPages();
    const list = problems().filter((p) => p.level === 'error');
    try {
      await (fileId ? store.save(fileId, session.doc) : store.create(session.doc).then((ref) => void (fileId = ref.id)));
      if (!serverId) {
        session.markSaved(); // a download is the only copy of a level with no server file; for a server level, Save is what counts
        clearDraft();
      }
      refresh();
      notice(list.length ? 'Downloaded, but the level has problems (see the list on the right).' : 'Downloaded.', list.length === 0);
    } catch (err) {
      notice(err instanceof Error ? err.message : String(err));
    }
  };

  q('le-undo').onclick = () => undoRedo(false);
  q('le-redo').onclick = () => undoRedo(true);

  // --- leaving ---------------------------------------------------------------------------
  const beforeUnload = (ev: BeforeUnloadEvent): void => {
    if (!session.dirty) return;
    keepDraft();
    ev.preventDefault();
    ev.returnValue = '';
  };
  window.addEventListener('beforeunload', beforeUnload);
  q('le-back').onclick = async () => {
    if (!(await canDiscard())) return;
    if (!session.dirty) clearDraft(undefined, slotNow());
    window.removeEventListener('beforeunload', beforeUnload);
    handle.dispose();
    location.href = location.pathname;
  };

  // --- map pointer -----------------------------------------------------------------------
  const tileAt = (ev: PointerEvent | MouseEvent): { x: number; y: number } => {
    const r = mapHost.getBoundingClientRect();
    const p = renderer.screenToTile(ev.clientX - r.left, ev.clientY - r.top);
    return { x: Math.floor(p.x), y: Math.floor(p.y) };
  };
  const inMap = (x: number, y: number) => x >= 0 && y >= 0 && x < state.terrain.width && y < state.terrain.height;
  const brushNow = (): TerrainBrush => ({ tool, elevation: kind.elevation ?? 0, size, mirror, feather });

  const cancelStroke = (): void => {
    stroke = null;
    rebuild(false); // puts back what the stroke patched
  };

  const modsOf = (ev: MouseEvent) => ({ alt: ev.altKey, shift: ev.shiftKey, ctrl: ev.ctrlKey || ev.metaKey });
  const selectionChanged = (): void => {
    drawSelection(q('le-selection'), host);
    overlayDirty = true;
  };
  /** The next map click sets a faction's start (or a bot's home): applies it. */
  const applyPick = (t: { x: number; y: number }): void => {
    const target = picking!;
    picking = undefined;
    if (!inMap(t.x, t.y)) return drawInspector();
    const doc = session.doc;
    const f = factionOf(doc, target >= 0 ? target : -1 - target);
    const r = target >= 0 ? editFaction(doc, target, { start: { type: f && f.start.type !== 'none' ? f.start.type : 'drop', x: t.x, y: t.y } }) : editFaction(doc, -1 - target, { bot: { home: { x: t.x, y: t.y } } });
    if (r.error) notice(r.error);
    else commit(r.doc);
    drawInspector();
  };
  const objectDown = (ev: PointerEvent): void => {
    const t = tileAt(ev);
    if (picking !== undefined) return applyPick(t);
    if (!inMap(t.x, t.y)) return;
    mapHost.setPointerCapture(ev.pointerId);
    const next = tools.down(session.doc, t.x, t.y, modsOf(ev));
    if (next !== session.doc) commit(next);
    selectionChanged();
  };
  const objectEscape = (): boolean => {
    if (picking !== undefined) {
      picking = undefined;
      drawInspector();
      return true;
    }
    if (!tools.escape()) return false;
    syncPalette();
    drawInspector();
    return true;
  };
  /** On the Triggers tab a click on the map puts the name of what is under it into the script. */
  const pickConstant = (ev: PointerEvent): void => {
    const t = tileAt(ev);
    const item = itemAt(session.doc, t.x, t.y);
    const name = item ? constantOfItem(session.doc, item) : undefined;
    if (!name) return notice(item ? 'Only regions, markers, paths and units or buildings with a name can be used in a script. Give it a name on the Map tab.' : 'Click a region, marker, path or named unit to put its name in the script.');
    if (!triggers.insert(name)) notice('Switch to the Text view to insert names.');
  };
  mapHost.addEventListener('dblclick', () => {
    if (tab === 'map' && tools.mode === 'path') commit(tools.finishPath(session.doc));
    selectionChanged();
  });
  mapHost.addEventListener('contextmenu', (ev) => ev.preventDefault());
  mapHost.addEventListener('pointerdown', (ev) => {
    if (tab !== 'map' && tab !== 'triggers') return;
    const pan = ev.button === 1 || (ev.button === 0 && spaceHeld);
    if (pan) {
      ev.preventDefault();
      panning = { x: ev.clientX, y: ev.clientY };
      mapHost.classList.add('panning');
      mapHost.setPointerCapture(ev.pointerId);
      return;
    }
    if (ev.button !== 0) return;
    if (tab === 'triggers') return pickConstant(ev);
    if (tools.mode !== 'terrain') return objectDown(ev);
    const t = tileAt(ev);
    if (!inMap(t.x, t.y)) return;
    mapHost.setPointerCapture(ev.pointerId);
    stroke = new TerrainStroke(session.doc, brushNow());
    cells.length = 0;
    stroke.down(t.x, t.y, cells);
    patch();
    overlayDirty = true;
  });
  mapHost.addEventListener('pointermove', (ev) => {
    if (panning) {
      renderer.panBy(ev.clientX - panning.x, ev.clientY - panning.y);
      panning = { x: ev.clientX, y: ev.clientY };
    }
    const t = tileAt(ev);
    if (!hover || hover.x !== t.x || hover.y !== t.y) {
      hover = t;
      overlayDirty = true;
      if (tools.mode !== 'terrain') tools.move(t.x, t.y);
      const e = inMap(t.x, t.y) ? state.terrain.elevationAt(t.x, t.y) : undefined;
      status.textContent = e === undefined ? '' : `${t.x}, ${t.y}  ·  ${e > 0 ? `rock ${e}` : e < 0 ? `liquid depth ${-e}` : 'ground'}  ·  ${sizeOf().replace('x', ' × ')}`;
      if (stroke) {
        cells.length = 0;
        stroke.move(t.x, t.y, cells);
        patch();
      }
    }
  });
  const endPointer = (ev: PointerEvent): void => {
    if (mapHost.hasPointerCapture(ev.pointerId)) mapHost.releasePointerCapture(ev.pointerId);
    if (panning) {
      panning = null;
      mapHost.classList.remove('panning');
      return;
    }
    if (tools.drag) {
      const at = tileAt(ev);
      const next = tools.up(session.doc, at.x, at.y, modsOf(ev));
      if (next !== session.doc) commit(next);
      selectionChanged();
      return;
    }
    if (!stroke) return;
    const t = tileAt(ev);
    cells.length = 0;
    stroke.up(t.x, t.y, cells);
    const next = stroke.finish();
    stroke = null;
    if (next !== session.doc) commit(next);
    else rebuild(false);
  };
  mapHost.addEventListener('pointerup', endPointer);
  mapHost.addEventListener('pointercancel', (ev) => {
    if (mapHost.hasPointerCapture(ev.pointerId)) mapHost.releasePointerCapture(ev.pointerId);
    panning = null;
    mapHost.classList.remove('panning');
    if (tools.drag) tools.escape();
    if (stroke) cancelStroke();
  });
  mapHost.addEventListener('pointerleave', () => {
    hover = null;
    overlayDirty = true;
  });
  mapHost.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      const r = mapHost.getBoundingClientRect();
      const lines = ev.deltaMode === 1 ? 16 : 1;
      renderer.zoomAt(ev.clientX - r.left, ev.clientY - r.top, Math.min(2, Math.max(0.5, Math.exp(-ev.deltaY * lines * 0.0015))));
    },
    { passive: false },
  );

  // --- keyboard --------------------------------------------------------------------------
  let lastNudge = -1e9;
  const onKeyDown = (ev: KeyboardEvent): void => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault(); // never the browser's own save-page, even in a text field
      if (!root.querySelector('.le-modal')) void (ev.shiftKey ? saveAsServer() : saveToServer());
      return;
    }
    if (typing(ev.target)) return;
    const key = ev.key.toLowerCase();
    if (ev.ctrlKey || ev.metaKey) {
      if (key === 'z') undoRedo(ev.shiftKey);
      else if (key === 'y') undoRedo(true);
      else if (key === 'c' && tab === 'map') tools.copy(session.doc);
      else if (key === 'v' && tab === 'map') {
        commit(tools.paste(session.doc));
        selectionChanged();
      }
      else return;
      ev.preventDefault();
      return;
    }
    if (ev.altKey) return;
    if (ev.key === ' ') {
      ev.preventDefault();
      spaceHeld = true;
      mapHost.classList.add('space');
    } else if (ev.key === 'Escape' && stroke) cancelStroke();
    else if (tab !== 'map') return;
    else if (ev.key === 'Escape') objectEscape();
    else if ((ev.key === 'Delete' || ev.key === 'Backspace') && tools.mode !== 'terrain') {
      commit(tools.deleteSelection(session.doc));
      selectionChanged();
    } else if (ev.key === 'Enter' && tools.mode === 'path') {
      commit(tools.finishPath(session.doc));
      selectionChanged();
    } else if (ev.key.startsWith('Arrow') && tools.mode === 'select' && tools.selection.length) {
      // Nudge the selection (Shift: 5 tiles). Presses within a short burst share one undo step.
      ev.preventDefault();
      const n = ev.shiftKey ? 5 : 1;
      const dx = ev.key === 'ArrowLeft' ? -n : ev.key === 'ArrowRight' ? n : 0;
      const dy = ev.key === 'ArrowUp' ? -n : ev.key === 'ArrowDown' ? n : 0;
      const next = tools.nudge(session.doc, dx, dy);
      const now = performance.now();
      if (session.commitBurst(followRenames(session.doc, next), now - lastNudge < 800)) changed(false);
      lastNudge = now;
      selectionChanged();
    } else if (key === 'v') {
      tools.setMode('select');
      syncPalette();
      drawInspector();
    }
    else if (key === 'b') selectTool('brush');
    else if (key === 'e') selectTool('eraser');
    else if (key === 'f') selectTool('fill');
    else if (key === 'r') selectTool('rect');
    else if (ev.key === '[' || ev.key === ']') {
      size = Math.max(1, Math.min(MAX_BRUSH + 1, size + (ev.key === ']' ? 1 : -1)));
      q<HTMLInputElement>('le-size').value = String(size);
      q('le-size-n').textContent = String(size);
      overlayDirty = true;
    } else if (ev.key === 'Home') renderer.resetView();
  };
  const onKeyUp = (ev: KeyboardEvent): void => {
    if (ev.key !== ' ') return;
    if (spaceHeld) ev.preventDefault();
    spaceHeld = false;
    mapHost.classList.remove('space');
  };
  const onBlur = (): void => {
    spaceHeld = false;
    mapHost.classList.remove('space');
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  // --- overlay: brush footprint, rectangle, start markers --------------------------------
  const boxPath = (b: { x: number; y: number; w: number; h: number }, o: { x: number; y: number }, s: number, dx = 0, dy = 0): void => octx!.rect(o.x + (b.x + dx) * s, o.y + (b.y + dy) * s, b.w * s, b.h * s);
  /** Placed things' faction colour dots, regions, markers, paths, selection, and the drag in progress. */
  const drawObjects = (o: { x: number; y: number }, s: number): void => {
    const c = octx!;
    const doc = session.doc;
    c.font = '11px sans-serif';
    c.lineWidth = 1;
    for (const ob of doc.objects) {
      if (ob.type !== 'unit' || !tools.layers.objects) continue;
      const f = factionOf(doc, ob.owner);
      if (!f) continue;
      c.fillStyle = hexOfColour(f.colour);
      c.fillRect(o.x + ob.x * s, o.y + ob.y * s, Math.max(3, s * 0.3), Math.max(3, s * 0.3));
    }
    if (tools.layers.regions)
      for (const r of doc.regions) {
        c.fillStyle = 'rgba(63,185,122,0.12)';
        c.strokeStyle = 'rgba(63,185,122,0.9)';
        c.fillRect(o.x + r.x * s, o.y + r.y * s, r.w * s, r.h * s);
        c.strokeRect(o.x + r.x * s + 0.5, o.y + r.y * s + 0.5, r.w * s - 1, r.h * s - 1);
        c.fillStyle = '#7ee0a8';
        c.fillText(r.name, o.x + r.x * s + 3, o.y + r.y * s + 12);
      }
    if (tools.layers.markers)
      for (const m of doc.markers) {
        const cx = o.x + (m.x + 0.5) * s;
        const cy = o.y + (m.y + 0.5) * s;
        const r = Math.max(5, s * 0.45);
        c.fillStyle = 'rgba(224,179,65,0.35)';
        c.strokeStyle = '#e0b341';
        c.beginPath();
        c.moveTo(cx, cy - r);
        c.lineTo(cx + r, cy);
        c.lineTo(cx, cy + r);
        c.lineTo(cx - r, cy);
        c.closePath();
        c.fill();
        c.stroke();
        c.fillStyle = '#f2d27a';
        c.fillText(m.name, cx + r + 3, cy + 4);
      }
    const line = (pts: readonly { x: number; y: number }[], tail?: { x: number; y: number } | null): void => {
      c.beginPath();
      pts.forEach((p, i) => (i ? c.lineTo(o.x + (p.x + 0.5) * s, o.y + (p.y + 0.5) * s) : c.moveTo(o.x + (p.x + 0.5) * s, o.y + (p.y + 0.5) * s)));
      if (tail) c.lineTo(o.x + (tail.x + 0.5) * s, o.y + (tail.y + 0.5) * s);
      c.stroke();
      for (const p of pts) c.fillRect(o.x + (p.x + 0.5) * s - 3, o.y + (p.y + 0.5) * s - 3, 6, 6);
    };
    c.fillStyle = c.strokeStyle = '#c77dff';
    if (tools.layers.paths)
      for (const p of doc.paths) {
        line(p.points);
        c.fillText(p.name, o.x + (p.points[0].x + 0.5) * s + 6, o.y + (p.points[0].y + 0.5) * s - 6);
      }
    if (tools.pathPoints.length) line(tools.pathPoints, hover);
    // Selection.
    c.strokeStyle = '#ffffff';
    c.setLineDash([4, 3]);
    c.beginPath();
    for (const it of tools.selection) {
      const b = itemBox(doc, it);
      if (b) boxPath(b, o, s);
    }
    c.stroke();
    c.setLineDash([]);
    // Handles of a lone selected region (edges and corners), drawn at the corners and edge middles.
    const only = tools.selection.length === 1 ? tools.selection[0] : undefined;
    const rg = only?.kind === 'region' ? doc.regions[only.i] : undefined;
    if (rg && rg.w >= MIN_HANDLE_SIZE && rg.h >= MIN_HANDLE_SIZE) {
      c.fillStyle = '#ffffff';
      for (const hx of [0, 0.5, 1]) for (const hy of [0, 0.5, 1]) if (hx !== 0.5 || hy !== 0.5) c.fillRect(o.x + (rg.x + hx * rg.w) * s - 3, o.y + (rg.y + hy * rg.h) * s - 3, 6, 6);
    }
    const d = tools.drag;
    if (d?.t === 'resize' || d?.t === 'point') {
      // Handle drags: the result is previewed as the selection outline in the colour of its kind.
      const after = tools.handlePreview(doc);
      c.strokeStyle = after === doc ? 'rgba(255,80,70,0.95)' : '#ffd24a';
      c.fillStyle = 'rgba(255,210,74,0.18)';
      c.setLineDash([]);
      c.beginPath();
      const b = itemBox(after, d.t === 'resize' ? { kind: 'region', i: d.i } : { kind: 'path', i: d.i });
      if (b) boxPath(b, o, s);
      c.fill();
      c.stroke();
    } else if (d?.t === 'move' && (tools.dx || tools.dy)) {
      const ok = tools.ghostOk;
      c.fillStyle = ok ? 'rgba(78,161,255,0.28)' : 'rgba(255,80,70,0.38)';
      c.strokeStyle = ok ? 'rgba(78,161,255,0.95)' : 'rgba(255,80,70,0.95)';
      c.beginPath();
      for (const it of d.items) {
        const b = itemBox(doc, it);
        if (b) boxPath(b, o, s, tools.dx, tools.dy);
      }
      c.fill();
      c.stroke();
    } else if ((d?.t === 'box' || d?.t === 'region') && hover) {
      const b = { x: Math.min(d.ax, hover.x), y: Math.min(d.ay, hover.y), w: Math.abs(d.ax - hover.x) + 1, h: Math.abs(d.ay - hover.y) + 1 };
      c.fillStyle = d.t === 'region' ? 'rgba(63,185,122,0.2)' : 'rgba(78,161,255,0.12)';
      c.strokeStyle = d.t === 'region' ? '#3fb97a' : '#4ea1ff';
      c.beginPath();
      boxPath(b, o, s);
      c.fill();
      c.stroke();
    }
  };
  /** The place tool's ghost under the pointer: blue where it fits, red where it does not. */
  const drawGhost = (o: { x: number; y: number }, s: number): void => {
    if (tools.mode !== 'place' || !hover || tab !== 'map') return;
    const g = tools.ghostSize;
    const ok = tools.ghostOk;
    octx!.fillStyle = ok ? 'rgba(78,161,255,0.28)' : 'rgba(255,80,70,0.38)';
    octx!.strokeStyle = ok ? 'rgba(78,161,255,0.95)' : 'rgba(255,80,70,0.95)';
    octx!.fillRect(o.x + hover.x * s, o.y + hover.y * s, g * s, g * s);
    octx!.strokeRect(o.x + hover.x * s + 0.5, o.y + hover.y * s + 0.5, g * s - 1, g * s - 1);
  };
  /** What the selected trigger refers to: a bright outline round each thing. */
  const drawHighlight = (o: { x: number; y: number }, s: number): void => {
    octx!.strokeStyle = '#ffd92c';
    octx!.lineWidth = 3;
    for (const it of highlighted) {
      const b = itemBox(session.doc, it);
      if (b) octx!.strokeRect(o.x + b.x * s - 2, o.y + b.y * s - 2, b.w * s + 4, b.h * s + 4);
    }
    octx!.lineWidth = 2;
  };
  const last = { ox: NaN, oy: NaN, s: NaN, w: 0, h: 0 };
  const rects: number[] = [];
  const rimRects: number[] = []; // the feathered rim of the brush outline (x, y, 1, 1 ...)
  const draw = (): void => {
    raf = requestAnimationFrame(draw);
    if (!octx) return;
    const o = renderer.tileToScreen(0, 0);
    const s = renderer.tileToScreen(1, 0).x - o.x;
    const w = mapHost.clientWidth;
    const h = mapHost.clientHeight;
    if (!overlayDirty && o.x === last.ox && o.y === last.oy && s === last.s && w === last.w && h === last.h) return;
    overlayDirty = false;
    Object.assign(last, { ox: o.x, oy: o.y, s, w, h });
    const dpr = window.devicePixelRatio || 1;
    if (overlay.width !== Math.round(w * dpr) || overlay.height !== Math.round(h * dpr)) {
      overlay.width = Math.round(w * dpr);
      overlay.height = Math.round(h * dpr);
    }
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, w, h);
    const doc = session.doc;
    const mw = doc.terrain.width;
    const mh = doc.terrain.height;
    // Where each faction starts.
    octx.lineWidth = 2;
    for (const f of doc.factions) {
      if (f.start.type === 'none') continue;
      const cx = o.x + (f.start.x + 0.5) * s;
      const cy = o.y + (f.start.y + 0.5) * s;
      octx.strokeStyle = `#${f.colour.toString(16).padStart(6, '0')}`;
      octx.beginPath();
      octx.arc(cx, cy, Math.max(6, s * 1.4), 0, Math.PI * 2);
      octx.stroke();
      octx.fillStyle = octx.strokeStyle;
      octx.font = '11px sans-serif';
      octx.fillText(`${f.name} (${f.start.type})`, cx + Math.max(8, s * 1.5), cy + 4);
    }
    if (tab === 'map' || tab === 'triggers') drawObjects(o, s);
    if (tab === 'triggers') drawHighlight(o, s);
    // The tool's footprint under the pointer.
    if (tab !== 'map' || !hover || (!stroke && !inMap(hover.x, hover.y))) return;
    if (tools.mode !== 'terrain') return drawGhost(o, s);
    rects.length = 0;
    rimRects.length = 0;
    const pts: number[] = [];
    if (tool === 'rect' && stroke?.anchor) {
      const a = stroke.anchor;
      const x0 = Math.min(a.x, hover.x);
      const x1 = Math.max(a.x, hover.x);
      const y0 = Math.min(a.y, hover.y);
      const y1 = Math.max(a.y, hover.y);
      rects.push(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      if (mirror !== 'off') rects.push(mw - 1 - x1, y0, x1 - x0 + 1, y1 - y0 + 1);
      if (mirror === '4way') rects.push(x0, mh - 1 - y1, x1 - x0 + 1, y1 - y0 + 1, mw - 1 - x1, mh - 1 - y1, x1 - x0 + 1, y1 - y0 + 1);
    } else {
      const r = tool === 'fill' || tool === 'rect' ? 0 : brushRadius(size);
      const n = mirrorPoints(hover.x, hover.y, mw, mh, mirror, pts);
      const core = tool === 'brush' && feather > 0 ? featherCore(r, feather) : Infinity;
      for (let p = 0; p < n; p++)
        for (let dy = -r; dy <= r; dy++)
          for (let dx = -r; dx <= r; dx++) {
            if (!inDisc(dx, dy, r)) continue;
            (inFeatherCore(dx, dy, core) ? rects : rimRects).push(pts[2 * p] + dx, pts[2 * p + 1] + dy, 1, 1);
          }
    }
    octx.fillStyle = 'rgba(78,161,255,0.12)'; // the feathered rim is fainter than the full-height middle
    for (let i = 0; i < rimRects.length; i += 4) octx.fillRect(o.x + rimRects[i] * s, o.y + rimRects[i + 1] * s, s, s);
    octx.fillStyle = 'rgba(78,161,255,0.28)';
    octx.strokeStyle = 'rgba(78,161,255,0.9)';
    octx.lineWidth = 1;
    for (let i = 0; i < rects.length; i += 4) {
      octx.fillRect(o.x + rects[i] * s, o.y + rects[i + 1] * s, rects[i + 2] * s, rects[i + 3] * s);
      if (rects[i + 2] * rects[i + 3] > 1) octx.strokeRect(o.x + rects[i] * s + 0.5, o.y + rects[i + 1] * s + 0.5, rects[i + 2] * s - 1, rects[i + 3] * s - 1);
    }
  };
  raf = requestAnimationFrame(draw);

  const handle: LevelEditorHandle = {
    dispose() {
      if (disposed) return;
      disposed = true;
      preview?.stop();
      pageHandle?.dispose();
      classDesigner.close();
      cancelAnimationFrame(raf);
      clearTimeout(draftTimer);
      clearTimeout(noticeTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('beforeunload', beforeUnload);
      root.remove();
    },
  };

  // Dev panel: sample level and script, the Test tab, the raw JSON (the whole editor is dev-only).
  mountEditorDev(root, { doc: () => session.doc, warnings: () => fileWarnings, dirty: () => session.dirty, load: (doc) => load(doc, []), commit: (doc) => commit(doc), setTab });

  // --- start -----------------------------------------------------------------------------
  rebuild(true);
  drawPage();
  const target = named ? splitRef(named) : undefined;
  if (named && !target) notice(`"${named}" is not a level reference: use ?editor=campaign/level.`);
  let openedNamed = false;
  if (target) {
    try {
      await openFromServer(named);
      openedNamed = true;
    } catch (err) {
      notice(messageOf(err));
    }
  }
  if (!openedNamed) await offerDraft('');
  return handle;
}
