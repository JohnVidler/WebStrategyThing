import type { Errors } from './itemEdits';

/**
 * A modal form for the level editor's property dialogs. The dialog keeps a draft (any object), asks `fields(draft)` what to show,
 * `validate(draft)` for the reason beside each bad field (Apply is disabled while there are any), and `set(draft, key, raw)` to take
 * what was typed. Typing refreshes only the messages and Apply, so the caret never moves; a choice (select, tick, chip, or a custom
 * block that asks for it) redraws the form, because other fields may depend on it. Focus is trapped inside; Escape cancels; Enter in a
 * field applies. Nothing here moves or fades, so Reduce motion has nothing to switch off.
 */

export type FieldKind = 'text' | 'number' | 'select' | 'check' | 'colour' | 'chips' | 'textarea' | 'note' | 'custom';

export interface FieldOption {
  readonly value: string;
  readonly label: string;
  /** A colour chip shown beside the label (`#rrggbb`). */
  readonly chip?: string;
  readonly disabled?: boolean;
}

export interface Field {
  readonly key: string;
  readonly kind: FieldKind;
  readonly label?: string;
  /** What the control shows (text, number as text, the chosen option's value, `true` or `false` for a tick). */
  readonly value?: string | boolean;
  readonly options?: readonly FieldOption[];
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  /** Shown in an empty box: "mixed" for a field the selected things disagree on. */
  readonly placeholder?: string;
  readonly hint?: string;
  readonly disabled?: boolean;
  /** A row of fields: consecutive fields with the same `row` share a line. */
  readonly row?: string;
  /** `custom`: the markup, and how to wire it (call `changed(true)` to redraw the form). */
  readonly html?: string;
  readonly wire?: (box: HTMLElement, changed: (redraw: boolean) => void) => void;
}

export interface DialogForm<D> {
  readonly title: string;
  readonly intro?: string;
  readonly draft: D;
  fields(d: D): Field[];
  validate(d: D): Errors;
  set(d: D, key: string, raw: string | boolean): void;
  /** Called with the draft after every change, and with `null` when the dialog closes (a live preview on the map). */
  preview?(d: D | null): void;
  readonly applyLabel?: string;
  readonly cancelLabel?: string;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
let serial = 0;

function fieldHtml(f: Field, id: string): string {
  const dis = f.disabled ? ' disabled' : '';
  const label = f.label ? `<label for="${id}">${esc(f.label)}</label>` : '';
  const hint = f.hint ? `<small class="le-fhint">${f.hint}</small>` : '';
  const err = `<small class="le-ferr" data-err="${esc(f.key)}" role="alert"></small>`;
  let control = '';
  switch (f.kind) {
    case 'text':
      control = `<input id="${id}" type="text" data-key="${esc(f.key)}" value="${esc(String(f.value ?? ''))}" placeholder="${esc(f.placeholder ?? '')}" autocomplete="off"${dis} />`;
      break;
    case 'number':
      control = `<input id="${id}" type="number" data-key="${esc(f.key)}" value="${esc(String(f.value ?? ''))}" placeholder="${esc(f.placeholder ?? '')}"${f.min !== undefined ? ` min="${f.min}"` : ''}${f.max !== undefined ? ` max="${f.max}"` : ''}${f.step !== undefined ? ` step="${f.step}"` : ''}${dis} />`;
      break;
    case 'colour':
      control = `<input id="${id}" type="color" data-key="${esc(f.key)}" value="${esc(String(f.value ?? '#888888'))}"${dis} />`;
      break;
    case 'textarea':
      control = `<textarea id="${id}" data-key="${esc(f.key)}" rows="6" spellcheck="false"${dis}>${esc(String(f.value ?? ''))}</textarea>`;
      break;
    case 'select':
      control = `<select id="${id}" data-key="${esc(f.key)}"${dis}>${(f.options ?? []).map((o) => `<option value="${esc(o.value)}"${o.value === f.value ? ' selected' : ''}${o.disabled ? ' disabled' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
      break;
    case 'check':
      return `<div class="le-field check" data-field="${esc(f.key)}"><label><input id="${id}" type="checkbox" data-key="${esc(f.key)}"${f.value === true ? ' checked' : ''}${dis} /> ${esc(f.label ?? '')}</label>${hint}${err}</div>`;
    case 'chips':
      return `<div class="le-field" data-field="${esc(f.key)}" role="group" aria-label="${esc(f.label ?? '')}">${f.label ? `<span class="le-flabel">${esc(f.label)}</span>` : ''}<div class="le-chips">${(f.options ?? []).map((o) => `<button type="button" class="le-chip" data-key="${esc(f.key)}" data-value="${esc(o.value)}" aria-pressed="${o.value === f.value}"${o.disabled || f.disabled ? ' disabled' : ''}>${o.chip ? `<i style="background:${esc(o.chip)}"></i>` : ''}${esc(o.label)}</button>`).join('')}</div>${hint}${err}</div>`;
    case 'note':
      return `<div class="le-field note" data-field="${esc(f.key)}">${f.html ?? ''}</div>`;
    case 'custom':
      return `<div class="le-field custom" data-field="${esc(f.key)}">${f.html ?? ''}${err}</div>`;
  }
  return `<div class="le-field" data-field="${esc(f.key)}">${label}${control}${hint}${err}</div>`;
}

function formHtml(fields: readonly Field[]): string {
  let out = '';
  for (let i = 0; i < fields.length; ) {
    const f = fields[i];
    if (f.row) {
      let j = i;
      while (j < fields.length && fields[j].row === f.row) j++;
      out += `<div class="le-frow">${fields.slice(i, j).map((g) => fieldHtml(g, `le-f-${serial}-${g.key}`)).join('')}</div>`;
      i = j;
    } else {
      out += fieldHtml(f, `le-f-${serial}-${f.key}`);
      i++;
    }
  }
  return out;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Opens the dialog in `root`. Resolves with the draft when Apply is pressed (or Enter in a field) while the draft is valid, and with
 * `null` when it is cancelled (Cancel or Escape). The caller applies the draft to the document, so a cancelled dialog changes nothing.
 */
export function openFormDialog<D>(root: HTMLElement, form: DialogForm<D>): Promise<D | null> {
  return new Promise((resolve) => {
    serial++;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const modal = document.createElement('div');
    modal.className = 'le-modal';
    const titleId = `le-dlg-${serial}`;
    modal.innerHTML = `<div class="le-dialog" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
      <h3 id="${titleId}" class="le-dlg-title">${esc(form.title)}</h3>
      ${form.intro ? `<p class="le-hint">${form.intro}</p>` : ''}
      <div class="le-dlg-form"></div>
      <small class="le-ferr" data-err="" role="alert"></small>
      <div class="le-row le-dlg-buttons"><button type="button" data-id="cancel">${esc(form.cancelLabel ?? 'Cancel')}</button><button type="button" data-id="apply" class="primary">${esc(form.applyLabel ?? 'Apply')}</button></div>
    </div>`;
    const dlg = modal.firstElementChild as HTMLElement;
    const body = dlg.querySelector<HTMLElement>('.le-dlg-form')!;
    const applyBtn = dlg.querySelector<HTMLButtonElement>('[data-id="apply"]')!;
    const d = form.draft;
    let done = false;

    const finish = (result: D | null): void => {
      if (done) return;
      done = true;
      window.removeEventListener('keydown', onKey, true);
      form.preview?.(null);
      modal.remove();
      if (previous?.isConnected) previous.focus();
      resolve(result);
    };

    /** Refreshes the messages beside the fields and the state of Apply, without touching the controls. */
    const refresh = (): Errors => {
      const errors = form.validate(d);
      dlg.querySelectorAll<HTMLElement>('[data-err]').forEach((el) => {
        const msg = errors[el.dataset.err ?? ''] ?? '';
        el.textContent = msg;
        el.hidden = !msg;
        const control = el.closest('.le-field')?.querySelector<HTMLElement>('[data-key]');
        control?.setAttribute('aria-invalid', String(!!msg));
      });
      applyBtn.disabled = Object.keys(errors).length > 0;
      form.preview?.(d);
      return errors;
    };

    const draw = (): void => {
      const active = document.activeElement instanceof HTMLElement && body.contains(document.activeElement) ? document.activeElement : null;
      const key = active?.dataset.key;
      const value = active?.dataset.value;
      const caret = active instanceof HTMLInputElement && (active.type === 'text' || active.type === 'number') ? [active.selectionStart, active.selectionEnd] : null;
      const fields = form.fields(d);
      body.innerHTML = formHtml(fields);
      body.querySelectorAll<HTMLElement>('[data-key]').forEach((el) => {
        const k = el.dataset.key!;
        if (el instanceof HTMLButtonElement) {
          el.onclick = () => {
            form.set(d, k, el.dataset.value!);
            draw();
          };
        } else if (el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'color'))) {
          el.onchange = () => {
            form.set(d, k, el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value);
            draw();
          };
          if (el instanceof HTMLInputElement && el.type === 'color') el.oninput = () => (form.set(d, k, el.value), refresh());
        } else
          (el as HTMLInputElement | HTMLTextAreaElement).oninput = () => {
            form.set(d, k, (el as HTMLInputElement).value);
            refresh();
          };
      });
      for (const f of fields) if (f.kind === 'custom' && f.wire) f.wire(body.querySelector<HTMLElement>(`[data-field="${CSS.escape(f.key)}"]`)!, (redraw) => (redraw ? draw() : refresh()));
      refresh();
      if (key) {
        const again = body.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]${value !== undefined ? `[data-value="${CSS.escape(value)}"]` : ''}`);
        again?.focus();
        if (again instanceof HTMLInputElement && caret && caret[0] !== null) again.setSelectionRange(caret[0], caret[1]);
      }
    };

    const apply = (): void => {
      if (Object.keys(refresh()).length) return;
      finish(d);
    };
    const onKey = (ev: KeyboardEvent): void => {
      if (!modal.isConnected) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        finish(null);
      } else if (ev.key === 'Enter' && !ev.isComposing) {
        const t = ev.target;
        if (t instanceof HTMLTextAreaElement || t instanceof HTMLButtonElement) return; // Enter in a text area is a new line; on a button it presses it
        ev.preventDefault();
        ev.stopPropagation();
        apply();
      } else if (ev.key === 'Tab') {
        const items = [...dlg.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        const at = document.activeElement;
        if (!dlg.contains(at)) {
          ev.preventDefault();
          first.focus();
        } else if (ev.shiftKey && at === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && at === last) {
          ev.preventDefault();
          first.focus();
        }
      }
      // Keys never leave the dialog: the editor's shortcuts (Delete, B, E, ...) must not act on the map behind it.
      // (Ctrl+S still reaches the editor, which keeps the browser's own save dialog away.)
      if (ev.target instanceof Node && dlg.contains(ev.target) && !((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's')) ev.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    dlg.querySelector<HTMLButtonElement>('[data-id="cancel"]')!.onclick = () => finish(null);
    applyBtn.onclick = apply;
    modal.addEventListener('pointerdown', (ev) => {
      if (ev.target === modal) ev.preventDefault(); // a click on the backdrop does nothing: only Cancel or Escape cancels
    });
    root.appendChild(modal);
    draw();
    (body.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button.le-chip[aria-pressed="true"]') ?? applyBtn).focus();
  });
}
