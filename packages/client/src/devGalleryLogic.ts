/*
 * Dev only: the sample data of Dev Options > Gallery. Pure (no DOM, no network): each builder returns the same message or
 * cue object the server would send, so the gallery feeds it to the client's real handler and the real UI draws it. Imported
 * only by `devGallery.ts` (itself behind `__WST_DEV_TOOLS__`), never by game code. Tested in `test/dev-gallery.test.ts`.
 */
import { PART_LIST, type BlueprintInfo, type Cue, type CommsMode, type OverlayInfo, type ServerMessage } from '@wst/engine';
import type { MissionObjective } from './objectives';
import type { Poi } from './poi';

/** Texts for the comms and hint previews. */
export const SHORT_TEXT = 'Commander, this is Command. Hold the ridge.';
/** The briefing annotation: a pause, then a sound, in the middle of a line. */
export const ANNOTATED_TEXT = 'Commander, this is Command. [wait 1s]We have a visitor. [play mission.ping]Stay sharp. [wait 2s]Out.';
export const LONG_TEXT = Array.from({ length: 6 }, (_, i) => `Sentence ${i + 1}: the relay is down, the east wall is thin, and every drone we have is already on the ridge.`).join(' ');

let nextId = 9000;
/** Cue ids a preview uses (the client does not care what they are, only that they differ). */
export const previewId = (): number => nextId++;

/** A comms cue, as the director sends it. An empty portrait leaves the field out (the CRT static shows). */
export function commsCue(mode: CommsMode, speaker: string, text: string, portrait = '', ticks = 0, extra: { help?: string; voice?: string; silent?: boolean } = {}): Cue {
  return { kind: 'comms', id: previewId(), ticks, mode, speaker, text, ...(portrait ? { portrait } : {}), ...extra };
}

/** On-screen help with key tags, for the comms preview. */
export const HELP_TEXT = 'Drag a box round them, then [key order] on the ground. [key commsLog] opens messages.';

export const hintCue = (text: string, ticks = 0): Cue => ({ kind: 'hint', id: previewId(), ticks, text });
export const choiceCue = (prompt: string, options: readonly string[]): Cue => ({ kind: 'choice', id: previewId(), ticks: 0, prompt, options: [...options] });
export const sayCue = (speaker: string, text: string, ticks = 60): Cue => ({ kind: 'say', id: previewId(), ticks, speaker, text });
export const fadeCue = (to: 0 | 1, ticks = 20): Cue => ({ kind: 'fade', id: previewId(), ticks, to });

/** The speaker kinds the comms preview offers: a typed name with a portrait name, or none (the CRT static). */
export const COMMS_PRESETS: readonly { id: string; label: string; speaker: string; portrait: string }[] = [
  { id: 'static', label: 'Static (no portrait)', speaker: 'Command', portrait: '' },
  { id: 'missing', label: 'Missing picture (falls back to static)', speaker: 'Mara', portrait: 'missing-portrait.png' },
  { id: 'unsafe', label: 'Rejected reference (static)', speaker: 'Intruder', portrait: 'https://example.invalid/x.png' },
];

/** Sample objectives, one in each state a player can meet (hidden is never listed, which is the point of that row). */
export const SAMPLE_OBJECTIVES: readonly MissionObjective[] = [
  { key: 'hq', text: 'Keep your headquarters standing', state: 'shown' },
  { key: 'relay', text: 'Reach the relay', state: 'done' },
  { key: 'turrets', text: 'Silence every turret', state: 'failed' },
  { key: 'secret', text: 'A hidden objective (never listed)', state: 'hidden' },
  { key: 'extra', text: 'Optional: gather five harvesters', state: 'shown' },
];

/** The same objectives with one key set to a state (an unknown key is added). */
export function withObjective(list: readonly MissionObjective[], key: string, state: string): MissionObjective[] {
  const found = list.some((o) => o.key === key);
  const next = list.map((o) => (o.key === key ? { ...o, state } : o));
  return found ? next : [...next, { key, text: key, state }];
}

/** Everything one `missionState` message carries; the gallery keeps one of these and sends it whole after each change. */
export interface GalleryMission {
  objectives: readonly MissionObjective[];
  pois: readonly Poi[];
  overlays: readonly OverlayInfo[];
  scene?: 'paused' | 'running';
  skipping?: boolean;
}

export const emptyMission = (): GalleryMission => ({ objectives: [], pois: [], overlays: [] });

export function missionMessage(m: GalleryMission): Extract<ServerMessage, { t: 'missionState' }> {
  return {
    t: 'missionState',
    objectives: m.objectives.map((o) => ({ ...o })),
    pois: m.pois.map((p) => ({ ...p })),
    overlays: m.overlays.map((o) => ({ ...o })),
    ...(m.scene ? { scene: m.scene, skipping: m.skipping === true } : {}),
  };
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** A view: its centre and the radius in tiles it shows (as `DevToolsActions.view` gives it). */
export interface View {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/** Points of interest: one in the middle of the view, one just inside it, and four far beyond each edge (clamped to the map) so the edge arrows show. */
export function samplePois(view: View, width: number, height: number): Poi[] {
  const far = Math.max(8, view.radius * 3);
  const at = (id: number, dx: number, dy: number): Poi => ({ id, x: clamp(Math.round(view.x + dx), 0, width - 1), y: clamp(Math.round(view.y + dy), 0, height - 1) });
  return [at(1, 0, 0), at(2, far, 0), at(3, -far, 0), at(4, 0, far), at(5, 0, -far)];
}

/** Highlights and arrows: a region in view, a region off the right edge, and arrows on spots (unit -1) in view and off the bottom edge. */
export function sampleOverlays(view: View, width: number, height: number): OverlayInfo[] {
  const far = Math.max(8, view.radius * 3);
  const x = (v: number): number => clamp(Math.round(v), 0, Math.max(0, width - 7));
  const y = (v: number): number => clamp(Math.round(v), 0, Math.max(0, height - 7));
  return [
    { id: 1, x: x(view.x - 3), y: y(view.y - 3), w: 6, h: 6, unit: -1 },
    { id: 2, x: x(view.x + far), y: y(view.y), w: 6, h: 6, unit: -1 },
    { id: 3, x: clamp(Math.round(view.x + 4), 0, width - 1), y: clamp(Math.round(view.y), 0, height - 1), w: 0, h: 0, unit: -1 },
    { id: 4, x: clamp(Math.round(view.x), 0, width - 1), y: clamp(Math.round(view.y + far), 0, height - 1), w: 0, h: 0, unit: -1 },
  ];
}

/** A sample level colour set: owners 1 to 4 in colours the default palette does not use. */
export const SAMPLE_COLOURS: Readonly<Record<number, number>> = { 1: 0xff00aa, 2: 0x00e5c8, 3: 0xffd000, 4: 0x9a5cff };

/** Part limits a level might set: only the first few chassis and modules, one capped module, three designs. Shaped as `welcome.limits`. */
export function sampleLimits(): { chassis: string[]; modules: string[]; counts: Record<string, number>; designs: number } {
  const chassis = PART_LIST.filter((p) => p.slot === 'chassis').map((p) => p.id);
  const modules = PART_LIST.filter((p) => p.slot !== 'chassis').map((p) => p.id);
  const keepModules = modules.slice(0, 4);
  return { chassis: chassis.slice(0, 2), modules: keepModules, counts: keepModules[1] ? { [keepModules[1]]: 1 } : {}, designs: 3 };
}

/** Id range the sample classes use, above anything a match hands out. */
export const SAMPLE_CLASS_BASE = 60000;

/** Sample classes for the Designer's Mission badges and lock states (all `origin: 'level'`): design locked, script locked, both locked, free, barred, and one the mission fixes as required. */
export function sampleClasses(owner: number): BlueprintInfo[] {
  const chassis = PART_LIST.find((p) => p.slot === 'chassis')?.id ?? '';
  const module = PART_LIST.find((p) => p.slot !== 'chassis')?.id ?? '';
  const parts = [chassis, module].filter((p) => p !== '');
  const mk = (n: number, name: string, extra: Partial<BlueprintInfo>): BlueprintInfo => ({ id: SAMPLE_CLASS_BASE + n, owner, name, parts, origin: 'level', ...extra });
  return [
    mk(0, 'Sample: design locked', { lock: 'design' }),
    mk(1, 'Sample: script locked', { lock: 'script' }),
    mk(2, 'Sample: fully locked', { lock: 'both', required: true }),
    mk(3, 'Sample: mission class', {}),
    mk(4, 'Sample: barred', { barred: true }),
  ];
}
