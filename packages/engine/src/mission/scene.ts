/*
 * Presentation timing for cutscenes and cues, shared by the director (which counts it in server ticks) and the client
 * (which shows it). Nothing here touches the world: a cue only changes what the player sees.
 */

export const SCENE_LIMITS = {
  /** Cues one director step may send; the rest are dropped (a blocking one then returns at once) and logged. */
  cuesPerStep: 8,
  /** Longest wait, camera move or fade, in ticks (two minutes at 10 a second). */
  maxTicks: 1200,
  /** Shortest and longest time a dialogue line stays up, in ticks. */
  sayMin: 40,
  sayMax: 450,
  /** Overlay lifetimes in ticks: the default and the most. */
  markDefault: 80,
  markMax: 600,
  pingTicks: 50,
  /** Overlays alive at once (the oldest is dropped). */
  marks: 12,
  /** A scene that has run this long (scene ticks) is skipped, so a script that forgets to end it cannot hold the player for ever. */
  sceneMax: 3000,
  /** Smallest and largest camera zoom, in tiles across the shorter side of the screen. */
  zoomMin: 8,
  zoomMax: 200,
} as const;

/** How long a line stays on screen, in ticks: a short beat plus reading time. Fixed by the text alone, so every run and every client agrees. */
export function sayTicks(text: string): number {
  return Math.max(SCENE_LIMITS.sayMin, Math.min(SCENE_LIMITS.sayMax, 30 + Math.ceil(text.length * 0.8)));
}

/** A camera zoom as asked for (0: keep) made safe. */
export function clampZoom(zoom: number): number {
  return zoom <= 0 ? 0 : Math.max(SCENE_LIMITS.zoomMin, Math.min(SCENE_LIMITS.zoomMax, zoom));
}

export const clampTicks = (ticks: number, max: number = SCENE_LIMITS.maxTicks): number => Math.max(0, Math.min(max, Math.floor(ticks) || 0));
