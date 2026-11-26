import { createRoom } from '../roomApi';

/**
 * Play-test from the editor (dev builds): the unsaved document is posted to the dev server (`server/src/devPlaytest.ts`), which keeps
 * it in memory under a temporary id; a campaign room for that id is opened and played in a new browser tab. The editor tab is never
 * touched, so it still holds the document afterwards.
 */

export interface PlaytestOptions {
  /** False plays with fog of war off (to see the whole map). */
  readonly fog: boolean;
}

/** The campaign id the server gives play-test rooms (see `TEST_CAMPAIGN` in the server). */
export const TEST_CAMPAIGN = '_test';

export class PlaytestError extends Error {
  constructor(
    message: string,
    /** The parser's errors when the server refused the level (422). */
    readonly errors: readonly string[] = [],
  ) {
    super(message);
  }
}

export interface PlaytestDeps {
  readonly fetch?: typeof fetch;
  /** The page origin (defaults to this page's). */
  readonly origin?: string;
  readonly pathname?: string;
  /** Makes the room for a stored test level and returns its id (defaults to the normal room endpoint). */
  readonly openRoom?: (apiBase: string, testId: string) => Promise<string>;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').slice(0, 20) : []);

/** Posts the level text and returns the temporary id the server kept it under. */
export async function postPlaytest(apiBase: string, text: string, options: PlaytestOptions, fetcher: typeof fetch = fetch): Promise<{ id: string; warnings: string[] }> {
  let res: Response;
  try {
    res = await fetcher(`${apiBase}/dev/playtest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, fog: options.fog }) });
  } catch {
    throw new PlaytestError('The server did not answer. Is it running with dev tools on?');
  }
  const body = (await res.json().catch(() => ({}))) as { id?: unknown; error?: unknown; errors?: unknown; warnings?: unknown };
  if (res.ok && typeof body.id === 'string') return { id: body.id, warnings: strings(body.warnings) };
  if (res.status === 404) throw new PlaytestError('The server has no play-test endpoint (start it with WST_DEV_TOOLS=1).');
  if (res.status === 422) throw new PlaytestError('The level does not pass the checks, so it cannot be played yet.', strings(body.errors));
  if (res.status === 429) throw new PlaytestError('Too many play-tests in a row. Wait a moment and try again.');
  throw new PlaytestError(typeof body.error === 'string' ? body.error : 'The play-test could not be started.');
}

/** The page address that joins a room, as an absolute address for a new tab. */
export const roomPageUrl = (origin: string, pathname: string, room: string): string => `${origin}${pathname}?room=${encodeURIComponent(room)}`;

/**
 * Posts the document, opens the room, and returns its absolute page address. `open` is called with that address
 * (the editor opens a new tab). Rejects with a `PlaytestError` or an `Error` whose message is fit to show.
 */
export async function startPlaytest(apiBase: string, text: string, options: PlaytestOptions, deps: PlaytestDeps = {}): Promise<{ url: string; warnings: string[] }> {
  const { id, warnings } = await postPlaytest(apiBase, text, options, deps.fetch);
  const room = await (deps.openRoom ?? ((base, test) => createRoom(base, { mode: 'campaign', campaign: TEST_CAMPAIGN, level: test, index: 0 })))(apiBase, id);
  return { url: roomPageUrl(deps.origin ?? location.origin, deps.pathname ?? location.pathname, room), warnings };
}

/** The Test dialog's body: one option, fog of war. (Start-from-marker and fast-forward are not built.) */
export const playtestDialogHtml = (fog: boolean): string =>
  `<h3>Play-test</h3><p>Plays the level as it is now, unsaved, in a new tab. This tab keeps your document.</p>` +
  `<label class="le-check"><input type="checkbox" id="le-test-fog"${fog ? '' : ' checked'} /> Fog of war off (see the whole map)</label>`;
