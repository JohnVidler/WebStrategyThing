import { BOT_SKILLS, type FactionKind, type LevelDoc } from '@wst/engine';
import { footOf } from './footprint';
import {
  addFaction,
  colourOfHex,
  deleteItems,
  editFaction,
  hexOfColour,
  itemBox,
  KINDS_OFFERED,
  orphansOfFaction,
  patchObjects,
  removeFaction,
  renameItem,
  setItemTile,
  setRegionRect,
  type FactionPatch,
  type Item,
} from './objects';

/**
 * The editor's inspector panels for placed things, as thin DOM over the tested edits in `objects.ts`: the factions panel and the
 * panel for what is selected. Each draws itself into an element and wires its own events; nothing here keeps state of its own
 * except which faction rows are open. A field commits on `change` (leaving the box or pressing Enter), one undo step each.
 */

export interface PanelCtx {
  doc(): LevelDoc;
  selection(): Item[];
  /** Commits `next` as one undo step and sets the selection. */
  commitWith(next: LevelDoc, selection: Item[]): void;
  notice(text: string): void;
  /** Asks a yes or no question in a modal. */
  confirm(html: string, yes: string): Promise<boolean>;
  owner(): number;
  setOwner(slot: number): void;
  /** Hands the next map click to `apply`. */
  pick(label: string, apply: (x: number, y: number) => void): void;
  centre(x: number, y: number): void;
  /** Opens the full faction dialog. */
  editFaction?(slot: number): void;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const openSlots = new Set<number>();
const KIND_LABEL: Record<FactionKind, string> = { player: 'Player', bot: 'Computer opponent', scripted: 'Scripted (moved only by triggers)', neutral: 'Neutral' };

const num = (label: string, key: string, value: number | string, min?: number, max?: number, step?: number): string =>
  `<label>${label} <input type="number" data-k="${key}" value="${value}"${min !== undefined ? ` min="${min}"` : ''}${max !== undefined ? ` max="${max}"` : ''}${step !== undefined ? ` step="${step}"` : ''} /></label>`;

/** Runs a redraw of `el` and puts the keyboard focus back on the same field afterwards (a field commits on change, which redraws the panel under a user who is tabbing on). */
function keepFocus(el: HTMLElement, draw: () => void): void {
  const active = document.activeElement;
  const mine = active instanceof HTMLElement && el.contains(active) ? active : null;
  const key = mine?.dataset.f ?? mine?.dataset.k;
  const slot = mine?.closest<HTMLElement>('[data-slot]')?.dataset.slot;
  draw();
  if (!key) return;
  const again = el.querySelector<HTMLElement>(`${slot !== undefined ? `[data-slot="${slot}"] ` : ''}[data-f="${key}"], ${slot !== undefined ? `[data-slot="${slot}"] ` : ''}[data-k="${key}"]`);
  again?.focus();
}

// --- owner strip ---------------------------------------------------------------------------------

/** The chips that choose who placed units and buildings belong to. */
export function renderOwnerStrip(el: HTMLElement, ctx: PanelCtx): void {
  const doc = ctx.doc();
  const owner = ctx.owner();
  el.innerHTML = `<div class="le-chips">${doc.factions
    .map((f) => `<button class="le-chip" data-slot="${f.slot}" aria-pressed="${f.slot === owner}" title="${esc(f.name)}: new units and buildings belong to this faction"><i style="background:${hexOfColour(f.colour)}"></i>${esc(f.name)}</button>`)
    .join('')}</div>`;
  el.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) => {
    b.onclick = () => ctx.setOwner(Number(b.dataset.slot));
    b.oncontextmenu = (ev) => {
      ev.preventDefault();
      ctx.editFaction?.(Number(b.dataset.slot));
    };
  });
}

// --- factions ------------------------------------------------------------------------------------

export function renderFactionsPanel(el: HTMLElement, ctx: PanelCtx): void {
  keepFocus(el, () => drawFactions(el, ctx));
}

function drawFactions(el: HTMLElement, ctx: PanelCtx): void {
  const doc = ctx.doc();
  const hasPlayer = doc.factions.some((f) => f.kind === 'player');
  el.innerHTML = `${doc.factions
    .map((f) => {
      const slot = f.slot;
      const builtIn = slot === 0; // the built-in neutral faction: name and colour only
      const neutral = f.kind === 'neutral';
      const start = f.start;
      return `<details class="le-faction" data-slot="${slot}"${openSlots.has(slot) ? ' open' : ''}>
        <summary><i class="le-dot" style="background:${hexOfColour(f.colour)}"></i><b>${esc(f.name)}</b> <span class="muted">${builtIn ? 'neutral (default)' : f.kind}${f.team ? `, team ${f.team}` : ''}</span></summary>
        <div class="le-fields" data-slot="${slot}">
          <label>Name <input type="text" data-f="name" maxlength="60" value="${esc(f.name)}" /></label>
          ${builtIn ? '' : `<label>Kind <select data-f="kind">${KINDS_OFFERED.map((k) => `<option value="${k}"${k === f.kind ? ' selected' : ''}>${KIND_LABEL[k]}</option>`).join('')}</select></label>`}
          <label>Colour <input type="color" data-f="colour" value="${hexOfColour(f.colour)}" /></label>
          ${builtIn ? '' : num('Team', 'team', f.team, 0, 8).replace('data-k', 'data-f')}
          ${builtIn ? '' : num('Starting matter', 'matter', f.matter, 0).replace('data-k', 'data-f')}
          ${
            builtIn || neutral
              ? ''
              : `<label>Start <select data-f="startType"><option value="none"${start.type === 'none' ? ' selected' : ''}>Only what is placed</option><option value="drop"${start.type === 'drop' ? ' selected' : ''}>Drop pod at a tile</option><option value="base"${start.type === 'base' ? ' selected' : ''}>Starter base at a tile</option></select></label>
          ${start.type === 'none' ? '' : `<div class="le-row">${num('x', 'startX', start.x, 0).replace('data-k', 'data-f')}${num('y', 'startY', start.y, 0).replace('data-k', 'data-f')}<button data-act="pickStart" title="Click the map to set the start">Pick</button><button data-act="showStart" title="Show it on the map">Show</button></div>`}`
          }
          ${
            f.kind === 'bot' && f.bot
              ? `<label>Skill <select data-f="skill">${BOT_SKILLS.map((s, i) => `<option value="${i}"${i === f.bot!.skill ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
          ${num('Pace (1 normal, more is gentler)', 'pace', f.bot.pace, 0.25, 8, 0.25).replace('data-k', 'data-f')}
          <div class="le-row"><span class="muted">Home</span>${f.bot.home ? `${num('x', 'homeX', f.bot.home.x, 0).replace('data-k', 'data-f')}${num('y', 'homeY', f.bot.home.y, 0).replace('data-k', 'data-f')}<button data-act="clearHome">Clear</button>` : '<span class="muted">its buildings</span>'}<button data-act="pickHome" title="Click the map to set the tile its base is around">Pick</button></div>`
              : ''
          }
          <div class="le-row">${ctx.editFaction ? '<button data-act="dialog" title="Every faction setting in one dialog">Edit in a dialog…</button>' : ''}${slot === 0 || f.kind === 'player' ? '' : '<button data-act="remove" class="le-danger">Remove faction</button>'}</div>
        </div>
      </details>`;
    })
    .join('')}
    <div class="le-row"><button data-add="bot" title="Add a computer opponent">+ Bot</button><button data-add="scripted" title="Add a faction moved only by triggers">+ Scripted</button><button data-add="neutral" title="Add a neutral faction (wildlife, civilians): no start; the computer opponents and victory ignore it">+ Neutral</button><button data-add="player"${hasPlayer ? ' disabled title="A level has exactly one player"' : ' title="Add the player"'}>+ Player</button></div>`;

  el.querySelectorAll<HTMLDetailsElement>('details.le-faction').forEach((d) => (d.ontoggle = () => (d.open ? openSlots.add(Number(d.dataset.slot)) : openSlots.delete(Number(d.dataset.slot)))));
  el.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => (b.onclick = () => {
    const before = ctx.doc();
    const next = addFaction(before, b.dataset.add as FactionKind);
    if (next === before) return ctx.notice('No more factions can be added (nine slots including the neutral one), or the level already has a player.');
    openSlots.add(next.factions.find((f) => !before.factions.some((o) => o.slot === f.slot))!.slot);
    ctx.commitWith(next, ctx.selection());
  }));

  const apply = (slot: number, patch: FactionPatch): void => {
    const d = ctx.doc();
    const r = editFaction(d, slot, patch);
    if (r.error) ctx.notice(r.error);
    if (r.doc !== d) ctx.commitWith(r.doc, ctx.selection());
    else drawFactions(el, ctx); // put back what was typed if it was refused
  };
  el.querySelectorAll<HTMLElement>('.le-fields').forEach((box) => {
    const slot = Number(box.dataset.slot);
    const val = (k: string) => box.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-f="${k}"]`)?.value ?? '';
    box.addEventListener('change', (ev) => {
      const key = (ev.target as HTMLElement).dataset.f;
      if (!key) return;
      const cur = ctx.doc().factions.find((o) => o.slot === slot)!;
      const n = (k: string) => Number(val(k));
      switch (key) {
        case 'name': return apply(slot, { name: val('name') });
        case 'kind': return apply(slot, { kind: val('kind') as FactionKind });
        case 'colour': return apply(slot, { colour: colourOfHex(val('colour')) });
        case 'team': return apply(slot, { team: n('team') });
        case 'matter': return apply(slot, { matter: n('matter') });
        case 'startType': {
          const t = val('startType');
          if (t === 'none') return apply(slot, { start: { type: 'none' } });
          const at = cur.start.type === 'none' ? { x: Math.floor(ctx.doc().terrain.width / 2), y: Math.floor(ctx.doc().terrain.height / 2) } : cur.start;
          return apply(slot, { start: { type: t as 'drop' | 'base', x: at.x, y: at.y } });
        }
        case 'startX':
        case 'startY':
          return apply(slot, { start: { type: cur.start.type === 'base' ? 'base' : 'drop', x: n('startX'), y: n('startY') } });
        case 'skill': return apply(slot, { bot: { skill: n('skill') } });
        case 'pace': return apply(slot, { bot: { pace: n('pace') } });
        case 'homeX':
        case 'homeY': return apply(slot, { bot: { home: { x: n('homeX'), y: n('homeY') } } });
      }
    });
    box.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => (b.onclick = async () => {
      const cur = ctx.doc().factions.find((o) => o.slot === slot)!;
      const act = b.dataset.act;
      if (act === 'dialog') ctx.editFaction?.(slot);
      else if (act === 'pickStart') ctx.pick(`Click the map to set where ${cur.name} starts.`, (x, y) => apply(slot, { start: { type: cur.start.type === 'base' ? 'base' : 'drop', x, y } }));
      else if (act === 'showStart' && cur.start.type !== 'none') ctx.centre(cur.start.x + 0.5, cur.start.y + 0.5);
      else if (act === 'pickHome') ctx.pick(`Click the map to set the tile ${cur.name}'s base is around.`, (x, y) => apply(slot, { bot: { home: { x, y } } }));
      else if (act === 'clearHome') apply(slot, { bot: { home: null } });
      else if (act === 'remove') {
        const orphans = orphansOfFaction(ctx.doc(), slot);
        let cascade = false;
        if (orphans.objects || orphans.classes) {
          cascade = await ctx.confirm(`<p><b>${esc(cur.name)}</b> still owns ${orphans.objects} placed unit${orphans.objects === 1 ? '' : 's'} and buildings${orphans.classes ? ` and ${orphans.classes} class${orphans.classes === 1 ? '' : 'es'} of its own` : ''}. Remove the faction and all of those? (Undo brings everything back.)</p>`, 'Remove all');
          if (!cascade) return;
        }
        const r = removeFaction(ctx.doc(), slot, cascade);
        if (r.error) return ctx.notice(r.error);
        if (ctx.owner() === slot) ctx.setOwner(ctx.doc().factions.find((f) => f.kind === 'player')?.slot ?? 1);
        ctx.commitWith(r.doc, []);
      }
    }));
  });
}

// --- the selection -------------------------------------------------------------------------------

const KIND_NAME: Record<Item['kind'], string> = { object: 'unit or building', feature: 'feature', region: 'region', marker: 'marker', path: 'path' };

export function renderSelectionPanel(el: HTMLElement, ctx: PanelCtx): void {
  keepFocus(el, () => drawSelection(el, ctx));
}

function drawSelection(el: HTMLElement, ctx: PanelCtx): void {
  const doc = ctx.doc();
  const sel = ctx.selection().filter((it) => !!itemBox(doc, it));
  if (!sel.length) {
    el.innerHTML = '<p class="le-empty">Nothing selected. Click a thing, or drag a box round several. Alt+drag copies, Delete removes, Ctrl+C and Ctrl+V copy and paste.</p>';
    return;
  }
  const objectIdx = sel.filter((s) => s.kind === 'object').map((s) => s.i);
  const placed = objectIdx.map((i) => doc.objects[i]).filter((o) => o.type === 'unit');
  const fields = objectIdx.map((i) => doc.objects[i]).filter((o) => o.type === 'field');
  const one = sel.length === 1 ? sel[0] : undefined;
  let html = '';
  if (!one) {
    const kinds = new Map<string, number>();
    for (const s of sel) kinds.set(KIND_NAME[s.kind], (kinds.get(KIND_NAME[s.kind]) ?? 0) + 1);
    html += `<p><b>${sel.length} selected</b> <span class="muted">${[...kinds].map(([k, n]) => `${n} ${k}${n === 1 ? '' : 's'}`).join(', ')}</span></p>`;
  } else {
    const b = itemBox(doc, one)!;
    if (one.kind === 'object') {
      const o = doc.objects[one.i];
      html += o.type === 'field' ? `<p><b>Resource field</b></p>` : `<p><b>${esc(o.class)}</b> <span class="muted">${footOf(doc, o.owner, o.class)?.structure ? 'building' : 'unit'}</span></p>`;
    } else if (one.kind === 'feature') html += `<p><b>${esc(doc.features[one.i].kind)}</b> <span class="muted">feature</span></p>`;
    else html += `<p><b>${KIND_NAME[one.kind][0].toUpperCase()}${KIND_NAME[one.kind].slice(1)}</b></p>`;
    if (one.kind !== 'path') html += `<div class="le-row">${num('x', 'x', b.x, 0)}${num('y', 'y', b.y, 0)}</div>`;
    if (one.kind === 'region') html += `<div class="le-row">${num('w', 'w', b.w, 1)}${num('h', 'h', b.h, 1)}</div>`;
    if (one.kind === 'region' || one.kind === 'marker' || one.kind === 'path') html += `<label class="le-block">Name <input type="text" data-k="name" maxlength="32" value="${esc(one.kind === 'region' ? doc.regions[one.i].name : one.kind === 'marker' ? doc.markers[one.i].name : doc.paths[one.i].name)}" /></label>`;
    if (one.kind === 'path') html += `<p class="muted">${doc.paths[one.i].points.length} points. Drag to move the whole path.</p>`;
  }
  if (fields.length) {
    const first = fields[0];
    html += `<div class="le-row">${num('Amount', 'amount', fields.every((f) => f.amount === first.amount) ? first.amount : '', 1, 65535)}</div>`;
  }
  if (placed.length) {
    const p0 = placed[0];
    const same = <K extends keyof typeof p0>(k: K) => placed.every((p) => p[k] === p0[k]);
    html += `<label class="le-block">Owner <select data-k="owner">${same('owner') ? '' : '<option value="">(mixed)</option>'}${doc.factions.map((f) => `<option value="${f.slot}"${same('owner') && f.slot === p0.owner ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>`;
    html += `<div class="le-row">${num('Health %', 'hp', same('hp') ? p0.hp : '', 1, 100)}${num('Energy %', 'energy', same('energy') ? p0.energy : '', 0, 100)}</div>`;
    html += `<div class="le-row">${num('Cargo', 'cargo', same('cargo') && p0.cargo !== undefined ? p0.cargo : '', 0)}<span class="muted">blank: none</span></div>`;
    if (placed.some((p) => footOf(doc, p.owner, p.class)?.structure)) html += `<label class="le-check"><input type="checkbox" data-k="site"${placed.every((p) => p.site) ? ' checked' : ''} /> Construction site (nothing built yet)</label>`;
    if (one?.kind === 'object') html += `<label class="le-block">Name for scripts <input type="text" data-k="objname" maxlength="32" placeholder="none" value="${esc(p0.name ?? '')}" /></label>`;
  }
  html += '<div class="le-row"><button data-act="delete" class="le-danger">Delete</button></div>';
  el.innerHTML = html;

  const val = (k: string) => el.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-k="${k}"]`)?.value ?? '';
  const redo = (): void => drawSelection(el, ctx);
  const commitDoc = (next: LevelDoc, why: string): void => {
    const d = ctx.doc();
    if (next === d) {
      ctx.notice(why);
      redo();
    } else ctx.commitWith(next, ctx.selection());
  };
  el.querySelector<HTMLButtonElement>('[data-act="delete"]')!.onclick = () => {
    const d = ctx.doc();
    const items = ctx.selection();
    ctx.commitWith(deleteItems(d, items), []);
  };
  el.onchange = (ev) => {
    const key = (ev.target as HTMLElement).dataset.k;
    if (!key) return;
    const d = ctx.doc();
    const n = (k: string) => Number(val(k));
    switch (key) {
      case 'x':
      case 'y': {
        const b = itemBox(d, one!)!;
        return commitDoc(setItemTile(d, one!, key === 'x' ? n('x') : b.x, key === 'y' ? n('y') : b.y), 'That would put it off the map.');
      }
      case 'w':
      case 'h': {
        const b = itemBox(d, one!)!;
        return commitDoc({ ...setRegionRect(d, one!.i, b.x, b.y, key === 'w' ? n('w') : b.w, key === 'h' ? n('h') : b.h) }, 'That size is not allowed.');
      }
      case 'name': {
        const r = renameItem(d, one!, val('name'));
        if (r.error) ctx.notice(r.error);
        return r.doc === d ? redo() : ctx.commitWith(r.doc, ctx.selection());
      }
      case 'objname': {
        const r = renameItem(d, one!, val('objname'));
        if (r.error) ctx.notice(r.error);
        return r.doc === d ? redo() : ctx.commitWith(r.doc, ctx.selection());
      }
      case 'amount': return val('amount') === '' ? undefined : commitDoc(patchObjects(d, objectIdx, { amount: n('amount') }), 'That amount is not allowed.');
      case 'owner': return val('owner') === '' ? undefined : commitDoc(patchObjects(d, objectIdx, { owner: n('owner') }), 'That faction cannot have this (its class is not one of that faction\'s, or it would leave the map).');
      case 'hp': return val('hp') === '' ? undefined : commitDoc(patchObjects(d, objectIdx, { hp: n('hp') }), 'Health must be 1 to 100.');
      case 'energy': return val('energy') === '' ? undefined : commitDoc(patchObjects(d, objectIdx, { energy: n('energy') }), 'Energy must be 0 to 100.');
      case 'cargo': return commitDoc(patchObjects(d, objectIdx, { cargo: val('cargo') === '' ? null : n('cargo') }), 'Cargo must be a number of matter.');
      case 'site': return commitDoc(patchObjects(d, objectIdx, { site: (el.querySelector<HTMLInputElement>('[data-k="site"]')!).checked }), 'Only buildings can be construction sites.');
    }
  };
}
