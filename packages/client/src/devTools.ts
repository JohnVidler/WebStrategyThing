/*
 * Dev Options: a floating button on the right of the map that opens a panel of playtest shortcuts (fog of war,
 * spawning and removing things on any team, the weather, ending the match in every way), grouped under vertical tabs
 * down the left of the panel (one per class of tool; see `tabs()`). Only in a client built with WST_DEV_TOOLS=1:
 * main.ts imports this behind `__WST_DEV_TOOLS__`, so any other build neither contains nor loads it. The server
 * obeys it only when started with WST_DEV_TOOLS=1 (npm run dev does that); otherwise it answers that the tools are off.
 */
import { UI_PARTS, type UiPart, DEV_TEMPLATES, MAX_UNITS_PER_PLAYER, NEUTRAL, Sky, VOICE_LINE_TAGS, VOICE_SPEAKER_NAMES, VoiceLine, type ClientMessage, type DevCommand, type DevOutcome, type ScoreEntry, type ServerMessage } from '@wst/engine';
import { BadNetwork, LINKS } from './badNetwork';
import type { Hold } from './connection';
import { net } from './netStats';
import { gallerySections } from './devGallery';
import { barrage, EFFECT_GROUPS, spawnAll, type EffectOptions, type EffectSinks } from './devEffects';
import { ownerColour } from './renderer';
import { showToast, type ToastKind } from './toast';
import { sound, type SoundOutcome } from './sound';
import { WORLD_CAP } from './soundBudget';
import type { ClientState } from './state';

export interface DevToolsActions {
  send(msg: ClientMessage): void;
  /** The middle of the map view, in tiles. */
  view(): { x: number; y: number; radius: number };
  /** Cut the connection so the client's reconnect logic runs. */
  drop(): void;
  /** Holds messages up both ways, as a bad network does; undefined lets them pass. */
  hold(hold: Hold | undefined): void;
  /** The map canvas, where a target is picked. */
  canvas(): HTMLCanvasElement;
  /** Canvas CSS pixels to tiles, and back. */
  screenToTile(sx: number, sy: number): { x: number; y: number };
  tileToScreen(x: number, y: number): { x: number; y: number };
  /** The renderer's live effect lists (fetch again for each use). */
  effects(): EffectSinks;
  /** Ids of the selected units and buildings. */
  selection(): number[];
  /** Shows or hides the Designer's "game is paused" label, as when the server pauses for it; false when the Designer has not been opened yet. */
  designerLabel(on: boolean): boolean;
  /** Hands a message to the client's own handler as if the server had sent it (the Gallery tab's previews). */
  feed(msg: ServerMessage): void;
  /** Redraws what depends on faction colours. */
  restyle(): void;
}

const OUTCOMES: readonly { outcome: DevOutcome; label: string; title: string }[] = [
  { outcome: 'win', label: 'Victory', title: 'All opposing forces destroyed' },
  { outcome: 'win-last-player', label: 'Victory: others left', title: 'Every other player has left' },
  { outcome: 'win-no-power', label: 'Victory: no power', title: 'Only you still have powered units' },
  { outcome: 'loss', label: 'Defeat', title: 'You lose; the others win' },
  { outcome: 'loss-no-power', label: 'Defeat: no power', title: 'You lose because you have no powered units' },
  { outcome: 'draw', label: 'Draw', title: 'Match over with no winner' },
];

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

export class DevTools {
  private readonly panel: HTMLDivElement;
  private readonly noteLine: HTMLDivElement;
  private readonly fogBox: HTMLInputElement;
  private readonly ownerSelects: { select: HTMLSelectElement; any: string | undefined }[] = [];
  private players: readonly ScoreEntry[] = [];
  /** The tab showing (kept while the panel is closed). */
  private tab = 'world';
  /** Where spawns, fields and removals happen, picked on the map; null = the middle of the view. */
  private target: { x: number; y: number } | null = null;
  private readonly targetOut: HTMLSpanElement;
  private readonly marker: HTMLDivElement;
  private markerFrame = 0;
  /** Set while waiting for a click on the map; undoes the pick mode. */
  private stopPicking: (() => void) | null = null;
  /** Timer of the Effects tab's repeat option, while it runs. */
  private repeatTimer = 0;
  private repeatBox: HTMLInputElement | null = null;
  /** Weather sliders with a marker for what the world is doing now (see `scale`); moved each frame while the panel is open. */
  private readonly scales: { marker: HTMLElement; read: () => number; shown: number }[] = [];
  private scaleFrame = 0;
  /** The Mission tab's pieces (see `missionSection` and `setMission`). */
  private readonly missionNote = make('div');
  private readonly missionBody = make('div', { className: 'dev-mission' });
  private readonly missionTriggers = make('select');
  private readonly missionObjectives = make('select');
  private readonly missionLogBox = make('pre', { className: 'dev-mission-log' });
  private readonly soundLogBox = make('pre', { className: 'dev-mission-log' });
  /** Tags asked for since the page loaded, newest last: how often, and whether there is no sound for it. */
  private readonly soundTags = new Map<string, { silent: boolean } & Record<SoundOutcome, number>>();
  private soundTimer = 0;
  private missionLogCount = 0;

  constructor(
    host: HTMLElement,
    private readonly state: ClientState,
    private readonly actions: DevToolsActions,
  ) {
    const toggle = make('button', { id: 'dev-button', type: 'button', textContent: 'Dev Options', title: 'Developer tools (development builds only)' });
    toggle.dataset.sound = 'menu.click';
    this.noteLine = make('div', { className: 'dev-note muted', textContent: 'Dev tools need the server started with WST_DEV_TOOLS=1.' });
    this.fogBox = make('input', { type: 'checkbox' });
    this.fogBox.onchange = () => this.run({ kind: 'fog', on: this.fogBox.checked });

    const close = make('button', { type: 'button', textContent: '✕', title: 'Close (Esc)' });
    close.onclick = () => this.show(false);
    this.panel = make('div', { id: 'dev-panel', hidden: true });
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', 'Dev Options');
    this.panel.classList.add('dev-tabbed');
    this.targetOut = make('span', { className: 'dev-target-out' });
    this.marker = make('div', { className: 'dev-target', hidden: true });
    const pick = this.button('Pick on map', () => this.pick(), 'Click the map to choose where things spawn or are removed (Esc cancels)');
    const centre = this.button('Use view centre', () => this.setTarget(null), 'Go back to the middle of the view');
    this.panel.append(
      make('div', { className: 'dev-head' }, make('h2', { textContent: 'Dev Options' }), close),
      this.noteLine,
      make('div', { className: 'dev-row dev-targetbar' }, make('span', { textContent: 'Target:' }), this.targetOut, pick, centre),
      this.tabs([
        { id: 'world', label: 'World', title: 'Fog, pausing and the connection', sections: [this.worldSection()] },
        { id: 'weather', label: 'Weather', title: 'Sunlight, wind, rain and storms', sections: [this.weatherSection(), this.levelSettingsSection()] },
        { id: 'spawn', label: 'Spawn', title: 'Units, buildings, matter and fire', sections: [this.spawnSection(), this.dropSection(), this.matterSection(), this.fireSection()] },
        { id: 'terrain', label: 'Terrain', title: 'Paint water, lava, voids, rock and dry ground', sections: [this.terrainSection()] },
        { id: 'combat', label: 'Combat', title: 'Hurt or destroy the selected units and buildings', sections: [this.damageSection(), this.weaponsSection()] },
        { id: 'voice', label: 'Voice', title: 'Make the selected unit say each of its voice lines, and see which tag it plays', sections: [this.voiceSection()] },
        { id: 'fix', label: 'Clean-up', title: 'Remove things, heal, finish construction', sections: [this.removeSection(), this.repairSection()] },
        { id: 'effects', label: 'Effects', title: 'Blasts, sparks, fragments and lights, for looking at', sections: this.effectsSections() },
        { id: 'ui', label: 'Interface', title: 'Previews of interface pieces', sections: [this.alertsSection()] },
        { id: 'gallery', label: 'Gallery', title: 'Show the campaign and level-editor interface pieces (comms, objectives, scenes, markers, cues, colours, Designer limits) with no mission', sections: gallerySections({ feed: (m) => this.actions.feed(m), view: () => this.actions.view(), restyle: () => this.actions.restyle(), state: this.state }) },
        { id: 'mission', label: 'Mission', title: 'Campaign levels: fire triggers, set objectives, switch immunity', sections: [this.missionSection(), this.section('Mission log', this.missionLogBox)] },
        { id: 'match', label: 'Match', title: 'End the match', sections: [this.endSection()] },
        { id: 'sounds', label: 'Sounds', title: 'Which sound tags the game has asked for', sections: [this.soundSection()] },
      ]),
    );
    toggle.onclick = () => this.show(this.panel.hidden === true);
    window.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || this.panel.hidden) return;
      if (this.stopPicking) this.stopPicking();
      else this.show(false);
    });
    host.append(toggle, this.panel, this.marker);
    this.setTarget(null);
    this.refreshOwners();
  }

  /** The players of the match (from the scoreboard), for the owner pickers. */
  setPlayers(players: readonly ScoreEntry[]): void {
    this.players = players;
    this.refreshOwners();
  }

  /** The server's answer to the last command. */
  note(text: string, ok: boolean): void {
    this.noteLine.textContent = text;
    this.noteLine.className = `dev-note ${ok ? 'ok' : 'bad'}`;
    this.fogBox.checked = this.state.fog;
  }

  private designerLabel(on: boolean): void {
    if (!this.actions.designerLabel(on)) this.note('Open the Designer once first (F2 or the Designer button).', false);
  }

  private show(open: boolean): void {
    if (!open) {
      this.stopPicking?.();
      this.stopRepeat();
    }
    this.panel.hidden = !open;
    this.fogBox.checked = this.state.fog;
    this.trackMarker();
    this.trackScales();
    this.drawSounds();
  }

  /** A slider with a marker on its scale showing the value the game world has now (which slides toward the slider, or wanders on its own when the setting is natural). */
  private scale(range: HTMLInputElement, read: () => number, title: string): HTMLElement {
    const marker = make('span', { className: 'dev-now', title });
    this.scales.push({ marker, read, shown: NaN });
    return make('span', { className: 'dev-scale' }, range, marker);
  }

  /** Moves the markers while the panel is open (a rAF loop that stops when it closes; a style write only when a value changes). */
  private trackScales(): void {
    if (this.panel.hidden || this.scaleFrame) return;
    const step = () => {
      this.scaleFrame = 0;
      if (this.panel.hidden) return;
      for (const s of this.scales) {
        const v = Math.max(0, Math.min(100, Math.round(s.read())));
        if (v === s.shown) continue;
        s.shown = v;
        s.marker.style.setProperty('--p', String(v / 100));
        s.marker.dataset.value = String(v);
      }
      this.scaleFrame = requestAnimationFrame(step);
    };
    this.scaleFrame = requestAnimationFrame(step);
  }

  private setTarget(target: { x: number; y: number } | null): void {
    this.target = target;
    this.targetOut.textContent = target ? `${target.x}, ${target.y}` : 'middle of the view';
    this.trackMarker();
  }

  /** Wait for one click on the map and make it the target. The panel steps aside meanwhile so the whole map can be clicked. */
  private pick(): void {
    this.stopPicking?.();
    const canvas = this.actions.canvas();
    const onDown = (ev: PointerEvent) => {
      ev.stopImmediatePropagation();
      ev.preventDefault();
      if (ev.button !== 0) return;
      const tile = this.actions.screenToTile(ev.offsetX, ev.offsetY);
      this.setTarget({ x: Math.max(0, Math.floor(tile.x)), y: Math.max(0, Math.floor(tile.y)) });
      done();
    };
    // Swallow the rest of the click so the game does not select or order anything with it.
    const swallow = (ev: Event) => ev.stopImmediatePropagation();
    const done = () => {
      canvas.removeEventListener('pointerdown', onDown, true);
      canvas.removeEventListener('pointerup', swallow, true);
      canvas.style.cursor = '';
      this.panel.classList.remove('dev-picking');
      this.stopPicking = null;
    };
    canvas.addEventListener('pointerdown', onDown, true);
    canvas.addEventListener('pointerup', swallow, true);
    canvas.style.cursor = 'crosshair';
    this.panel.classList.add('dev-picking');
    this.stopPicking = done;
    showToast('Click the map to choose the target (Esc cancels)', 'info');
  }

  /** Keeps the target marker on its tile while the panel is open; the loop runs only then. */
  private trackMarker(): void {
    const live = this.target !== null && !this.panel.hidden;
    this.marker.hidden = !live;
    if (!live || this.markerFrame) return;
    const step = () => {
      this.markerFrame = 0;
      const target = this.target;
      if (!target || this.panel.hidden) return;
      const canvas = this.actions.canvas();
      const at = this.actions.tileToScreen(target.x + 0.5, target.y + 0.5);
      const c = canvas.getBoundingClientRect();
      const h = this.marker.offsetParent?.getBoundingClientRect();
      this.marker.style.transform = `translate(${c.left - (h?.left ?? 0) + at.x}px, ${c.top - (h?.top ?? 0) + at.y}px)`;
      this.markerFrame = requestAnimationFrame(step);
    };
    this.markerFrame = requestAnimationFrame(step);
  }

  private run(cmd: DevCommand): void {
    this.actions.send({ t: 'dev', cmd });
  }

  private button(label: string, onClick: () => void, title = '', className = ''): HTMLButtonElement {
    const b = make('button', { type: 'button', textContent: label, title, className });
    b.onclick = onClick;
    return b;
  }

  /** Vertical tabs down the left, one page of sections per tab (add a tab for a new class of tool, not a section at the bottom). */
  private tabs(defs: readonly { id: string; label: string; title: string; sections: HTMLElement[] }[]): HTMLElement {
    const list = make('div', { className: 'dev-tabs' });
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-orientation', 'vertical');
    const pages = make('div', { className: 'dev-pages' });
    const buttons: HTMLButtonElement[] = [];
    const views: HTMLElement[] = [];
    const select = (i: number, focus = false) => {
      buttons.forEach((b, j) => {
        b.setAttribute('aria-selected', String(i === j));
        b.tabIndex = i === j ? 0 : -1;
        views[j].hidden = i !== j;
      });
      this.tab = defs[i].id;
      this.drawSounds();
      if (focus) buttons[i].focus();
    };
    defs.forEach((d, i) => {
      const b = make('button', { type: 'button', textContent: d.label, title: d.title, className: 'dev-tab' });
      b.setAttribute('role', 'tab');
      b.onclick = () => select(i);
      b.onkeydown = (ev) => {
        const step = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
        if (step === 0) return;
        ev.preventDefault();
        select((i + step + defs.length) % defs.length, true);
      };
      const view = make('div', { className: 'dev-page' }, ...d.sections);
      view.setAttribute('role', 'tabpanel');
      buttons.push(b);
      views.push(view);
      list.append(b);
      pages.append(view);
    });
    select(Math.max(0, defs.findIndex((d) => d.id === this.tab)));
    return make('div', { className: 'dev-body' }, list, pages);
  }

  private section(title: string, ...content: (Node | string)[]): HTMLElement {
    return make('fieldset', { className: 'dev-section' }, make('legend', { textContent: title }), ...content);
  }

  private row(...content: (Node | string)[]): HTMLDivElement {
    return make('div', { className: 'dev-row' }, ...content);
  }

  private labelled(text: string, control: HTMLElement): HTMLLabelElement {
    return make('label', {}, text, control);
  }

  private number(value: number, min: number, max: number, step = 1): HTMLInputElement {
    return make('input', { type: 'number', value: String(value), min: String(min), max: String(max), step: String(step) });
  }

  /** An owner picker; `anyLabel` adds an extra first choice with value -1 ("Anyone", "Everyone"). */
  private ownerSelect(anyLabel?: string): HTMLSelectElement {
    const select = make('select');
    this.ownerSelects.push({ select, any: anyLabel });
    return select;
  }

  private refreshOwners(): void {
    for (const { select, any } of this.ownerSelects) {
      const keep = select.value;
      select.replaceChildren();
      if (any) select.append(make('option', { value: '-1', textContent: any }));
      select.append(make('option', { value: String(NEUTRAL), textContent: 'Neutral' }));
      const mine = this.players.find((p) => p.id === this.state.myId);
      select.append(make('option', { value: String(this.state.myId), textContent: `You${mine ? ` (${mine.name})` : ''}` }));
      for (const p of this.players) if (p.id !== this.state.myId) select.append(make('option', { value: String(p.id), textContent: p.name }));
      if ([...select.options].some((o) => o.value === keep)) select.value = keep;
    }
  }

  private owner(select: HTMLSelectElement): number {
    return Number(select.value);
  }

  private tile(): { x: number; y: number } {
    if (this.target) return { x: this.target.x, y: this.target.y };
    const { x, y } = this.actions.view();
    return { x: Math.max(0, Math.floor(x)), y: Math.max(0, Math.floor(y)) };
  }

  private worldSection(): HTMLElement {
    const pauseButton = (label: string, mode: 'off' | 'dev' | 'disconnect', title: string) => this.button(label, () => this.run({ kind: 'pause', mode }), title);
    return this.section(
      'World',
      this.row(make('label', { className: 'dev-check' }, this.fogBox, 'Fog of war')),
      this.row(
        pauseButton('Pause', 'dev', 'Stop the simulation (the pause notice shows)'),
        pauseButton('Resume', 'off', 'Run the simulation again'),
        pauseButton('Fake disconnect', 'disconnect', 'Show the “waiting for a player” pause, as when someone drops'),
        this.button('Close in 10 s', () => this.run({ kind: 'closeSoon' }), 'Leave 10 seconds on the count that closes the match (pause, or end the match, first)'),
      ),
      this.row(this.button('Drop my connection', () => this.actions.drop(), 'Close the socket so the client reconnects with its token')),
      this.row(this.labelled('Simulate network', this.linkSelect()), this.labelled('Network graph', this.graphBox())),
      this.row(
        this.button('Designer pause label on', () => this.designerLabel(true), 'Shows the label the open Designer gets while the server holds time still for it (open the Designer first, F2; client only, the simulation is not paused)'),
        this.button('off', () => this.designerLabel(false)),
      ),
      this.row(
        this.labelled('Simulate cutscene input lock', make('input', { type: 'checkbox', onchange: (ev: Event) => (this.state.sceneOn = (ev.target as HTMLInputElement).checked) })),
        make('span', { className: 'muted', textContent: 'Input is held and the Designer refuses to open, as in a cutscene (client only; untick to release)' }),
      ),
    );
  }

  /** Picks a simulated link: messages are held up both ways by its delay, jitter and spikes. */
  private linkSelect(): HTMLSelectElement {
    const select = make('select', { title: 'Holds messages up both ways (client only). Watch moving units, with the network graph on' }, ...LINKS.map((l, i) => make('option', { value: String(i), textContent: l.name })));
    const bad = new BadNetwork();
    select.onchange = () => {
      bad.link = LINKS[Number(select.value)];
      // Set from the first use on: what is still held must come out before anything newer.
      this.actions.hold(bad.hold);
    };
    return select;
  }

  private graphBox(): HTMLInputElement {
    const box = make('input', { type: 'checkbox', checked: net.graph, onchange: () => (net.graph = box.checked) });
    net.onGraph((on) => (box.checked = on));
    return box;
  }

  private spawnSection(): HTMLElement {
    const owner = this.ownerSelect();
    const template = make('select');
    const group = (label: string, structure: boolean) =>
      make('optgroup', { label }, ...DEV_TEMPLATES.filter((t) => t.structure === structure).map((t) => make('option', { value: t.name, textContent: t.name })));
    template.append(group('Units', false), group('Buildings', true));
    const count = this.number(1, 1, 50);
    return this.section(
      'Spawn at the target',
      this.row(this.labelled('Team', owner), this.labelled('Class', template), this.labelled('Count', count)),
      this.row(
        this.button('Spawn', () => this.run({ kind: 'spawn', owner: this.owner(owner), template: template.value, ...this.tile(), count: Math.max(1, Math.min(50, Number(count.value) || 1)) }), 'Instant, fully built and charged; the neutral team’s units attack everyone'),
      ),
    );
  }

  private dropSection(): HTMLElement {
    const owner = this.ownerSelect();
    return this.section(
      'Drop pod',
      this.row(this.labelled('Team', owner), this.button('Drop an HQ here', () => this.run({ kind: 'drop', owner: this.owner(owner), ...this.tile() }), 'A new HQ pod falls with its top-left corner on the target; the Builder, Harvesters and Scouts come out and the Builder queues the starting base. That team cannot give orders until it is unloaded')),
    );
  }

  private matterSection(): HTMLElement {
    const owner = this.ownerSelect();
    const amount = this.number(5000, 1, 1_000_000, 500);
    const field = this.number(5000, 1, 65535, 500);
    return this.section(
      'Matter',
      this.row(this.labelled('Silos of', owner), this.labelled('Amount', amount), this.button('Give', () => this.run({ kind: 'give', owner: this.owner(owner), amount: Math.max(1, Number(amount.value) || 1) }), 'Into their silos, as far as there is room')),
      this.row(this.labelled('Field size', field), this.button('Add matter field here', () => this.run({ kind: 'field', ...this.tile(), amount: Math.max(1, Math.min(65535, Number(field.value) || 1)) }), 'A neutral matter field at the target')),
    );
  }

  /** Pylons whose cables have to go round something, over water and over rock (`cables.ts`). */
  private cableTest(): void {
    const { x, y } = this.tile();
    const paint = (dx: number, dy: number, r: number, elevation: number) => this.run({ kind: 'terrain', x: x + dx, y: y + dy, r, elevation });
    const build = (template: string, dx: number, dy: number) => this.run({ kind: 'spawn', owner: this.state.myId, template, x: x + dx, y: y + dy, count: 1 });
    paint(0, 0, 18, 0);
    for (let i = -6; i <= 6; i++) paint(0, i, 1, -4);
    for (let i = -6; i <= 6; i++) paint(11, i, 1, 3);
    // The middle pair is joined over the water and, on the right, over the ridge; the left one goes round a silo.
    for (const dx of [-13, -5, 5, 16]) build('Power Pylon', dx, 0);
    build('Resource Silo', -9, 0);
    build('Solar Array', -14, 3);
    build('Charging Pad', 17, 3);
  }

  private terrainSection(): HTMLElement {
    const radius = this.number(3, 0, 20);
    const paint = (elevation: number) => this.run({ kind: 'terrain', ...this.tile(), r: Math.max(0, Math.min(20, Math.floor(Number(radius.value) || 0))), elevation });
    const brush = (label: string, elevation: number, title: string) => this.button(label, () => paint(elevation), title);
    return this.section(
      'Paint terrain',
      this.row(this.labelled('Radius', radius)),
      this.row(
        brush('Dry ground', 0, 'Open ground (cells under a building are left alone)'),
        brush('Rock', 3, 'Rock three high: walls and cliffs'),
        brush('Shallow water', -1, 'Shallow water: ground units wade it, slowly'),
        brush('Deep water', -4, 'Deep water: only amphibious and hover drives cross it'),
      ),
      this.row(
        brush('Lava', -7, 'Lava: only hover drives cross it, and they are scorched; a ground unit caught in it burns up'),
        brush('Void', -9, 'A drop with no floor: only fliers cross it, and a ground unit over it is lost'),
      ),
      this.row(this.button('Power cable test', () => this.cableTest(), 'Clears the ground at the target and builds three pairs of linked pylons: past a silo, over a strip of water and over a ridge')),
    );
  }

  private fireSection(): HTMLElement {
    const count = this.number(8, 1, 40);
    return this.section(
      'Fire',
      this.row(
        this.labelled('Count', count),
        this.button('Start fires', () => this.run({ kind: 'fire', ...this.tile(), mode: 'ground', count: Math.max(1, Math.min(40, Number(count.value) || 1)) }), 'Fires on the ground round the target: they burn everything, friend or foe'),
        this.button('Flame burst', () => this.run({ kind: 'fire', ...this.tile(), mode: 'burst', count: Math.max(1, Math.min(40, Number(count.value) || 1)) }), 'Fireballs thrown every way from the target, as a flamethrower unit does when destroyed'),
      ),
    );
  }

  private removeSection(): HTMLElement {
    const owner = this.ownerSelect('Anyone');
    const radius = this.number(6, 1, 200);
    const check = (label: string, on: boolean) => make('input', { type: 'checkbox', checked: on, title: label });
    const units = check('Units', true);
    const buildings = check('Buildings', true);
    const resources = check('Matter fields', false);
    const clearOwner = this.ownerSelect();
    return this.section(
      'Remove',
      this.row(this.labelled('Owner', owner), this.labelled('Radius (tiles)', radius)),
      this.row(make('label', { className: 'dev-check' }, units, 'Units'), make('label', { className: 'dev-check' }, buildings, 'Buildings'), make('label', { className: 'dev-check' }, resources, 'Matter fields')),
      this.row(this.button('Remove around the target', () => this.run({ kind: 'remove', ...this.tile(), r: Math.max(1, Math.min(200, Number(radius.value) || 1)), owner: this.owner(owner), scope: { units: units.checked, buildings: buildings.checked, resources: resources.checked } }))),
      this.row(this.labelled('Everything of', clearOwner), this.button('Destroy all', () => this.run({ kind: 'clear', owner: this.owner(clearOwner) }), 'Every unit and building of that team, anywhere', 'danger')),
    );
  }

  private damageSection(): HTMLElement {
    const amount = this.number(50, 1, 1_000_000, 10);
    const crashBox = make('input', { type: 'checkbox', title: 'Every shot-down flier tumbles on and crashes, instead of about 3 in 10' });
    crashBox.onchange = () => this.actions.effects().alwaysCrash(crashBox.checked);
    const hurt = (hp: number): void => {
      const ids = this.actions.selection();
      if (ids.length === 0) this.note('Nothing is selected.', false);
      else this.run({ kind: 'damage', ids: ids.slice(0, 500), amount: hp });
    };
    return this.section(
      'Selected units and buildings',
      this.row(this.labelled('Damage', amount), this.button('Damage selected', () => hurt(Math.max(1, Math.min(1_000_000, Number(amount.value) || 1))), 'Takes this many hit points off each selected unit or building')),
      this.row(
        this.button('Destroy selected', () => hurt(1_000_000), 'Enough damage to kill whatever is selected', 'danger'),
        this.button('Crash selected fliers', () => {
          // Force the crash for the moment it takes the hit to land and the death to arrive, then go back to the usual odds.
          const effects = this.actions.effects();
          const before = crashBox.checked;
          effects.alwaysCrash(true);
          hurt(1_000_000);
          setTimeout(() => this.actions.effects().alwaysCrash(before), 1500);
        }, 'Destroy the selected units; any that fly are certain to tumble and crash'),
      ),
      this.row(make('label', { className: 'dev-check' }, crashBox, 'Shot-down fliers always crash')),
    );
  }

  /** Unit voice lines on demand (DevCommand 'voice'): one button per line, sounded by the first selected unit whatever its chance and cooldowns. */
  private voiceSection(): HTMLElement {
    // Whose voice: the unit's own (its script's choice), or any speaker, to hear every voice without finding a unit that uses it.
    const speaker = make('select', {}, make('option', { value: '0' }, "The unit's own"), ...VOICE_SPEAKER_NAMES.slice(1).map((name, i) => make('option', { value: String(i + 1) }, name)));
    const say = (line: number): void => {
      const ids = this.actions.selection();
      const chosen = Number(speaker.value);
      if (ids.length === 0) this.note('Nothing is selected.', false);
      else this.run(chosen > 0 ? { kind: 'voice', ids: ids.slice(0, 500), line, speaker: chosen } : { kind: 'voice', ids: ids.slice(0, 500), line });
    };
    const lines = (prefix: string): HTMLButtonElement[] =>
      VOICE_LINE_TAGS.flatMap((tag, line) => (line > 0 && tag.startsWith(prefix) ? [this.button(tag.slice(prefix.length), () => say(line), `Plays ${tag}`)] : []));
    const combat = [VoiceLine.Hit, VoiceLine.BadlyHurt, VoiceLine.Death].map((line) => this.button(VOICE_LINE_TAGS[line].slice(6), () => say(line), `Plays ${VOICE_LINE_TAGS[line]}`));
    return this.section(
      'Voice lines (first selected unit)',
      this.row(this.labelled('Speaker', speaker)),
      this.row('Orders', ...lines('voice.order.')),
      this.row('Finished', ...lines('voice.done.')),
      this.row('In combat', ...combat),
      this.row('Other', ...VOICE_LINE_TAGS.flatMap((tag, line) => (line >= VoiceLine.Select ? [this.button(tag.slice(6), () => say(line), `Plays ${tag}`)] : []))),
    );
  }

  /** The railgun, ion gun, smoke and drone bay, on demand (DevCommand 'weapons'). */
  private weaponsSection(): HTMLElement {
    const onSelected = (action: 'ion' | 'rail' | 'fill' | 'launch' | 'recall' | 'spot'): void => {
      const ids = this.actions.selection();
      if (ids.length === 0) this.note('Nothing is selected.', false);
      else this.run({ kind: 'weapons', action, ids: ids.slice(0, 500), ...this.tile() });
    };
    return this.section(
      'Weapons and modules',
      this.row(
        this.button('Smoke at the target', () => this.run({ kind: 'weapons', action: 'smoke', ids: [], ...this.tile() }), 'Drops three smoke clouds round the marked tile (or the middle of the view)'),
        this.button('Ion selected', () => onSelected('ion'), 'Holds a random working module of each selected unit or building down for a few seconds'),
      ),
      this.row(this.button('Fire selected railguns', () => onSelected('rail'), 'A selected railgun that has a target skips the charge and fires at once')),
      this.row(this.button('Mark enemies as spotted', () => onSelected('spot'), 'Every enemy of the selected units counts as shown by radar for 30 seconds, so mortars and howitzers can fire at them without a scout')),
      this.row(
        this.button('Fill drone bays', () => onSelected('fill'), 'Fills the bays of the selected carriers with Wasps, free'),
        this.button('Launch drones', () => onSelected('launch'), 'Sends every docked drone of the selected carriers out'),
        this.button('Recall drones', () => onSelected('recall'), 'Calls the launched drones back to their carriers'),
      ),
    );
  }

  private repairSection(): HTMLElement {
    const owner = this.ownerSelect('Everyone');
    return this.section(
      'Repair and build',
      this.row(this.labelled('Team', owner)),
      this.row(
        this.button('Heal and recharge', () => this.run({ kind: 'heal', owner: this.owner(owner) }), 'Full health, mended modules, full energy'),
        this.button('Finish construction sites', () => this.run({ kind: 'finish', owner: this.owner(owner) }), 'Complete every site for free'),
      ),
    );
  }

  private weatherSection(): HTMLElement {
    const level = (value: number) => make('input', { type: 'range', min: '0', max: '100', step: '1', value: String(value) });
    const sun = level(100);
    const wind = level(50);
    const sunOut = make('output', { textContent: '100' });
    const windOut = make('output', { textContent: '50' });
    const sunFixed = make('input', { type: 'checkbox' });
    const windFixed = make('input', { type: 'checkbox' });
    // Natural weather, or any forced kind (the engine's Sky); the intensity scales how strong all weather is, and changes slide in.
    const sky = make('select');
    const kinds: [number, string][] = [[-1, 'Natural'], [Sky.Dry, 'Dry'], [Sky.Rain, 'Rain'], [Sky.Storm, 'Storm'], [Sky.Heat, 'Heatwave'], [Sky.Dust, 'Dust storm'], [Sky.Mist, 'Mist']];
    sky.append(...kinds.map(([value, textContent]) => make('option', { value: String(value), textContent })));
    const intensity = level(100);
    const intensityOut = make('output', { textContent: '100' });
    // How long a change of weather takes: natural (15 to 45 s a spell), or a fixed number of seconds (0 is instant).
    const change = make('input', { type: 'number', value: '-1', min: '-1', max: '120', step: '1', title: 'Seconds a change of weather takes; -1 is the natural 15 to 45 s, 0 is instant' });
    const apply = () => {
      sunOut.textContent = sun.value;
      windOut.textContent = wind.value;
      intensityOut.textContent = intensity.value;
      this.run({ kind: 'weather', sun: sunFixed.checked ? Number(sun.value) : -1, wind: windFixed.checked ? Number(wind.value) : -1, sky: Number(sky.value), intensity: Number(intensity.value), change: Math.max(-1, Math.min(120, Math.round(Number(change.value)))) });
    };
    for (const control of [sun, wind, sunFixed, windFixed, sky, intensity, change]) control.onchange = apply;
    for (const [range, out] of [[sun, sunOut], [wind, windOut], [intensity, intensityOut]] as const) range.oninput = () => (out.textContent = range.value);
    const preset = (label: string, s: number, w: number) =>
      this.button(label, () => {
        sunFixed.checked = windFixed.checked = true;
        sun.value = String(s);
        wind.value = String(w);
        apply();
      });
    return this.section(
      'Sunlight, wind and sky',
      this.row(make('label', { className: 'dev-check' }, sunFixed, 'Fix sunlight'), this.scale(sun, () => this.state.daylight, 'Marker: the light level in the game now'), sunOut),
      this.row(make('label', { className: 'dev-check' }, windFixed, 'Fix wind'), this.scale(wind, () => this.state.wind, 'Marker: the wind in the game now'), windOut),
      this.row(this.labelled('Sky', sky)),
      this.row(make('label', { className: 'dev-check' }, 'Intensity', this.scale(intensity, () => this.state.weather.strength, 'Marker: how strongly the weather is felt now (0 while the sky is dry)'), intensityOut)),
      this.row(this.labelled('Change time (s, -1 natural)', change)),
      this.row(
        preset('Noon, gale', 100, 100),
        preset('Night, calm', 0, 0),
        this.button('Thunderstorm', () => {
          sky.value = String(Sky.Storm);
          apply();
        }, 'Force a storm: heavy rain, lightning, less sun and more wind'),
        this.button('Natural cycle', () => {
          sunFixed.checked = windFixed.checked = false;
          sky.value = '-1';
          intensity.value = '100';
          change.value = '-1';
          apply();
        }, 'Let daylight, wind and the weather follow their normal course again'),
      ),
    );
  }

  /** The level's own tunables, as a level can set them: time of day, a stopped clock, a held light range and the unit cap. */
  private levelSettingsSection(): HTMLElement {
    const time = this.number(-1, -1, 119, 1);
    const cycle = make('input', { type: 'checkbox', checked: true });
    const lightMin = this.number(0, 0, 100, 1);
    const lightMax = this.number(100, 0, 100, 1);
    const cap = this.number(MAX_UNITS_PER_PLAYER, 1, MAX_UNITS_PER_PLAYER, 1);
    const apply = () =>
      this.run({
        kind: 'levelSettings',
        time: Math.max(-1, Math.min(119, Math.round(Number(time.value) || 0))),
        cycle: cycle.checked,
        lightMin: Math.max(0, Math.min(100, Math.round(Number(lightMin.value) || 0))),
        lightMax: Math.max(0, Math.min(100, Math.round(Number(lightMax.value) || 0))),
        unitCap: Math.max(1, Math.min(MAX_UNITS_PER_PLAYER, Math.round(Number(cap.value) || 1))),
      });
    return this.section(
      'Level settings',
      this.row(this.labelled('Time of day (s; 0 sunrise, 42 midday, 84 dusk; -1 natural)', time), make('label', { className: 'dev-check' }, cycle, 'Day cycle runs')),
      this.row(this.labelled('Light min', lightMin), this.labelled('Light max', lightMax), this.labelled('Unit cap', cap)),
      this.row(this.button('Apply', apply, 'Jump the clock, hold the light to a range and set the unit cap, for everyone in the room')),
    );
  }

  /** Previews of the pop-in alerts, one per kind (nothing is sent to the server). */
  /**
   * A running list of the sound tags asked for and what the limits did with them, so hooks and limits can be checked
   * before there is any audio. Drawn only while it can be seen.
   */
  private soundSection(): HTMLElement {
    sound.trace = (tag, outcome, silent) => {
      let t = this.soundTags.get(tag);
      if (outcome === 'asked') {
        t ??= { silent, asked: 0, played: 0, cooldown: 0, voices: 0, budget: 0 };
        t.silent = silent;
        this.soundTags.delete(tag); // to the end of the list
        this.soundTags.set(tag, t);
      }
      if (t) t[outcome]++;
      this.scheduleSounds();
    };
    const clear = this.button('Clear', () => {
      this.soundTags.clear();
      this.drawSounds();
    }, 'Empty the list');
    return this.section('Sound tags, newest first', this.row(clear), this.soundLogBox);
  }

  private soundsVisible(): boolean {
    return !this.panel.hidden && this.tab === 'sounds';
  }

  private scheduleSounds(): void {
    if (!this.soundTimer && this.soundsVisible()) this.soundTimer = window.setTimeout(() => this.drawSounds(), 250);
  }

  private drawSounds(): void {
    clearTimeout(this.soundTimer);
    this.soundTimer = 0;
    if (!this.soundsVisible()) return;
    const groups = sound.worldVoices();
    let total = 0;
    for (const g of groups) total += g.real + g.pretend;
    const head = `World voices: ${groups.map((g) => `${g.name} ${g.real + g.pretend}/${g.cap}`).join(', ')}, all ${total}/${WORLD_CAP} (${groups.reduce((n, g) => n + g.pretend, 0)} pretend)`;
    const lines = [...this.soundTags]
      .reverse()
      .map(([tag, t]) => `${tag} × ${t.asked}: played ${t.played}; dropped: cooldown ${t.cooldown}, tag voices ${t.voices}, budget ${t.budget}${t.silent ? '  (no sound)' : ''}`);
    this.soundLogBox.textContent = [head, ...lines].join('\n');
    // Voices run out without anything telling us: look again until they have.
    if (total) this.scheduleSounds();
  }

  private alertsSection(): HTMLElement {
    const sample: Record<ToastKind, string> = {
      ok: 'Restored your saved designs (1 added)',
      info: 'Reinforcements are on the way.',
      warn: 'Your power network is running low.',
      error: 'Program rejected — see the designer.',
    };
    const alert = (kind: ToastKind) => this.button(kind === 'ok' ? 'OK' : kind[0].toUpperCase() + kind.slice(1), () => showToast(sample[kind], kind), `Show a ${kind} alert at the top right`, `dev-alert-${kind}`);
    return this.section('Alerts', this.row(...(['ok', 'info', 'warn', 'error'] as const).map(alert)));
  }

  private stopRepeat(): void {
    if (this.repeatTimer) clearInterval(this.repeatTimer);
    this.repeatTimer = 0;
    if (this.repeatBox) this.repeatBox.checked = false;
  }

  /** Spawn the renderer's visual effects at the target (nothing goes to the server). Lights show best at night: use the Weather tab. */
  private effectsSections(): HTMLElement[] {
    const charge = make('input', { type: 'range', min: '0', max: '100', step: '1', value: '100' });
    const chargeOut = make('output', { textContent: '100%' });
    charge.oninput = () => (chargeOut.textContent = `${charge.value}%`);
    const radius = this.number(1.5, 0.3, 6, 0.1);
    const colour = make('select');
    ['Grey', 'Blue', 'Red', 'Green', 'Yellow', 'Purple', 'Teal', 'Orange'].forEach((name, i) => colour.append(make('option', { value: String(ownerColour(i)), textContent: name })));
    colour.value = String(ownerColour(1));
    this.repeatBox = make('input', { type: 'checkbox' });
    const options = (): EffectOptions => ({ power: Number(charge.value) / 100, colour: Number(colour.value), radius: Math.max(0.3, Math.min(6, Number(radius.value) || 1.5)) });
    const at = () => {
      const t = this.tile();
      return { x: t.x + 0.5, y: t.y + 0.5 };
    };
    // The last thing spawned, so Repeat can run it again every 1.2 s while the panel is open.
    let last: () => void = () => undefined;
    const fire = (fn: () => void) => () => {
      last = fn;
      fn();
    };
    this.repeatBox.onchange = () => {
      if (this.repeatTimer) clearInterval(this.repeatTimer);
      this.repeatTimer = this.repeatBox?.checked ? window.setInterval(() => (this.panel.hidden ? this.stopRepeat() : last()), 1200) : 0;
    };
    const groups = EFFECT_GROUPS.map((g) =>
      this.section(
        g.title,
        make('div', { className: 'dev-grid' }, ...g.effects.map((e) => this.button(e.label, fire(() => e.spawn(this.actions.effects(), at().x, at().y, performance.now(), options())), e.title))),
      ),
    );
    return [
      this.section(
        'Settings',
        this.row(this.labelled('Radius (tiles)', radius), this.labelled('Shield colour', colour)),
        this.row(make('label', { className: 'dev-check' }, 'Battery charge'), charge, chargeOut),
        this.row(make('label', { className: 'dev-check' }, this.repeatBox, 'Repeat the last one every 1.2 s')),
        this.row(
          this.button('Spawn everything', fire(() => spawnAll(this.actions.effects(), at().x, at().y, performance.now(), options())), 'The whole catalogue in a grid around the target'),
          this.button('Barrage', fire(() => barrage(this.actions.effects(), at().x, at().y, performance.now(), 40, 8, options())), '40 random blasts over 8 tiles, for judging a big fight'),
          this.button('Clear effects', () => this.actions.effects().clear(), 'Remove every blast, spark and light now'),
        ),
      ),
      ...groups,
    ];
  }

  /** The mission the match runs, from the server's `missionState` (undefined: an ordinary match, or before the first message). */
  setMission(msg: { objectives: readonly { key: string; text: string; state: string }[]; triggers?: readonly string[] } | undefined): void {
    const fill = (select: HTMLSelectElement, values: readonly { value: string; label: string }[]): void => {
      const keep = select.value;
      select.replaceChildren(...values.map((v) => make('option', { value: v.value, textContent: v.label })));
      if (values.some((v) => v.value === keep)) select.value = keep;
    };
    fill(this.missionTriggers, (msg?.triggers ?? []).map((t) => ({ value: t, label: t })));
    fill(this.missionObjectives, (msg?.objectives ?? []).map((o) => ({ value: o.key, label: `${o.key}: ${o.state}` })));
    this.missionNote.hidden = msg !== undefined;
    this.missionBody.hidden = msg === undefined;
  }

  /** A `missionLog` message: entries numbered from `from`; ones already shown are skipped, and at most 200 lines are kept. */
  addMissionLog(from: number, entries: readonly { tick: number; text: string }[]): void {
    const skip = Math.max(0, this.missionLogCount - from);
    const lines = entries.slice(skip).map((e) => `${e.tick}  ${e.text}`);
    if (!lines.length) return;
    this.missionLogCount = Math.max(this.missionLogCount, from) + lines.length;
    const box = this.missionLogBox;
    const text = (box.textContent ? `${box.textContent}\n` : '') + lines.join('\n');
    box.textContent = text.split('\n').slice(-200).join('\n');
    box.scrollTop = box.scrollHeight;
  }

  private missionSection(): HTMLElement {
    this.missionNote.textContent = 'This match has no mission (only campaign levels do).';
    this.missionNote.className = 'dev-note muted';
    const states = make('select');
    for (const s of ['hidden', 'shown', 'done', 'failed']) states.append(make('option', { value: s, textContent: s }));
    states.value = 'done';
    const choice = this.number(1, 1, 99);
    const aiSlot = this.number(2, 1, 8);
    const groupNo = this.number(1, 1, 8);
    const nextLevel = make('input', { type: 'text', value: '', maxLength: 40, placeholder: 'level id' });
    nextLevel.title = 'A level of this campaign (its file name without .json)';
    const hintText = make('input', { type: 'text', value: 'Try this first', maxLength: 400 });
    const hintTicks = this.number(50, 0, 6000);
    const commsSpeaker = make('input', { type: 'text', value: 'Command', maxLength: 48 });
    const commsPortrait = make('input', { type: 'text', value: '', maxLength: 100, placeholder: 'none: static' });
    const commsText = make('input', { type: 'text', value: 'Commander, this is Command. [wait 1s]Do you read me?', maxLength: 400 });
    const commsTicks = this.number(0, 0, 6000);
    const raiseComms = (mode: 'bottom' | 'modal' | 'critical'): void => this.run({ kind: 'missionComms', mode, speaker: commsSpeaker.value, text: commsText.value, portrait: commsPortrait.value.trim(), ticks: Math.trunc(commsTicks.valueAsNumber) || 0 });
    const pointPart = make('select');
    for (const part of UI_PARTS) pointPart.append(make('option', { value: part, textContent: part }));
    const askPrompt = make('input', { type: 'text', value: 'Which way?', maxLength: 400 });
    const askOptions = [make('input', { type: 'text', value: 'Left', maxLength: 60 }), make('input', { type: 'text', value: 'Right', maxLength: 60 }), make('input', { type: 'text', placeholder: '(optional)', maxLength: 60 }), make('input', { type: 'text', placeholder: '(optional)', maxLength: 60 })];
    aiSlot.title = 'The slot of a computer faction of the level';
    const slot = this.number(-1, -1, 8);
    slot.title = 'The faction slot (1 is you); -1 means every faction';
    this.missionBody.replaceChildren(
      this.row(
        this.labelled('Trigger', this.missionTriggers),
        this.button(
          'Fire',
          () => {
            if (this.missionTriggers.value) this.run({ kind: 'missionFire', trigger: this.missionTriggers.value });
          },
          'Run the trigger now, whether or not it is enabled',
        ),
      ),
      this.row(
        this.labelled('Objective', this.missionObjectives),
        states,
        this.button(
          'Set',
          () => {
            if (this.missionObjectives.value) this.run({ kind: 'missionObjective', key: this.missionObjectives.value, state: states.value });
          },
          'Set the objective to this state',
        ),
      ),
      this.row(
        this.labelled('Immune: slot', slot),
        this.button('On', () => this.run({ kind: 'missionImmune', slot: Math.trunc(slot.valueAsNumber), on: true }), 'Nothing of that faction (or of every faction) loses hit points'),
        this.button('Off', () => this.run({ kind: 'missionImmune', slot: Math.trunc(slot.valueAsNumber), on: false })),
      ),
      this.row(
        make('span', { textContent: 'Cutscene' }),
        this.button('Skip', () => this.run({ kind: 'missionScene', action: 'skip' }), 'Skip the cutscene as the player\'s Skip does: its waits end at once, its world calls still run'),
        this.button('End', () => this.run({ kind: 'missionScene', action: 'end' }), 'End the cutscene at once, without playing the rest of it'),
        this.button('Follow unit here', () => this.run({ kind: 'missionFollow', ...this.tile(), zoom: 200, ticks: 20 }), 'The camera eases onto the unit nearest the target (or the middle of the view) and keeps it centred, as follow(U_X, 200, 20) does; starts a scene that lets the world run if none is on. Press End to let go'),
      ),
      this.row(
        this.labelled('AI: slot', aiSlot),
        this.button('On', () => this.run({ kind: 'missionAi', slot: Math.trunc(aiSlot.valueAsNumber), action: 'on' }), 'Let that computer faction think again'),
        this.button('Off', () => this.run({ kind: 'missionAi', slot: Math.trunc(aiSlot.valueAsNumber), action: 'off' }), 'Freeze that computer faction: it builds and orders nothing'),
        this.button('Attack here', () => this.run({ kind: 'missionAi', slot: Math.trunc(aiSlot.valueAsNumber), action: 'attack', ...this.tile() }), 'Send its idle fighters to the target (or the middle of the view)'),
        this.button('No attacks 2 min', () => this.run({ kind: 'missionAi', slot: Math.trunc(aiSlot.valueAsNumber), action: 'quiet', ticks: 1200 }), 'Hold its attack waves back for two minutes, as aiNoAttack does; it carries on building'),
      ),
      this.row(
        this.labelled('Spawn group', groupNo),
        ...(['spawn', 'order', 'hold', 'release', 'remove'] as const).map((action) =>
          this.button(action, () => this.run({ kind: 'missionGroup', action, group: Math.trunc(groupNo.valueAsNumber), slot: Math.trunc(aiSlot.valueAsNumber), ...this.tile() }), 'Spawn group, as spawn(..., group) and the group calls do: spawn four Scouts for the AI slot above at the target (or the middle of the view); order attack-moves them there; hold and release freeze and free them; remove takes them out'),
        ),
      ),
      this.row(
        this.labelled('Player choice', choice),
        this.button('Choose', () => this.run({ kind: 'missionChoice', choice: Math.trunc(choice.valueAsNumber) }), 'Act as if the player had picked this option: raises the script\'s PlayerChoice event'),
      ),
      this.row(
        this.labelled('Next level', nextLevel),
        this.button('Go there', () => this.run({ kind: 'missionNext', mode: 'level', level: nextLevel.value.trim() }), 'After a win the campaign goes to this level, as next(L_...) does'),
        this.button('End', () => this.run({ kind: 'missionNext', mode: 'end' }), 'After a win the campaign finishes, as next(END) does'),
        this.button('Default', () => this.run({ kind: 'missionNext', mode: 'default' }), 'The campaign\'s own order again, as next(DEFAULT) does'),
      ),
      this.row(
        this.labelled('Hint text', hintText),
        this.labelled('ticks', hintTicks),
        this.button('Hint', () => this.run({ kind: 'missionHint', text: hintText.value, ticks: Math.trunc(hintTicks.valueAsNumber) || 0 }), 'Show the hint banner under the objectives, as the hint call does (0 ticks: the length follows the text)'),
      ),
      this.row(
        this.labelled('Comms speaker', commsSpeaker),
        this.labelled('portrait file', commsPortrait),
        this.labelled('text', commsText),
        this.labelled('ticks', commsTicks),
        this.button('Bottom', () => raiseComms('bottom'), 'Show an NPC message as a toast at the bottom of the screen (hover or click it for the full panel), as comms(S_..., BOTTOM) does. Leave the portrait empty (or name a file that is not in the campaign) to see the CRT static'),
        this.button('Modal', () => raiseComms('modal'), 'Show it centred over a dimmed screen until closed (click, Esc or Enter), as comms(S_..., MODAL) does. Messages queue one at a time'),
        this.button('Critical', () => raiseComms('critical'), 'Like Bottom, but the next line waits for it to end, as comms(S_..., CRITICAL) does'),
        this.button(
          'Send four',
          () =>
            (['bottom', 'bottom', 'critical', 'bottom'] as const).forEach((mode, i) =>
              window.setTimeout(
                () => this.run({ kind: 'missionComms', mode, speaker: commsSpeaker.value, text: `Line ${i + 1}${mode === 'critical' ? ', critical' : ''}. ${commsText.value}`, portrait: commsPortrait.value.trim(), ticks: Math.trunc(commsTicks.valueAsNumber) || 0 }),
                i * 1000,
              ),
            ),
          'Normal, normal, critical, normal, a second apart: an interruption, a wait, and the history',
        ),
      ),
      this.row(
        this.labelled('Point at', pointPart),
        this.button('Point', () => this.run({ kind: 'missionPoint', part: pointPart.value as UiPart }), 'Outline that part of the screen, as point(UI_...) does; Overlay: Clear all removes it'),
      ),
      this.row(
        this.labelled('Prompt', askPrompt),
        ...askOptions,
        this.button('Ask', () => this.run({ kind: 'missionAsk', prompt: askPrompt.value, options: askOptions.map((o) => o.value.trim()).filter((v) => v.length > 0) }), 'Raise a choice prompt with the filled options (2 to 4), as the ask calls do; the pick raises PlayerChoice'),
      ),
      this.row(
        make('span', { textContent: 'Point of interest' }),
        this.button('Place here', () => this.run({ kind: 'missionPoi', action: 'add', ...this.tile() }), 'Mark the target (or the middle of the view) as a point of interest: a bouncing triangle that goes once the spot is in sight (with fog on), raising the script\'s Seen event with its id; off screen it also gets an edge arrow'),
        this.button('Clear all', () => this.run({ kind: 'missionPoi', action: 'clear' }), 'Remove every point of interest'),
      ),
      this.row(
        make('span', { textContent: 'Overlay' }),
        this.button('Highlight here', () => this.run({ kind: 'missionOverlay', action: 'region', ...this.tile() }), 'Outline a 6 by 6 region round the target (or the middle of the view)'),
        this.button('Arrow here', () => this.run({ kind: 'missionOverlay', action: 'arrow', ...this.tile() }), 'Put a bobbing arrow over the target tile'),
        this.button('Clear all', () => this.run({ kind: 'missionOverlay', action: 'clear' }), 'Remove every highlight and arrow'),
      ),
      this.row(
        make('span', { textContent: 'Cue' }),
        this.button('Explosion', () => this.run({ kind: 'missionCue', cue: 'effect', effect: 0, ...this.tile() }), 'A visual-only fireball at the target, as the effect call makes it'),
        this.button('Sparks', () => this.run({ kind: 'missionCue', cue: 'effect', effect: 1, ...this.tile() }), 'A burst of sparks at the target'),
        this.button('Smoke', () => this.run({ kind: 'missionCue', cue: 'effect', effect: 2, ...this.tile() }), 'A cloud of dust and smoke at the target'),
        this.button('Ping', () => this.run({ kind: 'missionCue', cue: 'sound', sound: 0 }), 'Play the ping cue sound'),
        this.button('Alarm', () => this.run({ kind: 'missionCue', cue: 'sound', sound: 1 }), 'Play the alarm cue sound'),
      ),
    );
    this.setMission(undefined);
    return this.section('Mission', this.missionNote, this.missionBody);
  }

  private endSection(): HTMLElement {
    const buttons = OUTCOMES.map(({ outcome, label, title }) => this.button(label, () => this.run({ kind: 'end', outcome }), title));
    return this.section(
      'End the match',
      make('div', { className: 'dev-grid' }, ...buttons),
      this.row(
        this.button('Knocked out (spectate prompt)', () => this.run({ kind: 'defeat' }), 'Show the defeat choice without ending the match'),
        this.button('Allow normal ending again', () => this.run({ kind: 'reopen' }), 'After a dev ending, let the real victory check end the match'),
      ),
    );
  }
}
