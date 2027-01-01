/**
 * The pictures behind the loading screen: 16:9 blueprints printed from the game's own models by `blueprint/backdrops.ts`
 * (`design-docs/graphics/mothership.md` has the command). One is fetched for each loading screen, never the whole set.
 */
const PICTURES: readonly string[] = [
  new URL('./backdrops/ship.webp', import.meta.url).href,
  new URL('./backdrops/approach.webp', import.meta.url).href,
  new URL('./backdrops/sections.webp', import.meta.url).href,
  new URL('./backdrops/pod.webp', import.meta.url).href,
  new URL('./backdrops/scouting.webp', import.meta.url).href,
  new URL('./backdrops/armour.webp', import.meta.url).href,
  new URL('./backdrops/walkers.webp', import.meta.url).href,
  new URL('./backdrops/trucks.webp', import.meta.url).href,
  new URL('./backdrops/parade.webp', import.meta.url).href,
];
const LAST_KEY = 'wst-backdrop';

/** One of `count` at random, but not `last` (-1 for none); `random` is 0 to under 1. */
export function pickBackdrop(count: number, last: number, random: number): number {
  if (last < 0 || last >= count || count < 2) return Math.floor(random * count);
  const i = Math.floor(random * (count - 1));
  return i < last ? i : i + 1;
}

/** The picture for this loading screen: not the one this tab showed last. */
export function backdropUrl(): string {
  let last = -1;
  try {
    last = Number(sessionStorage.getItem(LAST_KEY) ?? -1);
  } catch {
    // Not remembered; any will do.
  }
  const i = pickBackdrop(PICTURES.length, Number.isInteger(last) ? last : -1, Math.random());
  try {
    sessionStorage.setItem(LAST_KEY, String(i));
  } catch {
    // The same one may come up twice; fine.
  }
  return PICTURES[i];
}
