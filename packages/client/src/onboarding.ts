/* The first visit: what is stored, a name, and whether to keep stats. Also shown once to players from before it existed. */
import { DATA_DETAILS, DATA_SUMMARY, markNoticeSeen, noticeSeen } from './dataNotice';
import { codeToKey, getPlayerKey, newPlayerKey, savePlayerKey } from './playerKey';
import { getSavedPlayerName, NAME_MAX, setPlayerName } from './playerName';
import { fetchPlayerKeysOffered } from './playerKeyPanel';

let open: Promise<boolean> | undefined;

/** Resolves at once (false) for anyone who has been through it; otherwise (true) when they press the button. There is no way to dismiss it unread. */
export function onboard(apiBase: string, joining = false): Promise<boolean> {
  if (noticeSeen()) return Promise.resolve(false);
  return (open ??= ask(apiBase, joining).finally(() => (open = undefined)));
}

function ask(apiBase: string, joining: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'modal-back onboarding';
    back.innerHTML = `<form class="modal" role="dialog" aria-modal="true" aria-labelledby="onboarding-title"><h2 id="onboarding-title">Welcome to Digital Chaos</h2>
      <div class="modal-body">
        <label class="onboarding-name">Your name <input name="name" maxlength="${NAME_MAX}" autocomplete="nickname" placeholder="Leave empty for a made-up one" /></label>
        <p class="muted">Other players see this. You can change it later under Player.</p>
        <div class="onboarding-stats" hidden>
          <label class="onboarding-check"><input type="checkbox" name="stats" /> <span><b>Keep my stats</b><br><small class="muted">Stores your name and match results so you appear on the leaderboard. Off unless you turn it on.</small></span></label>
          <details><summary>I already play on another device</summary><label>Player code <input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" /></label></details>
        </div>
        <p class="onboarding-carried" hidden>Stats are being kept for you, using the player code saved in this browser.</p>
        <h3>Your data</h3>
        <p>${DATA_SUMMARY}</p>
        <details><summary>What is stored and sent</summary>${DATA_DETAILS}</details>
        <p class="onboarding-error" role="alert"></p>
      </div>
      <div class="modal-actions"><button type="submit" class="primary" data-sound="ui.confirm">${joining ? 'Join the game' : 'Start playing'}</button></div></form>`;
    const form = back.querySelector('form')!;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const error = back.querySelector<HTMLElement>('.onboarding-error')!;
    field('name').value = getSavedPlayerName() ?? '';
    if (getPlayerKey()) back.querySelector<HTMLElement>('.onboarding-carried')!.hidden = false;
    // Offered only where stats can be kept; a slow answer never holds the form up.
    else void fetchPlayerKeysOffered(apiBase).then((offered) => (back.querySelector<HTMLElement>('.onboarding-stats')!.hidden = !offered));

    // The page behind must not take focus or clicks, and its Enter and Escape shortcuts must not fire.
    const behind = [...document.body.children].filter((el): el is HTMLElement => el instanceof HTMLElement && !el.inert && !el.classList.contains('modal-back'));
    for (const el of behind) el.inert = true;
    const onKey = (ev: KeyboardEvent) => {
      if (back.contains(ev.target as Node)) ev.stopPropagation();
    };
    back.addEventListener('keydown', onKey);

    form.onsubmit = (ev) => {
      ev.preventDefault();
      const typed = field('code').value.trim();
      const key = typed ? codeToKey(typed) : field('stats').checked ? newPlayerKey() : undefined;
      if (typed && !key) {
        error.textContent = 'That player code is not right. Check for a missing or mistyped character, or clear it.';
        field('code').closest('details')!.open = true;
        field('code').focus();
        return;
      }
      if (key && !savePlayerKey(key)) {
        error.textContent = 'This browser would not save your player code, so stats cannot be kept. Turn off Keep my stats and clear the code to carry on.';
        return;
      }
      if (field('name').value.trim()) setPlayerName(field('name').value);
      markNoticeSeen();
      for (const el of behind) el.inert = false;
      back.remove();
      resolve(true);
    };
    document.body.append(back);
    field('name').focus();
  });
}
