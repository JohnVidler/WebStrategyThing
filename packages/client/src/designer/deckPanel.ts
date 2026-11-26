import { esc } from './shared';
import { dragNames, deckCounts, deckWarning, namesToMove, pruneSelected, rangeSelected, toggleSelected, type DeckDesign } from './deckLogic';

/**
 * The library and deck screen of the main-menu Designer: the player's designs in two groups, "In my
 * deck" and "Library only", with three ways to move a design between them (the button on its card,
 * ticked cards plus the bulk buttons, and dragging). Everything that is not DOM is in `deckLogic.ts`.
 *
 * ClassLibrary owns the cards. Each render it calls `begin()`, passes every card through `wrapCard()`
 * and hands the two groups' contents to `element()`.
 */

/** What the Designer's host supplies to turn the deck screen on (offline Designer only). */
export interface DeckActions {
  /** True if the design is in the deck. */
  inDeck(name: string): boolean;
  /** Moves designs in or out of the deck and saves. A design out of the deck is kept, not retired. */
  setDeck(names: readonly string[], on: boolean): void;
}

const DRAG_TYPE = 'application/x-wst-designs';

export class DeckPanel {
  private selected = new Set<string>();
  private anchor: string | undefined;
  private designs: readonly DeckDesign[] = [];
  /** Names in the order shown, for Shift-click ranges (both groups, top to bottom). */
  private order: string[] = [];
  private focusKey: string | undefined;
  private pendingFocus: HTMLElement | undefined;

  constructor(
    private readonly deck: DeckActions,
    /** Redraw the library (after a move or a selection change). */
    private readonly onChange: () => void,
  ) {}

  /** Start of a render: every design the player has (not just those shown) and the cards to come. */
  begin(designs: readonly DeckDesign[]): void {
    this.designs = designs;
    this.selected = pruneSelected(this.selected, designs);
    if (this.anchor && !this.selected.has(this.anchor)) this.anchor = undefined;
    this.order = [];
    this.pendingFocus = undefined;
  }

  /** Moves designs (only those that would change) and redraws. */
  move(names: Iterable<string>, toDeck: boolean, focusName?: string): void {
    const list = namesToMove(names, this.designs, toDeck);
    if (!list.length) return;
    for (const n of list) this.selected.delete(n);
    if (focusName) this.focusKey = `${focusName}|toggle`;
    this.deck.setDeck(list, toDeck);
    this.onChange();
  }

  /** Wraps a class card in its row: tick box, the card, the tick box and the move button, a starter tag; draggable. */
  wrapCard(card: HTMLElement, d: DeckDesign): HTMLElement {
    this.order.push(d.name);
    const row = document.createElement('div');
    const isSel = this.selected.has(d.name);
    row.className = `deck-item${isSel ? ' selected' : ''}`;
    row.draggable = true;
    row.dataset.name = d.name;

    const tick = document.createElement('input');
    tick.type = 'checkbox';
    tick.className = 'deck-tick';
    tick.checked = isSel;
    tick.setAttribute('aria-label', `Select ${d.name}`);
    tick.onchange = () => {
      this.selected = toggleSelected(this.selected, d.name);
      this.anchor = d.name;
      this.focusKey = `${d.name}|tick`;
      this.onChange();
    };

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'deck-move';
    toggle.textContent = d.deck ? 'Take out of deck' : 'Add to deck';
    toggle.title = d.deck ? `Keep ${d.name} in your library but do not take it into matches` : `Take ${d.name} into matches`;
    toggle.onclick = () => this.move([d.name], !d.deck, d.name);

    const meta = document.createElement('div');
    meta.className = 'deck-actions';
    meta.appendChild(tick);
    if (d.starter) {
      const tag = document.createElement('small');
      tag.className = 'deck-tag';
      tag.textContent = 'starter';
      tag.title = 'One of the classes every player starts with';
      meta.appendChild(tag);
    }
    meta.append(toggle);
    row.append(card, meta);

    // Ctrl/Cmd-click toggles and Shift-click selects a range, instead of opening the design.
    row.addEventListener(
      'click',
      (ev) => {
        if (!(ev.target instanceof Node) || !card.contains(ev.target)) return;
        if (!(ev.ctrlKey || ev.metaKey || ev.shiftKey)) return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        this.selected = ev.shiftKey ? rangeSelected(this.selected, this.order, this.anchor, d.name) : toggleSelected(this.selected, d.name);
        this.anchor = d.name;
        this.onChange();
      },
      true,
    );
    row.addEventListener('dragstart', (ev) => {
      const names = dragNames(this.selected, d.name);
      ev.dataTransfer?.setData(DRAG_TYPE, JSON.stringify(names));
      ev.dataTransfer?.setData('text/plain', names.join(', '));
      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
    });

    const key = this.focusKey;
    if (key === `${d.name}|tick`) this.pendingFocus = tick;
    else if (key === `${d.name}|toggle`) this.pendingFocus = toggle;
    return row;
  }

  /** The two groups side by side (stacked on a narrow screen), with the explanation, warning and bulk buttons. */
  element(inDeck: HTMLElement[], libraryOnly: HTMLElement[]): HTMLElement {
    const counts = deckCounts(this.designs);
    const warn = deckWarning(this.designs);
    const root = document.createElement('div');
    root.className = 'deck-panel';
    const n = this.selected.size;
    root.innerHTML = `
      <p class="deck-intro">The deck is what you take into multiplayer and skirmish matches. The library keeps every design you have, and a design left out of the deck is kept safe, just not taken along. Starter classes can be left out too. Tick designs (or Ctrl-click, Shift-click for a range) and use the buttons, or drag them between the groups.</p>
      <div class="deck-warning" role="status"${warn ? '' : ' hidden'}>${warn ? esc(warn) : ''}</div>
      ${counts.startersOut ? `<p class="deck-note">${counts.startersOut === 1 ? 'A starter class is' : `${counts.startersOut} starter classes are`} out of your deck, so you will not start matches with ${counts.startersOut === 1 ? 'it' : 'them'}.</p>` : ''}
      <div class="deck-bar">
        <span class="deck-count" aria-live="polite">${n} selected</span>
        <button type="button" data-bulk="out"${n ? '' : ' disabled'}>Take selected out of deck</button>
        <button type="button" data-bulk="in"${n ? '' : ' disabled'}>Add selected to deck</button>
        <button type="button" data-bulk="clear"${n ? '' : ' disabled'}>Clear selection</button>
      </div>
      <div class="deck-groups"></div>`;
    const bulk = (role: string) => root.querySelector<HTMLButtonElement>(`[data-bulk="${role}"]`)!;
    bulk('out').onclick = () => this.move(this.selected, false);
    bulk('in').onclick = () => this.move(this.selected, true);
    bulk('clear').onclick = () => {
      this.selected = new Set();
      this.anchor = undefined;
      this.onChange();
    };
    const groups = root.querySelector('.deck-groups')!;
    groups.append(this.group('In my deck', true, counts.inDeck, inDeck), this.group('Library only', false, counts.libraryOnly, libraryOnly));
    const focus = this.pendingFocus;
    this.pendingFocus = undefined;
    this.focusKey = undefined;
    if (focus) queueMicrotask(() => focus.focus());
    return root;
  }

  private group(title: string, toDeck: boolean, count: number, content: HTMLElement[]): HTMLElement {
    const section = document.createElement('section');
    section.className = 'deck-group';
    section.dataset.deck = String(toDeck);
    section.innerHTML = `<h3>${title} · ${count}</h3>`;
    const drop = document.createElement('div');
    drop.className = 'deck-drop';
    drop.setAttribute('aria-label', `${title}: drop designs here`);
    if (!content.length) {
      const empty = document.createElement('div');
      empty.className = 'palette-note';
      empty.textContent = toDeck ? 'Nothing here. Drag designs in, or use Add to deck.' : 'Nothing here. Designs you take out of the deck are kept here.';
      drop.appendChild(empty);
    }
    drop.append(...content);
    drop.addEventListener('dragover', (ev) => {
      if (!ev.dataTransfer?.types.includes(DRAG_TYPE)) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      drop.classList.add('over');
    });
    drop.addEventListener('dragleave', (ev) => {
      if (ev.relatedTarget instanceof Node && drop.contains(ev.relatedTarget)) return;
      drop.classList.remove('over');
    });
    drop.addEventListener('drop', (ev) => {
      drop.classList.remove('over');
      const raw = ev.dataTransfer?.getData(DRAG_TYPE);
      if (!raw) return;
      ev.preventDefault();
      let names: unknown;
      try {
        names = JSON.parse(raw);
      } catch {
        return;
      }
      if (Array.isArray(names)) this.move(names.filter((n): n is string => typeof n === 'string'), toDeck);
    });
    section.appendChild(drop);
    return section;
  }
}
