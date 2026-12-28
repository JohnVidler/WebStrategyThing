/* "Back up and restore" on the Player screen: the buttons around backup.ts. */
import { applyBackup, backupName, makeBackup, readBackup, type Backup } from './backup';
import { dialog, esc, noticeDialog } from './dialog';
import { getPlayerKey } from './playerKey';
import { MAX_ZIP_BYTES, ZipError } from './zip';

function download(bytes: Uint8Array, name: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** What a restore is about to replace, for the question. */
function summary(backup: Backup): string {
  const items: string[] = [];
  if (backup.name) items.push(`Your name: <b>${esc(backup.name)}</b>`);
  if (backup.key) items.push(getPlayerKey() && getPlayerKey() !== backup.key ? 'Your player code, <b>replacing the different one saved here</b>' : 'Your player code');
  const library = backup.designs.find((d) => d.store.kind === 'library');
  if (library) items.push(`Your designs (${library.count})`);
  const campaigns = backup.designs.filter((d) => d.store.kind === 'campaign').length;
  if (campaigns) items.push(`Designs for ${campaigns} campaign${campaigns === 1 ? '' : 's'}`);
  if (backup.progress) items.push('Campaign progress');
  if (backup.history) items.push('Program history');
  if (Object.keys(backup.settings).length) items.push('Settings and controls');
  const skipped = backup.skipped.length ? `<p>These parts of the file could not be read and will be left as they are: ${esc(backup.skipped.join(', '))}.</p>` : '';
  const saved = backup.savedAt ? ` saved ${esc(backup.savedAt.toLocaleString())}` : '';
  return `<p>The file${saved} will replace these in this browser:</p><ul class="design-plan">${items.map((i) => `<li>${i}</li>`).join('')}</ul>${skipped}`;
}

async function restore(file: File): Promise<void> {
  let backup: Backup;
  try {
    if (file.size > MAX_ZIP_BYTES) throw new ZipError('it is too big to be a backup');
    backup = await readBackup(new Uint8Array(await file.arrayBuffer()));
  } catch (err) {
    if (!(err instanceof ZipError)) throw err;
    return noticeDialog('Can’t read that file', `${file.name}: ${err.message}.`);
  }
  const { value } = await dialog('Restore from this file?', summary(backup), [
    { label: 'Cancel', value: 'cancel', kind: 'primary' },
    { label: 'Restore', value: 'restore', kind: 'danger' },
  ]);
  if (value !== 'restore') return;
  const failed = applyBackup(backup);
  await noticeDialog(failed.length ? 'Partly restored' : 'Restored', failed.length ? `This browser would not save ${failed.join(', ')}. Everything else was restored. The game will now reload.` : 'Your player file has been restored. The game will now reload.');
  location.reload();
}

export function mountBackupPanel(box: HTMLElement): void {
  box.innerHTML = `<h3>Back up and restore</h3>
    <p>Save your name, player code, designs, campaign progress and settings as one file, to keep safe or to move to another device. Keep it private: with your player code in it, anyone who has it can play as you.</p>
    <div class="player-key-actions"><button type="button" data-act="save" data-sound="ui.confirm">Download my player file</button><button type="button" data-act="restore" data-sound="menu.click">Restore from a file</button></div>
    <input type="file" accept=".zip,application/zip" hidden />`;
  const input = box.querySelector('input')!;
  box.querySelector<HTMLButtonElement>('[data-act="save"]')!.onclick = () => {
    void makeBackup().then(
      (bytes) => download(bytes, backupName()),
      () => noticeDialog('Couldn’t make the file', 'This browser could not pack your player file.'),
    );
  };
  box.querySelector<HTMLButtonElement>('[data-act="restore"]')!.onclick = () => input.click();
  input.onchange = () => {
    const file = input.files?.[0];
    input.value = ''; // so the same file can be chosen again
    if (file) void restore(file).catch(() => noticeDialog('Couldn’t restore', 'Something went wrong while reading that file.'));
  };
}
