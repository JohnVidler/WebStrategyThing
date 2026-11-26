import {
  classifyDesigns,
  defaultDesigns,
  DEFAULT_DESIGNS,
  designHash,
  DesignFileError,
  makeDesignFile,
  parseDesignFile,
  resolveDesigns,
  type ClassifiedDesign,
  type ClientMessage,
  type DesignEntry,
  type DesignFile,
  type ServerMessage,
} from '@wst/engine';
import { Library, LIBRARY_KEY, LIBRARY_STORE, type StoreKey } from './designStores';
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

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The saved text of a store (the library by default), or null if there is none or the browser refuses. */
export function readStorage(key: string = LIBRARY_KEY): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(text: string, key: string = LIBRARY_KEY): boolean {
  try {
    localStorage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

/**
 * A store's designs as a Library, with this build's defaults applied as the offline Designer
 * does (the player's version of a changed default is kept). Undefined if there is nothing saved
 * or it cannot be read. `raw` skips the defaults check and keeps every stored design as it is
 * (what a merge starts from, so nothing is dropped or rewritten).
 */
export function readLibrary(store: StoreKey = LIBRARY_STORE, raw = false): Library | undefined {
  const text = readStorage(store.key);
  if (!text) return undefined;
  try {
    const file = parseDesignFile(JSON.parse(text));
    return raw ? Library.fromFile(file) : Library.fromEntries(resolveDesigns(classifyDesigns(file), () => true));
  } catch {
    return undefined;
  }
}

/** Saves a library under a store's key with the player's current game stamp. */
export function writeLibrary(library: Library, store: StoreKey = LIBRARY_STORE): boolean {
  return writeStorage(JSON.stringify(library.toFile(currentStamp(store.key))), store.key);
}

interface DialogAction {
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

/*
 * Saved files carry the git hash of the game they were last accepted under. Until the player
 * has answered the "game was updated" question, saves keep the old stamp (the menu designer
 * saves too, and must not hide the question from the match).
 */
const stamps = new Map<string, string>();

function currentStamp(key: string = LIBRARY_KEY): string {
  let stamp = stamps.get(key);
  if (stamp === undefined) {
    const text = readStorage(key);
    try {
      stamp = text ? parseDesignFile(JSON.parse(text)).game : GAME_VERSION;
    } catch {
      stamp = GAME_VERSION;
    }
    stamps.set(key, stamp);
  }
  return stamp;
}

/** The player has dealt with this game version's changes to the defaults (in this store). */
function acceptGameVersion(key: string = LIBRARY_KEY): void {
  stamps.set(key, GAME_VERSION);
}

type SavedReview =
  | { kind: 'none' }
  | { kind: 'unreadable' }
  | { kind: 'ok'; entries: DesignEntry[]; saved: DesignFile; asked: boolean };

/**
 * Reads the designs saved in this browser and, if they diverge from this build's defaults,
 * asks the player what to do. Used by the main menu and again when a match starts, so the
 * question comes at whichever comes first; answering it re-stamps the file (see below).
 */
async function reviewSavedDesigns(notify: (text: string, ok: boolean) => void, store: StoreKey = LIBRARY_STORE): Promise<SavedReview> {
  const text = readStorage(store.key);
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
      localStorage.setItem(store.kind === 'library' ? LEGACY_BACKUP_KEY : `${LEGACY_BACKUP_KEY}-${store.campaign}`, text);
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
  acceptGameVersion(store.key);
  const entries = classified.flatMap((c) => {
    if (c.status !== 'invalid' && c.status !== 'custom') {
      if (replaceAll && c.fallback) return [c.fallback];
      if (keepAll) return [c.entry];
    }
    return resolveDesigns([c], (name) => mine.has(name));
  });
  return { kind: 'ok', entries, saved, asked };
}

/**
 * Main-menu check: if the saved designs were made for another build (or need a decision),
 * ask now and save the answer under this build's stamp, so joining a match doesn't ask again.
 */
export async function checkSavedDesignsOnMenu(): Promise<void> {
  const review = await reviewSavedDesigns((text, ok) => void dialog(ok ? 'Designs updated' : 'Designs', `<p>${esc(text)}</p>`, [{ label: 'OK', value: 'ok', kind: 'primary' }]));
  if (review.kind !== 'ok' || (!review.asked && review.saved.game === GAME_VERSION)) return;
  writeStorage(
    JSON.stringify(
      makeDesignFile(
        review.entries.map((e) => ({ name: e.name, parts: e.parts, program: e.program, retired: e.retired, deck: e.deck })),
        GAME_VERSION,
      ),
    ),
  );
}

/** The player's current classes as a design file (superseded copies left out). Entries carry no deck flag: see `Library.mergeByName`. */
export function snapshotDesigns(state: ClientState, key: string = LIBRARY_KEY): DesignFile {
  const mine = state.blueprints.ownedBy(state.myId);
  const activeNames = new Set(mine.filter((b) => !b.retired).map((b) => b.name));
  return makeDesignFile(
    mine
      // A level's own class belongs to the mission, never to the player's saved designs.
      .filter((b) => b.origin !== 'level')
      // A retired class whose name lives on in an active class was replaced (new parts): drop it.
      .filter((b) => !(b.retired && activeNames.has(b.name)))
      .map((b) => ({ name: b.name, parts: b.parts, program: state.programs.get(b.id) ?? '', retired: b.retired })),
    currentStamp(key),
  );
}

export interface DesignHost {
  send(msg: ClientMessage): void;
  notify(text: string, ok: boolean): void;
  /**
   * The offline Designer holds the whole library itself: when set, upload and reset hand it every
   * design with its deck flag (nothing is filtered), downloads come from it, and the store does
   * not autosave (the host saves).
   */
  library?(): Library;
}

export class DesignStore {
  /** Autosaving starts once the saved session has been restored (or there was none). */
  private ready = false;
  /** Saved designs the mission did not take on the last load (not available in this mission), as the server listed them. */
  unavailable: readonly string[] = [];
  private restoreChecked = false;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private storageWorks = true;

  /**
   * `store` is the saved set this store reads and writes: the library (default) or one campaign's
   * deck (`campaignStore(id)`).
   */
  constructor(
    private readonly state: ClientState,
    private readonly host: DesignHost,
    readonly store: StoreKey = LIBRARY_STORE,
  ) {}

  /** The player's current classes as a design file (superseded copies left out). */
  snapshot(): DesignFile {
    return snapshotDesigns(this.state, this.store.key);
  }

  /**
   * The whole saved set as a file: the stored designs (out-of-deck ones too, with their flags) with
   * the match's classes merged in by name. This is what autosave writes and what Download gives.
   */
  merged(): DesignFile {
    const own = this.host.library?.();
    if (own) return own.toFile(currentStamp(this.store.key));
    const stored = readLibrary(this.store, true) ?? new Library();
    // A mission's limits hold some of the player's saved designs out of the match (parts or starters it forbids, names it uses itself):
    // those stay as saved, whatever state the match shows them in.
    const held = new Set(this.unavailable);
    for (const bp of this.state.blueprints.ownedBy(this.state.myId)) if (bp.retired && this.state.blueprints.refuseRestore(bp)) held.add(bp.name);
    stored.mergeByName(this.snapshot().classes.filter((c) => !held.has(c.name)));
    return stored.toFile(currentStamp(this.store.key));
  }

  /** What to send the server for a set of designs: the deck (or everything, for a host that keeps the whole library). */
  private forServer(entries: readonly DesignEntry[]): DesignEntry[] {
    return this.host.library ? [...entries] : Library.fromEntries(entries).matchEntries();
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
    const errors = msg.errors.length ? ` — ${msg.errors.length} problem(s): ${msg.errors.join('; ')}` : '';
    // Designs this mission does not allow are kept as saved and only listed: not a load error.
    this.unavailable = msg.unavailable ?? [];
    const unavailable = msg.unavailable?.length ? ` — not available in this mission: ${msg.unavailable.join(', ')}` : '';
    this.host.notify(`${what}${counts.length ? ` (${counts.join(', ')})` : ''}${errors}${unavailable}`, msg.errors.length === 0);
    if (msg.reason !== 'session') acceptGameVersion(this.store.key); // an upload or reset settles the question too
    this.ready = true;
    this.scheduleSave();
  }

  /** Writes the saved set now (the Designer's "Save for this campaign"). False when this store may not be written or the browser refuses. */
  flush(): boolean {
    if (this.host.library || !this.canSave() || this.state.spectating) return false;
    clearTimeout(this.saveTimer);
    return writeStorage(JSON.stringify(this.merged()), this.store.key);
  }

  /** Designs brought in from elsewhere (the library picker): added to the running match, over what is there by name. */
  bring(entries: DesignEntry[]): void {
    this.load(entries, 'upload', true);
  }

  download(): void {
    const text = JSON.stringify(this.merged(), null, 2);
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
    const preview = this.plan(this.forServer(resolveDesigns(classified, () => true)));
    const saved = parsed.savedAt ? ` (saved ${new Date(parsed.savedAt).toLocaleString()})` : '';
    const { value, form } = await dialog(
      'Upload designs?',
      `<p>Replace your current designs and scripts with the ${parsed.classes.length} class(es) in <b>${esc(file.name)}</b>${saved}. <b>Merge into mine</b> adds or updates only those classes and leaves your other classes alone.</p>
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
    const entries = resolveDesigns(classified, (name) => mine.has(name));
    this.keepOutOfDeck(entries);
    this.load(entries, 'upload', value === 'merge');
  }

  /**
   * An uploaded file's out-of-deck designs are not sent to the match but belong in the saved set:
   * put them there now (a host that keeps the whole library gets them from the upload itself).
   */
  private keepOutOfDeck(entries: readonly DesignEntry[]): void {
    if (this.host.library || !this.canSave()) return;
    const out = entries.filter((e) => e.deck === false);
    if (!out.length) return;
    const stored = readLibrary(this.store, true) ?? new Library();
    for (const e of out) stored.put(e, false);
    writeLibrary(stored, this.store);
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
    if (value === 'reset') this.load(defaultDesigns(), 'reset');
  }

  /** Brings back the designs saved in this browser, asking about anything that diverged from this build. */
  private async restoreSession(): Promise<void> {
    const review = await reviewSavedDesigns((text, ok) => this.host.notify(text, ok), this.store);
    if (review.kind === 'none') {
      this.ready = true;
      this.scheduleSave();
      return;
    }
    if (review.kind === 'unreadable') {
      this.ready = true;
      return; // keep the unreadable copy until the next change overwrites it
    }
    const entries = this.forServer(review.entries);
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
    this.host.send({ t: 'loadDesigns', classes: this.forServer(classes), reason, merge });
  }

  /**
   * A short summary of what loading `entries` would change, compared with the
   * player's current classes (mirrors Simulation.loadDesigns). Empty if nothing.
   */
  private plan(entries: readonly DesignEntry[], quiet = false): string {
    const levelNames = new Set(this.state.blueprints.ownedBy(this.state.myId).filter((b) => b.origin === 'level').map((b) => b.name));
    const current = this.state.blueprints.ownedBy(this.state.myId).filter((b) => !b.retired && b.origin !== 'level');
    const byName = new Map(current.map((b) => [b.name, b]));
    const updated: string[] = [];
    const added: string[] = [];
    const retiredNow: string[] = [];
    const restored: string[] = [];
    const named = new Set(entries.map((e) => e.name));
    for (const e of entries) {
      // Not loaded in this mission (its own class has the name, or a part is not allowed): the server lists these as unavailable.
      if (levelNames.has(e.name) || (!e.retired && this.state.blueprints.forbiddenPart(this.state.myId, e.parts))) continue;
      const bp = byName.get(e.name);
      if (e.retired) {
        if (bp) retiredNow.push(e.name);
        continue;
      }
      if (!bp) {
        const old = this.state.blueprints.ownedBy(this.state.myId).find((b) => b.name === e.name);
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

  /**
   * A campaign match must not write the library (it holds fewer classes: limits, level classes);
   * it saves to its own campaign store. Anything else may save to its store.
   */
  private canSave(): boolean {
    return !(this.state.campaign && this.store.kind === 'library');
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    if (this.host.library || !this.canSave()) return;
    this.saveTimer = setTimeout(() => {
      if (!this.ready || this.state.spectating || !this.programsLoaded()) return;
      // Merged by name into what is stored: the match holds fewer designs than the store (deck, limits), and none may be lost.
      if (!writeStorage(JSON.stringify(this.merged()), this.store.key) && this.storageWorks) {
        this.storageWorks = false;
        this.host.notify('This browser won’t store your designs; use Download designs to keep a copy.', false);
      }
    }, SAVE_DELAY_MS);
  }
}
