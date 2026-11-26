import { BOT_SKILLS, FEATURE_NAMES, type FactionKind, type FeatureName, type LevelDoc } from '@wst/engine';
import { openFormDialog, type DialogForm, type Field, type FieldOption } from './dialog';
import { classKnown, footOf } from './footprint';
import {
  addDestroyedTrigger,
  applyFactionDraft,
  applyFeatureDraft,
  applyFieldDraft,
  applyMarkerDraft,
  applyMulti,
  applyPathDraft,
  applyRegionDraft,
  applyUnitDraft,
  classesFor,
  factionDraftOf,
  featureDraftOf,
  fieldDraftOf,
  levelClassOf,
  markerDraftOf,
  pathDraftOf,
  regionDraftOf,
  renameClass,
  sharedOf,
  unitDraftOf,
  type Errors,
  validateFactionDraft,
  validateFeatureDraft,
  validateFieldDraft,
  validateMarkerDraft,
  validateMulti,
  validatePathDraft,
  validateRegionDraft,
  validateUnitDraft,
  watchedBy,
  type FactionDraft,
  type FeatureDraft,
  type FieldDraft,
  type MarkerDraft,
  type MultiTouched,
  type PathDraft,
  type RegionDraft,
  type UnitDraft,
} from './itemEdits';
import { factionOf, hexOfColour, orphansOfFaction, renameItem, type Item } from './objects';
import { constantOf } from './renames';

/**
 * The property dialogs: one form per kind of thing on the map, each a thin DOM description over the tested drafts, validators and apply
 * functions in `itemEdits.ts`. One Apply is one `commitWith`, so one undo step. A dialog never touches the document until Apply.
 */

export interface DialogCtx {
  readonly root: HTMLElement;
  doc(): LevelDoc;
  commitWith(next: LevelDoc, selection: Item[]): void;
  notice(text: string, good?: boolean): void;
  selection(): Item[];
  /** Opens the Designer on a level class. */
  editClass(name: string): void;
  /** Shows a document in place of the real one on the map overlay while a dialog is open (null puts it back). */
  preview(doc: LevelDoc | null): void;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A typed number; an empty box is not a number (NaN), so the validator asks for one. */
export const numOf = (raw: string | boolean): number => (typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN);

const factionChips = (doc: LevelDoc, includeNeutral = true): FieldOption[] =>
  doc.factions.filter((f) => includeNeutral || f.kind !== 'neutral').map((f) => ({ value: String(f.slot), label: f.name, chip: hexOfColour(f.colour) }));

const KIND_LABEL: Record<FactionKind, string> = { player: 'Player', bot: 'Computer opponent', scripted: 'Scripted (moved only by triggers)', neutral: 'Neutral' };

const constantHint = (kind: Parameters<typeof constantOf>[0], name: string): string | undefined => {
  const c = name ? constantOf(kind, name) : undefined;
  return c ? `Script constant: <code>${esc(c)}</code>` : undefined;
};

// --- unit or building -----------------------------------------------------------------------------------

export function unitForm(ctx: DialogCtx, i: number): DialogForm<UnitDraft> | undefined {
  const doc = ctx.doc();
  const draft = unitDraftOf(doc, i);
  const o = doc.objects[i];
  if (!draft || !o || o.type !== 'unit') return undefined;
  const original = draft.class;
  return {
    title: `${draft.class}: properties`,
    intro: 'Changes apply when you press Apply, as one undo step. A class belongs to every unit of it: its parts and program are edited in the Designer.',
    draft,
    fields(d) {
      const faction = factionOf(doc, d.owner);
      const foot = footOf(doc, d.owner, d.class) ?? footOf(doc, o.owner, d.class);
      const names = classesFor(doc, d.owner);
      const options: FieldOption[] = names.map((n) => ({ value: n, label: levelClassOf(doc, n) ? `${n} (this level)` : n }));
      if (!names.includes(d.class)) options.unshift({ value: d.class, label: `${d.class} (not a class of ${faction?.name ?? 'that faction'})` });
      const level = levelClassOf(doc, d.class);
      const fields: Field[] = [
        { key: 'owner', kind: 'chips', label: 'Faction', value: String(d.owner), options: factionChips(doc) },
        { key: 'class', kind: 'select', label: 'Class', value: d.class, options },
      ];
      if (level && faction && !classKnown(doc, d.owner, d.class)) fields.push({ key: 'share', kind: 'check', label: `Also give ${faction.name} the class ${d.class}`, value: d.share, hint: 'The class is then theirs as well, with the same parts and program.' });
      fields.push({ key: 'x', kind: 'number', label: foot?.structure ? 'x (left tile)' : 'x', value: String(d.x), min: 0, row: 'pos' }, { key: 'y', kind: 'number', label: foot?.structure ? 'y (top tile)' : 'y', value: String(d.y), min: 0, row: 'pos' });
      fields.push({ key: 'hp', kind: 'number', label: 'Health %', value: String(d.hp), min: 1, max: 100, row: 'vit' }, { key: 'energy', kind: 'number', label: 'Energy %', value: String(d.energy), min: 0, max: 100, row: 'vit' });
      fields.push({ key: 'cargo', kind: 'number', label: 'Cargo (matter)', value: d.cargo === null ? '' : String(d.cargo), placeholder: 'none', min: 0, row: 'cargo', hint: 'Left blank: not set. Ignored for a class with no cargo bay.' });
      if (foot?.structure) fields.push({ key: 'site', kind: 'check', label: 'Construction site (nothing built yet; health and energy are ignored)', value: d.site, row: 'cargo' });
      fields.push({ key: 'name', kind: 'text', label: 'Name for scripts', value: d.name, placeholder: 'none', hint: constantHint('object', d.name) });
      const tools = `<div class="le-row"><button type="button" data-tool="trigger"${o.name && o.name === d.name ? '' : ' disabled'} title="Adds a trigger that fires when this is destroyed">Make a trigger for this</button>${level ? '<button type="button" data-tool="class" title="Parts and program live in the class">Edit class in the Designer…</button>' : ''}</div>${level ? `<p class="le-hint">Class lock: ${esc(level.lock)}${level.lock === 'none' ? '' : ' (what the player may not change in it)'}. The program belongs to the class and is shared by all its units.</p>` : ''}${o.name && o.name === d.name ? '' : '<p class="le-hint">A trigger needs a saved name: name it, Apply, then open this again.</p>'}`;
      fields.push({
        key: 'tools',
        kind: 'custom',
        html: tools,
        wire: (box) => {
          box.querySelector<HTMLButtonElement>('[data-tool="trigger"]')?.addEventListener('click', () => {
            const r = addDestroyedTrigger(ctx.doc(), i);
            if (r.error) return ctx.notice(r.error);
            ctx.commitWith(r.doc, ctx.selection());
            ctx.notice('A trigger for it was added on the Triggers tab.', true);
          });
          box.querySelector<HTMLButtonElement>('[data-tool="class"]')?.addEventListener('click', () => ctx.editClass(original));
        },
      });
      return fields;
    },
    validate: (d) => validateUnitDraft(doc, i, d),
    set(d, key, raw) {
      if (key === 'owner') {
        d.owner = numOf(raw);
        d.share = false;
        // Keep the class when the new faction has it; else leave it so the dialog says why, and offers to share it.
      } else if (key === 'class') {
        d.class = String(raw);
        d.share = false;
      } else if (key === 'share') d.share = raw === true;
      else if (key === 'site') d.site = raw === true;
      else if (key === 'name') d.name = String(raw).trim();
      else if (key === 'cargo') d.cargo = typeof raw === 'string' && raw.trim() === '' ? null : numOf(raw);
      else if (key === 'x' || key === 'y' || key === 'hp' || key === 'energy') d[key] = numOf(raw);
    },
  };
}

// --- fields, features -----------------------------------------------------------------------------------

function fieldForm(doc: LevelDoc, i: number): DialogForm<FieldDraft> | undefined {
  const draft = fieldDraftOf(doc, i);
  if (!draft) return undefined;
  return {
    title: 'Resource field: properties',
    draft,
    fields: (d) => [
      { key: 'x', kind: 'number', label: 'x', value: String(d.x), min: 0, row: 'pos' },
      { key: 'y', kind: 'number', label: 'y', value: String(d.y), min: 0, row: 'pos' },
      { key: 'amount', kind: 'number', label: 'Amount of matter', value: String(d.amount), min: 1, max: 65535 },
    ],
    validate: (d) => validateFieldDraft(doc, i, d),
    set(d, key, raw) {
      if (key === 'x' || key === 'y' || key === 'amount') d[key] = numOf(raw);
    },
  };
}

function featureForm(doc: LevelDoc, i: number): DialogForm<FeatureDraft> | undefined {
  const draft = featureDraftOf(doc, i);
  if (!draft) return undefined;
  return {
    title: 'Feature: properties',
    draft,
    fields: (d) => [
      { key: 'kind', kind: 'select', label: 'Kind', value: d.kind, options: FEATURE_NAMES.map((n) => ({ value: n, label: n })) },
      { key: 'x', kind: 'number', label: 'x (left tile)', value: String(d.x), min: 0, row: 'pos' },
      { key: 'y', kind: 'number', label: 'y (top tile)', value: String(d.y), min: 0, row: 'pos' },
    ],
    validate: (d) => validateFeatureDraft(doc, i, d),
    set(d, key, raw) {
      if (key === 'kind') d.kind = String(raw) as FeatureName;
      else if (key === 'x' || key === 'y') d[key] = numOf(raw);
    },
  };
}

// --- regions, markers, paths ----------------------------------------------------------------------------

const watchedNote = (doc: LevelDoc, item: Item): Field => {
  const names = watchedBy(doc, item);
  return { key: 'watched', kind: 'note', html: `<p class="le-hint"><b>Watched by triggers:</b> ${names.length ? names.map((n) => `<code>${esc(n)}</code>`).join(', ') : 'none'}</p>` };
};

function regionForm(ctx: DialogCtx, i: number): DialogForm<RegionDraft> | undefined {
  const doc = ctx.doc();
  const draft = regionDraftOf(doc, i);
  if (!draft) return undefined;
  return {
    title: 'Region: properties',
    draft,
    fields: (d) => [
      { key: 'name', kind: 'text', label: 'Name', value: d.name, hint: constantHint('region', d.name) },
      { key: 'x', kind: 'number', label: 'x', value: String(d.x), min: 0, row: 'pos' },
      { key: 'y', kind: 'number', label: 'y', value: String(d.y), min: 0, row: 'pos' },
      { key: 'w', kind: 'number', label: 'Width', value: String(d.w), min: 1, row: 'size' },
      { key: 'h', kind: 'number', label: 'Height', value: String(d.h), min: 1, row: 'size' },
      watchedNote(doc, { kind: 'region', i }),
    ],
    validate: (d) => validateRegionDraft(doc, i, d),
    set(d, key, raw) {
      if (key === 'name') d.name = String(raw).trim();
      else if (key === 'x' || key === 'y' || key === 'w' || key === 'h') d[key] = numOf(raw);
    },
    preview: (d) => ctx.preview(d && !Object.keys(validateRegionDraft(doc, i, d)).length ? applyRegionDraft(doc, i, d).doc : null),
  };
}

function markerForm(ctx: DialogCtx, i: number): DialogForm<MarkerDraft> | undefined {
  const doc = ctx.doc();
  const draft = markerDraftOf(doc, i);
  if (!draft) return undefined;
  return {
    title: 'Marker: properties',
    draft,
    fields: (d) => [
      { key: 'name', kind: 'text', label: 'Name', value: d.name, hint: constantHint('marker', d.name) },
      { key: 'x', kind: 'number', label: 'x', value: String(d.x), min: 0, row: 'pos' },
      { key: 'y', kind: 'number', label: 'y', value: String(d.y), min: 0, row: 'pos' },
      watchedNote(doc, { kind: 'marker', i }),
    ],
    validate: (d) => validateMarkerDraft(doc, i, d),
    set(d, key, raw) {
      if (key === 'name') d.name = String(raw).trim();
      else if (key === 'x' || key === 'y') d[key] = numOf(raw);
    },
    preview: (d) => ctx.preview(d && !Object.keys(validateMarkerDraft(doc, i, d)).length ? applyMarkerDraft(doc, i, d).doc : null),
  };
}

function pathForm(ctx: DialogCtx, i: number): DialogForm<PathDraft> | undefined {
  const doc = ctx.doc();
  const draft = pathDraftOf(doc, i);
  if (!draft) return undefined;
  const maxX = doc.terrain.width - 1;
  const maxY = doc.terrain.height - 1;
  return {
    title: 'Path: properties',
    intro: 'The path is drawn on the map as you edit it.',
    draft,
    fields: (d) => [
      { key: 'name', kind: 'text', label: 'Name', value: d.name, hint: constantHint('path', d.name) },
      {
        key: 'points',
        kind: 'custom',
        html: `<span class="le-flabel">Points (${d.points.length})</span><div class="le-points">${d.points
          .map(
            (p, k) =>
              `<div class="le-point" data-pt="${k}"><span class="muted">${k + 1}</span><label>x <input type="number" data-px="${k}" value="${p.x}" min="0" max="${maxX}" /></label><label>y <input type="number" data-py="${k}" value="${p.y}" min="0" max="${maxY}" /></label><button type="button" data-up="${k}" title="Move up"${k === 0 ? ' disabled' : ''}>↑</button><button type="button" data-down="${k}" title="Move down"${k === d.points.length - 1 ? ' disabled' : ''}>↓</button><button type="button" data-del="${k}" title="Remove this point"${d.points.length === 1 ? ' disabled' : ''}>✕</button></div>`,
          )
          .join('')}</div><div class="le-row"><button type="button" data-add>Add a point</button><button type="button" data-reverse title="Walk the path the other way">Reverse</button></div>`,
        wire: (box, changed) => {
          box.querySelectorAll<HTMLInputElement>('[data-px],[data-py]').forEach((el) => {
            el.oninput = () => {
              const k = Number(el.dataset.px ?? el.dataset.py);
              setCoord(draft.points[k], el.dataset.px !== undefined ? 'x' : 'y', numOf(el.value));
              changed(false);
            };
          });
          const on = (sel: string, fn: (el: HTMLElement) => void): void => box.querySelectorAll<HTMLElement>(sel).forEach((el) => (el.onclick = () => (fn(el), changed(true))));
          on('[data-up]', (el) => swap(draft.points, Number(el.dataset.up), Number(el.dataset.up) - 1));
          on('[data-down]', (el) => swap(draft.points, Number(el.dataset.down), Number(el.dataset.down) + 1));
          on('[data-del]', (el) => void draft.points.splice(Number(el.dataset.del), 1));
          on('[data-reverse]', () => void draft.points.reverse());
          on('[data-add]', () => {
            const last = draft.points[draft.points.length - 1] ?? { x: 0, y: 0 };
            draft.points.push({ x: Math.min(maxX, last.x + 1), y: last.y });
          });
        },
      },
      watchedNote(doc, { kind: 'path', i }),
    ],
    validate: (d) => validatePathDraft(doc, i, d),
    set(d, key, raw) {
      if (key === 'name') d.name = String(raw).trim();
    },
    preview: (d) => ctx.preview(d && !Object.keys(validatePathDraft(doc, i, d)).length ? applyPathDraft(doc, i, d).doc : null),
  };
}

const setCoord = (p: { x: number; y: number }, k: 'x' | 'y', v: number): void => void (p[k] = v);
const swap = <T>(list: T[], a: number, b: number): void => {
  if (b < 0 || b >= list.length) return;
  [list[a], list[b]] = [list[b], list[a]];
};

// --- several objects at once ----------------------------------------------------------------------------

interface MultiDraft {
  touched: MultiTouched;
}

function multiForm(doc: LevelDoc, indices: readonly number[]): DialogForm<MultiDraft> {
  const shared = sharedOf(doc, indices);
  const t = (d: MultiDraft) => d.touched;
  const num = (v: number | null | undefined, touched: number | undefined): string => (touched !== undefined ? String(touched) : typeof v === 'number' ? String(v) : '');
  return {
    title: `${indices.length} things: shared properties`,
    intro: 'Only the fields you change are applied; the others stay as each thing has them. A blank box means the things differ.',
    draft: { touched: {} },
    fields(d) {
      const fields: Field[] = [];
      if (shared.units) {
        const owner = t(d).owner ?? (typeof shared.owner === 'number' ? shared.owner : undefined);
        fields.push({ key: 'owner', kind: 'chips', label: 'Faction', value: owner === undefined ? '' : String(owner), options: factionChips(doc), hint: owner === undefined ? 'The faction differs between them: pick one to give them all.' : undefined });
        fields.push({ key: 'hp', kind: 'number', label: 'Health %', value: num(shared.hp, t(d).hp), placeholder: shared.hp === null ? 'mixed' : '', min: 1, max: 100, row: 'vit' });
        fields.push({ key: 'energy', kind: 'number', label: 'Energy %', value: num(shared.energy, t(d).energy), placeholder: shared.energy === null ? 'mixed' : '', min: 0, max: 100, row: 'vit' });
        if (shared.site !== undefined) {
          const cur = t(d).site !== undefined ? (t(d).site ? 'site' : 'done') : shared.site === null ? 'mixed' : shared.site ? 'site' : 'done';
          fields.push({
            key: 'site',
            kind: 'select',
            label: 'Buildings',
            value: cur,
            options: [...(shared.site === null && t(d).site === undefined ? [{ value: 'mixed', label: '(mixed: leave as they are)' }] : []), { value: 'done', label: 'Finished' }, { value: 'site', label: 'Construction site' }],
          });
        }
      }
      if (shared.fields) fields.push({ key: 'amount', kind: 'number', label: 'Resource amount', value: num(shared.amount, t(d).amount), placeholder: shared.amount === null ? 'mixed' : '', min: 1, max: 65535 });
      return fields;
    },
    validate: (d) => validateMulti(doc, indices, d.touched),
    set(d, key, raw) {
      const tt = d.touched;
      const blank = typeof raw === 'string' && raw.trim() === '';
      if (key === 'owner') tt.owner = numOf(raw);
      else if (key === 'site') {
        if (raw === 'mixed') delete tt.site;
        else tt.site = raw === 'site';
      } else if (key === 'hp' || key === 'energy' || key === 'amount') {
        if (blank) delete tt[key];
        else tt[key] = numOf(raw);
      }
    },
  };
}

// --- factions -------------------------------------------------------------------------------------------

function factionForm(doc: LevelDoc, slot: number): DialogForm<FactionDraft> | undefined {
  const draft = factionDraftOf(doc, slot);
  const f = factionOf(doc, slot);
  if (!draft || !f) return undefined;
  const orphans = orphansOfFaction(doc, slot);
  return {
    title: `${f.name}: faction`,
    intro: `Slot ${slot}. Owns ${orphans.objects} placed unit${orphans.objects === 1 ? '' : 's'} and buildings and ${orphans.classes} class${orphans.classes === 1 ? '' : 'es'} of its own.`,
    draft,
    fields(d) {
      const builtIn = slot === 0; // the built-in neutral faction
      const fields: Field[] = [{ key: 'name', kind: 'text', label: 'Name', value: d.name, hint: constantHint('faction', d.name) }];
      if (!builtIn)
        fields.push({
          key: 'kind',
          kind: 'select',
          label: 'Kind',
          value: d.kind,
          options: (['player', 'bot', 'scripted', 'neutral'] as FactionKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] })),
        });
      else fields.push({ key: 'kindnote', kind: 'note', html: '<p class="le-hint">The default neutral faction owns wanderers and neutral buildings. It is always slot 0.</p>' });
      if (!builtIn && d.kind === 'neutral') fields.push({ key: 'neutralnote', kind: 'note', html: '<p class="le-hint">A neutral faction has no start. The computer opponents and the victory rule ignore it; its units follow their own programs.</p>' });
      fields.push({ key: 'colour', kind: 'colour', label: 'Colour', value: d.colour });
      if (!builtIn) {
        fields.push({ key: 'team', kind: 'number', label: 'Team (0 for none)', value: String(d.team), min: 0, max: 8, row: 'eco' }, { key: 'matter', kind: 'number', label: 'Starting matter', value: String(d.matter), min: 0, row: 'eco' });
        if (d.kind !== 'neutral')
          fields.push({
            key: 'startType',
            kind: 'select',
            label: 'Start',
            value: d.startType,
            options: [
              { value: 'none', label: 'Only what is placed' },
              { value: 'drop', label: 'Drop pod at a tile' },
              { value: 'base', label: 'Starter base at a tile' },
            ],
          });
        if (d.kind !== 'neutral' && d.startType !== 'none') fields.push({ key: 'startX', kind: 'number', label: 'Start x', value: String(d.startX), min: 0, row: 'start' }, { key: 'startY', kind: 'number', label: 'Start y', value: String(d.startY), min: 0, row: 'start' });
      }
      if (d.kind === 'bot') {
        fields.push({ key: 'skill', kind: 'select', label: 'Skill', value: String(d.skill), options: BOT_SKILLS.map((s, k) => ({ value: String(k), label: s.name })) });
        fields.push({ key: 'pace', kind: 'number', label: 'Pace (1 normal, more is gentler)', value: String(d.pace), min: 0.25, max: 8, step: 0.25 });
        fields.push({ key: 'hasHome', kind: 'check', label: 'Fixed home tile (otherwise the middle of its buildings)', value: d.hasHome });
        if (d.hasHome) fields.push({ key: 'homeX', kind: 'number', label: 'Home x', value: String(d.homeX), min: 0, row: 'home' }, { key: 'homeY', kind: 'number', label: 'Home y', value: String(d.homeY), min: 0, row: 'home' });
      }
      return fields;
    },
    validate: (d) => validateFactionDraft(doc, slot, d),
    set(d, key, raw) {
      if (key === 'name') d.name = String(raw);
      else if (key === 'kind') {
        d.kind = String(raw) as FactionKind;
        if (d.kind === 'bot' && !Number.isFinite(d.pace)) d.pace = 1;
      } else if (key === 'colour') d.colour = String(raw);
      else if (key === 'startType') d.startType = String(raw) as FactionDraft['startType'];
      else if (key === 'hasHome') d.hasHome = raw === true;
      else if (key === 'team' || key === 'matter' || key === 'startX' || key === 'startY' || key === 'skill' || key === 'pace' || key === 'homeX' || key === 'homeY') d[key] = numOf(raw);
    },
  };
}

// --- one-field rename -----------------------------------------------------------------------------------

interface NameDraft {
  name: string;
}

function nameForm(title: string, current: string, check: (name: string) => string | undefined, hint?: (name: string) => string | undefined, intro?: string): DialogForm<NameDraft> {
  return {
    title,
    intro,
    draft: { name: current },
    fields: (d) => [{ key: 'name', kind: 'text', label: 'Name', value: d.name, hint: hint?.(d.name) }],
    validate: (d): Errors => {
      const e = check(d.name.trim());
      return e ? { name: e } : {};
    },
    set(d, _key, raw) {
      d.name = String(raw);
    },
    applyLabel: 'Rename',
  };
}

// --- entry points ---------------------------------------------------------------------------------------

/** Opens the dialog that edits everything the level format stores for the items (one thing, or the shared fields of several objects). */
export async function openProperties(ctx: DialogCtx, items: readonly Item[]): Promise<void> {
  const doc = ctx.doc();
  if (!items.length) return;
  const keep = [...items];
  if (items.length > 1) {
    if (!items.every((it) => it.kind === 'object')) return ctx.notice('Pick units, buildings and fields (or one thing of another kind) to edit their properties together.');
    const idx = items.map((it) => it.i);
    const form = multiForm(doc, idx);
    const res = await openFormDialog(ctx.root, form);
    if (!res || !Object.keys(res.touched).length) return;
    const r = applyMulti(ctx.doc(), idx, res.touched);
    if (r.error) return ctx.notice(r.error);
    if (r.doc !== ctx.doc()) ctx.commitWith(r.doc, keep);
    return;
  }
  const it = items[0];
  const commit = (r: { doc: LevelDoc; error?: string }): void => {
    if (r.error) return ctx.notice(r.error);
    if (r.doc !== ctx.doc()) ctx.commitWith(r.doc, keep);
  };
  if (it.kind === 'object') {
    const o = doc.objects[it.i];
    if (o?.type === 'field') {
      const form = fieldForm(doc, it.i);
      const res = form && (await openFormDialog(ctx.root, form));
      if (res) commit(applyFieldDraft(ctx.doc(), it.i, res));
    } else {
      const form = unitForm(ctx, it.i);
      const res = form && (await openFormDialog(ctx.root, form));
      if (res) commit(applyUnitDraft(ctx.doc(), it.i, res));
    }
  } else if (it.kind === 'feature') {
    const form = featureForm(doc, it.i);
    const res = form && (await openFormDialog(ctx.root, form));
    if (res) commit(applyFeatureDraft(ctx.doc(), it.i, res));
  } else if (it.kind === 'region') {
    const form = regionForm(ctx, it.i);
    const res = form && (await openFormDialog(ctx.root, form));
    if (res) commit(applyRegionDraft(ctx.doc(), it.i, res));
  } else if (it.kind === 'marker') {
    const form = markerForm(ctx, it.i);
    const res = form && (await openFormDialog(ctx.root, form));
    if (res) commit(applyMarkerDraft(ctx.doc(), it.i, res));
  } else {
    const form = pathForm(ctx, it.i);
    const res = form && (await openFormDialog(ctx.root, form));
    if (res) commit(applyPathDraft(ctx.doc(), it.i, res));
  }
}

/** The full faction dialog (the factions panel, the owner chip and a start ring open it). */
export async function openFactionDialog(ctx: DialogCtx, slot: number): Promise<void> {
  const form = factionForm(ctx.doc(), slot);
  const res = form && (await openFormDialog(ctx.root, form));
  if (!res) return;
  const r = applyFactionDraft(ctx.doc(), slot, res);
  if (r.error) return ctx.notice(r.error);
  if (r.doc !== ctx.doc()) ctx.commitWith(r.doc, ctx.selection());
}

/** Rename a unit, building, region, marker or path, and every use of it in the script. */
export async function openRename(ctx: DialogCtx, item: Item): Promise<void> {
  const doc = ctx.doc();
  const current = item.kind === 'region' ? doc.regions[item.i]?.name : item.kind === 'marker' ? doc.markers[item.i]?.name : item.kind === 'path' ? doc.paths[item.i]?.name : item.kind === 'object' && doc.objects[item.i]?.type === 'unit' ? (doc.objects[item.i] as { name?: string }).name ?? '' : undefined;
  if (current === undefined) return ctx.notice('That has no name to change.');
  const constant = (n: string) => constantHint(item.kind === 'object' ? 'object' : (item.kind as 'region' | 'marker' | 'path'), n);
  const form = nameForm('Rename', current, (n) => renameItem(doc, item, n).error, constant, item.kind === 'object' ? 'Leave it empty to take the name away.' : 'The script follows: every use of the old constant becomes the new one.');
  const res = await openFormDialog(ctx.root, form);
  if (!res) return;
  const r = renameItem(ctx.doc(), item, res.name.trim());
  if (r.error) return ctx.notice(r.error);
  if (r.doc !== ctx.doc()) ctx.commitWith(r.doc, ctx.selection());
}

/** Rename a level class everywhere (placed units, the script's `C_` uses). */
export async function openRenameClass(ctx: DialogCtx, name: string): Promise<void> {
  const doc = ctx.doc();
  const form = nameForm(`Rename class ${name}`, name, (n) => renameClass(doc, name, n).error, (n) => constantHint('class', n), 'Every placed unit of this class and every use of its script constant follows.');
  const res = await openFormDialog(ctx.root, form);
  if (!res) return;
  const r = renameClass(ctx.doc(), name, res.name);
  if (r.error) return ctx.notice(r.error);
  if (r.doc !== ctx.doc()) ctx.commitWith(r.doc, ctx.selection());
}

