import { allowedByLimits, LIBRARY_STORE, setDeck, storedEntries, type PartLimits } from './designStores';
import { dialog, esc, type DesignStore } from './designs';
import type { DesignEntry } from '@wst/engine';

/*
 * The screens for the design stores (EDITOR_PLAN M3c; see STYLE.md "Library, deck and campaign designs"):
 * the library and deck panel of the main-menu Designer, the picker that brings designs from the library into
 * a campaign, and the campaign panel (save to the library, parking). The data rules are in `designStores.ts`;
 * this file only asks the player and shows the result. Nothing here runs timers or animates.
 */

/** A small modal with live content; `build` fills it and may call `close`. Escape closes it. */
function modal(title: string, build: (body: HTMLElement, close: () => void) => void): void {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2><div class="modal-body"></div><div class="modal-actions"><button class="primary" data-role="done">Done</button></div></div>`;
  const close = () => {
    back.remove();
    window.removeEventListener('keydown', onKey, true);
  };
  const onKey = (ev: KeyboardEvent) => {
    ev.stopPropagation(); // keep game hotkeys out while the panel is up
    if (ev.key === 'Escape') close();
  };
  back.querySelector<HTMLButtonElement>('[data-role="done"]')!.onclick = close;
  window.addEventListener('keydown', onKey, true);
  document.body.appendChild(back);
  build(back.querySelector<HTMLElement>('.modal-body')!, close);
}

/**
 * The main-menu Designer's library and deck, side by side. The library holds every design; the deck is the
 * part taken into multiplayer and skirmish matches. A design out of the deck is kept, never deleted or retired.
 * Move with the buttons, by dragging, or tick several first.
 */
export function openDeckPanel(onChange?: () => void): void {
  modal('Library and deck', (body) => {
    body.innerHTML = `<p class="muted">Your library holds every design you have. Your deck is the part of it taken into multiplayer and skirmish matches. A design left out of the deck is kept, not retired or deleted. Tick designs, press a button, or drag them across.</p>
      <div class="deck-cols">
        <section class="deck-col" data-side="library"><h3>Library only <small data-role="n-library"></small></h3><div class="deck-list" data-role="library"></div><button data-role="to-deck">Add selected to deck →</button></section>
        <section class="deck-col" data-side="deck"><h3>Deck <small data-role="n-deck"></small></h3><div class="deck-list" data-role="deck"></div><button data-role="to-library">← Remove selected from deck</button></section>
      </div><p class="muted" data-role="note" role="status"></p>`;
    const q = <T extends HTMLElement>(role: string) => body.querySelector<T>(`[data-role="${role}"]`)!;
    const selected = new Set<string>();
    const render = () => {
      const all = storedEntries(LIBRARY_STORE).filter((e) => !e.levelClass);
      for (const side of ['library', 'deck'] as const) {
        const list = all.filter((e) => (e.deck !== false) === (side === 'deck'));
        q(`n-${side}`).textContent = `(${list.length})`;
        const box = q(side);
        box.innerHTML = list.length
          ? ''
          : `<div class="muted deck-empty">${side === 'deck' ? 'Nothing in the deck: matches start with only the default classes.' : 'Everything is in the deck.'}</div>`;
        for (const e of list) {
          const row = document.createElement('label');
          row.className = `deck-row${e.retired ? ' retired' : ''}`;
          row.draggable = true;
          const checked = selected.has(e.name) ? ' checked' : '';
          row.innerHTML = `<input type="checkbox"${checked}><span><b>${esc(e.name)}</b>${e.retired ? ' <small class="muted">retired</small>' : ''}</span>`;
          row.querySelector('input')!.onchange = (ev) => ((ev.target as HTMLInputElement).checked ? selected.add(e.name) : selected.delete(e.name));
          row.ondragstart = (ev) => ev.dataTransfer?.setData('text/plain', JSON.stringify(selected.has(e.name) ? [...selected] : [e.name]));
          box.appendChild(row);
        }
      }
    };
    const move = (names: readonly string[], inDeck: boolean) => {
      const names2 = names.filter((n) => typeof n === 'string');
      if (!names2.length) {
        q('note').textContent = 'Tick the designs to move first.';
        return;
      }
      const result = setDeck(LIBRARY_STORE, names2, inDeck);
      q('note').textContent = result.ok ? `${names2.length} design(s) ${inDeck ? 'added to the deck' : 'taken out of the deck (still in your library)'}.` : result.message;
      for (const n of names2) selected.delete(n);
      render();
      onChange?.();
    };
    q<HTMLButtonElement>('to-deck').onclick = () => move([...selected].filter((n) => !isInDeck(n)), true);
    q<HTMLButtonElement>('to-library').onclick = () => move([...selected].filter(isInDeck), false);
    for (const side of ['library', 'deck'] as const) {
      const col = body.querySelector<HTMLElement>(`.deck-col[data-side="${side}"]`)!;
      col.ondragover = (ev) => ev.preventDefault();
      col.ondrop = (ev) => {
        ev.preventDefault();
        try {
          const names: unknown = JSON.parse(ev.dataTransfer?.getData('text/plain') ?? '[]');
          if (Array.isArray(names)) move(names.filter((n): n is string => typeof n === 'string'), side === 'deck');
        } catch {
          // not ours
        }
      };
    }
    const isInDeck = (name: string) => storedEntries(LIBRARY_STORE).find((e) => e.name === name)?.deck !== false;
    render();
  });
}

export interface LibraryPick {
  /** Names to copy into the campaign. */
  readonly names: readonly string[];
  /** Names whose campaign version the player agreed to replace. */
  readonly replace: ReadonlySet<string>;
}

/**
 * Lists the library with each design marked as allowed by the mission's limits or not, and asks which to copy into a
 * campaign. A design the campaign already has under that name, with different contents, is marked and starts unticked:
 * it is only replaced when the player ticks it. Resolves undefined on cancel.
 */
export async function pickFromLibrary(limits: PartLimits | undefined, campaign: readonly DesignEntry[], title = 'Bring designs from my library'): Promise<LibraryPick | undefined> {
  const library = storedEntries(LIBRARY_STORE).filter((e) => !e.levelClass && !e.retired);
  if (!library.length) {
    await dialog(title, '<p>Your library has no designs to bring yet.</p>', [{ label: 'OK', value: 'ok', kind: 'primary' }]);
    return undefined;
  }
  const there = new Map(campaign.filter((e) => !e.levelClass).map((e) => [e.name, e]));
  const same = (a: DesignEntry, b: DesignEntry) => JSON.stringify([a.parts, a.program.trim(), a.retired === true]) === JSON.stringify([b.parts, b.program.trim(), b.retired === true]);
  const rows = library
    .map((e, i) => {
      const ok = allowedByLimits(e, limits);
      const held = there.get(e.name);
      const clash = held && !same(held, e);
      const note = [
        ok ? '<span class="deck-ok">allowed in this mission</span>' : '<span class="deck-no">not allowed by this mission’s limits (it will be parked)</span>',
        held ? (clash ? '<span class="deck-no">the campaign already has a different one: ticking replaces it</span>' : '<span class="muted">already in the campaign</span>') : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return `<label class="deck-row"><input type="checkbox" data-i="${i}"${ok && !held ? ' checked' : ''}${held && !clash ? ' disabled' : ''}><span><b>${esc(e.name)}</b><br><small>${note}</small></span></label>`;
    })
    .join('');
  const { value, form } = await dialog(
    title,
    `<p class="muted">Bringing a design copies it into this campaign; your library keeps its own. Designs the mission's limits do not allow are marked: they can still be brought, and wait in the campaign until a mission allows them.</p><div class="deck-list">${rows}</div>`,
    [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Bring selected', value: 'bring', kind: 'primary' },
    ],
  );
  if (value !== 'bring') return undefined;
  const names: string[] = [];
  const replace = new Set<string>();
  form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-i]').forEach((box) => {
    if (!box.checked || box.disabled) return;
    const e = library[Number(box.dataset.i)];
    names.push(e.name);
    const held = there.get(e.name);
    if (held && !same(held, e)) replace.add(e.name);
  });
  return { names, replace };
}

/** Whether a design the player asked to save to the library clashes with a different one of that name: replace it, keep both, or give up. */
async function askClash(name: string): Promise<'replace' | 'rename' | 'cancel'> {
  const { value } = await dialog(
    'A design with that name is already in your library',
    `<p>Your library already has a different design called <b>${esc(name)}</b>. Nothing is overwritten unless you say so.</p>`,
    [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Keep both (save under a new name)', value: 'rename' },
      { label: 'Replace the library one', value: 'replace', kind: 'danger' },
    ],
  );
  return value === 'replace' || value === 'rename' ? value : 'cancel';
}

/** A name for a second copy that the library does not have yet. */
function freeName(name: string): string {
  const taken = new Set(storedEntries(LIBRARY_STORE).map((e) => e.name));
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' (campaign)' : ` (campaign ${n})`;
    const candidate = `${name.slice(0, 24 - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * "Save to my library" for one class of the open match (the player's own, mission classes they were given included).
 * Returns the message to show.
 */
export async function saveToLibrary(designs: DesignStore, blueprint: number): Promise<{ text: string; ok: boolean }> {
  let out = designs.copyToLibrary(blueprint);
  if (out === 'clash') {
    const name = designs.entryOf(blueprint)!.name;
    const choice = await askClash(name);
    if (choice === 'cancel') return { text: 'Not saved to your library.', ok: true };
    out = designs.copyToLibrary(blueprint, choice === 'replace', choice === 'rename' ? freeName(name) : undefined);
  }
  if (out === 'saved') return { text: 'Saved a copy to your library (it is not in your multiplayer deck until you add it there).', ok: true };
  return { text: typeof out === 'object' ? out.problem : 'Not saved.', ok: false };
}

/** "Move to my library" for a parked campaign design. */
export async function moveToLibrary(designs: DesignStore, name: string): Promise<{ text: string; ok: boolean }> {
  let out = designs.moveToLibrary(name);
  if (out === 'clash') {
    const choice = await askClash(name);
    if (choice === 'cancel') return { text: 'Left in the campaign.', ok: true };
    out = designs.moveToLibrary(name, choice === 'replace', choice === 'rename' ? freeName(name) : undefined);
  }
  if (out === 'moved') return { text: `${name} is now in your library, out of this campaign.`, ok: true };
  return { text: typeof out === 'object' ? out.problem : 'Not moved.', ok: false };
}

/**
 * The in-mission campaign designs panel: save classes to the library, move parked designs there, and bring more
 * from the library. `onResult` shows a message in the Designer's status line.
 */
export function openCampaignDesigns(designs: DesignStore, ownClasses: () => { id: number; name: string; level: boolean }[], limits: () => PartLimits | undefined): void {
  modal('Campaign designs', (body) => {
    const render = () => {
      const own = ownClasses();
      const parked = designs.parked();
      body.innerHTML = `<p class="muted">Designs you make in this mission are saved for this campaign, and are there in its later missions. Nothing goes to your library unless you save it there.</p>
        <h3>Your classes in this mission</h3>
        <div class="deck-list">${own.map((c) => `<div class="deck-row"><span><b>${esc(c.name)}</b>${c.level ? ' <small class="level-badge">Mission</small>' : ''}</span><button data-save="${c.id}">Save to my library</button></div>`).join('') || '<div class="muted deck-empty">No classes.</div>'}</div>
        <h3>Not available in this mission</h3>
        <div class="deck-list">${parked.map((n, i) => `<div class="deck-row"><span><b>${esc(n)}</b></span><button data-park="${i}">Move to my library</button></div>`).join('') || '<div class="muted deck-empty">Every design of this campaign can be used here.</div>'}</div>
        <p><button data-role="bring">Bring designs from my library…</button></p>
        <p class="muted" data-role="note" role="status"></p>`;
      const note = body.querySelector<HTMLElement>('[data-role="note"]')!;
      const say = (r: { text: string; ok: boolean }) => (note.textContent = r.text);
      body.querySelectorAll<HTMLButtonElement>('button[data-save]').forEach((b) => (b.onclick = () => void saveToLibrary(designs, Number(b.dataset.save)).then(say)));
      body.querySelectorAll<HTMLButtonElement>('button[data-park]').forEach(
        (b) =>
          (b.onclick = () =>
            void moveToLibrary(designs, parked[Number(b.dataset.park)]).then((r) => {
              render();
              body.querySelector<HTMLElement>('[data-role="note"]')!.textContent = r.text;
            })),
      );
      body.querySelector<HTMLButtonElement>('[data-role="bring"]')!.onclick = () =>
        void pickFromLibrary(limits(), designs.stored()).then((pick) => {
          if (!pick) return;
          const library = storedEntries(LIBRARY_STORE).filter((e) => pick.names.includes(e.name));
          const r = designs.bringFromLibrary(library, pick.replace);
          render();
          body.querySelector<HTMLElement>('[data-role="note"]')!.textContent = `Brought ${r.copied.length} design(s) into this campaign.`;
        });
    };
    render();
  });
}
