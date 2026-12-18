/**
 * Pure logic of the design-store dev panel (dev builds only; loaded through `devStoresPanel.ts` by a dynamic `import()`
 * behind `__WST_DEV_TOOLS__`): sample designs, how full each store is, the "does not fit" message and the migration of
 * sample old-format files. Everything goes through the real store functions, so the panel shows what a player would get.
 */
import { MAX_STORED_DESIGNS, parseDesignFile, type DesignEntry } from '@wst/engine';
import {
  CAMPAIGN_STORE_PREFIX,
  campaignStore,
  LIBRARY_STORE,
  readStoreText,
  STORE_CAPS,
  storedEntries,
  writeStoreEntries,
  writeStoreText,
  type DesignStoreSpec,
  type WriteResult,
} from './designStores';

const LIGHT = ['chassis.light', 'cpu.basic', 'motor.small', 'sensor.short', 'gun.light'];

/** `n` valid sample designs, "Sample 1" and up, skipping names in `taken`. */
export function sampleDesigns(n: number, taken: ReadonlySet<string> = new Set()): DesignEntry[] {
  const out: DesignEntry[] = [];
  for (let i = 1; out.length < n && i <= MAX_STORED_DESIGNS + taken.size; i++) {
    const name = `Sample ${i}`;
    if (!taken.has(name)) out.push({ name, parts: LIGHT, program: '', retired: false, deck: true, base: null });
  }
  return out;
}

/** Adds up to `n` sample designs to a store (never past the file's limit of designs); the real write, so a store that is too full refuses. */
export function fillStore(spec: DesignStoreSpec, n: number): { added: number; result: WriteResult } {
  const have = storedEntries(spec);
  const room = Math.max(0, MAX_STORED_DESIGNS - have.length);
  const add = sampleDesigns(Math.min(Math.max(0, Math.floor(n)), room), new Set(have.map((e) => e.name)));
  return { added: add.length, result: writeStoreEntries(spec, [...have, ...add]) };
}

export interface Usage {
  readonly designs: number;
  readonly chars: number;
  readonly cap: number;
}

export const storeUsage = (spec: DesignStoreSpec): Usage => ({ designs: storedEntries(spec).length, chars: readStoreText(spec)?.length ?? 0, cap: STORE_CAPS[spec.kind] });

export function describeUsage(u: Usage): string {
  return `${u.designs} design(s), ${(u.chars / 1000).toFixed(1)} KB of ${(u.cap / 1000).toFixed(0)} KB (${Math.round((u.chars / u.cap) * 100)}%)`;
}

/** The message a player gets when a save does not fit: a write one character over the cap, which the store refuses without touching what it holds. Null if (impossibly) it was accepted. */
export function overflowMessage(spec: DesignStoreSpec): string | null {
  const r = writeStoreText(spec, ' '.repeat(STORE_CAPS[spec.kind] + 1));
  return r.ok ? null : r.message;
}

/** Every store in this browser: the library and each campaign's (found by key prefix; `keys` is the storage's keys). */
export function knownStores(keys: readonly string[]): DesignStoreSpec[] {
  const campaigns = keys.filter((k) => k.startsWith(CAMPAIGN_STORE_PREFIX)).map((k) => k.slice(CAMPAIGN_STORE_PREFIX.length)).filter(Boolean);
  return [LIBRARY_STORE, ...campaigns.map(campaignStore)];
}

/** Two small old-format files for the migration check: version 1 (programs in the old text language) and version 2 (no deck flags). */
export const MIGRATION_SAMPLES: Readonly<Record<'v1' | 'v2', string>> = {
  v1: JSON.stringify({ format: 'wst-designs', version: 1, build: 'sample', savedAt: '2026-09-30T18:20:00.000Z', classes: [{ name: 'Scout', parts: LIGHT, program: 'var t = 0\nsleep(5)', retired: false }, { name: 'Pad', parts: ['frame.small', 'charger.pad'], program: '', retired: true }] }),
  v2: JSON.stringify({ format: 'wst-designs', version: 2, build: 'sample', savedAt: '2026-10-20T12:00:00.000Z', game: 'abc1234', classes: [{ name: 'Raider', parts: LIGHT, program: '', retired: false, base: null }] }),
};

/** What reading an old file gives, in plain lines: the version it came in as, the version it leaves as, the classes, which had their old programs replaced, and which are in the deck. */
export function migrationReport(text: string): string[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return ['Not JSON.'];
  }
  const from = (raw as { version?: unknown } | null)?.version;
  try {
    const file = parseDesignFile(raw);
    return [
      `Read as version ${String(from)}, now version ${file.version}.`,
      `${file.classes.length} class(es): ${file.classes.map((c) => `${c.name}${c.retired ? ' (retired)' : ''}${c.deck === false ? ' (not in deck)' : ' (in deck)'}`).join(', ') || 'none'}.`,
      file.migrated?.length ? `Old-language programs replaced: ${file.migrated.join(', ')}.` : 'No programs needed replacing.',
    ];
  } catch (err) {
    return [`Refused: ${err instanceof Error ? err.message : String(err)}`];
  }
}
