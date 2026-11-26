import { deriveStats, type DesignEntry } from '@wst/engine';
import { dialog } from '../designs';
import { esc } from './shared';

/** One row of the picker: a library design and whether this mission allows it. */
export interface PickerRow {
  readonly design: DesignEntry;
  /** Why this mission does not allow it, or undefined when it does. */
  readonly refusal: string | undefined;
  /** Already in the campaign's deck (bringing it replaces that copy). */
  readonly inCampaign: boolean;
}

/** The rows of the picker: every library design, allowed ones first, in library order within each group. */
export function pickerRows(library: readonly DesignEntry[], refusal: (d: DesignEntry) => string | undefined, campaignNames: ReadonlySet<string>): PickerRow[] {
  const rows = library.map((design) => ({ design, refusal: refusal(design), inCampaign: campaignNames.has(design.name) }));
  return [...rows.filter((r) => !r.refusal), ...rows.filter((r) => r.refusal)];
}

const costOf = (parts: readonly string[]): string => {
  try {
    return `◆${deriveStats(parts).cost}`;
  } catch {
    return '';
  }
};

/**
 * "Bring designs from my library": a list of the library's designs, each marked as allowed by this
 * mission or not (a refused one cannot be ticked). Resolves with the names ticked, or undefined when
 * cancelled. Bringing copies: the caller puts the copies in the campaign's deck, the library keeps its own.
 */
export async function openLibraryPicker(rows: readonly PickerRow[], mission?: string): Promise<string[] | undefined> {
  const list = rows.length
    ? rows
        .map(
          (r, i) => `<li class="picker-row${r.refusal ? ' refused' : ''}"><label><input type="checkbox" data-i="${i}"${r.refusal ? ' disabled' : ''}>
            <b>${esc(r.design.name)}</b> <small class="muted">${costOf(r.design.parts)}${r.design.retired ? ' · retired' : ''}${r.inCampaign ? ' · already in this campaign (bringing replaces it)' : ''}</small>
            <span class="picker-note ${r.refusal ? 'bad' : 'good'}">${r.refusal ? esc(r.refusal) : 'Allowed in this mission'}</span></label></li>`,
        )
        .join('')
    : '';
  const body = `<p>${mission ? `Tick the designs to copy into this campaign for ${esc(mission)}.` : 'Tick the designs to copy into this campaign.'} Your library keeps its own copies.</p>
    ${rows.length ? `<ul class="picker-list">${list}</ul>` : '<p class="muted">Your library has no designs yet.</p>'}`;
  const { value, form } = await dialog('Bring designs from my library', body, [
    { label: 'Cancel', value: 'cancel' },
    ...(rows.length ? [{ label: 'Bring selected designs', value: 'bring', kind: 'primary' as const }] : []),
  ]);
  if (value !== 'bring') return undefined;
  const names: string[] = [];
  form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked').forEach((box) => {
    const row = rows[Number(box.dataset.i)];
    if (row && !row.refusal) names.push(row.design.name);
  });
  return names;
}
