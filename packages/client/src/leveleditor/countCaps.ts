import { PART_LIST, PARTS, type LevelDoc, type LevelLimits } from '@wst/engine';

/**
 * Count caps of the Level rules tab (EDITOR_PLAN.md, M3b "later"): the most of a part one design may carry, and the most designs
 * of their own the player may hold at once. Pure edits on the document plus the small DOM section `rulesTab.ts` hooks in.
 */

const tidy = (l: LevelLimits): LevelLimits | undefined => (Object.keys(l).length ? l : undefined);
const clampCount = (n: number): number => Math.min(64, Math.max(0, Math.floor(Number.isFinite(n) ? n : 0)));

/** Caps one part (0 to 64 per design), or with `undefined` removes its cap. */
export function setPartCap(doc: LevelDoc, id: string, max: number | undefined): LevelDoc {
  if (!(id in PARTS)) return doc;
  const l: LevelLimits = { ...doc.limits };
  const counts = { ...l.counts };
  if (max === undefined) delete counts[id];
  else counts[id] = clampCount(max);
  if (Object.keys(counts).length) l.counts = counts;
  else delete l.counts;
  return { ...doc, limits: tidy(l) } as LevelDoc;
}

/** Caps the player's own designs (0 to 64), or with `undefined` removes the cap. */
export function setDesignCap(doc: LevelDoc, max: number | undefined): LevelDoc {
  const l: LevelLimits = { ...doc.limits };
  if (max === undefined) delete l.designs;
  else l.designs = clampCount(max);
  return { ...doc, limits: tidy(l) } as LevelDoc;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The section's HTML: the design cap, the existing part caps and a row to add one. */
export function countCapsHtml(doc: LevelDoc): string {
  const counts = doc.limits?.counts ?? {};
  const rows = Object.entries(counts)
    .map(([id, n]) => `<div class="le-row"><span>${esc(PARTS[id]?.name ?? id)}</span> <input type="number" min="0" max="64" value="${n}" data-capval="${esc(id)}" aria-label="Most ${esc(PARTS[id]?.name ?? id)} per design" /> <button type="button" data-capdel="${esc(id)}">Remove</button></div>`)
    .join('');
  const options = PART_LIST.filter((p) => !(p.id in counts)).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  return `<div class="le-limit le-caps"><h4>Count caps</h4>
    <p class="muted">How many of one part a design may carry, and how many designs of their own the player may keep at once (blank: no cap). A campaign's own defaults, if any, sit under these.</p>
    <div class="le-row"><label class="le-inline">Most designs at once <input type="number" min="0" max="64" value="${doc.limits?.designs ?? ''}" data-designcap /></label></div>
    ${rows}
    <div class="le-row"><select data-capadd>${options}</select> <input type="number" min="0" max="64" value="1" data-capaddn aria-label="Most per design" /> <button type="button" data-capaddgo>Add cap</button></div>
  </div>`;
}

/** Wires the section inside `page`; `commit` applies a new document and redraws the tab. */
export function wireCountCaps(page: HTMLElement, doc: () => LevelDoc, commit: (next: LevelDoc) => void): void {
  const q = <T extends HTMLElement>(sel: string): T | null => page.querySelector<T>(sel);
  const design = q<HTMLInputElement>('[data-designcap]');
  if (design) design.onchange = () => commit(setDesignCap(doc(), design.value.trim() === '' ? undefined : Number(design.value)));
  for (const b of page.querySelectorAll<HTMLInputElement>('[data-capval]')) b.onchange = () => commit(setPartCap(doc(), b.dataset.capval!, Number(b.value)));
  for (const b of page.querySelectorAll<HTMLButtonElement>('[data-capdel]')) b.onclick = () => commit(setPartCap(doc(), b.dataset.capdel!, undefined));
  const go = q<HTMLButtonElement>('[data-capaddgo]');
  if (go) go.onclick = () => commit(setPartCap(doc(), q<HTMLSelectElement>('[data-capadd]')!.value, Number(q<HTMLInputElement>('[data-capaddn]')!.value)));
}
