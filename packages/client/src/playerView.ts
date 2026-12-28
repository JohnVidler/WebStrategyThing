/* The Player screen: everything about the person playing (name, stats and player code, what is stored). New player-specific settings go here. */
import { mountBackupPanel } from './backupPanel';
import { DATA_DETAILS, DATA_SUMMARY } from './dataNotice';
import { fetchPlayerKeysOffered, mountPlayerKeyPanel } from './playerKeyPanel';
import { getPlayerName, NAME_MAX, setPlayerName } from './playerName';

export function renderPlayer({ view, apiBase, back }: { view: HTMLElement; apiBase: string; back: () => void }): void {
  view.innerHTML = `
    <div class="section-head"><button id="lobby-back" data-sound="menu.back">← Back</button><h2>Player</h2></div>
    <section class="player-panel">
      <label class="player-name">Your name <input id="player-name" maxlength="${NAME_MAX}" autocomplete="nickname" /></label>
      <p class="muted"><small>Other players see this. It is saved as you leave the box.</small></p>
      <div id="player-key" class="player-key" hidden></div>
      <div id="player-backup" class="player-key"></div>
      <h3>Your data</h3>
      <p>${DATA_SUMMARY}</p>
      <details><summary>What is stored and sent</summary>${DATA_DETAILS}</details>
    </section>`;
  view.querySelector<HTMLButtonElement>('#lobby-back')!.onclick = back;
  const name = view.querySelector<HTMLInputElement>('#player-name')!;
  name.value = getPlayerName();
  name.onchange = () => {
    setPlayerName(name.value);
    name.value = getPlayerName(); // an emptied box falls back to the saved name
  };
  name.onkeydown = (ev) => {
    if (ev.key === 'Enter') name.blur();
  };
  mountBackupPanel(view.querySelector<HTMLElement>('#player-backup')!);
  const keyPanel = mountPlayerKeyPanel(view.querySelector<HTMLElement>('#player-key')!, apiBase);
  void fetchPlayerKeysOffered(apiBase).then((offered) => keyPanel.update(offered));
}
