import { PARTS, type LevelDoc } from '@wst/engine';
import { ClassDesigner, type ClassDesignerHost } from './classDesigner';
import { countCapsHtml, wireCountCaps } from './countCaps';
import { footOfParts } from './footprint';
import { editClass, limitWarnings, LOCKS, mergeDesigns, paletteClasses, partsOf, playerSlot, setAllowed, setAllowedMany, setLimited, starterNames, type LimitKey } from './levelRules';
import { setPaletteItems } from './palette';
import { settingsHtml, wireSettings, type SettingsHost } from './settingsPanel';

/**
 * The Level rules tab (EDITOR_PLAN.md, M3b): the level's own classes and the player's part limits, as DOM over the pure edits in
 * `levelRules.ts`, then the Level settings group (`settingsPanel.ts`, M3e). The classes also go into the Object palette (`syncClassPalette`).
 */

export interface RulesHost extends Omit<ClassDesignerHost, 'onChange'> {
  doc(): LevelDoc;
  commit(doc: LevelDoc): void;
  say(text: string): void;
  skyPreview?: SettingsHost['skyPreview'];
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Names the parts are grouped under in the limit lists (by slot, like the Designer's categories). */
const GROUPS: readonly { title: string; match: (id: string) => boolean }[] = [
  { title: 'Compute', match: (id) => ['cpu', 'memory'].includes(PARTS[id]?.slot) },
  { title: 'Movement', match: (id) => PARTS[id]?.slot === 'motor' },
  { title: 'Weapons and armour', match: (id) => ['weapon', 'armor', 'shield', 'smoke', 'defence'].includes(PARTS[id]?.slot) },
  { title: 'Sensors, radar and lights', match: (id) => ['sensor', 'radar', 'light'].includes(PARTS[id]?.slot) },
  { title: 'Radio and laser links', match: (id) => PARTS[id]?.slot === 'comms' },
  { title: 'Industry', match: (id) => ['cargo', 'builder', 'repair', 'factory', 'depot', 'hangar'].includes(PARTS[id]?.slot) },
  { title: 'Power', match: (id) => ['battery', 'charger', 'generator', 'antenna'].includes(PARTS[id]?.slot) },
];

let signature = '';

/** Puts the level's classes in the Object palette (Units and Buildings), when the set of them changed since the last call. */
export function syncClassPalette(doc: LevelDoc): void {
  const classes = paletteClasses(doc);
  const sig = classes.map((c) => `${c.name}|${c.parts.join(',')}|${c.owners.join(',')}`).join(';');
  if (sig === signature) return;
  signature = sig;
  const item = (c: (typeof classes)[number]) => ({
    id: `class:${c.name}`,
    label: c.name,
    title: `${c.name}: a class of this level${c.owners.length ? '' : ' (no faction owns it yet)'}`,
    swatch: '#6b7fa8',
    glyph: c.name.slice(0, 2),
    icon: { kind: 'class' as const, parts: c.parts },
    place: { type: 'unit' as const, name: c.name },
  });
  setPaletteItems('level-classes', 'units', classes.filter((c) => !c.structure).map(item));
  setPaletteItems('level-classes', 'buildings', classes.filter((c) => c.structure).map(item));
}

export function drawRulesTab(page: HTMLElement, h: RulesHost, designer: ClassDesigner): void {
  const doc = h.doc();
  const player = playerSlot(doc);
  const redraw = (): void => drawRulesTab(page, h, designer);
  const commit = (next: LevelDoc): void => {
    h.commit(next);
    redraw();
  };

  const classRow = (c: LevelDoc['classes'][number]): string => {
    const owners = doc.factions.map((f) => `<label class="le-inline" title="${esc(f.name)} has this class"><input type="checkbox" data-owner="${f.slot}" data-class="${esc(c.name)}"${c.owners.includes(f.slot) ? ' checked' : ''} /> ${esc(f.name)}</label>`).join(' ');
    const mine = player !== undefined && c.owners.includes(player);
    const foot = footOfParts(c.parts);
    return `<div class="le-class" data-name="${esc(c.name)}">
      <div class="le-row"><b>${esc(c.name)}</b> <span class="muted">${c.parts.length} parts${foot?.structure ? ` · ${foot.size}×${foot.size} tiles` : ''}</span> <button data-edit="${esc(c.name)}" title="Open the Designer on this class">Edit</button></div>
      <div class="le-row">Owned by ${owners}</div>
      ${
        mine
          ? `<div class="le-row"><label class="le-inline" title="The player may build or place it"><input type="checkbox" data-may="${esc(c.name)}"${c.playerMay ? ' checked' : ''} /> Player may produce</label>
        <label class="le-inline" title="Always available to the player in this level, and cannot be retired"><input type="checkbox" data-req="${esc(c.name)}"${c.required ? ' checked' : ''} /> Required</label>
        <label class="le-inline">Lock <select data-lock="${esc(c.name)}">${LOCKS.map((l) => `<option value="${l.id}" title="${esc(l.title)}"${l.id === c.lock ? ' selected' : ''}>${l.label}</option>`).join('')}</select></label></div>`
          : '<div class="le-row muted">Only a class the player owns can be produced, required or locked.</div>'
      }
    </div>`;
  };

  const limitBlock = (key: LimitKey, title: string): string => {
    const list = doc.limits?.[key];
    const ids = partsOf(key);
    const box = (id: string): string => `<label class="le-inline"><input type="checkbox" data-part="${key}:${id}"${list?.includes(id) ? ' checked' : ''} /> ${esc(PARTS[id]?.name ?? id)}</label>`;
    const groups = key === 'chassis' ? [{ title: 'All chassis and frames', ids }] : GROUPS.map((g) => ({ title: g.title, ids: ids.filter(g.match) })).filter((g) => g.ids.length);
    return `<div class="le-limit"><label class="le-inline"><input type="checkbox" data-limited="${key}"${list ? ' checked' : ''} /> Limit ${title}</label>
      ${
        list
          ? groups
              .map((g) => `<details${key === 'chassis' ? ' open' : ''}><summary>${esc(g.title)} <small class="muted">${g.ids.filter((id) => list.includes(id)).length}/${g.ids.length}</small> <button type="button" data-all="${key}:${esc(g.title)}:1">All</button> <button type="button" data-all="${key}:${esc(g.title)}:0">None</button></summary><div class="le-checks">${g.ids.map(box).join('')}</div></details>`)
              .join('')
          : `<span class="muted"> No limit: the player may use every ${title === 'chassis' ? 'chassis and frame' : 'module'}.</span>`
      }</div>`;
  };

  const starters = doc.limits?.starters;
  const warnings = limitWarnings(doc);
  page.innerHTML = `<div class="le-panel le-rules">
    <h3>Level classes</h3>
    <p class="muted">Designs that belong to this level: enemy units, story buildings, and units given to the player. They appear in the Units and Buildings palette. The level file is never changed by what the player does in a match.</p>
    <div class="le-row"><button id="le-class-new" class="primary" title="Open the Designer to make a class for this level">New class</button><button id="le-class-open" title="Open the Designer on the level's classes">Open Designer</button></div>
    ${doc.classes.length ? doc.classes.map(classRow).join('') : '<p class="muted">This level has no classes of its own yet. Units and buildings placed from the starter classes need none.</p>'}
    <h3>Part limits</h3>
    <p class="muted">What the player may use in designs they make during this level. Starter classes and the level's own classes are not affected. Nothing ticked is the same as forbidding the whole group.</p>
    ${limitBlock('chassis', 'chassis')}
    ${limitBlock('modules', 'modules')}
    ${countCapsHtml(doc)}
    <div class="le-limit"><label class="le-inline"><input type="checkbox" data-limited="starters"${starters ? ' checked' : ''} /> Limit the starter classes the player begins with</label>
      ${starters ? `<div class="le-checks">${starterNames().map((n) => `<label class="le-inline"><input type="checkbox" data-part="starters:${esc(n)}"${starters.includes(n) ? ' checked' : ''} /> ${esc(n)}</label>`).join('')}</div><p class="muted">Starters left unticked cannot be produced or built; what the start places stays.</p>` : '<span class="muted"> No limit: the player has every starter class.</span>'}</div>
    ${warnings.length ? `<div class="le-warnings">${warnings.map((w) => `<p class="bad">${esc(w)}</p>`).join('')}</div>` : ''}
    ${settingsHtml(doc, h.skyPreview?.get())}
  </div>`;

  wireSettings(page, h, redraw);
  wireCountCaps(page, h.doc, commit);
  const all = <T extends HTMLElement>(sel: string): T[] => [...page.querySelectorAll<T>(sel)];
  const hostFor = (focus?: string): void => {
    designer.onClose = () => redraw();
    void designer.open(h.doc().classes.map((c) => ({ name: c.name, parts: c.parts, program: c.program })), { previewImage: h.previewImage, onChange: onDesigns }, focus);
  };
  const onDesigns = (designs: Parameters<ClassDesignerHost['onChange']>[0]): void => {
    const r = mergeDesigns(h.doc(), designs);
    if (r.skipped.length) h.say(`Not kept: ${r.skipped.join(', ')} (a name must be new, up to 24 characters, and not a starter class's).`);
    if (r.doc !== h.doc()) h.commit(r.doc);
  };
  page.querySelector<HTMLButtonElement>('#le-class-new')!.onclick = () => hostFor();
  page.querySelector<HTMLButtonElement>('#le-class-open')!.onclick = () => hostFor();
  for (const b of all<HTMLButtonElement>('[data-edit]')) b.onclick = () => hostFor(b.dataset.edit);
  for (const b of all<HTMLInputElement>('[data-owner]')) b.onchange = () => commit(editClass(h.doc(), b.dataset.class!, { owner: { slot: Number(b.dataset.owner), on: b.checked } }));
  for (const b of all<HTMLInputElement>('[data-may]')) b.onchange = () => commit(editClass(h.doc(), b.dataset.may!, { playerMay: b.checked }));
  for (const b of all<HTMLInputElement>('[data-req]')) b.onchange = () => commit(editClass(h.doc(), b.dataset.req!, { required: b.checked }));
  for (const b of all<HTMLSelectElement>('[data-lock]')) b.onchange = () => commit(editClass(h.doc(), b.dataset.lock!, { lock: b.value as LevelDoc['classes'][number]['lock'] }));
  for (const b of all<HTMLInputElement>('[data-limited]')) b.onchange = () => commit(setLimited(h.doc(), b.dataset.limited as LimitKey | 'starters', b.checked));
  for (const b of all<HTMLInputElement>('[data-part]')) {
    b.onchange = () => {
      const [key, id] = b.dataset.part!.split(/:(.+)/) as [LimitKey | 'starters', string];
      commit(setAllowed(h.doc(), key, id, b.checked));
    };
  }
  for (const b of all<HTMLButtonElement>('[data-all]')) {
    b.onclick = (ev) => {
      ev.preventDefault(); // the button sits in a <summary>: do not fold the group
      const [key, title, on] = b.dataset.all!.split(':') as [LimitKey, string, string];
      const g = GROUPS.find((x) => x.title === title);
      const ids = partsOf(key).filter((id) => (g ? g.match(id) : true));
      commit(setAllowedMany(h.doc(), key, ids, on === '1'));
    };
  }
}

