import './editor.css';
import { isImageName, parseBriefingScript, serialiseLevel, type LevelDoc, type TerrainLayout } from '@wst/engine';
import { ownerColourOverrides, Renderer, type ViewState } from '../renderer';
import { ClientState } from '../state';
import { installUiSounds } from '../uiSounds';
import { sound } from '../sound';
import { newLevel } from './doc';
import { DevServerStore, isLevelId, levelIdFromName, SaveConflict, splitRef, validateNewLevelId } from './devStore';
import { clearDraft, draftChoice, loadDraft, loadDraftBase, saveDraft } from './draft';
import { feedLevel } from './feed';
import { MapTool, SELECT_MODE, type ToolMode } from './mapTool';
import { itemAt, itemBox, sameItem, type Item } from './objects';
import { menuFor, menuTargets, openContextMenu, startAt, type Hit, type OpenMenu } from './contextMenu';
import { runMenuAct, type MenuCtx } from './menuActions';
import { openFactionDialog } from './propertyDialogs';
import { drawGhost, drawMarkup, drawSelection, drawTriggerLinks } from './overlayDraw';
import { objectSections, OWNER_STRIP_NOTE, PALETTE, samePlace, type PaletteItem, type PlaceWhat } from './palette';
import { renderFactionsPanel, renderOwnerStrip, renderSelectionPanel, type PanelCtx } from './panels';
import { scatterLevel } from './scatter';
import { PlaytestError, playtestDialogHtml, startPlaytest } from './playtest';
import { levelProblems, problemHint, resolveProblem, type Problem, type RulesSection } from './problems';
import { LevelDesigner } from './levelDesigner';
import { ruleProblems, syncClasses } from './rules';
import { renderRulesPage, type RulesCtx } from './rulesPanel';
import { renderStringsPage, revealString, type StringsCtx } from './stringsPanel';
import { stringProblems } from './strings';
import { itemConstant, missionProblems, triggerLinks, type TriggerLink } from './triggers';
import { TriggersPanel, type TriggersCtx } from './triggersPanel';
import { playBriefing, type BriefingPlayback } from '../briefingPlayer';
import { richStoryEditor } from './storyEditor';
import { EditorSession, linesOf, paragraphsOf, textOfLines, textOfParagraphs, withBriefing } from './session';
import { browserFileHost, FileStore } from './store';
import { TerrainStroke, type TerrainBrush, type TerrainToolId } from './strokes';
import { generateLevel, inDisc, LAYOUTS, LIQUID_PRESETS, MAX_BRUSH, brushRadius, featherCore, inFeatherCore, mirrorPoints, type MirrorMode } from './terrainTools';

/**
 * The level editor's page (dev builds only; reached by `?editor`, see `main.ts`). Thin DOM over the tested modules: `session.ts`
 * (document, undo, unsaved state), `strokes.ts` and `terrainTools.ts` (the tools), `palette.ts` (what the palette lists),
 * `feed.ts` (the document to a `ClientState` the game's renderer draws), `problems.ts`, `draft.ts` and `store.ts` (files).
 */

/** The first three are views of the map (one kind of thing each); the rest are pages. */
const TABS = [
  ['terrain', 'Terrain'],
  ['objects', 'Objects'],
  ['markup', 'Regions & paths'],
  ['triggers', 'Triggers'],
  ['strings', 'Strings'],
  ['briefing', 'Briefing'],
  ['rules', 'Level rules'],
] as const;
type TabId = (typeof TABS)[number][0];
const isMapTab = (t: TabId): boolean => t === 'terrain' || t === 'objects' || t === 'markup';
/** What can be picked on the map in each tab: terrain picks nothing, Objects the placed things, Regions & paths the markup; Triggers both, to click names from. */
const layersOf = (t: TabId): { objects: boolean; markup: boolean } => ({ objects: t === 'objects' || t === 'triggers', markup: t === 'markup' || t === 'triggers' });
/** Which right-hand sections each map tab shows. */
const INSPECTOR_FOR: Record<string, readonly TabId[]> = { selection: ['objects', 'markup'], factions: ['objects'], problems: ['terrain', 'objects', 'markup'] };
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
  void sound.load(apiBase);

  const root = document.createElement('div');
  root.id = 'level-editor';
  root.innerHTML = `
    <header class="le-top">
      <button id="le-back" data-sound="menu.back" title="Back to the main menu">← Menu</button>
      <input id="le-name" class="le-name" maxlength="60" aria-label="Level name" />
      <span id="le-dirty" class="le-dirty" hidden>unsaved</span>
      <span id="le-where" class="le-where" hidden></span>
      <nav class="le-tabs" role="tablist" aria-label="Editor sections">
        ${TABS.map(([id, label]) => `<button type="button" role="tab" id="le-tab-${id}" data-tab="${id}" aria-selected="${id === 'terrain'}">${label}</button>`).join('')}
      </nav>
      <span class="le-spacer"></span>
      <button id="le-undo" title="Undo (Ctrl+Z)">↶ Undo</button>
      <button id="le-redo" title="Redo (Ctrl+Y or Ctrl+Shift+Z)">↷ Redo</button>
      <button id="le-generate" title="Replace the ground with a generated map, and optionally its fields and features (units and buildings stay; you can undo this)">Generate…</button>
      <button id="le-new" title="Start a new level">New…</button>
      <button id="le-server-open" title="Open a level from the campaigns folder">Open…</button>
      <button id="le-save" class="primary" title="Save into the campaigns folder (Ctrl+S)">Save</button>
      <button id="le-saveas" title="Save under a new campaign and level id (Ctrl+Shift+S)">Save as…</button>
      <button id="le-newcampaign" title="Make a new campaign folder">New campaign…</button>
      <button id="le-campaigns" title="Edit campaign.json: name, story and the order of levels">Campaigns…</button>
      <button id="le-open" title="Open a level file from disk">Open file</button>
      <button id="le-download" title="Download the level as a file">Download</button>
      <button id="le-test" class="primary" title="Play this level as it is now, unsaved, in a new tab">Test</button>
      <input id="le-file" type="file" accept=".json,application/json" hidden />
    </header>
    <div class="le-body" id="le-body">
      <aside class="le-side left" id="le-palette" aria-label="Palette"></aside>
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
  let tab: TabId = 'terrain';
  let tool: TerrainToolId = 'brush';
  let kind: PaletteItem = PALETTE[0].items[3]; // rock 3
  let size = 3;
  /** Rings of fall-off at the edge of the brush (0 = hard edge). */
  let feather = 0;
  /** True while a terrain tool (brush, eraser, fill, rectangle) is the active tool; false while Select, a placing tool or a map pick is (those are the `MapTool`'s). */
  let terrainMode = true;
  /** The faction slot new units and buildings belong to (the owner strip). */
  let owner = 1;
  let fieldAmount = 3000;
  let lastLookSig = '';
  let paletteLook = '';
  let mirror: MirrorMode = 'off';
  let stroke: TerrainStroke | null = null;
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
  const problems = (): Problem[] => [...levelProblems(session.doc, buildProblems, fileWarnings), ...ruleProblems(session.doc), ...stringProblems(session.doc), ...missionProblems(session.doc)];

  /** Builds the world from the document and shows it; the camera resets only when asked (a new map or size). */
  const rebuild = (resetCamera: boolean): void => {
    try {
      const fed = feedLevel(session.doc, state);
      buildProblems = fed.problems;
      // The level's faction colours replace the game's by owner id, and the cached unit pictures go when a colour or a blueprint id's class changed.
      ownerColourOverrides.clear();
      let sig = '';
      for (const f of session.doc.factions) {
        const id = fed.build.owners.get(f.slot) ?? f.slot;
        ownerColourOverrides.set(id, f.colour);
        sig += `${id}=${f.colour};`;
      }
      for (const bp of fed.build.sim.blueprints.all()) sig += `${bp.id}:${bp.owner}:${bp.parts.join(',')};`;
      if (sig !== lastLookSig) {
        lastLookSig = sig;
        renderer.forgetUnitTextures();
      }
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
    mapTool.setSelection(keepSelection ?? []); // indices mean something else after undo, open and the like
    rebuild(resetCamera);
    scheduleDraft();
  };

  const commit = (next: Parameters<EditorSession['commit']>[0], resetCamera = false): void => {
    if (session.commit(next)) changed(resetCamera);
  };

  /** Commits one gesture of the placing tools, panels and inspector, and keeps (or sets) the selection across it. */
  let keepSelection: Item[] | null = null;
  const commitWith = (next: LevelDoc, selection: Item[]): void => {
    keepSelection = selection;
    commit(next);
    keepSelection = null;
    mapTool.setSelection(selection);
    refresh();
  };

  const mapTool = new MapTool({
    doc: () => session.doc,
    commit: commitWith,
    notice: (text) => notice(text),
    owner: () => owner,
    layers: () => layersOf(tab),
    amount: () => fieldAmount,
  });

  const sizeOf = () => `${session.doc.terrain.width}x${session.doc.terrain.height}`;
  const undoRedo = (redo: boolean): void => {
    if (tab === 'triggers') triggersPanel.flush();
    const before = sizeOf();
    if (redo ? session.redo() : session.undo()) changed(before !== sizeOf());
  };

  // --- palette (left) --------------------------------------------------------------------
  const palette = q('le-palette');
  const buildPalette = (): void => {
    if (!isMapTab(tab)) return; // the pages cover the palette
    const inTerrain = tab === 'terrain';
    const selectTitle = 'Select, move and copy things (V). Click selects, drag a box selects several, drag moves, Alt+drag copies, Delete removes.';
    // One tab, one kind of thing: Terrain paints the ground, Objects places what stands on it, Regions & paths marks it up for scripts.
    const sectionIds = tab === 'objects' ? ['resources', 'features', 'units', 'buildings'] : tab === 'markup' ? ['markup'] : [];
    palette.innerHTML = `
      ${
        inTerrain
          ? `<section class="le-section"><h3>Tools</h3>
        <div class="le-row le-tools">${TOOLS.map((t) => `<button data-tool="${t.id}" title="${esc(t.title)}" aria-pressed="${terrainMode && t.id === tool}">${t.label}</button>`).join('')}</div>
        <div class="le-row"><label>Size <input id="le-size" type="range" min="1" max="${MAX_BRUSH + 1}" value="${size}" /></label><span id="le-size-n" class="muted">${size}</span></div>
        <div class="le-row"><label title="Rings of fall-off at the edge of the brush: the chosen height in the middle, stepping down to 1 at the rim. Never lowers rock that is already higher.">Feather <input id="le-feather" type="range" min="0" max="${MAX_BRUSH}" value="${feather}" /></label><span id="le-feather-n" class="muted">${feather}</span></div>
        <div class="le-row"><label>Mirror <select id="le-mirror"><option value="off">Off</option><option value="2way">2-way (left/right)</option><option value="4way">4-way</option></select></label></div>
      </section>`
          : `<section class="le-section"><h3>Tools</h3><div class="le-row le-tools"><button data-select title="${esc(selectTitle)}" aria-pressed="${!terrainMode && mapTool.mode.kind === 'select'}">Select</button></div></section>`
      }
      ${tab === 'objects' ? `<section class="le-section"><h3>Owner</h3><div class="le-hint">${esc(OWNER_STRIP_NOTE)}</div><div id="le-ownerstrip"></div></section>` : ''}
      ${(inTerrain ? PALETTE : []).map(
        (s) => `<section class="le-section" data-section="${s.id}"><h3>${esc(s.label)}</h3>${
          s.items.length
            ? `<div class="le-swatches">${s.items.map((i) => `<button class="le-swatch" data-item="${i.id}" title="${esc(i.title)}" aria-pressed="${terrainMode && i.id === kind.id}"><i style="background:${i.swatch}"></i>${esc(i.label)}</button>`).join('')}</div>`
            : `<div class="le-empty">${esc(s.emptyNote)}</div>`
        }</section>`,
      ).join('')}
      ${objectSections(session.doc, owner)
        .filter((s) => sectionIds.includes(s.id))
        .map(
          (s) => `<section class="le-section" data-section="${s.id}"><h3>${esc(s.label)}</h3>${
            s.id === 'resources' ? `<div class="le-row"><label>Amount <input id="le-amount" type="number" min="1" max="65535" value="${fieldAmount}" /></label></div>` : ''
          }${
            s.items.length
              ? `<div class="le-swatches">${s.items.map((i) => `<button class="le-swatch" data-place="${esc(i.id)}" title="${esc(i.title)}" aria-pressed="${false}"><i style="background:${i.swatch}"></i>${esc(i.label)}</button>`).join('')}</div>`
              : `<div class="le-empty">${esc(s.emptyNote)}</div>`
          }</section>`,
        )
        .join('')}`;
    placeItems.clear();
    for (const s of objectSections(session.doc, owner)) for (const i of s.items) placeItems.set(i.id, i.place);
    const strip = palette.querySelector<HTMLElement>('#le-ownerstrip');
    if (strip) renderOwnerStrip(strip, panelCtx);
    const selectBtn = palette.querySelector<HTMLButtonElement>('[data-select]');
    if (selectBtn) selectBtn.onclick = () => enterMap(SELECT_MODE);
    palette.querySelectorAll<HTMLButtonElement>('[data-place]').forEach((b) => (b.onclick = () => enterMap({ kind: 'place', what: placeItems.get(b.dataset.place!)! })));
    const amount = palette.querySelector<HTMLInputElement>('#le-amount');
    if (amount) amount.onchange = () => (fieldAmount = Math.max(1, Math.min(65535, Math.round(Number(amount.value)) || 3000)));
    syncPalette();
    const mirrorBox = palette.querySelector<HTMLSelectElement>('#le-mirror');
    if (mirrorBox) mirrorBox.value = mirror;
    palette.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => (b.onclick = () => selectTool(b.dataset.tool as TerrainToolId)));
    palette.querySelectorAll<HTMLButtonElement>('[data-item]').forEach(
      (b) =>
        (b.onclick = () => {
          kind = PALETTE.flatMap((s) => s.items).find((i) => i.id === b.dataset.item) ?? kind;
          if (tool === 'eraser') tool = 'brush';
          enterTerrain();
        }),
    );
    const sizeInput = palette.querySelector<HTMLInputElement>('#le-size');
    if (sizeInput)
      sizeInput.oninput = () => {
        size = Number(sizeInput.value);
        palette.querySelector('#le-size-n')!.textContent = String(size);
        overlayDirty = true;
      };
    const featherInput = palette.querySelector<HTMLInputElement>('#le-feather');
    if (featherInput)
      featherInput.oninput = () => {
        feather = Number(featherInput.value);
        palette.querySelector('#le-feather-n')!.textContent = String(feather);
        overlayDirty = true;
      };
    if (mirrorBox)
      mirrorBox.onchange = () => {
        mirror = mirrorBox.value as MirrorMode;
        overlayDirty = true;
      };
  };
  const syncPalette = (): void => {
    const mode = mapTool.mode;
    palette.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(terrainMode && b.dataset.tool === tool)));
    palette.querySelectorAll<HTMLButtonElement>('[data-item]').forEach((b) => b.setAttribute('aria-pressed', String(terrainMode && b.dataset.item === kind.id)));
    palette.querySelector('[data-select]')?.setAttribute('aria-pressed', String(!terrainMode && mode.kind === 'select'));
    palette.querySelectorAll<HTMLButtonElement>('[data-place]').forEach((b) => b.setAttribute('aria-pressed', String(!terrainMode && mode.kind === 'place' && samePlace(mode.what, placeItems.get(b.dataset.place!) ?? null))));
    mapHost.dataset.tool = terrainMode ? 'terrain' : mode.kind;
    overlayDirty = true;
  };
  /** Makes a terrain tool the active tool. */
  const enterTerrain = (): void => {
    terrainMode = true;
    mapTool.setMode(SELECT_MODE);
    syncPalette();
  };
  /** Makes Select, a placing tool or a map pick the active tool. */
  const enterMap = (mode: ToolMode): void => {
    if (stroke) cancelStroke();
    terrainMode = false;
    mapTool.setMode(mode);
    syncPalette();
    if (mode.kind === 'pick') notice(mode.label, true);
  };
  const selectTool = (t: TerrainToolId): void => {
    tool = t;
    enterTerrain();
  };
  const placeItems = new Map<string, PlaceWhat>();
  const panelCtx: PanelCtx = {
    doc: () => session.doc,
    selection: () => mapTool.selection,
    commitWith,
    notice: (text) => notice(text),
    confirm: (html, yes) => ask(html, [{ id: 'yes', label: yes }, { id: 'no', label: 'Cancel', primary: true }]).then((c) => c === 'yes'),
    owner: () => owner,
    setOwner: (slot) => {
      owner = slot;
      buildPalette();
    },
    pick: (label, apply) => enterMap({ kind: 'pick', label, apply }),
    centre: (x, y) => renderer.centreOn(x, y),
    editFaction: (slot) => void openFactionDialog(menuCtx, slot),
  };
  buildPalette();

  // --- inspector (right) -----------------------------------------------------------------
  const inspector = q('le-inspector');
  inspector.innerHTML = `
    <section class="le-section" data-for="selection"><h3>Selection</h3><div id="le-selection"></div></section>
    <section class="le-section" data-for="factions"><h3>Factions</h3><div id="le-factions"></div></section>
    <section class="le-section" data-for="problems"><h3>Problems</h3><ul id="le-problems" class="le-problems"></ul></section>`;
  /** Shows the right-hand sections that belong to the current tab. */
  const syncInspector = (): void => {
    inspector.querySelectorAll<HTMLElement>('[data-for]').forEach((s) => (s.hidden = !INSPECTOR_FOR[s.dataset.for!]?.includes(tab)));
  };
  syncInspector();
  // Generate: a pop-up from the top bar (it is used rarely, mostly once on an empty map). The last choices are kept for next time.
  const gen = { layout: LAYOUTS[0].id as string, liquid: LIQUID_PRESETS[0].id as string, seed: 1, scatter: true };
  q('le-generate').onclick = async () => {
    const choice = await ask(
      `<h3>Generate a map</h3>
       <p class="le-hint">Replaces the ground (units and buildings stay). You can undo it.</p>
       <div class="le-row"><label>Layout <select id="le-layout">${LAYOUTS.map((l) => `<option value="${l.id}"${l.id === gen.layout ? ' selected' : ''}>${l.label}</option>`).join('')}</select></label></div>
       <div class="le-row"><label>Liquids <select id="le-liquid">${LIQUID_PRESETS.map((l) => `<option value="${l.id}"${l.id === gen.liquid ? ' selected' : ''}>${l.label}</option>`).join('')}</select></label></div>
       <div class="le-row"><label>Seed <input id="le-seed" type="number" value="${gen.seed}" /></label><button type="button" id="le-dice" title="A random seed">Random</button></div>
       <div class="le-row"><label><input id="le-scatter" type="checkbox"${gen.scatter ? ' checked' : ''} /> Also scatter resource fields and scenery (replaces the fields and features already placed)</label></div>`,
      [{ id: 'ok', label: 'Generate', primary: true }, { id: 'cancel', label: 'Cancel' }],
      (box) => {
        const seedBox = box.querySelector<HTMLInputElement>('#le-seed')!;
        const read = (): void => {
          gen.layout = box.querySelector<HTMLSelectElement>('#le-layout')!.value;
          gen.liquid = box.querySelector<HTMLSelectElement>('#le-liquid')!.value;
          gen.seed = Number(seedBox.value) || 1;
          gen.scatter = box.querySelector<HTMLInputElement>('#le-scatter')!.checked;
        };
        box.addEventListener('input', read);
        box.addEventListener('change', read);
        box.querySelector<HTMLElement>('#le-dice')!.onclick = () => {
          seedBox.value = String(1 + Math.floor(Math.random() * 99999));
          read();
        };
      },
    );
    if (choice !== 'ok') return;
    const generated = generateLevel(session.doc, gen.layout as TerrainLayout, gen.seed, gen.liquid);
    commit(gen.scatter ? scatterLevel(generated, gen.seed) : generated);
  };

  const problemList = q('le-problems');
  const RULE_HEADINGS: Record<RulesSection, string> = { victory: 'Victory', defeat: 'Defeat', classes: 'Level classes', limits: 'Part limits for the player' };
  /** Picking a problem: the right tab (first, since changing view clears the map selection), then the thing it is about selected and centred. */
  const goToProblem = (p: Problem): void => {
    const v = resolveProblem(session.doc, p);
    if (!v) return;
    if (v.tab && v.tab !== tab) setTab(v.tab);
    if (v.faction !== undefined && session.doc.factions.some((f) => f.slot === v.faction)) owner = v.faction;
    if (isMapTab(tab)) mapTool.setSelection(v.items);
    refresh();
    if (v.centre) renderer.centreOn(v.centre.x, v.centre.y);
    if (tab === 'triggers' && (v.trigger !== undefined || v.line !== undefined || v.objective !== undefined)) triggersPanel.reveal(v.trigger, v.line, v.objective);
    else if (tab === 'strings' && v.string !== undefined) revealString(page, stringsCtx, v.string);
    else if (tab === 'rules' && v.rules) [...page.querySelectorAll<HTMLElement>('h3, h4')].find((h) => h.textContent === RULE_HEADINGS[v.rules!])?.scrollIntoView({ block: 'start' });
    overlayDirty = true;
  };
  const drawProblems = (): void => {
    const list = problems();
    problemList.innerHTML = list.length
      ? list
          .map((p, i) => {
            const hint = problemHint(p);
            return `<li class="${p.level}"${hint ? ` data-go="${i}" role="button" tabindex="0" title="${hint}"` : ''}>${esc(p.text)}</li>`;
          })
          .join('')
      : '<li class="ok">No problems found.</li>';
    problemList.querySelectorAll<HTMLElement>('li[data-go]').forEach((li) => {
      const p = list[Number(li.dataset.go)];
      li.onclick = () => goToProblem(p);
      li.onkeydown = (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        goToProblem(p);
      };
    });
  };

  // --- level rules -----------------------------------------------------------------------
  /** The designer on the level's own classes: what it holds is written back into the document as one undo step per action. */
  const levelDesigner = new LevelDesigner({
    classes: () => session.doc.classes,
    commit: (entries) => {
      const r = syncClasses(session.doc, entries, owner);
      if (r.doc === session.doc) return;
      if (r.removed) notice(`${r.removed} placed unit${r.removed === 1 ? '' : 's'} or building${r.removed === 1 ? '' : 's'} of a removed class ${r.removed === 1 ? 'was' : 'were'} taken off the map. Undo brings them back.`);
      commit(r.doc);
    },
    notice: (text) => notice(text),
    closed: () => {
      if (tab === 'rules') renderRulesPage(page, rulesCtx);
    },
  });
  const rulesCtx: RulesCtx = {
    doc: () => session.doc,
    commit: (next) => commit(next),
    notice: (text) => notice(text),
    confirm: (html, yes) => ask(html, [{ id: 'yes', label: yes }, { id: 'no', label: 'Cancel', primary: true }]).then((c) => c === 'yes'),
    editClass: (name) => void levelDesigner.open(name).catch((err) => notice(`The designer could not be opened: ${err instanceof Error ? err.message : String(err)}`)),
  };
  /** While a geometry dialog is open, the document as the draft would make it, drawn in place of the real one on the overlay. */
  let previewDoc: LevelDoc | null = null;
  const menuCtx: MenuCtx = {
    root,
    doc: () => session.doc,
    commitWith,
    notice: (text, good) => notice(text, good),
    selection: () => mapTool.selection,
    editClass: rulesCtx.editClass,
    preview: (d) => {
      previewDoc = d;
      overlayDirty = true;
    },
    owner: () => owner,
    amount: () => fieldAmount,
    copy: (items) => void mapTool.copyOf(items),
    paste: (x, y) => void mapTool.paste({ x, y }),
    select: (items) => {
      mapTool.setSelection(items);
      refresh();
      overlayDirty = true;
    },
    confirm: rulesCtx.confirm,
    centre: (x, y) => renderer.centreOn(x, y),
  };
  let openedMenu: OpenMenu | null = null;
  /** Opens the right-click menu for what is at a tile (`hit`; null for empty ground) at a client position; a thing outside the selection becomes the selection first. */
  const openMenuAt = (hit: Hit | null, tile: { x: number; y: number }, cx: number, cy: number): void => {
    openedMenu?.close();
    if (hit && hit.kind !== 'start' && !mapTool.selection.some((s) => sameItem(s, hit))) {
      mapTool.setSelection([hit]);
      refresh();
      overlayDirty = true;
    }
    const targets = menuTargets(hit, mapTool.selection);
    const items = menuFor(session.doc, hit, mapTool.selection, { hasClip: mapTool.hasClip, owner });
    openedMenu = openContextMenu(root, items, cx, cy, (act) => void runMenuAct(menuCtx, act, targets, tile), () => (openedMenu = null));
  };
  const stringsCtx: StringsCtx = { doc: () => session.doc, commit: (next) => commit(next), notice: (text) => notice(text), confirm: rulesCtx.confirm };
  const triggersCtx: TriggersCtx = { doc: () => session.doc, commit: (next) => commit(next), notice: (text, ok) => notice(text, ok), confirm: rulesCtx.confirm, overlayChanged: () => (overlayDirty = true) };
  const triggersPanel = new TriggersPanel(triggersCtx);

  // --- briefing and other tabs -----------------------------------------------------------
  let preview: BriefingPlayback | undefined;
  const page = q('le-page');
  const drawPage = (): void => {
    preview?.stop();
    page.oninput = page.onchange = page.onclick = null; // the Level rules tab wires these by delegation
    page.classList.toggle('split', tab === 'triggers'); // the Triggers tab leaves the map in view, to click names from
    if (tab !== 'triggers') triggersPanel.hide();
    if (tab === 'triggers') {
      page.hidden = false;
      page.replaceChildren(triggersPanel.root);
      triggersPanel.render();
      return;
    }
    if (isMapTab(tab)) {
      page.hidden = true;
      return;
    }
    page.hidden = false;
    if (tab === 'rules') {
      renderRulesPage(page, rulesCtx);
      return;
    }
    if (tab === 'strings') {
      renderStringsPage(page, stringsCtx);
      return;
    }
    const { briefing } = session.doc.meta;
    page.innerHTML = `<div class="le-panel">
      <h3>Briefing</h3>
      <label class="block">Level name<input id="le-b-name" maxlength="60" value="${esc(session.doc.meta.name)}" /></label>
      <label class="block">Briefing title<input id="le-b-title" maxlength="80" value="${esc(briefing.title)}" /></label>
      <label class="block">Briefing image <small class="muted">a file name in the campaign's images folder (.png, .jpg or .webp); optional</small><input id="le-b-image" maxlength="64" placeholder="gate.jpg" value="${esc(briefing.image ?? '')}" /></label>
      <label class="block">Description (static text on the campaign menu)<input id="le-b-desc" maxlength="300" value="${esc(session.doc.meta.description ?? "")}" /></label>
      <label class="block">Story <small class="muted">typed out before the mission: <code>[wait 2s]</code> <code>[play ui.confirm]</code> <code>[[</code> = literal bracket; blank line = new paragraph; <code>[wait]</code> also starts a new paragraph. Type <code>[</code> for suggestions.</small><textarea id="le-b-story" rows="8">${esc(textOfParagraphs(briefing.story))}</textarea></label>
      <p class="muted" id="le-b-problems"></p>
      <div class="le-row"><button id="le-b-preview" data-sound="menu.click">Preview briefing</button></div>
      <label class="block">Objectives (one per line)<textarea id="le-b-objectives" rows="4">${esc(textOfLines(briefing.objectives))}</textarea></label>
      <label class="block">Tips (one per line)<textarea id="le-b-tips" rows="4">${esc(textOfLines(briefing.tips))}</textarea></label>
    </div>`;
    const v = (id: string) => page.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!.value;
    const apply = () => {
      preview?.stop();
      const image = v('le-b-image').trim();
      commit(withBriefing(session.doc, v('le-b-name').trim() || 'Untitled level', { title: v('le-b-title').trim(), story: paragraphsOf(v('le-b-story')), objectives: linesOf(v('le-b-objectives')), tips: linesOf(v('le-b-tips')), ...(isImageName(image) && { image }) }, v('le-b-desc').trim()));
    };
    page.querySelectorAll('input, textarea').forEach((e) => e.addEventListener('change', apply));

    // Preview: plays the story as the campaign menu will, from the text as typed (not yet applied), always
    // animated (Reduce motion does not apply: the point is to test timings). It sits in a fixed-size modal that
    // scrolls as the text types in; Continue (the in-game "Begin mission" button) just closes it.
    const problems = q('le-b-problems');
    richStoryEditor(q<HTMLTextAreaElement>('le-b-story'), { soundTags: () => sound.tags() });
    const check = () => {
      const image = v('le-b-image').trim();
      const bad = image && !isImageName(image) ? 'The image must be a file name ending in .png, .jpg or .webp, with no folders; it is not saved until it is.' : '';
      problems.textContent = [parseBriefingScript(paragraphsOf(v('le-b-story'))).problems.join(' '), bad].filter(Boolean).join(' ');
    };
    check();
    page.querySelector('#le-b-story')!.addEventListener('input', check);
    page.querySelector('#le-b-image')!.addEventListener('input', check);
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
    mapTool.cancel();
    if (tab === 'triggers') triggersPanel.flush();
    const from = tab;
    tab = t;
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    if (isMapTab(t)) {
      // Each view has its own tools; what was selected in another view is not shown here, so it is let go.
      if (from !== t) mapTool.setSelection([]);
      if (t === 'terrain') enterTerrain();
      else enterMap(SELECT_MODE);
      buildPalette();
      syncInspector();
    }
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
    drawProblems();
    const doc = session.doc;
    if (!doc.factions.some((f) => f.slot === owner)) owner = doc.factions.find((f) => f.kind === 'player')?.slot ?? doc.factions[0]?.slot ?? 1;
    const look = `${owner}|${doc.factions.map((f) => `${f.slot}:${f.name}:${f.colour}`).join('|')}|${doc.classes.map((c) => `${c.name}:${c.owners.join()}`).join('|')}`;
    if (look !== paletteLook) {
      paletteLook = look;
      buildPalette();
    }
    renderSelectionPanel(q('le-selection'), panelCtx);
    renderFactionsPanel(q('le-factions'), panelCtx);
    if (tab === 'briefing' && !page.contains(document.activeElement)) drawPage();
    if (tab === 'rules') renderRulesPage(page, rulesCtx);
    if (tab === 'strings') renderStringsPage(page, stringsCtx);
    if (tab === 'triggers') triggersPanel.render();
    overlayDirty = true;
  };

  // --- files -----------------------------------------------------------------------------
  const load = (doc: Parameters<EditorSession['replace']>[0], warnings: string[], id?: string, from?: string): void => {
    clearDraft(undefined, slotNow()); // the document being left was discarded or saved
    session = new EditorSession(doc);
    fileId = id;
    serverId = from;
    fileWarnings = warnings;
    changed(true);
    if (!from) clearDraft();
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

  q('le-save').onclick = () => void saveToServer();
  q('le-saveas').onclick = () => void saveAsServer();
  q('le-server-open').onclick = () => void openServerList();
  q('le-newcampaign').onclick = () => void newCampaign();
  /** Campaigns…: the Campaign pane (campaignPane.ts); its Edit buttons open a level here, after the same unsaved-changes guard as Open…. */
  q('le-campaigns').onclick = () =>
    void import('./campaignPane').then(({ openCampaignPane }) =>
      openCampaignPane(root, server, { editLevel: async (ref) => (await canDiscard()) && (await openFromServer(ref), true) }, serverId ? (splitRef(serverId)?.campaign ?? '') : ''),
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

  // Play-test (M4): the unsaved document goes to the dev server and plays in a new tab; this tab keeps it.
  let testFogOff = false;
  q('le-test').onclick = async () => {
    const errors = problems().filter((p) => p.level === 'error');
    const choice = await ask(
      playtestDialogHtml(!testFogOff) + (errors.length ? `<p class="muted">The level has ${errors.length} problem${errors.length === 1 ? '' : 's'} (see the list); it may not play as intended.</p>` : ''),
      [{ id: 'go', label: 'Play', primary: true }, { id: 'cancel', label: 'Cancel' }],
      (box) => box.querySelector<HTMLInputElement>('#le-test-fog')?.addEventListener('change', (e) => (testFogOff = (e.target as HTMLInputElement).checked)),
    );
    if (choice !== 'go') return;
    const tab = window.open('about:blank', '_blank'); // opened now, from the click, so the browser allows it
    try {
      const started = await startPlaytest(apiBase, serialiseLevel(session.doc), { fog: !testFogOff });
      if (tab) tab.location.href = started.url;
      else notice(`Your browser blocked the new tab. Open ${started.url} yourself.`);
    } catch (err) {
      tab?.close();
      notice(err instanceof PlaytestError && err.errors.length ? `${err.message} ${err.errors.slice(0, 3).join(' ')}` : err instanceof Error ? err.message : String(err));
    }
  };

  q('le-download').onclick = async () => {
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

  mapHost.addEventListener('contextmenu', (ev) => ev.preventDefault());
  mapHost.addEventListener('pointerdown', (ev) => {
    const pan = ev.button === 1 || (ev.button === 0 && spaceHeld);
    if (tab === 'triggers' && !pan) {
      // The Triggers tab: a click on a named thing puts its constant in the trigger being written.
      if (ev.button !== 0) return;
      const t = tileAt(ev);
      const it = itemAt(session.doc, t.x, t.y, layersOf(tab));
      const c = it && itemConstant(session.doc, it);
      if (c) triggersPanel.insertConstant(c);
      else notice(it ? 'That has no name to use in a script. Name it on the Map tab first.' : 'Click a region, marker, path or named unit to put its name in the script.', false);
      return;
    }
    if (!isMapTab(tab) && tab !== 'triggers') return;
    if (pan) {
      ev.preventDefault();
      panning = { x: ev.clientX, y: ev.clientY };
      mapHost.classList.add('panning');
      mapHost.setPointerCapture(ev.pointerId);
      return;
    }
    if (ev.button === 2) {
      if (stroke) {
        cancelStroke();
        return syncPalette();
      }
      if (mapTool.busy) {
        mapTool.rightClick(); // finishes a path being drawn, or abandons a drag
        return syncPalette();
      }
      // On a thing (or a faction's start ring) the right button opens its menu and keeps the tool; on empty ground it opens the ground menu
      // in Select, and in any other tool still drops the tool (Escape does too).
      const at = tileAt(ev);
      const doc = session.doc;
      const onMap = inMap(at.x, at.y);
      const found = onMap ? itemAt(doc, at.x, at.y, layersOf(tab)) : undefined;
      const start = onMap && !found && tab === 'objects' ? startAt(doc, at.x, at.y) : undefined;
      const hit: Hit | null = found ?? (start !== undefined ? { kind: 'start', slot: start } : null);
      if (hit || (onMap && !terrainMode && mapTool.mode.kind === 'select')) return openMenuAt(hit, at, ev.clientX, ev.clientY);
      if (terrainMode) return; // the Terrain tab always paints; right-click only cancels a stroke
      mapTool.rightClick();
      syncPalette();
      return;
    }
    if (ev.button !== 0) return;
    const t = tileAt(ev);
    if (!terrainMode) {
      mapHost.setPointerCapture(ev.pointerId);
      mapTool.down(t.x, t.y, { alt: ev.altKey, shift: ev.shiftKey });
      syncPalette();
      return;
    }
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
      const e = inMap(t.x, t.y) ? state.terrain.elevationAt(t.x, t.y) : undefined;
      status.textContent = e === undefined ? '' : `${t.x}, ${t.y}  ·  ${e > 0 ? `rock ${e}` : e < 0 ? `liquid depth ${-e}` : 'ground'}  ·  ${sizeOf().replace('x', ' × ')}`;
      if (!terrainMode && isMapTab(tab)) mapTool.move(t.x, t.y);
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
    if (!isMapTab(tab)) return;
    if (!terrainMode) {
      const at = tileAt(ev);
      mapTool.up(at.x, at.y);
      syncPalette();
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
    if (stroke) cancelStroke();
    mapTool.cancel();
    overlayDirty = true;
  });
  mapHost.addEventListener('pointerleave', () => {
    hover = null;
    mapTool.leave();
    overlayDirty = true;
  });
  mapHost.addEventListener('dblclick', () => {
    if (!terrainMode) mapTool.doubleClick();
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
  const onKeyDown = (ev: KeyboardEvent): void => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault(); // never the browser's own save-page, even in a text field
      if (!root.querySelector('.le-modal')) void (ev.shiftKey ? saveAsServer() : saveToServer());
      return;
    }
    if (typing(ev.target)) return;
    if (!terrainMode && isMapTab(tab) && (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10'))) {
      // The menu from the keyboard: for the selection (placed at its centre), else for the tile under the pointer.
      ev.preventDefault();
      const r = mapHost.getBoundingClientRect();
      const first = mapTool.selection[0];
      const box = first && session.doc ? itemBox(session.doc, first) : undefined;
      const tile = box ? { x: Math.floor(box.x + box.w / 2), y: Math.floor(box.y + box.h / 2) } : hover && inMap(hover.x, hover.y) ? hover : { x: Math.floor(state.terrain.width / 2), y: Math.floor(state.terrain.height / 2) };
      const p = renderer.tileToScreen(tile.x + 0.5, tile.y + 0.5);
      openMenuAt(first && box ? first : null, tile, r.left + Math.max(8, Math.min(r.width - 8, p.x)), r.top + Math.max(8, Math.min(r.height - 8, p.y)));
      return;
    }
    const key = ev.key.toLowerCase();
    if (ev.ctrlKey || ev.metaKey) {
      if (key === 'z') undoRedo(ev.shiftKey);
      else if (key === 'y') undoRedo(true);
      else if (key === 'c' && !terrainMode && isMapTab(tab)) mapTool.copySelection();
      else if (key === 'v' && !terrainMode && isMapTab(tab)) mapTool.paste();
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
    else if (!isMapTab(tab)) return;
    else if (ev.key === 'Home') renderer.resetView();
    else if (!terrainMode && tab !== 'terrain') {
      // Objects and Regions & paths: selecting and placing.
      if (ev.key === 'Escape') {
        mapTool.escape();
        syncPalette();
      } else if (key === 'v') enterMap(SELECT_MODE);
      else if (ev.key === 'Delete') mapTool.deleteSelection();
      else if (ev.key === 'Backspace') {
        if (!mapTool.backspace()) mapTool.deleteSelection();
        overlayDirty = true;
      } else if (ev.key === 'Enter' && mapTool.pathPoints.length > 0) mapTool.finishPath();
    } else if (tab !== 'terrain') return;
    else if (key === 'b') selectTool('brush');
    else if (key === 'e') selectTool('eraser');
    else if (key === 'f') selectTool('fill');
    else if (key === 'r') selectTool('rect');
    else if (ev.key === '[' || ev.key === ']') {
      size = Math.max(1, Math.min(MAX_BRUSH + 1, size + (ev.key === ']' ? 1 : -1)));
      q<HTMLInputElement>('le-size').value = String(size);
      q('le-size-n').textContent = String(size);
      overlayDirty = true;
    }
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
  const last = { ox: NaN, oy: NaN, s: NaN, w: 0, h: 0 };
  let linksFor: LevelDoc | undefined;
  let links: TriggerLink[] = [];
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
    const view = { ox: o.x, oy: o.y, s };
    // What each tab shows: Terrain only the ground, Objects the markup faintly behind the things, Regions & paths and Triggers the markup in full.
    if (tab === 'objects') {
      octx.globalAlpha = 0.3;
      drawMarkup(octx, previewDoc ?? doc, view);
      octx.globalAlpha = 1;
    } else if (tab === 'markup' || tab === 'triggers') drawMarkup(octx, previewDoc ?? doc, view);
    if (tab === 'triggers') {
      if (linksFor !== doc) {
        linksFor = doc;
        links = triggerLinks(doc);
      }
      drawTriggerLinks(octx, doc, view, links, triggersPanel.selectedIndex);
    }
    drawSelection(octx, doc, view, mapTool.selection);
    if (tab === 'triggers') drawSelection(octx, doc, view, triggersPanel.highlighted(), '#ffd92c');
    if (isMapTab(tab) && !terrainMode) return drawGhost(octx, mapTool, view);
    // The tool's footprint under the pointer.
    if (tab !== 'terrain' || !hover || (!stroke && !inMap(hover.x, hover.y))) return;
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
      const core = tool === 'brush' && feather > 0 && (kind.elevation ?? 0) !== 0 ? featherCore(r, feather) : Infinity;
      for (let p = 0; p < n; p++)
        for (let dy = -r; dy <= r; dy++)
          for (let dx = -r; dx <= r; dx++) if (inDisc(dx, dy, r)) (inFeatherCore(dx, dy, core) ? rects : rimRects).push(pts[2 * p] + dx, pts[2 * p + 1] + dy, 1, 1);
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
      openedMenu?.close();
      levelDesigner.dispose();
      cancelAnimationFrame(raf);
      clearTimeout(draftTimer);
      clearTimeout(noticeTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('beforeunload', beforeUnload);
      ownerColourOverrides.clear();
      root.remove();
    },
  };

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
