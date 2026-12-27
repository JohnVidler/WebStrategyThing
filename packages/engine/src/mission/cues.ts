/*
 * Cues: what the mission director asks a client to show. A cue changes nothing in the game; it only says what the
 * player sees (a line of dialogue, a camera move, a fade). Every cue has an id (counted by the director) and a
 * length in server ticks (10 a second): the client may shorten what it shows, but the mission never waits on a client.
 */

/** Visual effects a cue can make (visual only: nothing is hurt). The numbers are the mission constants FX_EXPLOSION, FX_SPARKS and FX_SMOKE. */
export const CUE_EFFECTS = ['explosion', 'sparks', 'smoke'] as const;
export type CueEffect = (typeof CUE_EFFECTS)[number];
/** Sounds a cue can play, by the constants SND_PING, SND_ALARM, SND_BEACON, SND_RUMBLE; each is a tag in `SOUND_EVENTS.md` (section 6), and a tag with no sound in the manifest plays nothing. */
export const CUE_SOUNDS = ['mission.ping', 'mission.alarm', 'mission.beacon', 'mission.rumble'] as const;

/** `bottom` is a line the next one cuts off; `critical` shows in the same place but always plays to its end; `modal` holds the screen. The numbers are the constants BOTTOM, MODAL and CRITICAL. */
export const COMMS_MODES = ['bottom', 'modal', 'critical'] as const;
export type CommsMode = (typeof COMMS_MODES)[number];

/** Parts of the game's screen a script can point at (`point(UI_UNITS)`) and hear about (`Interface`). The constants are `UI_` and the name in capitals, numbered from 0 in this order: only ever add to the end. */
export const UI_PARTS = ['units', 'matter', 'energy', 'objectives', 'comms', 'selection', 'orders', 'build', 'groups', 'minimap', 'sight', 'radar', 'alerts', 'modules', 'players', 'docs'] as const;
export type UiPart = (typeof UI_PARTS)[number];

/** Things the player does with the interface that a script can hear about. The constants are `ACT_` and the name in capitals (`ACT_PICK_CLASS`), numbered from 0 in this order: only ever add to the end. */
export const UI_ACTIONS = ['open', 'pickClass', 'camera', 'select', 'saveGroup', 'rally'] as const;
export type UiAction = (typeof UI_ACTIONS)[number];

/** How long a line with a recording shows before its voice starts, and again after it ends (half a second). The game runs on meanwhile. */
export const VOICE_PAUSE_TICKS = 5;

/** One message of the mission, as kept for the Comms panel and sent again to a client that joins (`commsLog`). */
export interface CommsEntry {
  /** The id of the cue that carried it. */
  id: number;
  /** The simulation tick it was sent at. */
  tick: number;
  kind: 'line' | 'hint';
  speaker: string;
  text: string;
  help?: string;
  portrait?: string;
  voice?: string;
  /** It was cut off, or never spoken at all. */
  cut?: boolean;
}

export type Cue =
  /** A line of dialogue from a speaker. */
  | { kind: 'say'; id: number; ticks: number; speaker: string; text: string }
  /**
   * A communications message from an NPC: a box with a portrait, a speaker name and text (the text may carry briefing tags: `[wait]`, `[play]`).
   * `bottom` is a non-modal box over the bottom of the playfield; `modal` dims the screen and waits for a click, Esc or Enter. `ticks` is how long it stays
   * at most. A cue arrives when its turn starts, and replaces the `bottom` line on show (`critical` ones are never replaced: the server holds the next back).
   * `portrait` is a safe reference (`cleanPortrait`), or absent. `voice` is the sound tag of its recording. `help` is on-screen help that is never spoken
   * (it may hold `[key <control>]`). `silent` marks a line that lost its turn: it goes to the Comms panel's history only, with no sound, and `ticks` is 0.
   */
  | { kind: 'comms'; id: number; ticks: number; mode: CommsMode; speaker: string; text: string; portrait?: string; voice?: string; help?: string; silent?: boolean }
  /** The camera moves to a spot (tile coordinates of its centre) at a zoom in percent (100 = normal) over `ticks`; 0 ticks is a cut. It stays there until the scene ends. */
  | { kind: 'camera'; id: number; ticks: number; x: number; y: number; zoom: number }
  /**
   * The camera eases onto a unit (entity index `unit`; `x`, `y` are its tile position when the cue was made, for a client that cannot see it) at a zoom in
   * percent over `ticks`, then keeps it centred until the scene ends, another camera cue comes, or the unit dies (the server then sends a `camera` cue at
   * the spot where it fell).
   */
  | { kind: 'follow'; id: number; ticks: number; unit: number; x: number; y: number; zoom: number }
  /** The screen goes to black (`to` 1) or back from black (`to` 0) over `ticks`. */
  | { kind: 'fade'; id: number; ticks: number; to: 0 | 1 }
  /** A short banner in the objectives area (not part of a scene): a warning or a nudge, up for `ticks`. */
  | { kind: 'hint'; id: number; ticks: number; text: string }
  /** A visual-only effect at a spot (tile coordinates) of about `size` tiles across. */
  | { kind: 'effect'; id: number; ticks: 0; effect: CueEffect; x: number; y: number; size: number }
  /** A sound (a tag from `CUE_SOUNDS`), not positional. */
  | { kind: 'sound'; id: number; ticks: 0; tag: string }
  /** Music: play this track id (one the server lists) in place of the usual choice; an empty id gives the choice back. */
  | { kind: 'music'; id: number; ticks: 0; track: string }
  /** A prompt with buttons (`options`, numbered from 1 in order); the player's pick is sent back as a `choice` message. No options closes the prompt. */
  | { kind: 'choice'; id: number; ticks: 0; prompt: string; options: string[] };

/** How a scene treats the world: a paused scene stops it (the bots and the simulation are not stepped), a running one does not. */
export type SceneMode = 'paused' | 'running';

export const CUE_LIMITS = {
  /** Cues sent in one tick; the rest are dropped and noted in the mission log. */
  perTick: 8,
  /** The longest a cue lasts (10 minutes). */
  ticks: 6000,
  /** The client's own zoom range (1 to 8 times 'whole map fits'). */
  zoomMin: 100,
  zoomMax: 800,
  textLength: 400,
  speakerLength: 48,
  /** Buttons of a choice prompt and the length of a button's label. */
  choiceOptions: 4,
  choiceLabelLength: 60,
  /** Messages waiting behind the one on show (more are dropped and noted in the mission log). */
  commsQueue: 8,
  /** The shortest a comms message stays, in ticks (1 second). */
  commsMinTicks: 10,
  /** Messages kept for the Comms panel of a client that joins. */
  commsLog: 50,
  /** A scene that has not ended after this many server ticks is ended by the director (10 minutes). */
  sceneTicks: 6000,
  /** Effect size in tiles. */
  effectSizeMax: 8,
  /** Characters of a music track id. */
  trackLength: 80,
} as const;
