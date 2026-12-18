import { renameInConditions } from './levelSettings';
import { mangle, readMissionScript, writeMissionScript, type LevelDoc } from '@wst/engine';

/**
 * Renaming follows into the script. A level's names are constants in its triggers (`R_NORTH_GATE` for the region "North Gate"), so when
 * a region, marker, path, named object, faction, trigger, objective or string is renamed, every use in the script is rewritten to the new
 * constant in the same undo step. Pure: no DOM.
 */

/** Prefix, old name, new name. */
export type NameChange = readonly [prefix: string, from: string, to: string];

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Rewrites the constants of renamed things in a script. All changes are applied at once, so two names swapping places work. A change
 * that gives the same constant (a case change, say) is skipped.
 */
export function renameInScript(script: string, changes: readonly NameChange[]): string {
  const real = changes
    .filter(([, from, to]) => mangle(from) !== '' && mangle(to) !== '')
    .map(([prefix, from, to]) => [prefix + mangle(from), prefix + mangle(to)] as const)
    .filter(([a, b]) => a !== b);
  if (real.length === 0) return script;
  // Two passes through placeholders, so `A -> B` and `B -> A` do not undo each other.
  let text = script;
  real.forEach(([a], i) => (text = text.replace(new RegExp(`(?<![A-Za-z0-9_])${escapeRe(a)}(?![A-Za-z0-9_])`, 'g'), `\u0000${i}\u0000`)));
  real.forEach(([, b], i) => (text = text.split(`\u0000${i}\u0000`).join(b)));
  return text;
}

/** Whether the document's script mentions a constant (a whole word). */
export const usesConstant = (script: string, constant: string): boolean => new RegExp(`(?<![A-Za-z0-9_])${escapeRe(constant)}(?![A-Za-z0-9_])`).test(script);

/** What was renamed between two documents: lists of the same length whose entries at the same place have different names. */
export function renamesBetween(before: LevelDoc, after: LevelDoc): NameChange[] {
  const out: NameChange[] = [];
  const same = <T extends { name: string }>(prefix: string, a: readonly T[], b: readonly T[]): void => {
    if (a.length !== b.length) return;
    a.forEach((x, i) => x.name !== b[i].name && out.push([prefix, x.name, b[i].name]));
  };
  same('R_', before.regions, after.regions);
  same('MK_', before.markers, after.markers);
  same('P_', before.paths, after.paths);
  // Named units and buildings: the same objects in the same order (the order gives the constant's value, but the name is what scripts write).
  if (before.objects.length === after.objects.length) {
    before.objects.forEach((o, i) => {
      const n = after.objects[i];
      if (o.type === 'unit' && n.type === 'unit' && o.name !== undefined && n.name !== undefined && o.name !== n.name) out.push(['U_', o.name, n.name]);
    });
  }
  // Factions are matched by slot.
  for (const f of before.factions) {
    const g = after.factions.find((x) => x.slot === f.slot);
    if (g && g.name !== f.name) out.push(['F_', f.name, g.name]);
  }
  return out;
}

/** `after`, with the script rewritten for whatever `before` to `after` renamed. The same object when nothing was renamed or there is no script. */
export function followRenames(before: LevelDoc, after: LevelDoc): LevelDoc {
  if (before === after) return after;
  const changes = renamesBetween(before, after);
  if (changes.length === 0) return after;
  const named = renameInConditions(after, changes); // the victory and defeat presets follow too
  const { mission } = readMissionScript(named.triggers);
  const script = renameInScript(mission.script, changes);
  return script === mission.script ? named : { ...named, triggers: writeMissionScript({ ...mission, script }) };
}

/** Renames a string's key (keeping its place in the list) and every `S_` use of it in the script. */
export function renameString(doc: LevelDoc, from: string, to: string): LevelDoc {
  if (from === to || !(from in doc.strings) || to in doc.strings) return doc;
  const strings: LevelDoc['strings'] = {};
  for (const [k, v] of Object.entries(doc.strings)) strings[k === from ? to : k] = v;
  const { mission } = readMissionScript(doc.triggers);
  const script = renameInScript(mission.script, [['S_', from, to]]);
  return { ...doc, strings, triggers: script === mission.script ? doc.triggers : writeMissionScript({ ...mission, script }) };
}
