/*
 * Points of interest: spots a mission script marks on the map (`poi(MK_x)`). The server decides which exist (it drops
 * one for good when the player's side first sees the spot, so a refresh cannot bring it back) and sends the list in
 * `missionState`; this file is the pure part the renderer draws from: reading the list and the slow bounce.
 */

/** Most points of interest at once (the mission API's cap). */
export const POI_MAX = 16;
/** Time of one bounce, in milliseconds: slow and gentle. */
export const POI_BOB_MS = 1800;
/** How far the triangle rises above its resting height, in pixels. */
export const POI_BOB_PX = 5;

export interface Poi {
  readonly id: number;
  /** Tile coordinates of the spot. */
  readonly x: number;
  readonly y: number;
}

/** Reads the `pois` part of a `missionState` message, dropping anything malformed. */
export function readPois(list: unknown): Poi[] {
  if (!Array.isArray(list)) return [];
  const out: Poi[] = [];
  for (const p of list) {
    if (out.length >= POI_MAX) break;
    if (p && typeof p === 'object' && Number.isFinite((p as Poi).id) && Number.isFinite((p as Poi).x) && Number.isFinite((p as Poi).y)) out.push({ id: (p as Poi).id, x: (p as Poi).x, y: (p as Poi).y });
  }
  return out;
}

/** How high (pixels, 0 to POI_BOB_PX) the triangle floats above its lowest point; each one is offset by its id so a few do not move in step. With Reduce motion it holds still, halfway. */
export function poiBob(now: number, id: number, still: boolean): number {
  if (still) return POI_BOB_PX / 2;
  const phase = (now / POI_BOB_MS + id * 0.37) * Math.PI * 2;
  return (POI_BOB_PX * (1 + Math.sin(phase))) / 2;
}
