/*
 * The game's own modals. Never use the browser's `alert`, `confirm` or `prompt`: they freeze the tab (and with it the
 * connection to a match) until answered.
 */

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface DialogAction {
  readonly label: string;
  readonly value: string;
  readonly kind?: 'primary' | 'danger';
}

/** A modal dialog; resolves with the chosen action and the dialog's form state. */
export function dialog(title: string, body: string, actions: readonly DialogAction[]): Promise<{ value: string; form: HTMLElement }> {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <h2>${esc(title)}</h2><div class="modal-body">${body}</div><div class="modal-actions"></div></div>`;
    const bar = back.querySelector<HTMLDivElement>('.modal-actions')!;
    const close = (value: string) => {
      back.remove();
      window.removeEventListener('keydown', onKey, true);
      resolve({ value, form: back });
    };
    const onKey = (ev: KeyboardEvent) => {
      ev.stopPropagation(); // keep game hotkeys out while the dialog is up
      if (ev.key === 'Escape') close('cancel');
    };
    for (const a of actions) {
      const b = document.createElement('button');
      b.textContent = a.label;
      if (a.kind) b.className = a.kind;
      b.onclick = () => close(a.value);
      bar.appendChild(b);
    }
    window.addEventListener('keydown', onKey, true);
    document.body.appendChild(back);
    bar.querySelector<HTMLButtonElement>('.primary, .danger')?.focus();
  });
}

/** Asks before something that cannot be taken back. Cancel has the focus, and Escape picks it. `text` is plain text. */
export async function confirmDialog(title: string, text: string, yes: string, no = 'Cancel'): Promise<boolean> {
  const { value } = await dialog(title, `<p>${esc(text)}</p>`, [
    { label: no, value: 'cancel', kind: 'primary' },
    { label: yes, value: 'yes', kind: 'danger' },
  ]);
  return value === 'yes';
}

/** Tells the player something, with one button. `text` is plain text. */
export async function noticeDialog(title: string, text: string): Promise<void> {
  await dialog(title, `<p>${esc(text)}</p>`, [{ label: 'OK', value: 'ok', kind: 'primary' }]);
}
