/*
 * NPC comms messages (the `comms` cue, see STYLE.md, "NPC comms and portraits"): a portrait (or the CRT static), the speaker's name and
 * text typed out with the briefing annotation (`[wait]`, `[play]`). Two modes: a BOTTOM box over the playfield that never takes the
 * game's input, and a MODAL box centred over a dimmed screen that swallows keys until it is closed (click, Esc or Enter). The server
 * serialises messages and sets how long each stays at most; the player can only close one sooner. Nothing here changes the game.
 * Timers exist only while a message is up (the close timer and the briefing player's typing; the static's own).
 * Reduce motion: no typing, no slide, no static animation.
 */
import type { Cue } from '@wst/engine';
import { playBriefing, type BriefingPlayback } from './briefingPlayer';
import { commsKey, commsMs } from './scene';
import type { PortraitUrl } from './portraitBox';
import { PortraitBox } from './portraitBox';

type CommsCue = Extract<Cue, { kind: 'comms' }>;

export interface CommsHost {
  tickRate(): number;
  portraitUrl: PortraitUrl;
}

/** One comms box: portrait, name and text. Used for both modes (and by the editor preview). */
class CommsBox {
  readonly el: HTMLDivElement;
  private readonly portrait: PortraitBox;
  private readonly name: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private playing: BriefingPlayback | undefined;
  private done = false;
  private timer = 0;

  constructor(
    className: string,
    portraitUrl: PortraitUrl,
    private readonly onClose: () => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = className;
    this.el.hidden = true;
    this.portrait = new PortraitBox(portraitUrl);
    const body = document.createElement('div');
    body.className = 'comms-body';
    this.name = document.createElement('div');
    this.name.className = 'comms-speaker';
    this.text = document.createElement('div');
    this.text.className = 'comms-text';
    this.text.setAttribute('role', 'status');
    this.text.setAttribute('aria-live', 'polite');
    body.append(this.name, this.text);
    this.el.append(this.portrait.el, body);
    this.el.title = 'Click to show the whole message, then to close it';
    this.el.onclick = () => this.advance();
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  show(cue: CommsCue, ms: number): void {
    this.hide();
    this.name.textContent = cue.speaker;
    this.name.hidden = !cue.speaker;
    this.portrait.show(cue.portrait);
    this.el.hidden = false;
    this.done = false;
    this.el.classList.remove('shown');
    void this.el.offsetWidth;
    this.el.classList.add('shown');
    this.playing = playBriefing(this.text, [cue.text], { plain: true, onDone: () => (this.done = true) });
    this.timer = window.setTimeout(() => this.close(), ms);
  }

  /** A click: the whole message first, then close. */
  advance(): void {
    if (!this.done && this.playing) this.playing.skip();
    else this.close();
  }

  close(): void {
    if (!this.open) return;
    this.hide();
    this.onClose();
  }

  hide(): void {
    window.clearTimeout(this.timer);
    this.playing?.stop();
    this.playing = undefined;
    this.portrait.hide();
    this.el.hidden = true;
    this.el.classList.remove('shown');
    this.text.replaceChildren();
  }
}

export class CommsView {
  private readonly bottom: CommsBox;
  private readonly modal: CommsBox;
  private readonly backdrop: HTMLDivElement;
  private readonly onKey = (ev: KeyboardEvent): void => {
    const what = commsKey(ev.key, { ctrl: ev.ctrlKey, meta: ev.metaKey, alt: ev.altKey });
    if (what === 'pass') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    if (what === 'close') this.modal.close();
  };

  constructor(
    host: HTMLElement,
    private readonly api: CommsHost,
  ) {
    this.bottom = new CommsBox('comms-box comms-bottom', api.portraitUrl, () => undefined);
    this.bottom.el.id = 'comms-bottom';
    this.bottom.el.setAttribute('role', 'region');
    this.bottom.el.setAttribute('aria-label', 'Message');
    this.modal = new CommsBox('comms-box comms-dialog', api.portraitUrl, () => this.closed());
    this.modal.el.setAttribute('role', 'dialog');
    this.modal.el.setAttribute('aria-modal', 'true');
    this.modal.el.setAttribute('aria-label', 'Message');
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'comms-modal';
    this.backdrop.hidden = true;
    this.backdrop.onclick = (ev) => {
      if (ev.target === this.backdrop) this.modal.advance();
    };
    this.backdrop.append(this.modal.el);
    host.append(this.bottom.el, this.backdrop);
  }

  /** True while a modal message is up (a cutscene's Esc must not skip the scene then). */
  get modalOpen(): boolean {
    return this.modal.open;
  }

  cue(cue: CommsCue): void {
    const ms = commsMs(cue.ticks, this.api.tickRate());
    if (cue.mode === 'modal') {
      this.bottom.hide();
      this.backdrop.hidden = false;
      window.removeEventListener('keydown', this.onKey, true);
      window.addEventListener('keydown', this.onKey, true);
      this.modal.show(cue, ms);
      this.modal.el.setAttribute('tabindex', '-1');
      this.modal.el.focus({ preventScroll: true });
    } else {
      this.bottom.show(cue, ms);
    }
  }

  /** A new connection: whatever was on show is gone (the server sends the message on show again). */
  reset(): void {
    this.bottom.hide();
    this.modal.hide();
    this.closed();
  }

  private closed(): void {
    this.backdrop.hidden = true;
    window.removeEventListener('keydown', this.onKey, true);
  }
}
