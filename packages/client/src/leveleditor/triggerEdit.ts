import { handlersOf, splitScript } from './missionScript';

/**
 * Editing one trigger at a time (the Triggers tab's default view). The editor holds the script's top-level variables (`let`
 * statements and anything else that is not a trigger) as a read-only prelude, then the selected trigger's own text. The
 * prelude is there so the checker and the autocomplete know the variables; only the handler is committed back, spliced into the
 * whole script at its own place. No DOM.
 */

export interface TriggerView {
  /** The read-only top of the editor text (empty when the script has no variables); ends in a blank line when not empty. */
  readonly prelude: string;
  /** The selected trigger's text as it stands in the script. */
  readonly handler: string;
  /** The whole editor text: prelude then handler. */
  readonly text: string;
}

/** The view of trigger `index`, or undefined when the script has no such trigger. */
export function triggerView(script: string, index: number): TriggerView | undefined {
  const chunks = splitScript(script);
  const hs = chunks.filter((c) => c.handler);
  const h = hs[index];
  if (!h) return undefined;
  const lets = chunks.filter((c) => !c.handler).map((c) => script.slice(c.body, c.to).trim());
  const prelude = lets.length ? `${lets.join('\n')}\n\n` : '';
  const handler = script.slice(h.body, h.to);
  return { prelude, handler, text: prelude + handler };
}

export type MergeResult = { script: string } | { error: string };

/**
 * The whole script with trigger `index` replaced by what the editor now holds after its prelude. Refused when the prelude was changed
 * or the rest is not exactly one trigger (deleting its `on(`, or typing a second trigger in): such edits belong in the whole-script
 * view, because the trigger list keeps each name and setting with its trigger by position.
 */
export function mergeHandler(script: string, index: number, view: TriggerView, edited: string): MergeResult {
  if (!edited.startsWith(view.prelude)) return { error: 'The variables at the top of a single trigger are read-only. Change them in the whole script.' };
  const handler = edited.slice(view.prelude.length);
  const parts = splitScript(handler);
  if (parts.length !== 1 || !parts[0].handler) return { error: 'This view holds exactly one trigger. Use the whole script to add, remove or restructure triggers.' };
  const h = handlersOf(script)[index];
  if (!h) return { error: 'That trigger no longer exists.' };
  return { script: script.slice(0, h.body) + handler.replace(/^\s+/, '') + script.slice(h.to) };
}
