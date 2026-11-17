/**
 * Dev panel for the design library, deck and campaign design stores (dev builds only; mounted on the main menu and the campaign overview
 * through a dynamic `import()` behind `__WST_DEV_TOOLS__` / `devMode()`). Fill a store with sample designs, see its size against the cap,
 * force the "does not fit" message, read the result of migrating old-format sample files, open the deck panel, clear a store.
 */
import { clearStore, type DesignStoreSpec } from './designStores';
import { dialog } from './designs';
import { devButton, devNumber, devOut, devPanel, devRow, devSelect } from './devPanel';
import { describeUsage, fillStore, knownStores, MIGRATION_SAMPLES, migrationReport, overflowMessage, storeUsage } from './devStoresLogic';

const storageKeys = (): string[] => {
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)!);
  } catch {
    // storage blocked: only the library is offered
  }
  return keys;
};

/** `prefer` is the campaign whose store is selected first (the campaign overview passes its own). */
export function mountStoresPanel(host: HTMLElement, prefer?: DesignStoreSpec): void {
  host.append(
    devPanel('design stores', (body) => {
      const stores = knownStores(storageKeys());
      if (prefer && !stores.some((s) => s.key === prefer.key)) stores.push(prefer);
      const pick = devSelect(stores.map((s) => ({ value: s.key, label: s.kind === 'library' ? 'Library' : `Campaign: ${s.campaign}` })));
      if (prefer) pick.value = prefer.key;
      const spec = () => stores.find((s) => s.key === pick.value)!;
      const out = devOut();
      const usage = devOut();
      const count = devNumber(20, 1, 240);
      const show = (text: string) => ((out.textContent = text), (usage.textContent = describeUsage(storeUsage(spec()))));
      pick.onchange = () => show('');
      body.append(
        devRow(pick, usage),
        devRow(
          count,
          devButton('Fill with sample designs', () => {
            const r = fillStore(spec(), Number(count.value) || 1);
            show(r.result.ok ? `Added ${r.added} sample design(s).` : r.result.message);
          }, 'Adds Sample N designs, as far as the store and the file limit allow'),
          devButton('Force "does not fit"', () => {
            const message = overflowMessage(spec());
            void dialog('Designs not saved', `<p>${message ?? 'The store accepted it (unexpected).'}</p>`, [{ label: 'OK', value: 'ok', kind: 'primary' }]);
          }, 'Tries a save one character over this store’s cap and shows the message a player would get; nothing stored changes'),
          devButton('Clear store', () => (clearStore(spec()), show('Cleared.'))),
        ),
        devRow(
          devButton('Migrate sample v1 file', () => show(migrationReport(MIGRATION_SAMPLES.v1).join('\n'))),
          devButton('Migrate sample v2 file', () => show(migrationReport(MIGRATION_SAMPLES.v2).join('\n'))),
          devButton('Open deck panel', () => void import('./designStoresUi').then((m) => m.openDeckPanel(() => show('')))),
        ),
        out,
      );
      show('');
    }),
  );
}
