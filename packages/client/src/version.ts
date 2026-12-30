declare const __GIT_HASH__: string;
declare const __GIT_BRANCH__: string;
declare const __GIT_TAG__: string;

/** Git hash of this build of the game (set by Vite at build time); stored in saved design files. */
export const GAME_VERSION: string = typeof __GIT_HASH__ === 'string' ? __GIT_HASH__ : 'dev';

/** Git branch this build was made from (shown on the main menu). */
export const GAME_BRANCH: string = typeof __GIT_BRANCH__ === 'string' ? __GIT_BRANCH__ : 'dev';

/** Version tag of this build (such as v0.5.0), or '' if it was not built from a tag. */
export const GAME_TAG: string = typeof __GIT_TAG__ === 'string' ? __GIT_TAG__ : '';

const BUILD_KEY = 'wst-build';

/**
 * Query appended to the URL of every cached audio file. The files keep their names from build to build and the server lets
 * browsers keep them for a day, so a new build asks for new URLs and the browser fetches the current files instead of its
 * old copies. (The page's own scripts are already named by content hash.)
 */
export const ASSET_QUERY = `?v=${encodeURIComponent(GAME_VERSION)}`;

/**
 * Notices a new build: true when this browser last ran a different build (or none), and remembers this one. A new build also
 * clears any Cache Storage entries, best effort, so nothing stale is served from there. Call once at start-up.
 */
export function checkBuildChanged(): boolean {
  let changed = false;
  try {
    changed = localStorage.getItem(BUILD_KEY) !== GAME_VERSION;
    if (changed) localStorage.setItem(BUILD_KEY, GAME_VERSION);
  } catch {
    return false; // storage unavailable: the versioned URLs still do the work
  }
  if (changed && typeof caches !== 'undefined') void caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).catch(() => undefined);
  return changed;
}
