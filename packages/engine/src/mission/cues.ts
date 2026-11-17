/*
 * Cues: what the mission director asks a client to show. A cue changes nothing in the game; it only says what the
 * player sees (a line of dialogue, a camera move, a fade). Every cue has an id (counted by the director) and a
 * length in server ticks (10 a second): the client may shorten what it shows, but the mission never waits on a client.
 */

export type Cue =
  /** A line of dialogue from a speaker. */
  | { kind: 'say'; id: number; ticks: number; speaker: string; text: string }
  /** The camera moves to a spot (tile coordinates of its centre) at a zoom in percent (100 = normal) over `ticks`; 0 ticks is a cut. It stays there until the scene ends. */
  | { kind: 'camera'; id: number; ticks: number; x: number; y: number; zoom: number }
  /** The screen goes to black (`to` 1) or back from black (`to` 0) over `ticks`. */
  | { kind: 'fade'; id: number; ticks: number; to: 0 | 1 };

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
  /** A scene that has not ended after this many server ticks is ended by the director (10 minutes). */
  sceneTicks: 6000,
} as const;
