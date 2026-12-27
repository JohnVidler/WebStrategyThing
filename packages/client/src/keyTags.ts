/*
 * `[key orderAttack]` in a mission's help, hint and objective text becomes the player's own binding for that control.
 */
import { ACTIONS, controls, formatBinding, type ActionId } from './controls';

const TAG = /( ?)\[key(?: +([^[\]]{0,40}))?\]/g;

/** What the game writes for a control's first binding ("M", "Ctrl + A", "Right button"), or '' when it has none. */
export function currentBinding(id: ActionId): string {
  const key = controls.keyLabel(id);
  if (key) return key;
  const other = controls.slotsOf(id).find((b) => b !== null);
  return other ? formatBinding(other) : '';
}

/** Replaces the key tags in `text`. An unknown control leaves nothing behind; one with no binding is named instead. */
export function keyTags(text: string, binding: (id: ActionId) => string = currentBinding): string {
  if (!text.includes('[key')) return text;
  return text.replace(TAG, (_all, space: string, name: string | undefined) => {
    const def = ACTIONS.find((a) => a.id === name?.trim());
    if (!def) return '';
    return space + (binding(def.id) || `(${def.label}: no key set)`);
  });
}
