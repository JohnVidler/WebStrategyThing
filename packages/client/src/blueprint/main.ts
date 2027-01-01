/**
 * Blueprint sheets drawn from the game's own meshes, a page of its own for development: `blueprint.html` is the mothership,
 * `?sheet=pod` the drop pod, `?sheet=units` a selection of ground units and `?sheet=backdrops` the wide pictures behind the loading screen. `design-docs/graphics/mothership.md` says how to print them.
 */
import { backdropSheets } from './backdrops';
import { podSheet } from './podSheet';
import { shipSheet } from './shipSheet';
import { unitSheet } from './unitSheet';

const SHEETS: Record<string, () => Promise<void>> = { ship: shipSheet, pod: podSheet, units: unitSheet, backdrops: backdropSheets };
const out = window as unknown as { __ready?: boolean; __error?: string };
(SHEETS[new URLSearchParams(location.search).get('sheet') ?? 'ship'] ?? shipSheet)().then(() => (out.__ready = true)).catch((e: unknown) => (out.__error = String(e)));
