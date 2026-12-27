/*
 * A mission's messages along the bottom of the playfield (STYLE.md, "NPC comms and portraits"). Three states: quiet (a
 * small tab with the count of unseen lines, and nothing at all before the first message), talking (a stack of small
 * toasts, portrait and words, newest at the bottom, each fading a few seconds after its line ends) and history (the full
 * panel: every message, scrolling, with its buttons). Resting the pointer on a toast, or clicking it, opens the full
 * panel: opened by hover it goes back when the pointer leaves, until it is clicked or focused. Nothing here takes clicks
 * outside itself or keys but Escape while focus is inside, and it never pauses the game. All text is set with textContent
 * (level files are not trusted). Timers exist only while a line is up. The logic is `commsState.ts`.
 */
import type { CommsEntry } from '@wst/engine';
import { playBriefing, type BriefingPlayback } from './briefingPlayer';
import { CommsHistory, HOVER_CLOSE_MS, HOVER_OPEN_MS, LINGER_MS, TOAST_MAX, cutsOff, missionTime, plainText, speakerColour } from './commsState';
import { controls } from './controls';
import { keyTags } from './keyTags';
import { PortraitBox, type PortraitUrl } from './portraitBox';
import { reduceMotion } from './settings';

export type PanelState = 'quiet' | 'talking' | 'history';

export interface PanelHost {
  tickRate(): number;
  portraitUrl: PortraitUrl;
  /** The history was opened by the player. */
  historyOpened(): void;
  /** The player asked to hear a line again. */
  replay(voice: string): void;
  /** The player skipped the line being said. */
  dismissed(): void;
}

/** The line being said (or just said). */
interface Current {
  readonly id: number;
  readonly start: number;
  readonly ms: number;
  over: boolean;
}

/** One small message on show. */
interface Toast {
  readonly id: number;
  readonly el: HTMLElement;
  readonly portrait: PortraitBox;
  readonly text: HTMLElement;
  /** Counts down to its fade, from when its line ended or was cut off. */
  timer: number;
}

const LEAVE_MS = 260;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

const button = (className: string, text: string, label: string, onClick: () => void): HTMLButtonElement => {
  const b = make('button', className, text);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.onclick = onClick;
  return b;
};

export class CommsPanel {
  readonly history = new CommsHistory();
  private state: PanelState = 'quiet';
  private readonly root = make('div', '');
  private readonly live = make('div', 'comms-live');
  private readonly tab: HTMLButtonElement;
  private readonly count = make('span', 'comms-count');
  private readonly panel = make('section', 'comms-panel');
  private readonly stack = make('div', 'comms-toasts');
  private readonly skip: HTMLButtonElement;
  private readonly close: HTMLButtonElement;
  private readonly logBox = make('div', 'comms-log');
  private readonly jump: HTMLButtonElement;
  private toasts: Toast[] = [];
  private readonly rows = new Map<number, HTMLElement>();
  private current: Current | undefined;
  private typing: BriefingPlayback | undefined;
  private lineTimer = 0;
  private hoverTimer = 0;
  /** The panel was opened by hovering only, so it goes when the pointer does. */
  private peeking = false;
  /** Closed under the pointer: hovering waits for the pointer to leave, or it would open again at once. */
  private hoverOff = false;

  constructor(
    host: HTMLElement,
    private readonly api: PanelHost,
  ) {
    this.root.id = 'comms';
    // The one live region for the line being said: the whole line at once, not each typed letter.
    this.live.setAttribute('aria-live', 'polite');
    this.tab = button('comms-tab', 'Comms', 'Open messages', () => this.openHistory());
    this.tab.append(this.count);
    this.tab.hidden = true;

    this.panel.setAttribute('aria-label', 'Comms');
    this.panel.hidden = true;
    const head = make('div', 'comms-head');
    this.skip = button('comms-skip', 'Skip', 'Skip the line being said', () => this.dismiss());
    this.skip.hidden = true;
    this.close = button('comms-close', '✕', 'Close messages', () => this.closeHistory());
    head.append(make('span', 'comms-title', 'Comms'), this.skip, this.close);

    this.stack.hidden = true;
    // The words are announced through the live region; the tab and the key open the panel from the keyboard.
    this.stack.setAttribute('aria-hidden', 'true');
    this.stack.onclick = () => this.openHistory();
    this.stack.addEventListener('pointermove', (ev) => this.hover(ev));
    this.stack.addEventListener('pointerleave', () => {
      this.hoverOff = false;
      this.stopHover();
    });

    this.logBox.setAttribute('role', 'log');
    this.logBox.setAttribute('aria-label', 'Messages so far');
    this.logBox.tabIndex = 0;
    this.logBox.onscroll = () => {
      if (this.atBottom()) this.jump.hidden = true;
    };
    this.jump = button('comms-jump', 'New message ↓', 'Go to the newest message', () => this.toBottom());
    this.jump.hidden = true;

    this.panel.append(head, this.logBox, this.jump);
    this.panel.addEventListener('keydown', (ev) => this.key(ev));
    this.panel.addEventListener('pointerenter', () => this.stopHover());
    this.panel.addEventListener('pointerdown', () => (this.peeking = false));
    this.panel.addEventListener('focusin', () => (this.peeking = false));
    this.panel.addEventListener('pointerleave', () => {
      if (!this.peeking) return;
      this.stopHover();
      this.hoverTimer = window.setTimeout(() => this.peeking && this.closeHistory(), HOVER_CLOSE_MS);
    });
    this.root.append(this.live, this.stack, this.tab, this.panel);
    host.append(this.root);
  }

  /** A line's turn has started: it gets a toast, cutting off the one still being said. `ms` is how long it lasts. */
  say(entry: CommsEntry, ms: number): void {
    this.cut();
    const { entry: held } = this.put(entry, true);
    this.stopLine();
    const current: Current = { id: held.id, start: performance.now(), ms, over: false };
    this.current = current;
    this.skip.hidden = false;
    this.hoverOff = false;
    const toast = this.addToast(held);
    if (this.state === 'quiet') this.setState('talking');
    this.typing = playBriefing(toast.text, [entry.text], { plain: true });
    // In history the log announces the new row itself.
    if (this.state === 'talking') this.live.textContent = [held.speaker && `${held.speaker}:`, plainText(held.text), held.help ? keyTags(held.help) : ''].filter(Boolean).join(' ');
    this.lineTimer = window.setTimeout(() => {
      current.over = true;
      this.skip.hidden = true;
      this.fadeLater(toast);
    }, ms);
  }

  /** A message that only goes into the history: a line that lost its turn, a hint, a cutscene or modal line. */
  note(entry: CommsEntry, seen = false): void {
    this.put(entry, seen || this.state !== 'quiet');
  }

  /** The history of a joining client: no sound, nothing slides up. */
  restore(entries: readonly CommsEntry[]): void {
    for (const e of entries) this.put(e, this.state === 'history');
  }

  /** The line being said is cut off (another takes over, here or in the modal box): it is marked, and the toasts go. */
  interrupt(): void {
    this.cut();
    this.stopLine();
    this.clearToasts();
    if (this.state === 'talking') this.setState('quiet');
  }

  toggleHistory(): void {
    if (this.state === 'history') this.closeHistory();
    else this.openHistory();
  }

  /** Opens the full panel. `peek`: by hovering, so it goes back when the pointer leaves. */
  openHistory(peek = false): void {
    this.stopHover();
    if (this.state === 'history') this.peeking &&= peek;
    if (this.state === 'history' || !this.history.entries.length) return;
    this.peeking = peek;
    this.history.markAllSeen();
    this.setState('history');
    this.toBottom();
    this.api.historyOpened();
  }

  /** Back to the toasts still on show, or to the tab. */
  closeHistory(): void {
    if (this.state !== 'history') return;
    this.stopHover();
    this.hoverOff = !this.peeking && this.panel.matches(':hover');
    // The panel is bigger than the toasts: a pointer that turns out not to be on them is free to hover again.
    if (this.hoverOff) window.addEventListener('pointermove', (ev) => this.stack.contains(ev.target as Node) || (this.hoverOff = false), { once: true, capture: true });
    this.peeking = false;
    this.setState(this.toasts.length ? 'talking' : 'quiet');
  }

  /** A new connection: nothing is being said any more. The history stays (the server sends it again, by id). */
  reset(): void {
    this.stopLine();
    this.stopHover();
    this.clearToasts();
    this.peeking = this.hoverOff = false;
    this.setState('quiet');
  }

  /** A button for an end screen that opens the history, when there is any. */
  addButton(actions: HTMLElement): void {
    if (!this.history.entries.length) return;
    const b = button('comms-open-end', 'Messages', 'Read the mission’s messages', () => this.toggleHistory());
    actions.append(b);
  }

  private cut(): void {
    const c = this.current;
    if (!c || c.over || !cutsOff(performance.now() - c.start, c.ms)) return;
    const e = this.history.markCut(c.id);
    if (e) this.redraw(e);
  }

  /** Ends the line being said, if any: its toast shows all its words and starts to count down. */
  private stopLine(): void {
    window.clearTimeout(this.lineTimer);
    this.typing?.stop();
    this.typing = undefined;
    const toast = this.toasts.find((t) => t.id === this.current?.id);
    if (toast) {
      toast.text.textContent = plainText(this.history.get(toast.id)?.text ?? '');
      toast.el.classList.add('past');
      if (!this.current?.over) this.fadeLater(toast);
    }
    this.current = undefined;
    this.skip.hidden = true;
    this.live.textContent = '';
  }

  /** The Skip button: the line stops, and stays in the history. */
  private dismiss(): void {
    this.api.dismissed();
    // The button goes away with the line, so the keyboard moves on to the next one.
    if (document.activeElement === this.skip) this.close.focus();
    this.stopLine();
  }

  private addToast(e: CommsEntry): Toast {
    const old = this.toasts.find((t) => t.id === e.id);
    if (old) this.removeToast(old); // sent again
    while (this.toasts.length >= TOAST_MAX) this.removeToast(this.toasts[0]);
    const el = make('div', 'comms-toast');
    const portrait = new PortraitBox(this.api.portraitUrl);
    const body = make('div', 'comms-body');
    const text = make('div', 'comms-text');
    if (e.speaker) {
      const name = make('div', 'comms-speaker', e.speaker);
      name.style.color = speakerColour(e.speaker);
      body.append(name);
    }
    body.append(text);
    if (e.help) body.append(make('div', 'comms-help', keyTags(e.help)));
    el.append(portrait.el, body);
    this.stack.append(el);
    portrait.show(e.portrait);
    const toast: Toast = { id: e.id, el, portrait, text, timer: 0 };
    this.toasts.push(toast);
    return toast;
  }

  private fadeLater(toast: Toast): void {
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => {
      if (reduceMotion() || this.state !== 'talking') return this.removeToast(toast);
      toast.el.classList.add('leaving');
      toast.timer = window.setTimeout(() => this.removeToast(toast), LEAVE_MS);
    }, LINGER_MS);
  }

  private removeToast(toast: Toast): void {
    window.clearTimeout(toast.timer);
    toast.portrait.hide();
    toast.el.remove();
    this.toasts = this.toasts.filter((t) => t !== toast);
    if (!this.toasts.length && this.state === 'talking' && (!this.current || this.current.over)) this.setState('quiet');
  }

  private clearToasts(): void {
    for (const t of [...this.toasts]) this.removeToast(t);
  }

  /** The pointer moved over the toasts. A toast turning up under a still pointer sends no move, and a drag is the map's. */
  private hover(ev: PointerEvent): void {
    if (ev.buttons || ev.pointerType === 'touch') return this.stopHover();
    if (this.hoverOff || this.hoverTimer) return;
    this.hoverTimer = window.setTimeout(() => this.openHistory(true), HOVER_OPEN_MS);
  }

  private stopHover(): void {
    window.clearTimeout(this.hoverTimer);
    this.hoverTimer = 0;
  }

  private key(ev: KeyboardEvent): void {
    // Enter and Space press the panel's own buttons; they are not for the game.
    if (ev.key === 'Enter' || ev.key === ' ') return ev.stopPropagation();
    if (ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopPropagation();
    (ev.target as HTMLElement | null)?.blur?.();
    this.closeHistory();
  }

  private setState(state: PanelState): void {
    this.state = state;
    if (state !== 'talking') this.stopHover();
    const history = state === 'history';
    this.panel.hidden = !history;
    this.stack.hidden = state !== 'talking';
    this.jump.hidden = true;
    const key = controls.keyLabel('commsLog');
    this.close.title = `Close messages${key ? ` (${key})` : ''}`;
    this.tab.title = `Open messages${key ? ` (${key})` : ''}`;
    this.updateTab();
  }

  private updateTab(): void {
    this.tab.hidden = this.state === 'history' || !this.history.entries.length;
    const n = this.history.unseenCount;
    this.count.textContent = n ? String(n) : '';
    this.count.hidden = !n;
    this.tab.setAttribute('aria-label', n ? `Open messages, ${n} not seen` : 'Open messages');
  }

  private put(entry: CommsEntry, seen: boolean): { entry: CommsEntry } {
    const follow = this.state === 'history' && this.atBottom();
    const added = this.history.add(entry, seen);
    if (added.added) {
      if (added.dropped) {
        this.rows.get(added.dropped.id)?.remove();
        this.rows.delete(added.dropped.id);
      }
      const row = this.row(added.entry);
      this.rows.set(added.entry.id, row);
      this.logBox.insertBefore(row, this.logBox.children[added.index] ?? null);
      if (follow) this.toBottom();
      else if (this.state === 'history') this.jump.hidden = false;
    }
    this.updateTab();
    return added;
  }

  private redraw(entry: CommsEntry): void {
    const old = this.rows.get(entry.id);
    if (!old) return;
    const row = this.row(entry);
    this.rows.set(entry.id, row);
    old.replaceWith(row);
  }

  private row(e: CommsEntry): HTMLElement {
    const row = make('div', `comms-row${e.kind === 'hint' ? ' hint' : ''}${e.cut ? ' cut' : ''}`);
    const head = make('div', 'comms-row-head');
    const who = make('span', 'comms-who', e.kind === 'hint' ? 'Hint' : e.speaker);
    if (e.kind === 'line') who.style.color = speakerColour(e.speaker);
    head.append(make('span', 'comms-time', missionTime(e.tick, this.api.tickRate())), who);
    if (e.cut) head.append(cutMark());
    if (e.voice) {
      const voice = e.voice;
      head.append(button('comms-replay', '▶', 'Play this line again', () => this.api.replay(voice)));
    }
    row.append(head, make('div', 'comms-row-text', e.kind === 'hint' ? keyTags(e.text) : plainText(e.text)));
    if (e.help) row.append(make('div', 'comms-help', keyTags(e.help)));
    return row;
  }

  private atBottom(): boolean {
    return this.logBox.scrollHeight - this.logBox.scrollTop - this.logBox.clientHeight < 8;
  }

  private toBottom(): void {
    this.logBox.scrollTop = this.logBox.scrollHeight;
    this.jump.hidden = true;
  }
}

/** The mark on a line that was cut off or never spoken, with words for a screen reader. */
function cutMark(): HTMLElement {
  const mark = make('span', 'comms-cut');
  mark.title = 'Cut off before it was all said';
  const sign = make('span', '', '✂');
  sign.setAttribute('aria-hidden', 'true');
  mark.append(sign, make('span', 'sr-only', 'cut off'));
  return mark;
}
