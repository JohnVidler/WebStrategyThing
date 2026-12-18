import {
  classifyDesigns,
  defaultDesigns,
  entriesForMatch,
  MAX_DESIGNS,
  DEFAULT_DESIGNS,
  designHash,
  DesignFileError,
  makeDesignFile,
  mergeDesigns,
  parseDesignFile,
  resolveDesigns,
  type ClassifiedDesign,
  type ClientMessage,
  type DesignEntry,
  type DesignFile,
  type ServerMessage,
} from '@wst/engine';
import {
  acceptGameVersion,
  allowedByLimits,
  copyEntries,
  currentStamp,
  LIBRARY_STORE,
  mergeLevelVersions,
  overlayIntoStore,
  readStoreFile,
  readStoreText,
  removeFromStore,
  storedEntries,
  withoutPlainDefaults,
  writeStoreEntries,
  type DesignStoreSpec,
  type WriteResult,
} from './designStores';
import type { ClientState } from './state';
import { GAME_VERSION } from './version';

/*
 * Keeps the player's classes (parts + programs) in the browser between sessions,
 * and lets them be downloaded, uploaded or reset to the defaults. The server
 * applies a whole set at once ('loadDesigns'); this module decides what to send
 * and asks the player first where it matters.
 */

const LEGACY_BACKUP_KEY = 'wst-designs-before-flowcode';
const SAVE_DELAY_MS = 800;
const RESTORE_DELAY_MS = 300;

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

const STATUS_TEXT: Record<string, string> = {
  conflict: 'You changed this default, and the default itself has changed since.',
  invalid: "Doesn't work in this version",
};

/** Rows asking "mine or default?" for conflicting/broken classes. */
function choiceTable(items: readonly ClassifiedDesign[]): string {
  if (!items.length) return '';
  const rows = items
    .map((c, i) => {
      const why = c.status === 'invalid' ? `${STATUS_TEXT.invalid}: ${esc(c.problem ?? '')}` : STATUS_TEXT.conflict;
      const choices =
        c.status === 'conflict'
          ? `<label><input type="radio" name="c${i}" value="mine" checked> keep mine</label>
             <label><input type="radio" name="c${i}" value="default"> use the new default</label>`
          : c.fallback
            ? '<span class="muted">the current default will be used</span>'
            : '<span class="muted">will be left out</span>';
      return `<tr data-name="${esc(c.entry.name)}" data-index="${i}"><td><b>${esc(c.entry.name)}</b><br><small class="muted">${why}</small></td><td class="choices">${choices}</td></tr>`;
    })
    .join('');
  return `<table class="design-choices">${rows}</table>`;
}

function chosenMine(form: HTMLElement, items: readonly ClassifiedDesign[]): Set<string> {
  const mine = new Set<string>();
  items.forEach((c, i) => {
    if (c.status !== 'conflict') return;
    const picked = form.querySelector<HTMLInputElement>(`input[name="c${i}"]:checked`)?.value ?? 'mine';
    if (picked === 'mine') mine.add(c.entry.name);
  });
  return mine;
}

type SavedReview =
  | { kind: 'none' }
  | { kind: 'unreadable' }
  | { kind: 'ok'; entries: DesignEntry[]; saved: DesignFile; asked: boolean; dropped: boolean };

/**
 * Reads the designs saved in this browser and, if they diverge from this build's defaults,
 * asks the player what to do. Used by the main menu and again when a match starts, so the
 * question comes at whichever comes first; answering it re-stamps the file (see below).
 */
async function reviewSavedDesigns(spec: DesignStoreSpec, notify: (text: string, ok: boolean) => void): Promise<SavedReview> {
  const text = readStoreText(spec);
  if (!text) return { kind: 'none' };
  let saved: DesignFile;
  try {
    saved = parseDesignFile(JSON.parse(text));
  } catch {
    notify('Your saved designs could not be read; starting from the defaults.', false);
    return { kind: 'unreadable' };
  }
  if (saved.migrated?.length) {
    // Saved with the old text language: keep a copy of the file and say what was replaced.
    try {
      localStorage.setItem(LEGACY_BACKUP_KEY, text);
    } catch {
      // no room for a backup: the notice still tells the player
    }
    const names = saved.migrated.slice(0, 6).join(', ') + (saved.migrated.length > 6 ? ', …' : '');
    notify(
      `Programs are now event blocks, so the old text programs of ${saved.migrated.length} saved class(es) (${names}) were replaced by the current default program. The old designs file is kept in this browser under "${LEGACY_BACKUP_KEY}".`,
      true,
    );
  }
  // An earlier save made before the programs had arrived left default classes with empty
  // programs, which would switch every unit of the class off: use the default instead.
  saved = {
    ...saved,
    classes: saved.classes.map((c) => {
      const template = DEFAULT_DESIGNS.get(c.name);
      return template && !c.program.trim() && template.program.trim() ? { ...c, program: template.program } : c;
    }),
  };
  const classified = classifyDesigns(saved);
  const needChoice = classified.filter((c) => c.status === 'conflict' || c.status === 'invalid');
  let mine = new Set<string>(needChoice.map((c) => c.entry.name));
  // Default classes that differ from this build's defaults (not the player's own classes).
  const differing = classified.filter((c) => c.status === 'outdated' || c.status === 'modified' || c.status === 'conflict');
  let replaceAll = false;
  let keepAll = false;
  let asked = false;
  if (saved.game !== GAME_VERSION && differing.length) {
    asked = true;
    // The game was updated since these designs were saved: ask how to treat the default classes.
    const known = saved.game ? `<code>${esc(saved.game)}</code>` : 'an older version';
    const label = (c: ClassifiedDesign) =>
      `<li><b>${esc(c.entry.name)}</b> <small class="muted">${{ outdated: 'unchanged by you, the default has been improved', modified: 'your edit; the default is the same as before', conflict: 'your edit, and the default has changed too' }[c.status as 'outdated' | 'modified' | 'conflict']}</small></li>`;
    const { value, form } = await dialog(
      'The game has been updated',
      `<p>Your designs were saved with ${known}; this is <code>${esc(GAME_VERSION)}</code>. The default units and buildings below differ from your saved versions:</p>
       <ul class="design-plan">${differing.map(label).join('')}</ul>
       <p><b>Merge</b> takes the new default for every class you never changed, keeps your edits, and asks about the ones where both you and the default have changed. <b>Replace</b> puts all the new defaults in place of your versions of these classes. <b>Keep mine</b> changes nothing. Your own classes are never touched.</p>
       ${choiceTable(needChoice.filter((c) => c.status === 'conflict'))}`,
      [
        { label: 'Keep mine', value: 'keep' },
        { label: 'Replace with new defaults', value: 'replace', kind: 'danger' },
        { label: 'Merge', value: 'merge', kind: 'primary' },
      ],
    );
    if (value === 'replace') replaceAll = true;
    else if (value === 'keep' || value === 'cancel') keepAll = true;
    else mine = chosenMine(form, needChoice);
  } else if (needChoice.length) {
    asked = true;
    const { value, form } = await dialog(
      'Your saved designs differ from this version',
      `<p>Some of the designs saved in this browser were made for a different version of the game. Choose which to keep:</p>
       ${choiceTable(needChoice)}`,
      [
        { label: 'Use all new defaults', value: 'defaults' },
        { label: 'Keep all mine', value: 'mine' },
        { label: 'Apply my choices', value: 'apply', kind: 'primary' },
      ],
    );
    if (value === 'defaults') mine = new Set();
    else if (value === 'apply') mine = chosenMine(form, needChoice);
  }
  acceptGameVersion(spec);
  const entries = classified.flatMap((c) => {
    if (c.status !== 'invalid' && c.status !== 'custom') {
      if (replaceAll && c.fallback) return [c.fallback];
      if (keepAll) return [c.entry];
    }
    return resolveDesigns([c], (name) => mine.has(name));
  });
  return { kind: 'ok', entries, saved, asked, dropped: entries.length < saved.classes.length };
}

/**
 * Main-menu check: if the saved designs were made for another build (or need a decision),
 * ask now and save the answer under this build's stamp, so joining a match doesn't ask again.
 */
export async function checkSavedDesignsOnMenu(): Promise<void> {
  const review = await reviewSavedDesigns(LIBRARY_STORE, (text, ok) => void dialog(ok ? 'Designs updated' : 'Designs', `<p>${esc(text)}</p>`, [{ label: 'OK', value: 'ok', kind: 'primary' }]));
  persistReview(LIBRARY_STORE, review);
}

/**
 * Saves the player's answers (the designs resolved against this build's defaults) so the question is not asked
 * again; deck flags and everything else the player has saved ride along. Skipped when nothing was asked and the
 * file was already saved by this build. A copy of the old file is kept when the answer leaves designs out.
 */
function persistReview(spec: DesignStoreSpec, review: SavedReview): void {
  if (review.kind !== 'ok' || (!review.asked && review.saved.game === GAME_VERSION)) return;
  if (review.dropped) {
    try {
      const old = readStoreText(spec);
      if (old) localStorage.setItem(`${spec.key}-backup`, old);
    } catch {
      // no room for a backup
    }
  }
  writeStoreEntries(spec, review.entries.map((e) => ({ ...e, base: undefined })), GAME_VERSION);
}

/**
 * The classes the player owns in this match as design entries (superseded copies left out). Classes the
 * level gave them belong to the mission and never reach a saved set; classes a mission's limits bar are not theirs either.
 */
export function snapshotEntries(state: ClientState): DesignEntry[] {
  const mine = state.blueprints.ownedBy(state.myId).filter((b) => b.origin !== 'level' && !b.barred);
  const activeNames = new Set(mine.filter((b) => !b.retired).map((b) => b.name));
  return (
    mine
      // A retired class whose name lives on in an active class was replaced (new parts): drop it.
      .filter((b) => !(b.retired && activeNames.has(b.name)))
      .map((b) => ({ name: b.name, parts: b.parts, program: state.programs.get(b.id) ?? '', retired: b.retired }))
  );
}

/** The player's current classes as a design file. */
export function snapshotDesigns(state: ClientState, spec: DesignStoreSpec = LIBRARY_STORE): DesignFile {
  return makeDesignFile(snapshotEntries(state), currentStamp(spec));
}

export interface DesignHost {
  send(msg: ClientMessage): void;
  notify(text: string, ok: boolean): void;
}

export interface DesignStoreOptions {
  /** False to never write the store (nothing uses this now; a match that must not touch saved designs can say so). */
  readonly autosave?: boolean;
  /** True when the state holds the whole store, deck or not (the menu Designer), not just what a match was sent. */
  readonly wholeStore?: boolean;
}

/** Why the last write failed, so a player is told once per reason rather than on every autosave. */
type SaveProblem = 'cap' | 'blocked';

export class DesignStore {
  /** Autosaving starts once the saved session has been restored (or there was none). */
  private ready = false;
  private restoreChecked = false;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private told = new Set<SaveProblem>();
  private readonly autosave: boolean;
  private readonly whole: boolean;
  /** Campaign stores: the mission's own program of each level class, as it arrived (before the player's version was applied). */
  private readonly levelOriginals = new Map<string, { parts: readonly string[]; program: string }>();
  /** Designs of the store the match could not take because the mission's limits bar them: parked, not lost. */
  private parkedNames: string[] = [];

  constructor(
    private readonly state: ClientState,
    private readonly host: DesignHost,
    /** Where the designs are kept: the library, or one campaign's store. */
    readonly store: DesignStoreSpec,
    options: DesignStoreOptions = {},
  ) {
    this.autosave = options.autosave !== false;
    this.whole = options.wholeStore === true;
  }

  /** The player's current classes as a design file (superseded copies left out). */
  snapshot(): DesignFile {
    return snapshotDesigns(this.state, this.store);
  }

  /** The store as it would be saved now: what is stored, merged with what the match holds. */
  private merged(): DesignEntry[] {
    let merged = mergeDesigns(storedEntries(this.store), snapshotEntries(this.state), this.whole);
    if (this.store.kind === 'campaign') {
      merged = mergeLevelVersionsOf(merged, this.levelVersions());
      merged = withoutPlainDefaults(merged);
    }
    return merged;
  }

  /** The player's versions of this mission's classes, for the campaign store (see `mergeLevelVersions`). */
  private levelVersions(): { versions: Map<string, DesignEntry | null>; parts: Map<string, readonly string[]> } {
    const versions = new Map<string, DesignEntry | null>();
    const parts = new Map<string, readonly string[]>();
    for (const bp of this.state.blueprints.ownedBy(this.state.myId)) {
      if (bp.origin !== 'level') continue;
      parts.set(bp.name, bp.parts);
      const original = this.levelOriginals.get(bp.name);
      if (!original || original.parts.join(',') !== bp.parts.join(',')) continue;
      const program = this.state.programs.get(bp.id) ?? '';
      versions.set(bp.name, program !== original.program ? { name: bp.name, parts: bp.parts, program, retired: false } : null);
    }
    return { versions, parts };
  }

  /** Call whenever class info or programs arrive. */
  onClassesChanged(): void {
    if (!this.restoreChecked && this.state.blueprints.ownedBy(this.state.myId).length > 0) {
      this.restoreChecked = true;
      // The classes' programs follow in separate messages: let them land first.
      setTimeout(() => void this.restoreSession(), RESTORE_DELAY_MS);
      return;
    }
    if (this.ready) this.scheduleSave();
  }

  onLoaded(msg: Extract<ServerMessage, { t: 'designsLoaded' }>): void {
    const what = { session: 'Restored your saved designs', upload: 'Uploaded designs applied', reset: 'Designs reset to the defaults' }[msg.reason];
    const counts = [
      msg.defined && `${msg.defined} added`,
      msg.updated && `${msg.updated} program(s) updated`,
      msg.retired && `${msg.retired} retired`,
    ].filter(Boolean);
    // A saved class that uses a part this mission does not allow is not an error: it is just not here.
    const withheld = msg.errors.filter((e) => /not available in this mission/i.test(e)).map((e) => e.split(':')[0]);
    const problems = msg.errors.filter((e) => !/not available in this mission/i.test(e));
    const errors = problems.length ? ` — ${problems.length} problem(s): ${problems.join('; ')}` : '';
    const left = withheld.length ? ` — not available in this mission: ${withheld.join(', ')}` : '';
    this.host.notify(`${what}${counts.length ? ` (${counts.join(', ')})` : ''}${left}${errors}`, problems.length === 0);
    if (msg.reason === 'session') this.parkedNames = withheld;
    else this.parkedNames = this.parkedNames.filter((n) => !withheld.includes(n) && !this.state.blueprints.ownedBy(this.state.myId).some((b) => b.name === n && !b.retired));
    if (msg.reason !== 'session') acceptGameVersion(this.store); // an upload or reset settles the question too
    this.ready = true;
    this.scheduleSave();
  }

  /** Designs of this store the mission's limits keep out of the match (campaign stores): shown as "not available in this mission". */
  parked(): readonly string[] {
    return this.store.kind === 'campaign' ? this.parkedNames : [];
  }

  /** What a download holds: the whole store, not only what this match was sent. */
  exportFile(): DesignFile {
    return makeDesignFile(this.merged(), currentStamp(this.store));
  }

  download(): void {
    const text = JSON.stringify(this.exportFile(), null, 2);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `wst-designs-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async upload(file: File): Promise<void> {
    let parsed: DesignFile;
    try {
      parsed = parseDesignFile(JSON.parse(await file.text()));
    } catch (err) {
      const why = err instanceof DesignFileError ? err.message : 'not valid JSON';
      await dialog('Can’t read that file', `<p>${esc(file.name)}: ${esc(why)}.</p>`, [{ label: 'OK', value: 'ok', kind: 'primary' }]);
      return;
    }
    const classified = classifyDesigns(parsed);
    const needChoice = classified.filter((c) => c.status === 'conflict' || c.status === 'invalid');
    const preview = this.plan(this.forMatch(resolveDesigns(classified, () => true)));
    const saved = parsed.savedAt ? ` (saved ${new Date(parsed.savedAt).toLocaleString()})` : '';
    const left = parsed.classes.filter((c) => c.deck === false).length;
    const { value, form } = await dialog(
      'Upload designs?',
      `<p>Replace your current designs and scripts with the ${parsed.classes.length} class(es) in <b>${esc(file.name)}</b>${saved}. <b>Merge into mine</b> adds or updates only those classes and leaves your other classes alone.</p>
       ${left && !this.whole ? `<p class="muted">${left} of them are kept out of the deck, so they are saved but not taken into this match.</p>` : ''}
       ${preview}
       ${needChoice.length ? `<p>Some classes in the file need a decision:</p>${choiceTable(needChoice)}` : ''}
       <p class="muted">Units already built keep running; every unit of an updated class reboots into its new program.</p>`,
      [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Merge into mine', value: 'merge' },
        { label: 'Upload and apply', value: 'apply', kind: 'primary' },
      ],
    );
    if (value !== 'apply' && value !== 'merge') return;
    const mine = chosenMine(form, needChoice);
    const resolved = resolveDesigns(classified, (name) => mine.has(name));
    // The file's whole content goes into the store with its deck flags; the match is sent what belongs in it.
    this.report(overlayIntoStore(this.store, resolved.map((e) => ({ ...e, base: undefined })), value === 'apply'));
    this.load(this.forMatch(resolved), 'upload', value === 'merge');
  }

  async reset(): Promise<void> {
    const preview = this.plan(defaultDesigns());
    const { value } = await dialog(
      'Reset designs to the defaults?',
      `<p>Every default class goes back to the version that comes with this build, and your own classes are retired
       (download your designs first if you want to keep a copy).</p>${preview}
       <p class="muted">Units already built keep running; every unit of a reset class reboots into the default program.</p>`,
      [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Reset to defaults', value: 'reset', kind: 'danger' },
      ],
    );
    if (value !== 'reset') return;
    // The defaults come back into the deck; the player's other designs are kept, retired.
    const defaults = defaultDesigns().map((e) => ({ ...e, deck: true }));
    this.report(overlayIntoStore(this.store, this.store.kind === 'campaign' ? [] : defaults, true));
    this.load(defaults, 'reset');
  }

  /** Writes the store now (the menu Designer saves after every change, and has no match to wait for). */
  saveNow(): void {
    this.report(writeStoreEntries(this.store, this.merged()));
  }

  /** What a match is sent from a set of saved designs: only the deck, unless the state holds the whole store. */
  private forMatch(entries: DesignEntry[]): DesignEntry[] {
    if (this.whole) return entries.filter((e) => !e.levelClass);
    const out = entriesForMatch(entries);
    if (out.length > MAX_DESIGNS) {
      this.host.notify(`Your ${this.store.kind === 'campaign' ? 'campaign designs' : 'deck'} holds ${out.length} designs; only the first ${MAX_DESIGNS} are taken into this match.`, false);
      return out.slice(0, MAX_DESIGNS);
    }
    return out;
  }

  /** Brings back the designs saved in this browser, asking about anything that diverged from this build. */
  private async restoreSession(): Promise<void> {
    this.captureLevelOriginals();
    const review = await reviewSavedDesigns(this.store, (text, ok) => this.host.notify(text, ok));
    if (review.kind === 'none') {
      this.ready = true;
      this.scheduleSave();
      return;
    }
    if (review.kind === 'unreadable') {
      this.ready = true;
      return; // keep the unreadable copy until the next change overwrites it
    }
    persistReview(this.store, review);
    this.applyLevelVersions(review.entries);
    const entries = this.forMatch(review.entries);
    if (this.plan(entries, true) === '') {
      // Nothing differs from what the server just gave us.
      this.ready = true;
      this.scheduleSave();
      return;
    }
    this.load(entries, 'session');
  }

  private load(classes: DesignEntry[], reason: 'session' | 'upload' | 'reset', merge = false): void {
    this.ready = false; // don't save a half-applied set
    this.host.send({ t: 'loadDesigns', classes, reason, merge });
  }

  // ---- Campaign stores: the mission's classes ----

  private captureLevelOriginals(): void {
    if (this.store.kind !== 'campaign') return;
    for (const bp of this.state.blueprints.ownedBy(this.state.myId)) {
      if (bp.origin === 'level') this.levelOriginals.set(bp.name, { parts: bp.parts, program: this.state.programs.get(bp.id) ?? '' });
    }
  }

  /**
   * The player's version of a mission class (kept in the campaign store) is applied again when the mission has
   * a class of that name with the same parts and its script is not locked. A version for a class that is
   * different here is left alone: it is dropped from the store the next time it is saved, never applied.
   */
  private applyLevelVersions(entries: readonly DesignEntry[]): void {
    if (this.store.kind !== 'campaign') return;
    for (const e of entries) {
      if (!e.levelClass) continue;
      const bp = this.state.blueprints.ownedBy(this.state.myId).find((b) => b.origin === 'level' && b.name === e.name);
      if (!bp || bp.parts.join(',') !== e.parts.join(',') || bp.lock === 'script' || bp.lock === 'both') continue;
      if ((this.state.programs.get(bp.id) ?? '') === e.program) continue;
      this.host.send({ t: 'setProgram', blueprint: bp.id, source: e.program });
    }
  }

  /** Whether a design of this campaign can be used under the mission's current limits. */
  allowedHere(entry: Pick<DesignEntry, 'name' | 'parts'>): boolean {
    const l = this.state.partLimits;
    return allowedByLimits(entry, l && { chassis: l.chassis, modules: l.modules });
  }

  // ---- Copies between the campaign and the library ----

  /** Entries of the player's own classes in this match by blueprint id; level classes given to the player count, nobody else's do. */
  entryOf(blueprint: number): DesignEntry | undefined {
    const bp = this.state.blueprints.get(blueprint);
    if (!bp || bp.owner !== this.state.myId || bp.barred) return undefined;
    return { name: bp.name, parts: bp.parts, program: this.state.programs.get(bp.id) ?? '', retired: bp.retired };
  }

  /**
   * Copies one of the player's classes into the library (it joins the deck only if the player adds it). A
   * different design of that name already there is never overwritten here: the answer is `clash`, and the
   * caller asks (see `saveToLibrary` in `designStoresUi.ts`).
   */
  copyToLibrary(blueprint: number, replace = false, rename?: string): 'saved' | 'clash' | { problem: string } {
    const entry = this.entryOf(blueprint);
    if (!entry) return { problem: 'That class can’t be saved to your library.' };
    const named = rename ? { ...entry, name: rename } : entry;
    const out = copyEntries(LIBRARY_STORE, [named], { deck: false, replace: replace ? new Set([named.name]) : undefined });
    if (out.clashed.length) return 'clash';
    if (!out.result.ok) return { problem: out.result.message };
    return 'saved';
  }

  /** Takes a parked design out of the campaign store into the library (deck off). Returns the design, or a clash/problem. */
  moveToLibrary(name: string, replace = false, rename?: string): 'moved' | 'clash' | { problem: string } {
    const entry = storedEntries(this.store).find((e) => e.name === name && !e.levelClass);
    if (!entry) return { problem: `${name} is not in this campaign’s designs.` };
    const out = copyEntries(LIBRARY_STORE, [rename ? { ...entry, name: rename } : entry], { deck: false, replace: replace ? new Set([rename ?? name]) : undefined });
    if (out.clashed.length) return 'clash';
    if (!out.result.ok) return { problem: out.result.message };
    this.report(removeFromStore(this.store, [name]).result);
    this.parkedNames = this.parkedNames.filter((n) => n !== name);
    return 'moved';
  }

  /** Library designs copied into the campaign store (and into the running match, where the limits allow). */
  bringFromLibrary(entries: readonly DesignEntry[], replace: ReadonlySet<string>): { copied: string[]; clashed: string[] } {
    const out = copyEntries(this.store, entries.map((e) => ({ ...e, deck: true })), { deck: true, replace });
    this.report(out.result);
    if (out.copied.length) {
      const named = new Set(out.copied);
      this.load(this.forMatch(entries.filter((e) => named.has(e.name))), 'upload', true);
    }
    return { copied: out.copied, clashed: out.clashed };
  }

  /** The designs in this store, as saved. */
  stored(): DesignEntry[] {
    return storedEntries(this.store);
  }

  /** Whether the store file can be read at all (a campaign start choice is only offered while it has nothing). */
  hasStored(): boolean {
    return readStoreFile(this.store) !== undefined;
  }

  /** Tells the player, once per reason, that a save did not go through. */
  private report(result: WriteResult): void {
    if (result.ok) return;
    if (this.told.has(result.reason)) return;
    this.told.add(result.reason);
    this.host.notify(result.message, false);
  }

  /**
   * A short summary of what loading `entries` would change, compared with the
   * player's current classes (mirrors Simulation.loadDesigns). Empty if nothing.
   */
  private plan(allEntries: readonly DesignEntry[], quiet = false): string {
    const own = this.state.blueprints.ownedBy(this.state.myId).filter((b) => b.origin !== 'level');
    const levelNames = new Set(this.state.blueprints.ownedBy(this.state.myId).filter((b) => b.origin === 'level').map((b) => b.name));
    const entries = allEntries.filter((e) => !levelNames.has(e.name));
    const current = own.filter((b) => !b.retired);
    const byName = new Map(current.map((b) => [b.name, b]));
    const updated: string[] = [];
    const added: string[] = [];
    const retiredNow: string[] = [];
    const restored: string[] = [];
    const named = new Set(entries.map((e) => e.name));
    for (const e of entries) {
      const bp = byName.get(e.name);
      if (e.retired) {
        if (bp) retiredNow.push(e.name);
        continue;
      }
      if (!bp) {
        const old = own.find((b) => b.name === e.name);
        (old ? restored : added).push(e.name);
      } else if (designHash(bp.parts, this.state.programs.get(bp.id) ?? '') !== designHash(e.parts, e.program)) {
        updated.push(e.name);
      }
    }
    for (const b of current) if (!named.has(b.name) && !DEFAULT_DESIGNS.has(b.name)) retiredNow.push(b.name);
    const line = (label: string, names: string[]) =>
      names.length ? `<li>${label} (${names.length}): ${names.map(esc).join(', ')}</li>` : '';
    const items = [
      line('Changed', updated),
      line('Added', added),
      line('Brought back', restored),
      line('Retired', retiredNow),
    ].join('');
    if (!items) return quiet ? '' : '<p class="muted">Nothing would change: your current designs already match.</p>';
    return `<ul class="design-plan">${items}</ul>`;
  }

  /**
   * False while class programs are missing altogether (a fresh welcome clears them and the
   * server resends them after the class list): saving then would store empty programs.
   */
  private programsLoaded(): boolean {
    const mine = this.state.blueprints.ownedBy(this.state.myId);
    return this.state.programs.size > 0 || !mine.some((b) => b.stats.cyclesPerTick > 0 && !b.retired);
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      if (!this.autosave || !this.ready || this.state.spectating || !this.programsLoaded()) return;
      this.saveNow();
    }, SAVE_DELAY_MS);
  }
}

/** `mergeLevelVersions` for the store's own `levelVersions()` result. */
function mergeLevelVersionsOf(entries: DesignEntry[], v: { versions: Map<string, DesignEntry | null>; parts: Map<string, readonly string[]> }): DesignEntry[] {
  return mergeLevelVersions(entries, v.versions, v.parts);
}
