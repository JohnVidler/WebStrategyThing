import { BOT_SKILLS, FEATURE_NAMES, LEVEL_CAPS, type FactionKind, type FeatureName, type LevelDoc, type LevelPlaced, type LevelPoint } from '@wst/engine';
import { classKnown, footOfParts, isStarterClass, BUILT_IN_TEMPLATES, Occupancy, type Foot } from './footprint';
import {
  addFeature,
  addField,
  addMarker,
  addPath,
  addPlaced,
  addRegion,
  colourOfHex,
  duplicateItems,
  editFaction,
  factionOf,
  hexOfColour,
  itemBox,
  nameError,
  patchObjects,
  type FactionPatch,
  type Item,
} from './objects';
import type { PlaceWhat } from './palette';
import { classNameError, patchClass } from './rules';
import { constantOf, renameInScript, scriptOf } from './renames';
import { addTrigger, countToken, itemConstant, joinScript, missionState, renameTrigger, setTriggerText } from './triggers';

/**
 * What the right-click menu and the property dialogs do to a level, as pure functions (no DOM): draft types that mirror a dialog's
 * fields, `validate...` functions that give the reason beside each bad field, and `apply...` functions that return a new document (or
 * the same one when nothing changes). A dialog keeps a draft, shows the errors live and disables Apply while there are any; one Apply
 * is one new document, so one undo step.
 */

/** Reasons keyed by field; the key `''` is a problem with the whole form. */
export type Errors = Record<string, string>;

const isInt = (n: number): boolean => Number.isFinite(n) && Math.round(n) === n;
const INT_MSG = 'Enter a whole number.';

function rangeError(n: number, lo: number, hi: number, what: string): string | undefined {
  if (!isInt(n)) return INT_MSG;
  if (n < lo || n > hi) return `${what} is ${lo} to ${hi}.`;
  return undefined;
}

// --- classes and factions -------------------------------------------------------------------------------

/** The class names a faction may have placed: the starter, drone and neutral classes, then the level's own classes that list it. */
export function classesFor(doc: LevelDoc, owner: number): string[] {
  const names = BUILT_IN_TEMPLATES.map((c) => c.name);
  for (const c of doc.classes) if (c.owners.includes(owner) && !names.includes(c.name)) names.push(c.name);
  return names;
}

/** The level's own class of that name (starter classes belong to the game, so they are never one). */
export const levelClassOf = (doc: LevelDoc, name: string) => (isStarterClass(name) ? undefined : doc.classes.find((c) => c.name === name));

/** The footprint of a class for a faction, or of the level class of that name when `share` says the faction is to be given it. */
function footFor(doc: LevelDoc, owner: number, name: string, share: boolean): Foot | undefined {
  const own = doc.classes.find((c) => c.name === name && (share || c.owners.includes(owner)));
  if (own) return footOfParts(own.parts);
  const template = BUILT_IN_TEMPLATES.find((c) => c.name === name);
  return template ? footOfParts(template.parts) : undefined;
}

/** Renames a level class, and with it every placed unit of it and every `C_` use in the script. Starter classes cannot be renamed. */
export function renameClass(doc: LevelDoc, from: string, raw: string): { doc: LevelDoc; error?: string } {
  const to = raw.trim();
  if (!levelClassOf(doc, from)) return { doc, error: 'Only a class of this level can be renamed; the starter classes belong to the game.' };
  if (to === from) return { doc };
  const error = classNameError(doc, to, from);
  if (error) return { doc, error };
  const next: LevelDoc = {
    ...doc,
    classes: doc.classes.map((c) => (c.name === from ? { ...c, name: to } : c)),
    objects: doc.objects.map((o) => (o.type === 'unit' && o.class === from ? { ...o, class: to } : o)),
  };
  return { doc: renameInScript(next, 'class', from, to) };
}

// --- fitting ------------------------------------------------------------------------------------------

/** Does the item sit on ground it may stand on, ignoring itself? Things with no rule (markup, a class gone missing) always fit. */
export function itemFits(doc: LevelDoc, occ: Occupancy, it: Item): boolean {
  if (it.kind === 'feature') {
    const f = doc.features[it.i];
    return !f || occ.featureFits(f.kind, f.x, f.y);
  }
  if (it.kind !== 'object') return true;
  const o = doc.objects[it.i];
  if (!o) return true;
  if (o.type === 'field') return occ.fieldFits(o.x, o.y);
  const foot = footFor(doc, o.owner, o.class, false);
  if (!foot) return true;
  return foot.structure ? occ.buildingFits(foot, o.x, o.y) : occ.unitFits(foot, o.x, o.y);
}

const NO_FIT_BUILDING = 'That does not fit there: every tile of the building must be open ground on the map, with no building or scenery on it.';
const NO_FIT_UNIT = 'This unit cannot stand there: rock or liquid it cannot cross, or a building or scenery is in the way.';

// --- units and buildings --------------------------------------------------------------------------------

export interface UnitDraft {
  owner: number;
  class: string;
  x: number;
  y: number;
  hp: number;
  energy: number;
  site: boolean;
  /** `null`: no cargo setting. */
  cargo: number | null;
  /** Script name; empty for none. */
  name: string;
  /** Also give `owner` the (level) class, when it is not theirs yet. */
  share: boolean;
}

export function unitDraftOf(doc: LevelDoc, i: number): UnitDraft | undefined {
  const o = doc.objects[i];
  if (!o || o.type !== 'unit') return undefined;
  return { owner: o.owner, class: o.class, x: o.x, y: o.y, hp: o.hp, energy: o.energy, site: !!o.site, cargo: o.cargo ?? null, name: o.name ?? '', share: false };
}

export function validateUnitDraft(doc: LevelDoc, i: number, d: UnitDraft): Errors {
  const o = doc.objects[i];
  const e: Errors = {};
  if (!o || o.type !== 'unit') return { '': 'That unit is gone.' };
  const faction = factionOf(doc, d.owner);
  if (!faction) e.owner = 'There is no such faction.';
  const known = classKnown(doc, d.owner, d.class);
  const level = levelClassOf(doc, d.class);
  if (faction && !known) {
    e.class = level
      ? d.share
        ? ''
        : `${faction.name} does not have the class ${d.class}. Pick one of its classes, or tick "Also give ${faction.name} this class".`
      : `There is no class called ${d.class}.`;
    if (e.class === '') delete e.class;
  }
  const foot = faction ? footFor(doc, d.owner, d.class, d.share) : undefined;
  const xe = rangeError(d.x, 0, doc.terrain.width - 1, 'x');
  const ye = rangeError(d.y, 0, doc.terrain.height - 1, 'y');
  if (xe) e.x = xe;
  if (ye) e.y = ye;
  if (foot && !xe && !ye && !e.class) {
    if (foot.structure && (d.x + foot.size > doc.terrain.width || d.y + foot.size > doc.terrain.height)) e.x = `A ${foot.size} x ${foot.size} building must lie wholly on the map.`;
    else if (d.x !== o.x || d.y !== o.y || d.class !== o.class || d.owner !== o.owner) {
      const occ = Occupancy.of(doc, { objects: new Set([i]) });
      if (!(foot.structure ? occ.buildingFits(foot, d.x, d.y) : occ.unitFits(foot, d.x, d.y))) e.x = foot.structure ? NO_FIT_BUILDING : NO_FIT_UNIT;
    }
  }
  const he = rangeError(d.hp, 1, 100, 'Health');
  if (he) e.hp = he;
  const ee = rangeError(d.energy, 0, 100, 'Energy');
  if (ee) e.energy = ee;
  if (d.cargo !== null) {
    const ce = rangeError(d.cargo, 0, LEVEL_CAPS.amount, 'Cargo');
    if (ce) e.cargo = ce;
  }
  if (d.site && foot && !foot.structure) e.site = 'Only buildings can be construction sites.';
  if (d.name !== '') {
    const ne = nameError(doc, d.name, { kind: 'object', i });
    if (ne) e.name = ne;
  }
  return e;
}

/** The document with the unit or building `i` set from the draft. Refused (same document, `error`) when the draft is not valid. */
export function applyUnitDraft(doc: LevelDoc, i: number, d: UnitDraft): { doc: LevelDoc; error?: string } {
  const errors = validateUnitDraft(doc, i, d);
  const first = Object.values(errors)[0];
  if (first) return { doc, error: first };
  const o = doc.objects[i] as LevelPlaced;
  let base = doc;
  if (d.share && !classKnown(doc, d.owner, d.class)) {
    const level = levelClassOf(doc, d.class)!;
    const r = patchClass(doc, d.class, { owners: [...level.owners, d.owner] });
    if (r.error) return { doc, error: r.error };
    base = r.doc;
  }
  const foot = footFor(base, d.owner, d.class, false);
  const placed: LevelPlaced = { type: 'unit', owner: d.owner, class: d.class, x: d.x, y: d.y, hp: d.hp, energy: d.energy };
  if (d.site && foot?.structure) placed.site = true;
  if (d.cargo !== null) placed.cargo = d.cargo;
  if (d.name !== '') placed.name = d.name;
  if (JSON.stringify(placed) === JSON.stringify(o) && base === doc) return { doc };
  let next: LevelDoc = { ...base, objects: base.objects.map((q, k) => (k === i ? placed : q)) };
  if (o.name !== undefined && o.name !== '' && d.name !== '' && o.name !== d.name) next = renameInScript(next, 'object', o.name, d.name);
  return { doc: next };
}

/** Changes a unit's faction alone. Refused with the reason when the faction does not have its class (unless `share`, which gives it the class). */
export function changeFaction(doc: LevelDoc, i: number, slot: number, share = false): { doc: LevelDoc; error?: string } {
  const d = unitDraftOf(doc, i);
  if (!d) return { doc, error: 'That is not a unit or building.' };
  return applyUnitDraft(doc, i, { ...d, owner: slot, share });
}

// --- resource fields ------------------------------------------------------------------------------------

export interface FieldDraft {
  x: number;
  y: number;
  amount: number;
}

export function fieldDraftOf(doc: LevelDoc, i: number): FieldDraft | undefined {
  const o = doc.objects[i];
  return o && o.type === 'field' ? { x: o.x, y: o.y, amount: o.amount } : undefined;
}

export function validateFieldDraft(doc: LevelDoc, i: number, d: FieldDraft): Errors {
  const o = doc.objects[i];
  if (!o || o.type !== 'field') return { '': 'That field is gone.' };
  const e: Errors = {};
  const xe = rangeError(d.x, 0, doc.terrain.width - 1, 'x');
  const ye = rangeError(d.y, 0, doc.terrain.height - 1, 'y');
  if (xe) e.x = xe;
  if (ye) e.y = ye;
  const ae = rangeError(d.amount, 1, LEVEL_CAPS.amount, 'Amount');
  if (ae) e.amount = ae;
  if (!xe && !ye && (d.x !== o.x || d.y !== o.y) && !Occupancy.of(doc, { objects: new Set([i]) }).fieldFits(d.x, d.y)) e.x = 'A field needs open ground with no building or scenery on it.';
  return e;
}

export function applyFieldDraft(doc: LevelDoc, i: number, d: FieldDraft): { doc: LevelDoc; error?: string } {
  const first = Object.values(validateFieldDraft(doc, i, d))[0];
  if (first) return { doc, error: first };
  const o = doc.objects[i];
  if (o.type === 'field' && o.x === d.x && o.y === d.y && o.amount === d.amount) return { doc };
  return { doc: { ...doc, objects: doc.objects.map((q, k) => (k === i ? { type: 'field', x: d.x, y: d.y, amount: d.amount } : q)) } };
}

// --- features -------------------------------------------------------------------------------------------

export interface FeatureDraft {
  kind: FeatureName;
  x: number;
  y: number;
}

export const featureDraftOf = (doc: LevelDoc, i: number): FeatureDraft | undefined => {
  const f = doc.features[i];
  return f ? { kind: f.kind, x: f.x, y: f.y } : undefined;
};

export function validateFeatureDraft(doc: LevelDoc, i: number, d: FeatureDraft): Errors {
  const f = doc.features[i];
  if (!f) return { '': 'That feature is gone.' };
  const e: Errors = {};
  if (!FEATURE_NAMES.includes(d.kind)) e.kind = 'Unknown kind of feature.';
  const xe = rangeError(d.x, 0, doc.terrain.width - 1, 'x');
  const ye = rangeError(d.y, 0, doc.terrain.height - 1, 'y');
  if (xe) e.x = xe;
  if (ye) e.y = ye;
  if (!e.kind && !xe && !ye && (d.kind !== f.kind || d.x !== f.x || d.y !== f.y) && !Occupancy.of(doc, { features: new Set([i]) }).featureFits(d.kind, d.x, d.y)) e.x = 'It needs open ground on the map, free of buildings and other scenery (a vent only needs open ground).';
  return e;
}

export function applyFeatureDraft(doc: LevelDoc, i: number, d: FeatureDraft): { doc: LevelDoc; error?: string } {
  const first = Object.values(validateFeatureDraft(doc, i, d))[0];
  if (first) return { doc, error: first };
  const f = doc.features[i];
  if (f.kind === d.kind && f.x === d.x && f.y === d.y) return { doc };
  return { doc: { ...doc, features: doc.features.map((q, k) => (k === i ? { kind: d.kind, x: d.x, y: d.y } : q)) } };
}

// --- regions, markers, paths ----------------------------------------------------------------------------

export interface RegionDraft {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface MarkerDraft {
  name: string;
  x: number;
  y: number;
}
export interface PathDraft {
  name: string;
  points: LevelPoint[];
}

export const regionDraftOf = (doc: LevelDoc, i: number): RegionDraft | undefined => (doc.regions[i] ? { ...doc.regions[i] } : undefined);
export const markerDraftOf = (doc: LevelDoc, i: number): MarkerDraft | undefined => (doc.markers[i] ? { ...doc.markers[i] } : undefined);
export const pathDraftOf = (doc: LevelDoc, i: number): PathDraft | undefined => (doc.paths[i] ? { name: doc.paths[i].name, points: doc.paths[i].points.map((p) => ({ ...p })) } : undefined);

export function validateRegionDraft(doc: LevelDoc, i: number, d: RegionDraft): Errors {
  if (!doc.regions[i]) return { '': 'That region is gone.' };
  const e: Errors = {};
  const ne = nameError(doc, d.name, { kind: 'region', i });
  if (ne) e.name = ne;
  const xe = rangeError(d.x, 0, doc.terrain.width - 1, 'x');
  const ye = rangeError(d.y, 0, doc.terrain.height - 1, 'y');
  if (xe) e.x = xe;
  if (ye) e.y = ye;
  const we = rangeError(d.w, 1, doc.terrain.width, 'Width');
  const he = rangeError(d.h, 1, doc.terrain.height, 'Height');
  if (we) e.w = we;
  if (he) e.h = he;
  if (!xe && !we && d.x + d.w > doc.terrain.width) e.w = `The region leaves the map: x + width is at most ${doc.terrain.width}.`;
  if (!ye && !he && d.y + d.h > doc.terrain.height) e.h = `The region leaves the map: y + height is at most ${doc.terrain.height}.`;
  return e;
}

export function applyRegionDraft(doc: LevelDoc, i: number, d: RegionDraft): { doc: LevelDoc; error?: string } {
  const first = Object.values(validateRegionDraft(doc, i, d))[0];
  if (first) return { doc, error: first };
  const r = doc.regions[i];
  if (r.name === d.name && r.x === d.x && r.y === d.y && r.w === d.w && r.h === d.h) return { doc };
  const next = { ...doc, regions: doc.regions.map((q, k) => (k === i ? { name: d.name, x: d.x, y: d.y, w: d.w, h: d.h } : q)) };
  return { doc: r.name === d.name ? next : renameInScript(next, 'region', r.name, d.name) };
}

export function validateMarkerDraft(doc: LevelDoc, i: number, d: MarkerDraft): Errors {
  if (!doc.markers[i]) return { '': 'That marker is gone.' };
  const e: Errors = {};
  const ne = nameError(doc, d.name, { kind: 'marker', i });
  if (ne) e.name = ne;
  const xe = rangeError(d.x, 0, doc.terrain.width - 1, 'x');
  const ye = rangeError(d.y, 0, doc.terrain.height - 1, 'y');
  if (xe) e.x = xe;
  if (ye) e.y = ye;
  return e;
}

export function applyMarkerDraft(doc: LevelDoc, i: number, d: MarkerDraft): { doc: LevelDoc; error?: string } {
  const first = Object.values(validateMarkerDraft(doc, i, d))[0];
  if (first) return { doc, error: first };
  const m = doc.markers[i];
  if (m.name === d.name && m.x === d.x && m.y === d.y) return { doc };
  const next = { ...doc, markers: doc.markers.map((q, k) => (k === i ? { name: d.name, x: d.x, y: d.y } : q)) };
  return { doc: m.name === d.name ? next : renameInScript(next, 'marker', m.name, d.name) };
}

export function validatePathDraft(doc: LevelDoc, i: number, d: PathDraft): Errors {
  if (!doc.paths[i]) return { '': 'That path is gone.' };
  const e: Errors = {};
  const ne = nameError(doc, d.name, { kind: 'path', i });
  if (ne) e.name = ne;
  if (d.points.length < 1) e.points = 'A path needs at least one point.';
  else if (d.points.length > LEVEL_CAPS.pathPoints) e.points = `A path has at most ${LEVEL_CAPS.pathPoints} points.`;
  else {
    const bad = d.points.findIndex((p) => !isInt(p.x) || !isInt(p.y) || p.x < 0 || p.y < 0 || p.x >= doc.terrain.width || p.y >= doc.terrain.height);
    if (bad >= 0) e.points = `Point ${bad + 1} is not a tile on the map (0 to ${doc.terrain.width - 1} across, 0 to ${doc.terrain.height - 1} down).`;
  }
  return e;
}

export function applyPathDraft(doc: LevelDoc, i: number, d: PathDraft): { doc: LevelDoc; error?: string } {
  const first = Object.values(validatePathDraft(doc, i, d))[0];
  if (first) return { doc, error: first };
  const p = doc.paths[i];
  const points = d.points.map((q) => ({ x: q.x, y: q.y }));
  if (p.name === d.name && JSON.stringify(p.points) === JSON.stringify(points)) return { doc };
  const next = { ...doc, paths: doc.paths.map((q, k) => (k === i ? { name: d.name, points } : q)) };
  return { doc: p.name === d.name ? next : renameInScript(next, 'path', p.name, d.name) };
}

// --- factions -------------------------------------------------------------------------------------------

export interface FactionDraft {
  name: string;
  kind: FactionKind;
  /** `#rrggbb`. */
  colour: string;
  team: number;
  matter: number;
  startType: 'none' | 'drop' | 'base';
  startX: number;
  startY: number;
  skill: number;
  pace: number;
  hasHome: boolean;
  homeX: number;
  homeY: number;
}

export function factionDraftOf(doc: LevelDoc, slot: number): FactionDraft | undefined {
  const f = factionOf(doc, slot);
  if (!f) return undefined;
  const mid = { x: Math.floor(doc.terrain.width / 2), y: Math.floor(doc.terrain.height / 2) };
  const at = f.start.type === 'none' ? mid : f.start;
  return {
    name: f.name,
    kind: f.kind,
    colour: hexOfColour(f.colour),
    team: f.team,
    matter: f.matter,
    startType: f.start.type,
    startX: at.x,
    startY: at.y,
    skill: f.bot?.skill ?? 2,
    pace: f.bot?.pace ?? 1,
    hasHome: !!f.bot?.home,
    homeX: f.bot?.home?.x ?? mid.x,
    homeY: f.bot?.home?.y ?? mid.y,
  };
}

const inMap = (doc: LevelDoc, x: number, y: number): boolean => isInt(x) && isInt(y) && x >= 0 && y >= 0 && x < doc.terrain.width && y < doc.terrain.height;

/** The edit the draft stands for. Only the fields that differ from the faction now are put in it, so the faction's rules apply to what changed. */
export function factionPatchOf(doc: LevelDoc, slot: number, d: FactionDraft): FactionPatch {
  const f = factionOf(doc, slot)!;
  const patch: FactionPatch = {};
  if (d.name !== f.name) patch.name = d.name;
  if (d.kind !== f.kind) patch.kind = d.kind;
  const colour = colourOfHex(d.colour);
  if (colour !== undefined && colour !== f.colour) patch.colour = colour;
  if (d.team !== f.team) patch.team = d.team;
  if (d.matter !== f.matter) patch.matter = d.matter;
  const wasStart = f.start.type === 'none' ? 'none:' : `${f.start.type}:${f.start.x},${f.start.y}`;
  const nowStart = d.startType === 'none' ? 'none:' : `${d.startType}:${d.startX},${d.startY}`;
  if (d.kind !== 'neutral' && wasStart !== nowStart) patch.start = d.startType === 'none' ? { type: 'none' } : { type: d.startType, x: d.startX, y: d.startY };
  if (d.kind === 'bot') {
    const bot: NonNullable<FactionPatch['bot']> = {};
    if (d.skill !== (f.bot?.skill ?? 2)) bot.skill = d.skill;
    if (d.pace !== (f.bot?.pace ?? 1)) bot.pace = d.pace;
    if (d.hasHome) {
      if (f.bot?.home?.x !== d.homeX || f.bot?.home?.y !== d.homeY) bot.home = { x: d.homeX, y: d.homeY };
    } else if (f.bot?.home) bot.home = null;
    if (Object.keys(bot).length) patch.bot = bot;
  }
  return patch;
}

export function validateFactionDraft(doc: LevelDoc, slot: number, d: FactionDraft): Errors {
  const f = factionOf(doc, slot);
  if (!f) return { '': 'There is no such faction.' };
  const e: Errors = {};
  const name = d.name.trim();
  if (!name) e.name = 'A faction needs a name.';
  else if (name.length > LEVEL_CAPS.titleLength) e.name = `A name is at most ${LEVEL_CAPS.titleLength} characters.`;
  else if (doc.factions.some((o) => o.slot !== slot && o.name.toLowerCase() === name.toLowerCase())) e.name = `Another faction is already called "${name}".`;
  if (colourOfHex(d.colour) === undefined) e.colour = 'Pick a colour.';
  const te = rangeError(d.team, 0, LEVEL_CAPS.maxSlot, 'Team');
  if (te) e.team = te;
  const me = rangeError(d.matter, 0, LEVEL_CAPS.matter, 'Starting matter');
  if (me) e.matter = me;
  if (d.startType !== 'none' && d.kind !== 'neutral' && !inMap(doc, d.startX, d.startY)) e.startX = 'The start tile must be on the map.';
  if (d.kind === 'bot') {
    if (rangeError(d.skill, 0, BOT_SKILLS.length - 1, 'Skill')) e.skill = 'Pick a skill.';
    if (!Number.isFinite(d.pace) || d.pace < 0.25 || d.pace > 8) e.pace = 'Pace is 0.25 to 8 (1 is normal, more is gentler).';
    if (d.hasHome && !inMap(doc, d.homeX, d.homeY)) e.homeX = 'The home tile must be on the map.';
  }
  if (!Object.keys(e).length) {
    // The faction rules in `editFaction` (one player, slot 0 neutral, ...) have the last word.
    const r = editFaction(doc, slot, factionPatchOf(doc, slot, d));
    if (r.error) e[d.kind !== f.kind ? 'kind' : ''] = r.error;
  }
  return e;
}

export function applyFactionDraft(doc: LevelDoc, slot: number, d: FactionDraft): { doc: LevelDoc; error?: string } {
  const first = Object.values(validateFactionDraft(doc, slot, d))[0];
  if (first) return { doc, error: first };
  return editFaction(doc, slot, factionPatchOf(doc, slot, d));
}

// --- several things at once -------------------------------------------------------------------------------

/** What a set of selected objects have in common: a value when they all agree, `null` when they differ, `undefined` when it does not apply. */
export interface MultiShared {
  readonly units: number;
  readonly fields: number;
  readonly owner: number | null | undefined;
  readonly hp: number | null | undefined;
  readonly energy: number | null | undefined;
  /** Among buildings only. */
  readonly site: boolean | null | undefined;
  readonly amount: number | null | undefined;
}

function common<T>(values: readonly T[]): T | null | undefined {
  if (!values.length) return undefined;
  return values.every((v) => v === values[0]) ? values[0] : null;
}

export function sharedOf(doc: LevelDoc, indices: readonly number[]): MultiShared {
  const units: LevelPlaced[] = [];
  const amounts: number[] = [];
  for (const i of indices) {
    const o = doc.objects[i];
    if (o?.type === 'unit') units.push(o);
    else if (o?.type === 'field') amounts.push(o.amount);
  }
  const buildings = units.filter((u) => footFor(doc, u.owner, u.class, false)?.structure);
  return { units: units.length, fields: amounts.length, owner: common(units.map((u) => u.owner)), hp: common(units.map((u) => u.hp)), energy: common(units.map((u) => u.energy)), site: common(buildings.map((u) => !!u.site)), amount: common(amounts) };
}

/** The fields the user changed; the others stay as each object has them. */
export interface MultiTouched {
  owner?: number;
  hp?: number;
  energy?: number;
  site?: boolean;
  amount?: number;
}

export function validateMulti(doc: LevelDoc, indices: readonly number[], t: MultiTouched): Errors {
  const e: Errors = {};
  if (t.hp !== undefined) {
    const m = rangeError(t.hp, 1, 100, 'Health');
    if (m) e.hp = m;
  }
  if (t.energy !== undefined) {
    const m = rangeError(t.energy, 0, 100, 'Energy');
    if (m) e.energy = m;
  }
  if (t.amount !== undefined) {
    const m = rangeError(t.amount, 1, LEVEL_CAPS.amount, 'Amount');
    if (m) e.amount = m;
  }
  if (t.owner !== undefined) {
    const f = factionOf(doc, t.owner);
    if (!f) e.owner = 'There is no such faction.';
    else {
      const lacking = new Set<string>();
      for (const i of indices) {
        const o = doc.objects[i];
        if (o?.type === 'unit' && !classKnown(doc, t.owner, o.class)) lacking.add(o.class);
      }
      if (lacking.size) e.owner = `${f.name} does not have the class${lacking.size === 1 ? '' : 'es'} ${[...lacking].join(', ')}. Change the unit's own dialog to share the class, or leave the faction alone.`;
    }
  }
  if (t.site === true && !indices.some((i) => { const o = doc.objects[i]; return o?.type === 'unit' && footFor(doc, o.owner, o.class, false)?.structure; })) e.site = 'None of the selection is a building.';
  return e;
}

/** Applies only the touched fields to the selected objects. Refused (same document) while invalid. */
export function applyMulti(doc: LevelDoc, indices: readonly number[], t: MultiTouched): { doc: LevelDoc; error?: string } {
  const first = Object.values(validateMulti(doc, indices, t))[0];
  if (first) return { doc, error: first };
  return { doc: patchObjects(doc, indices, t) };
}

// --- selecting, deleting, duplicating -------------------------------------------------------------------

/** All the items like `ref`: by `kind`, the same class (a unit), kind of feature, or list; by `owner`, every unit or building of its faction. */
export function selectAllOf(doc: LevelDoc, ref: Item, by: 'kind' | 'owner'): Item[] {
  const out: Item[] = [];
  if (ref.kind === 'object') {
    const o = doc.objects[ref.i];
    if (!o) return out;
    doc.objects.forEach((q, i) => {
      if (by === 'kind' ? (o.type === 'field' ? q.type === 'field' : q.type === 'unit' && q.class === o.class) : o.type === 'unit' && q.type === 'unit' && q.owner === o.owner) out.push({ kind: 'object', i });
    });
  } else if (ref.kind === 'feature') {
    const f = doc.features[ref.i];
    doc.features.forEach((q, i) => (by === 'kind' && f && q.kind === f.kind ? out.push({ kind: 'feature', i }) : undefined));
  } else if (by === 'kind') {
    const list = ref.kind === 'region' ? doc.regions : ref.kind === 'marker' ? doc.markers : doc.paths;
    list.forEach((_, i) => out.push({ kind: ref.kind, i }));
  }
  return out;
}

/** The script constants (`R_GATE`) of the items that the script uses, with how often. */
export function scriptRefs(doc: LevelDoc, items: readonly Item[]): { item: Item; constant: string; uses: number }[] {
  const text = scriptOf(doc);
  const out: { item: Item; constant: string; uses: number }[] = [];
  if (!text) return out;
  for (const item of items) {
    const constant = itemConstant(doc, item);
    const uses = constant ? countToken(text, constant) : 0;
    if (constant && uses) out.push({ item, constant, uses });
  }
  return out;
}

/** The names of the triggers whose block mentions the item's constant (the shared `let` header does not count). */
export function watchedBy(doc: LevelDoc, item: Item): string[] {
  const constant = itemConstant(doc, item);
  if (!constant) return [];
  const st = missionState(doc);
  const names: string[] = [];
  st.handlers.forEach((h, i) => countToken(h, constant) > 0 && names.push(st.triggers[i]?.name ?? `trigger${i + 1}`));
  return names;
}

/**
 * Copies the items a short way off so they do not land on the originals: the first of the offsets (right, below, left, above, then
 * diagonals, farther each round) where everything fits the map and the ground. Refused with a reason when nowhere near fits.
 */
export function duplicateNearby(doc: LevelDoc, items: readonly Item[]): { doc: LevelDoc; items: Item[]; error?: string } {
  const box = items.map((it) => itemBox(doc, it)).filter((b) => !!b);
  if (!box.length) return { doc, items: [] };
  const w = Math.max(...box.map((b) => b!.w));
  const h = Math.max(...box.map((b) => b!.h));
  const occ = Occupancy.of(doc);
  for (let ring = 1; ring <= 3; ring++) {
    for (const [dx, dy] of [[w, 0], [0, h], [-w, 0], [0, -h], [w, h], [-w, -h], [w, -h], [-w, h]]) {
      const r = duplicateItems(doc, items, dx * ring, dy * ring);
      if (r.items.length !== items.length) continue;
      if (r.items.every((it) => itemFits(r.doc, occ, it))) return r;
    }
  }
  return { doc, items: [], error: 'There is no room near it for a copy. Copy it with Ctrl+C and paste it where there is space.' };
}

// --- the empty-ground menu --------------------------------------------------------------------------------

/** Places what the palette would, with the pointer at (x, y) (a building is centred on it), when it fits there. */
export function placeAt(doc: LevelDoc, what: PlaceWhat, owner: number, x: number, y: number, amount = 3000): { doc: LevelDoc; item?: Item; error?: string } {
  const occ = Occupancy.of(doc);
  if (what.kind === 'field') {
    if (!occ.fieldFits(x, y)) return { doc, error: 'A field needs open ground with nothing on it.' };
    const next = addField(doc, x, y, amount);
    return next === doc ? { doc, error: `A level has at most ${LEVEL_CAPS.objects} objects.` } : { doc: next, item: { kind: 'object', i: next.objects.length - 1 } };
  }
  if (what.kind === 'feature') {
    if (!occ.featureFits(what.name, x, y)) return { doc, error: 'That does not fit there: it needs open ground, free of buildings and scenery.' };
    const next = addFeature(doc, what.name, x, y);
    return next === doc ? { doc, error: `A level has at most ${LEVEL_CAPS.features} features.` } : { doc: next, item: { kind: 'feature', i: next.features.length - 1 } };
  }
  if (what.kind === 'class') {
    const foot = footFor(doc, owner, what.name, false);
    if (!foot) return { doc, error: 'That faction does not have that class.' };
    const back = foot.structure ? (foot.size - 1) >> 1 : 0;
    const px = x - back;
    const py = y - back;
    if (!(foot.structure ? occ.buildingFits(foot, px, py) : occ.unitFits(foot, px, py))) return { doc, error: foot.structure ? NO_FIT_BUILDING : NO_FIT_UNIT };
    const next = addPlaced(doc, owner, what.name, px, py);
    return next === doc ? { doc, error: `A level has at most ${LEVEL_CAPS.objects} objects.` } : { doc: next, item: { kind: 'object', i: next.objects.length - 1 } };
  }
  if (what.kind === 'region') {
    const next = addRegion(doc, x, y, x + 3, y + 3);
    return next === doc ? { doc, error: `A level has at most ${LEVEL_CAPS.regions} regions.` } : { doc: next, item: { kind: 'region', i: next.regions.length - 1 } };
  }
  if (what.kind === 'marker') {
    const next = addMarker(doc, x, y);
    return next === doc ? { doc, error: `A level has at most ${LEVEL_CAPS.markers} markers.` } : { doc: next, item: { kind: 'marker', i: next.markers.length - 1 } };
  }
  const next = addPath(doc, [{ x, y }]);
  return next === doc ? { doc, error: `A level has at most ${LEVEL_CAPS.paths} paths.` } : { doc: next, item: { kind: 'path', i: next.paths.length - 1 } };
}

// --- make a trigger -----------------------------------------------------------------------------------------

/** A new trigger that fires when the named unit or building is destroyed (`on(Destroyed, { unit: U_NAME }, ...)`), named after it. */
export function addDestroyedTrigger(doc: LevelDoc, i: number): { doc: LevelDoc; index?: number; error?: string } {
  const o = doc.objects[i];
  if (!o || o.type !== 'unit') return { doc, error: 'Only a unit or building can have a trigger of its own.' };
  if (!o.name) return { doc, error: 'Give it a name first: scripts refer to things by name.' };
  const constant = constantOf('object', o.name);
  if (!constant) return { doc, error: 'That name has no letters or digits to make a script constant from.' };
  const added = addTrigger(doc, 'Destroyed');
  if (added.error || added.index === undefined) return { doc, error: added.error ?? 'The trigger could not be added.' };
  const st = missionState(added.doc);
  const block = `on(Destroyed, { unit: ${constant} }, () => {\n  \n});`;
  const set = setTriggerText(added.doc, added.index, joinScript(st.header, [block]));
  if (set.error) return { doc, error: set.error };
  const renamed = renameTrigger(set.doc, added.index, `${o.name}_destroyed`);
  return { doc: renamed.error ? set.doc : renamed.doc, index: added.index };
}
