/* "Your stats" on the Player screen: start keeping them, take them to another machine, or have them deleted. */
import type { HubGames } from '@wst/hub/protocol';
import { confirmDialog } from './dialog';
import { clearPlayerKey, codeToKey, getPlayerKey, keyToCode, newPlayerKey, savePlayerKey, withKey } from './playerKey';
import { qrSvg } from './qr';

export interface PlayerKeyPanel {
  /** `offered`: this server's hub keeps stats for players who ask. A key already saved here always shows. */
  update(offered: boolean): void;
}

/** Whether stats can be kept on this server; false when it does not answer. */
export async function fetchPlayerKeysOffered(apiBase: string): Promise<boolean> {
  try {
    const res = await fetch(`${apiBase}/hub/games`, { signal: AbortSignal.timeout(5000) });
    return res.ok && ((await res.json()) as HubGames).playerKeys === true;
  } catch {
    return false;
  }
}

const button = (act: string, label: string, sound: string, danger = false) => `<button type="button" data-act="${act}" data-sound="${sound}"${danger ? ' class="danger"' : ''}>${label}</button>`;

/** The code to type, and the same key as a link to this server's menu to scan (see `takeHandedOverKey`). */
function codeHtml(key: string): string {
  const menu = location.origin + location.pathname;
  const qr = qrSvg(withKey(menu, key, menu), 'QR code of a link that carries your player code');
  return `<div class="player-key-card">${qr ? `<div class="qr-frame"><i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i>${qr}</div>` : ''}
    <div><p><code class="player-key-code">${keyToCode(key)}</code></p><p class="muted"><small>To be the same player on another device, enter this code there${qr ? ', or scan the QR code to get a link that does it for you' : ''}.</small></p>
    <p class="muted"><small>Keep ${qr ? 'both' : 'it'} private and save the code somewhere safe: anyone with it can play as you, and it cannot be recovered if you lose it.</small></p></div></div>`;
}

export function mountPlayerKeyPanel(box: HTMLElement, apiBase: string): PlayerKeyPanel {
  let offered = false;
  let view: 'home' | 'code' | 'enter' = 'home';
  let note = '';
  let shown = '';

  const html = (): string => {
    const key = getPlayerKey();
    if (!key && !offered) return '';
    const status = `<p class="player-key-note" role="status">${note}</p>`;
    if (view === 'enter') {
      return `<h3>Your stats</h3><form><label>Player code <input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" /></label>
        <button type="submit" data-sound="ui.confirm">Use this code</button>${button('home', 'Cancel', 'menu.back')}</form>${status}`;
    }
    if (!key) {
      return `<h3>Your stats</h3><p>Stats are not being kept for you: finished matches list you as Guest. If you turn them on, your results are kept under the name you play with. There is no account, email or password.</p>
        <div class="player-key-actions">${button('keep', 'Keep my stats', 'ui.confirm')}${button('enter', 'I have a player code', 'menu.click')}</div>${status}`;
    }
    const code = view === 'code' ? codeHtml(key) : '';
    return `<h3>Your stats</h3><p>Stats are being kept for you.</p>${code}
      <div class="player-key-actions">${view === 'code' ? `${button('copy', 'Copy code', 'menu.click')}${button('home', 'Hide code', 'menu.back')}` : button('code', 'Show my player code', 'menu.click')}${button('enter', 'Use a different code', 'menu.click')}${button('forget', 'Delete my stats', 'menu.click', true)}</div>${status}`;
  };
  // Only on a change, so the list's refresh never wipes a half-typed code.
  const render = () => {
    const next = html();
    if (next !== shown) box.innerHTML = shown = next;
    box.hidden = !next;
  };
  const show = (to: typeof view, message = '') => {
    view = to;
    note = message;
    render();
  };
  const use = (key: string, message: string) => (savePlayerKey(key) ? show('home', message) : show('home', 'This browser would not save it. Private windows and blocked site storage can cause this.'));

  async function forget(): Promise<void> {
    const key = getPlayerKey();
    if (!key || !(await confirmDialog('Delete your stats?', 'This deletes your stats and takes your name off past matches. It cannot be undone, and this player code will stop counting on every device.', 'Delete my stats'))) return;
    show('home', 'Deleting…');
    try {
      const res = await fetch(`${apiBase}/hub/forget`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'key', value: key }) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch {
      // The key stays: without it they could never ask again.
      return show('home', 'The stats server did not answer, so nothing was deleted. Try again in a moment.');
    }
    clearPlayerKey();
    show('home', 'Your stats are deleted.');
  }

  box.addEventListener('click', (ev) => {
    const act = (ev.target as Element).closest<HTMLButtonElement>('button[data-act]')?.dataset.act;
    if (act === 'keep') use(newPlayerKey(), 'Stats are on from your next match. Save your player code so you do not lose them.');
    else if (act === 'enter') {
      show('enter');
      box.querySelector('input')?.focus();
    } else if (act === 'code' || act === 'home') show(act);
    else if (act === 'copy') {
      // No clipboard on a plain http page; the code is on screen to select.
      const copied = navigator.clipboard?.writeText(keyToCode(getPlayerKey() ?? '')) ?? Promise.reject(new Error('no clipboard'));
      copied.then(() => show('code', 'Copied.')).catch(() => show('code', 'Could not copy: select the code above instead.'));
    } else if (act === 'forget') void forget();
  });
  box.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const key = codeToKey(box.querySelector('input')?.value ?? '');
    const status = box.querySelector('.player-key-note')!;
    // Set directly: a render would clear what was typed.
    if (!key) status.textContent = 'That code is not right. Check for a missing or mistyped character.';
    else if (getPlayerKey() && getPlayerKey() !== key && !(await confirmDialog('Replace your player code?', 'The code saved here will be replaced. Save the old one first if you want to keep it.', 'Replace it'))) return;
    else use(key, 'This device now uses that player code.');
  });
  render();
  return {
    update(on) {
      offered = on;
      render();
    },
  };
}
