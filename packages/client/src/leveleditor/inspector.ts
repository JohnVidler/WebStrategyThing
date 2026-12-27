import { BOT_SKILLS, type FactionKind, type LevelDoc } from '@wst/engine';
import { footOf } from './footprint';
import {
  addFaction,
  colourOfHex,
  editFaction,
  factionOf,
  hexOfColour,
  itemBox,
  KINDS_OFFERED,
  orphansOfFaction,
  patchObjects,
  removeFaction,
  removePathPoint,
  renameItem,
  setItemTile,
  setRegionRect,
  type Item,
  type ObjectPatch,
} from './objects';

/**
 * The inspector's two object panels, as DOM over the pure edits in `objects.ts`: Factions (a row per faction with a colour chip, and
 * the chosen one's settings) and Selection (the shared properties of what is selected). They draw into a host element and hand every
 * change back as a new document through `Host.commit`, which makes it one undo step.
 */

export interface Host {
  doc(): LevelDoc;
  commit(doc: LevelDoc): void;
  selection(): Item[];
  owner(): number;
  setOwner(slot: number): void;
  /** Starts "click the map to set this faction's start". */
  pickStart(slot: number): void;
  pickingStart(): number | undefined;
  say(text: string): void;
  /** Resolves true when the player confirms. */
  confirm(html: string, yes: string): Promise<boolean>;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const KIND_LABEL: Record<FactionKind, string> = { player: 'Player', bot: 'Bot', scripted: 'Scripted', neutral: 'Neutral' };

/** The owner strip: a colour chip per faction; the chosen one gets new units and buildings. */
export function drawOwnerStrip(host: HTMLElement, doc: LevelDoc, owner: number, choose: (slot: number) => void): void {
  host.innerHTML = doc.factions
    .map((f) => `<button class="le-chip" data-slot="${f.slot}" aria-pressed="${f.slot === owner}" title="${esc(f.name)} (${KIND_LABEL[f.kind]}): new units and buildings go to this faction"><i style="background:${hexOfColour(f.colour)}"></i>${esc(f.name)}</button>`)
    .join('');
  host.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) => (b.onclick = () => choose(Number(b.dataset.slot))));
}

export function drawFactions(host: HTMLElement, h: Host): void {
  const doc = h.doc();
  const f = factionOf(doc, h.owner()) ?? doc.factions[0];
  const picking = h.pickingStart();
  const apply = (patch: Parameters<typeof editFaction>[2]): void => {
    const r = editFaction(h.doc(), f.slot, patch);
    if (r.error) h.say(r.error);
    else h.commit(r.doc);
  };
  host.innerHTML = `
    <div class="le-factions">${doc.factions
      .map((o) => `<button class="le-chip" data-slot="${o.slot}" aria-pressed="${o.slot === f.slot}"><i style="background:${hexOfColour(o.colour)}"></i>${esc(o.name)} <small>${KIND_LABEL[o.kind]}</small></button>`)
      .join('')}</div>
    <div class="le-row"><button id="le-f-add-bot" title="Add a computer opponent">+ Bot</button><button id="le-f-add-script" title="Add a faction run by the level's script">+ Scripted</button><button id="le-f-remove" title="Remove this faction">Remove</button></div>
    ${
      f
        ? `<div class="le-fields">
      <label>Name <input id="le-f-name" maxlength="40" value="${esc(f.name)}" /></label>
      <label>Kind <select id="le-f-kind" ${f.slot === 0 ? 'disabled' : ''}>${KINDS_OFFERED.map((k) => `<option value="${k}"${k === f.kind ? ' selected' : ''}>${KIND_LABEL[k]}</option>`).join('')}</select></label>
      <label>Colour <input id="le-f-colour" type="color" value="${hexOfColour(f.colour)}" /></label>
      <label>Team <input id="le-f-team" type="number" min="0" max="15" value="${f.team}" /></label>
      <label>Matter <input id="le-f-matter" type="number" min="0" step="50" value="${f.matter}" /></label>
      ${
        f.kind === 'neutral'
          ? ''
          : `<label>Start <select id="le-f-start"><option value="none"${f.start.type === 'none' ? ' selected' : ''}>None</option><option value="drop"${f.start.type === 'drop' ? ' selected' : ''}>Drop</option><option value="base"${f.start.type === 'base' ? ' selected' : ''}>Starter base</option></select></label>
      <div class="le-row"><button id="le-f-pick" aria-pressed="${picking === f.slot}" title="Then click the map">${picking === f.slot ? 'Click the map...' : 'Set start on map'}</button>${f.start.type === 'none' ? '' : `<span class="muted">${f.start.x}, ${f.start.y}</span>`}</div>`
      }
      ${
        f.kind === 'bot'
          ? `<label>Skill <select id="le-f-skill">${BOT_SKILLS.map((s, i) => `<option value="${i}"${i === (f.bot?.skill ?? 2) ? ' selected' : ''}>${s.name}</option>`).join('')}</select></label>
      <label>Pace <input id="le-f-pace" type="number" min="0.25" max="8" step="0.25" value="${f.bot?.pace ?? 1}" /></label>
      <div class="le-row"><button id="le-f-home" title="The tile this bot treats as home, then click the map">${f.bot?.home ? `Home ${f.bot.home.x}, ${f.bot.home.y}` : 'Home: automatic'}</button>${f.bot?.home ? '<button id="le-f-home-clear">Clear</button>' : ''}</div>`
          : ''
      }
    </div>`
        : ''
    }`;
  const $ = <T extends HTMLElement>(id: string): T | null => host.querySelector<T>(`#${id}`);
  host.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) => (b.onclick = () => h.setOwner(Number(b.dataset.slot))));
  $('le-f-add-bot')!.onclick = () => commitAdd('bot');
  $('le-f-add-script')!.onclick = () => commitAdd('scripted');
  const commitAdd = (kind: FactionKind): void => {
    const next = addFaction(h.doc(), kind);
    if (next === h.doc()) return h.say('No more factions can be added (or the level already has a player).');
    h.commit(next);
    h.setOwner(next.factions[next.factions.length - 1].slot);
  };
  $('le-f-remove')!.onclick = async () => {
    const o = orphansOfFaction(h.doc(), f.slot);
    const plain = removeFaction(h.doc(), f.slot, false);
    if (plain.error && !o.objects && !o.classes) return h.say(plain.error);
    if (plain.error && !(await h.confirm(`<p>${esc(f.name)} still owns ${o.objects} placed unit${o.objects === 1 ? '' : 's'} and buildings and ${o.classes} class${o.classes === 1 ? '' : 'es'} of its own. Remove the faction and everything it owns? (Undo brings it all back.)</p>`, 'Remove all'))) return;
    const r = removeFaction(h.doc(), f.slot, true);
    if (r.error) return h.say(r.error);
    h.commit(r.doc);
    h.setOwner(1);
  };
  if (!f) return;
  const text = (id: string, fn: (v: string) => void): void => void ($(id)?.addEventListener('change', (e) => fn((e.target as HTMLInputElement).value)));
  text('le-f-name', (v) => apply({ name: v }));
  text('le-f-kind', (v) => apply({ kind: v as FactionKind }));
  text('le-f-colour', (v) => {
    const c = colourOfHex(v);
    if (c !== undefined) apply({ colour: c });
  });
  text('le-f-team', (v) => apply({ team: Number(v) }));
  text('le-f-matter', (v) => apply({ matter: Number(v) }));
  text('le-f-start', (v) => {
    if (v === 'none') return apply({ start: { type: 'none' } });
    const at = f.start.type === 'none' ? { x: Math.min(8, doc.terrain.width - 1), y: Math.min(8, doc.terrain.height - 1) } : f.start;
    apply({ start: { type: v as 'drop' | 'base', x: at.x, y: at.y } });
  });
  text('le-f-skill', (v) => apply({ bot: { skill: Number(v) } }));
  text('le-f-pace', (v) => apply({ bot: { pace: Number(v) } }));
  $('le-f-pick')?.addEventListener('click', () => h.pickStart(f.slot));
  $('le-f-home')?.addEventListener('click', () => h.pickStart(-1 - f.slot)); // negative: a bot home, see the editor
  $('le-f-home-clear')?.addEventListener('click', () => apply({ bot: { home: null } }));
}

/** The selection's properties. One thing: everything about it. Several units and buildings: owner, health, energy and cargo shared. */
export function drawSelection(host: HTMLElement, h: Host): void {
  const doc = h.doc();
  const sel = h.selection();
  if (!sel.length) {
    host.innerHTML = '<p class="le-hint muted">Nothing selected. Use Select (V) to click or drag a box round things.</p>';
    return;
  }
  const objects = sel.filter((s) => s.kind === 'object');
  const placed = objects.map((s) => doc.objects[s.i]).filter((o) => o?.type === 'unit');
  const one = sel.length === 1 ? sel[0] : undefined;
  const parts: string[] = [`<div class="le-hint muted">${sel.length === 1 ? describe(doc, sel[0]) : `${sel.length} things selected`}</div>`];
  const num = (id: string, label: string, v: number | string, min: number, max: number, step = 1): string => `<label>${label} <input id="${id}" type="number" min="${min}" max="${max}" step="${step}" value="${v}" /></label>`;
  const same = <T>(vals: T[]): T | '' => (vals.length && vals.every((v) => v === vals[0]) ? vals[0] : ('' as T | ''));

  if (placed.length) {
    const owner = same(placed.map((o) => (o.type === 'unit' ? o.owner : 0)));
    parts.push(`<label>Owner <select id="le-s-owner">${owner === '' ? '<option value="">(mixed)</option>' : ''}${doc.factions.map((f) => `<option value="${f.slot}"${f.slot === owner ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>`);
    parts.push(num('le-s-hp', 'Health %', same(placed.map((o) => (o.type === 'unit' ? o.hp : 0))), 1, 100));
    parts.push(num('le-s-energy', 'Energy %', same(placed.map((o) => (o.type === 'unit' ? o.energy : 0))), 0, 100));
    parts.push(num('le-s-cargo', 'Cargo (blank: default)', same(placed.map((o) => (o.type === 'unit' ? (o.cargo ?? '') : ''))), 0, 100000, 10));
    const buildings = placed.filter((o) => o.type === 'unit' && footOf(doc, o.owner, o.class)?.structure);
    if (buildings.length) parts.push(`<label class="le-check"><input id="le-s-site" type="checkbox"${buildings.every((o) => o.type === 'unit' && o.site) ? ' checked' : ''} /> Construction site (not built yet)</label>`);
  }
  if (one?.kind === 'object') {
    const o = doc.objects[one.i];
    if (o?.type === 'field') parts.push(num('le-s-amount', 'Amount', o.amount, 1, 100000, 100));
    if (o?.type === 'unit') parts.push(`<label>Name <input id="le-s-name" maxlength="32" value="${esc(o.name ?? '')}" placeholder="(none)" /></label>`);
    if (o?.type === 'unit' && o.name) parts.push(`<label class="le-check"><input id="le-s-show-name" type="checkbox"${o.showName ? ' checked' : ''} /> Show the name to players</label>`);
  }
  if (one && one.kind !== 'object' && one.kind !== 'feature') parts.push(`<label>Name <input id="le-s-name" maxlength="32" value="${esc((one.kind === 'region' ? doc.regions[one.i] : one.kind === 'marker' ? doc.markers[one.i] : doc.paths[one.i])?.name ?? '')}" /></label>`);
  if (one) {
    const b = itemBox(doc, one);
    if (b && one.kind !== 'path') parts.push(`<div class="le-row">${num('le-s-x', 'X', b.x, 0, 999)}${num('le-s-y', 'Y', b.y, 0, 999)}</div>`);
    if (one.kind === 'region' && b) parts.push(`<div class="le-row">${num('le-s-w', 'W', b.w, 1, 999)}${num('le-s-h', 'H', b.h, 1, 999)}</div>`);
    if (one.kind === 'path') parts.push(`<div class="le-row"><span class="muted">${doc.paths[one.i].points.length} points</span><button id="le-s-droppoint" title="Remove the last point">Remove last point</button></div>`);
  }
  host.innerHTML = parts.join('');

  const $ = <T extends HTMLElement>(id: string): T | null => host.querySelector<T>(`#${id}`);
  const patch = (p: ObjectPatch): void => h.commit(patchObjects(h.doc(), objects.map((s) => s.i), p));
  const on = (id: string, fn: (v: string, el: HTMLInputElement) => void): void => void $<HTMLInputElement>(id)?.addEventListener('change', (e) => fn((e.target as HTMLInputElement).value, e.target as HTMLInputElement));
  on('le-s-owner', (v) => v !== '' && patch({ owner: Number(v) }));
  on('le-s-hp', (v) => v !== '' && patch({ hp: Number(v) }));
  on('le-s-energy', (v) => v !== '' && patch({ energy: Number(v) }));
  on('le-s-cargo', (v) => patch({ cargo: v === '' ? null : Number(v) }));
  on('le-s-site', (_v, el) => patch({ site: el.checked }));
  on('le-s-show-name', (_v, el) => patch({ showName: el.checked }));
  on('le-s-amount', (v) => patch({ amount: Number(v) }));
  on('le-s-name', (v) => {
    if (!one) return;
    const r = renameItem(h.doc(), one, v);
    if (r.error) h.say(r.error);
    else h.commit(r.doc);
  });
  const xy = (): void => {
    if (!one) return;
    const x = Number($<HTMLInputElement>('le-s-x')?.value);
    const y = Number($<HTMLInputElement>('le-s-y')?.value);
    const next = setItemTile(h.doc(), one, x, y);
    if (next === h.doc()) h.say('That would leave the map.');
    else h.commit(next);
  };
  on('le-s-x', xy);
  on('le-s-y', xy);
  const rect = (): void => {
    if (one?.kind !== 'region') return;
    const v = (id: string) => Number($<HTMLInputElement>(id)?.value);
    h.commit(setRegionRect(h.doc(), one.i, v('le-s-x'), v('le-s-y'), v('le-s-w'), v('le-s-h')));
  };
  on('le-s-w', rect);
  on('le-s-h', rect);
  $('le-s-droppoint')?.addEventListener('click', () => one && h.commit(removePathPoint(h.doc(), one.i, doc.paths[one.i].points.length - 1)));
}

function describe(doc: LevelDoc, it: Item): string {
  switch (it.kind) {
    case 'object': {
      const o = doc.objects[it.i];
      if (!o) return '';
      return o.type === 'field' ? 'Resource field' : `${o.class} of ${factionOf(doc, o.owner)?.name ?? `faction ${o.owner}`}`;
    }
    case 'feature':
      return `Feature: ${doc.features[it.i]?.kind}`;
    case 'region':
      return 'Region';
    case 'marker':
      return 'Marker';
    case 'path':
      return 'Path';
  }
}
