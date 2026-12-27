/*
 * Dev Options > Gallery: shows every interface piece the level editor and campaigns added, on demand, with no campaign or
 * special setup. Nothing here goes to the server and nothing is simulated: each button builds the message or cue the server
 * would send (`devGalleryLogic.ts`) and hands it to the client's own handler (`host.feed`), so the real comms box, objectives
 * panel, scene bars, banners, map markers and Designer code are what you see. Imported only by `devTools.ts`, which main.ts
 * loads behind `__WST_DEV_TOOLS__`. Reduce motion is respected by the pieces themselves; this panel has no timers or animation.
 */
import { UI_PARTS, type CommsMode, type Cue, type ServerMessage, type UiPart } from '@wst/engine';
import { setOwnerColours } from './renderer';
import type { ClientState } from './state';
import {
  ANNOTATED_TEXT,
  choiceCue,
  COMMS_PRESETS,
  HELP_TEXT,
  previewId,
  commsCue,
  emptyMission,
  fadeCue,
  hintCue,
  LONG_TEXT,
  missionMessage,
  sampleClasses,
  sampleLimits,
  sampleOverlays,
  samplePois,
  SAMPLE_COLOURS,
  SAMPLE_OBJECTIVES,
  SHORT_TEXT,
  sayCue,
  withObjective,
  type GalleryMission,
  type View,
} from './devGalleryLogic';

export interface GalleryHost {
  /** Hands a message to the client's own `handle`, as if the server had sent it. */
  feed(msg: ServerMessage): void;
  view(): View;
  /** Redraws what depends on faction colours. */
  restyle(): void;
  state: ClientState;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}
const btn = (label: string, run: () => void, title = ''): HTMLButtonElement => el('button', { type: 'button', textContent: label, title, onclick: run });
const row = (...c: (Node | string)[]): HTMLDivElement => el('div', { className: 'dev-row' }, ...c);
const labelled = (text: string, control: HTMLElement): HTMLLabelElement => el('label', {}, text, control);
const section = (title: string, ...c: (Node | string)[]): HTMLElement => el('fieldset', { className: 'dev-section' }, el('legend', { textContent: title }), ...c);
const note = (text: string): HTMLDivElement => el('div', { className: 'dev-note muted', textContent: text });
const select = (options: readonly { value: string; label: string }[]): HTMLSelectElement => {
  const s = el('select');
  for (const o of options) s.append(el('option', { value: o.value, textContent: o.label }));
  return s;
};

/** The Gallery tab's sections. */
export function gallerySections(host: GalleryHost): HTMLElement[] {
  const mission: GalleryMission = emptyMission();
  const send = (): void => host.feed(missionMessage(mission));
  const cue = (c: Cue): void => host.feed({ t: 'cue', cue: c });
  const map = (): { width: number; height: number } => ({ width: host.state.terrain.width, height: host.state.terrain.height });

  // --- NPC messages ---
  const preset = select(COMMS_PRESETS.map((p) => ({ value: p.id, label: p.label })));
  const speaker = el('input', { type: 'text', value: COMMS_PRESETS[0].speaker, maxLength: 48 });
  const portrait = el('input', { type: 'text', value: '', maxLength: 100, placeholder: 'none: CRT static' });
  preset.onchange = () => {
    const p = COMMS_PRESETS.find((x) => x.id === preset.value);
    if (p) {
      speaker.value = p.speaker;
      portrait.value = p.portrait;
    }
  };
  const textKind = select([
    { value: 'short', label: 'Short line' },
    { value: 'annotated', label: 'With [wait] and [play]' },
    { value: 'long', label: 'Very long text' },
    { value: 'custom', label: 'Custom text' },
  ]);
  const custom = el('input', { type: 'text', value: 'Custom message.', maxLength: 400 });
  const text = (): string => (textKind.value === 'annotated' ? ANNOTATED_TEXT : textKind.value === 'long' ? LONG_TEXT : textKind.value === 'custom' ? custom.value : SHORT_TEXT);
  const ticks = el('input', { type: 'number', value: '0', min: '0', max: '6000', step: '1' });
  const voiceTag = el('input', { type: 'text', value: '', maxLength: 100, placeholder: 'sound tag (none: silent)' });
  const comms = (mode: CommsMode, extra: { help?: string; silent?: boolean } = {}, line = text()): void =>
    cue(commsCue(mode, speaker.value || 'Command', line, portrait.value.trim(), Math.trunc(ticks.valueAsNumber) || 0, { ...extra, ...(voiceTag.value.trim() && !extra.silent ? { voice: voiceTag.value.trim() } : {}) }));
  const messages = section(
    'NPC messages',
    row(labelled('Speaker kind', preset), labelled('name', speaker), labelled('portrait file', portrait)),
    row(labelled('Text', textKind), custom, labelled('ticks (0: by length)', ticks), labelled('voice', voiceTag)),
    row(
      btn('Bottom box', () => comms('bottom'), 'A small message (toast) at the bottom of the playfield; hover or click it for the Comms panel'),
      btn('With help', () => comms('bottom', { help: HELP_TEXT }), 'A line with on-screen help, its key tags replaced by your keys'),
      btn('Critical', () => comms('critical'), 'The same panel; on a mission the next line would wait for it'),
      btn('Silent', () => comms('bottom', { silent: true }), 'A line that lost its turn: history only, with no sound (needs an earlier line to show the tab)'),
      btn('Modal', () => comms('modal'), 'Centred over a dimmed screen until closed (click, Esc or Enter)'),
      btn('Four lines', () => {
        // Stands in for the server: the second cuts the first off, and the last never gets its turn.
        const lines = [() => comms('bottom', {}, `One. ${text()}`), () => comms('bottom', {}, `Two. ${text()}`), () => comms('critical', {}, `Three. ${text()}`), () => comms('bottom', { silent: true }, `Four, never spoken. ${text()}`)];
        lines.forEach((say, i) => window.setTimeout(say, i * 1000));
      }, 'Normal, normal, critical, silent, a second apart: a cut, the history and a silent line'),
    ),
  );

  // --- Pointing at the interface ---
  const part = select(UI_PARTS.map((p) => ({ value: p, label: p })));
  const pointing = section(
    'Point at the interface',
    row(
      labelled('Part', part),
      btn('Point', () => {
        mission.overlays = [...mission.overlays.filter((o) => !o.ui), { id: previewId(), x: 0, y: 0, w: 0, h: 0, unit: -1, ui: part.value as UiPart }];
        send();
      }, 'Outline that part of the screen, as point(UI_...) does; a part not on screen is outlined when it appears'),
      btn('Stop', () => {
        mission.overlays = mission.overlays.filter((o) => !o.ui);
        send();
      }),
    ),
  );

  // --- Prompts and hints ---
  const prompts = section(
    'Hints and choices',
    row(
      btn('Hint', () => cue(hintCue('Try building a harvester first.')), 'The hint banner under the objectives'),
      btn('Long hint', () => cue(hintCue(LONG_TEXT.slice(0, 220), 80))),
      btn('Ask: 2 options', () => cue(choiceCue('Which way?', ['Left', 'Right']))),
      btn('Ask: 4 options', () => cue(choiceCue('Pick an approach.', ['Attack now', 'Wait for dark', 'Send a scout', 'Fall back']))),
      btn('Close prompt', () => cue(choiceCue('', []))),
    ),
    note('A pick is sent to the server as a normal choice message; with no mission it is ignored.'),
  );

  // --- Objectives ---
  const objKey = select(SAMPLE_OBJECTIVES.map((o) => ({ value: o.key, label: o.key })));
  const objState = select(['hidden', 'shown', 'done', 'failed'].map((s) => ({ value: s, label: s })));
  objState.value = 'done';
  const objectives = section(
    'Objectives panel',
    row(
      btn('Show sample objectives', () => {
        mission.objectives = SAMPLE_OBJECTIVES;
        send();
      }, 'One objective open, done and failed, one hidden (not listed), one optional'),
      btn('Clear panel', () => {
        mission.objectives = [];
        send();
      }),
    ),
    row(
      labelled('Objective', objKey),
      objState,
      btn('Set', () => {
        mission.objectives = withObjective(mission.objectives.length ? mission.objectives : SAMPLE_OBJECTIVES, objKey.value, objState.value);
        send();
      }, 'Changes one objective: done and failed play their sound and highlight once'),
    ),
    note('There is no countdown element in the objectives panel (a "survive" level shows no timer), so there is nothing to preview for it.'),
  );

  // --- Scene ---
  const scene = section(
    'Cutscene',
    row(
      btn('Begin (paused)', () => {
        mission.scene = 'paused';
        mission.skipping = false;
        send();
      }, 'Letterbox bars, hidden interface, Skip button; Esc skips'),
      btn('Begin (running)', () => {
        mission.scene = 'running';
        mission.skipping = false;
        send();
      }),
      btn('Skipping', () => {
        mission.scene = mission.scene ?? 'paused';
        mission.skipping = true;
        send();
      }, 'The state a scene is in after Skip: the button is disabled and the rest is cut'),
      btn('End', () => {
        mission.scene = undefined;
        mission.skipping = false;
        send();
      }),
    ),
    row(
      btn('Say: short', () => cue(sayCue('Mara', SHORT_TEXT)), 'The dialogue box (say); works with or without a scene'),
      btn('Say: long', () => cue(sayCue('Mara', LONG_TEXT, 150))),
      btn('Fade out', () => cue(fadeCue(1)), 'Needs a scene to be on'),
      btn('Fade in', () => cue(fadeCue(0))),
    ),
    note('The Skip button sends a real skip message to the server, which has no scene and ignores it. End the preview with End.'),
  );

  // --- Map markers ---
  const markers = section(
    'Points, highlights and arrows',
    row(
      btn('Points of interest', () => {
        const { width, height } = map();
        mission.pois = samplePois(host.view(), width, height);
        send();
      }, 'One at the view centre and four far off each edge, which show as edge arrows'),
      btn('Highlights and arrows', () => {
        const { width, height } = map();
        mission.overlays = sampleOverlays(host.view(), width, height);
        send();
      }, 'Two region outlines (one off screen) and two arrows (one off screen)'),
      btn('Clear all', () => {
        mission.pois = [];
        mission.overlays = [];
        send();
      }),
    ),
    note('Pan the map to see the edge arrows follow the screen edge. They are hidden while a scene is on.'),
  );

  // --- Effect, sound and music cues ---
  const track = el('input', { type: 'text', value: '', maxLength: 80, placeholder: 'track id' });
  const at = (): { x: number; y: number } => {
    const v = host.view();
    return { x: v.x, y: v.y };
  };
  const cues = section(
    'Effect, sound and music cues',
    row(
      btn('Explosion', () => host.feed({ t: 'cue', cue: { kind: 'effect', id: 0, ticks: 0, effect: 'explosion', size: 3, ...at() } })),
      btn('Sparks', () => host.feed({ t: 'cue', cue: { kind: 'effect', id: 0, ticks: 0, effect: 'sparks', size: 3, ...at() } })),
      btn('Smoke', () => host.feed({ t: 'cue', cue: { kind: 'effect', id: 0, ticks: 0, effect: 'smoke', size: 4, ...at() } })),
    ),
    row(...['mission.ping', 'mission.alarm', 'mission.beacon', 'mission.rumble'].map((tag) => btn(tag.slice(8), () => host.feed({ t: 'cue', cue: { kind: 'sound', id: 0, ticks: 0, tag } }), `Plays ${tag}`))),
    row(
      labelled('Music', track),
      btn('Play', () => host.feed({ t: 'cue', cue: { kind: 'music', id: 0, ticks: 0, track: track.value.trim() } }), 'Prefer this track; one the game does not have is ignored'),
      btn('Usual choice', () => host.feed({ t: 'cue', cue: { kind: 'music', id: 0, ticks: 0, track: '' } })),
    ),
  );

  // --- Faction colours ---
  const colours = section(
    'Faction colours',
    row(
      btn('Apply sample level colours', () => {
        setOwnerColours(new Map(Object.entries(SAMPLE_COLOURS).map(([k, v]) => [Number(k), v])));
        host.restyle();
      }, 'Owners 1 to 4 in magenta, teal, yellow and violet, as a level with its own colours would'),
      btn('Clear', () => {
        setOwnerColours(undefined);
        host.restyle();
      }, 'Back to the default palette'),
    ),
  );

  // --- Designer ---
  const designer = section(
    'Designer: mission badges and limits',
    row(
      btn('Add sample level classes', () => host.feed({ t: 'blueprints', list: sampleClasses(host.state.myId) }), 'Five "Sample:" classes with Mission badges and each lock state, one barred; they stay until the page reloads. Open the Designer (F2) to see them'),
      btn('Apply sample part limits', () => {
        const l = sampleLimits();
        host.state.partLimits = { chassis: new Set(l.chassis), modules: new Set(l.modules), counts: l.counts, designs: l.designs };
      }, 'Only a few parts offered, one capped at 1 per design, 3 designs of your own: the Designer greys out the rest. Close and reopen the Designer to redraw'),
      btn('Clear limits', () => {
        host.state.partLimits = undefined;
      }),
    ),
    note('The server still enforces nothing here: this is the Designer’s own drawing of a limited mission.'),
  );

  const links = section(
    'Elsewhere',
    note('Campaign end screen, briefing, progress and design stores: Dev strips on the main menu and the campaign overview and briefing. Level editor panels: the Dev strip at the bottom right of the editor (Load sample level with everything). Real mission queue and triggers: Mission tab.'),
  );

  return [messages, pointing, prompts, objectives, scene, markers, cues, colours, designer, links];
}
