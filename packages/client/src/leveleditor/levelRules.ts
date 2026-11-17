import { LEVEL_CAPS, PART_LIST, PARTS, type LevelClass, type LevelDoc, type LevelLimits, type LevelLock } from '@wst/engine';
import { BUILT_IN_TEMPLATES, isStarterClass } from './footprint';

/**
 * The Level rules tab's edits of a document, as pure functions (no DOM): the level's own classes (embedded designs, with the
 * factions that own them, whether the player may produce them, whether they are required, and their lock) and the player's part
 * limits. Each returns a new document, or the very same one when nothing changes (the session ignores that), and an `error` text
 * when it refuses. See EDITOR_PLAN.md, M3b.
 */

export const LOCKS: readonly { id: LevelLock; label: string; title: string }[] = [
  { id: 'none', label: 'Unlocked', title: 'The player may change both the design and the program' },
  { id: 'design', label: 'Design locked', title: 'The design is fixed; the player may still change the program' },
  { id: 'script', label: 'Script locked', title: 'The program is read-only for the player; they may still change the design' },
  { id: 'both', label: 'Locked', title: 'Neither the design nor the program may be changed' },
];

/** The slot of the player's faction, if the level has one. */
export const playerSlot = (doc: LevelDoc): number | undefined => doc.factions.find((f) => f.kind === 'player')?.slot;

/** A design as the Designer holds it. */
export interface DesignCopy {
  readonly name: string;
  readonly parts: readonly string[];
  readonly program: string;
}

const withClasses = (doc: LevelDoc, classes: LevelClass[]): LevelDoc => ({ ...doc, classes });

/** A class normalised as the parser would: the player-only settings are false unless the player owns it. */
function normalised(c: LevelClass, player: number | undefined): LevelClass {
  const mine = player !== undefined && c.owners.includes(player);
  return { ...c, playerMay: mine && c.playerMay, required: mine && c.required, lock: mine ? c.lock : 'none' };
}

/**
 * Makes the level's classes the designs given (what the Designer holds after the author worked in it). A class kept by name keeps its
 * owners and settings and takes the new parts and program; a new one belongs to the player, who may produce it. Classes left out are
 * removed with the placed units and buildings of them (`removedObjects` counts those). Names the parser would refuse (a starter
 * class's name, a repeat, a bad length) and designs past the cap are skipped and listed in `skipped`.
 */
export function mergeDesigns(doc: LevelDoc, designs: readonly DesignCopy[]): { doc: LevelDoc; removedObjects: number; skipped: string[] } {
  const player = playerSlot(doc);
  const skipped: string[] = [];
  const seen = new Set<string>();
  const next: LevelClass[] = [];
  for (const d of designs) {
    const name = d.name.trim();
    if (!name || name.length > LEVEL_CAPS.titleLength || isStarterClass(name) || seen.has(name) || next.length >= LEVEL_CAPS.classes) {
      skipped.push(name || '(unnamed)');
      continue;
    }
    seen.add(name);
    const old = doc.classes.find((c) => c.name === name);
    next.push(old ? { ...old, parts: [...d.parts], program: d.program } : normalised({ name, parts: [...d.parts], program: d.program, owners: player === undefined ? [] : [player], playerMay: true, required: false, lock: 'none' }, player));
  }
  const kept = new Set(next.map((c) => c.name));
  const gone = new Set(doc.classes.filter((c) => !kept.has(c.name)).map((c) => c.name));
  const objects = gone.size ? doc.objects.filter((o) => !(o.type === 'unit' && gone.has(o.class))) : doc.objects;
  const same = next.length === doc.classes.length && next.every((c, i) => JSON.stringify(c) === JSON.stringify(doc.classes[i]));
  if (same) return { doc, removedObjects: 0, skipped };
  return { doc: { ...withClasses(doc, next), objects }, removedObjects: doc.objects.length - objects.length, skipped };
}

export interface ClassPatch {
  /** Faction slots to add or remove as owners. */
  readonly owner?: { readonly slot: number; readonly on: boolean };
  readonly playerMay?: boolean;
  readonly required?: boolean;
  readonly lock?: LevelLock;
}

/** Changes the owners and the player's settings of one class. Removing an owner drops the placed objects of that class it had. */
export function editClass(doc: LevelDoc, name: string, patch: ClassPatch): LevelDoc {
  const i = doc.classes.findIndex((c) => c.name === name);
  if (i < 0) return doc;
  const old = doc.classes[i];
  let c: LevelClass = old;
  if (patch.owner) {
    const { slot, on } = patch.owner;
    const known = doc.factions.some((f) => f.slot === slot);
    const has = c.owners.includes(slot);
    if (on && known && !has) c = { ...c, owners: [...c.owners, slot].sort((a, b) => a - b) };
    else if (!on && has) c = { ...c, owners: c.owners.filter((s) => s !== slot) };
  }
  if (patch.playerMay !== undefined) c = { ...c, playerMay: patch.playerMay };
  if (patch.required !== undefined) c = { ...c, required: patch.required };
  if (patch.lock !== undefined) c = { ...c, lock: patch.lock };
  c = normalised(c, playerSlot(doc));
  if (JSON.stringify(c) === JSON.stringify(old)) return doc;
  const classes = doc.classes.map((x, j) => (j === i ? c : x));
  // An owner that was removed no longer has the class, so what it had placed goes too.
  const lost = old.owners.filter((s) => !c.owners.includes(s));
  const objects = lost.length ? doc.objects.filter((o) => !(o.type === 'unit' && o.class === name && lost.includes(o.owner))) : doc.objects;
  return { ...withClasses(doc, classes), objects };
}

// --- part limits -----------------------------------------------------------------------

export type LimitKey = 'chassis' | 'modules';

/** Every part id of a kind, in the catalogue's order: the chassis and frames, or everything else. */
export const partsOf = (key: LimitKey): string[] => PART_LIST.filter((p) => (p.slot === 'chassis') === (key === 'chassis')).map((p) => p.id);

/** The names of the starter, drone and neutral-free classes the player may begin with, in catalogue order. */
export const starterNames = (): string[] => BUILT_IN_TEMPLATES.filter((c) => c.name !== 'Wanderer').map((c) => c.name);

const tidy = (l: LevelLimits): LevelLimits | undefined => (l.chassis || l.modules || l.starters || l.counts || l.designs !== undefined ? l : undefined);

/** Switches a limit list on (every part ticked, so nothing changes yet) or off (no limit on that kind). */
export function setLimited(doc: LevelDoc, key: LimitKey | 'starters', limited: boolean): LevelDoc {
  const l = doc.limits ?? {};
  if (limited === (l[key] !== undefined)) return doc;
  const next: LevelLimits = { ...l };
  if (limited) next[key] = key === 'starters' ? starterNames() : partsOf(key);
  else delete next[key];
  return { ...doc, limits: tidy(next) } as LevelDoc;
}

/** Ticks or unticks one part (or starter class) of a limited list. Does nothing while that list is not limited. */
export function setAllowed(doc: LevelDoc, key: LimitKey | 'starters', id: string, allowed: boolean): LevelDoc {
  const list = doc.limits?.[key];
  if (!list || list.includes(id) === allowed) return doc;
  const next = allowed ? [...list, id] : list.filter((x) => x !== id);
  return { ...doc, limits: { ...doc.limits, [key]: next } };
}

/** Ticks or unticks every part of a group at once (the Designer's groups, by slot). */
export function setAllowedMany(doc: LevelDoc, key: LimitKey, ids: readonly string[], allowed: boolean): LevelDoc {
  let out = doc;
  for (const id of ids) out = setAllowed(out, key, id, allowed);
  return out;
}

/**
 * Warnings for the Level rules tab: a class the player may change the design of that uses a part the limits forbid (the player
 * could then never save a change to it), and a class given to the player that is built from a part the limits do not list while the
 * player cannot even keep it (informational only: level classes are exempt from the limits themselves).
 */
export function limitWarnings(doc: LevelDoc): string[] {
  const l = doc.limits;
  const player = playerSlot(doc);
  if (!l || player === undefined) return [];
  const out: string[] = [];
  for (const c of doc.classes) {
    if (!c.owners.includes(player) || c.lock === 'design' || c.lock === 'both') continue;
    const bad = c.parts.filter((id) => {
      const list = PARTS[id]?.slot === 'chassis' ? l.chassis : l.modules;
      return list !== undefined && !list.includes(id);
    });
    if (bad.length) out.push(`${c.name} uses ${[...new Set(bad)].map((id) => PARTS[id]?.name ?? id).join(', ')}, which the limits do not allow: the player could never save a change to it. Lock its design, or allow the part.`);
  }
  return out;
}

/** What the palette shows for the level's classes: one entry per class, owned by any faction. */
export const paletteClasses = (doc: LevelDoc): { name: string; parts: readonly string[]; structure: boolean; owners: number[] }[] =>
  doc.classes.map((c) => ({ name: c.name, parts: c.parts, structure: PARTS[c.parts[0]]?.structure === true, owners: c.owners }));
