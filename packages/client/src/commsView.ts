/*
 * NPC comms messages (the `comms` cue, see STYLE.md, "NPC comms and portraits"). `bottom` and `critical` lines go to the
 * Comms panel along the bottom of the playfield (`commsPanel.ts`); `modal` is a box of its own, centred over a dimmed
 * screen, that swallows keys until it is closed (click, Esc or Enter). A line's recording plays here (`commsVoice.ts`):
 * the newest line wins, so starting one stops the last. The server says when each line's turn starts and how long it
 * stays at most; the player can only close one sooner. Nothing here changes the game.
 * Reduce motion: no typing, no slide, no static animation; voices still play.
 */
import { VOICE_PAUSE_TICKS, type CommsEntry, type Cue } from '@wst/engine';
import { playBriefing, type BriefingPlayback } from './briefingPlayer';
import { CommsPanel } from './commsPanel';
import { readCommsLog } from './commsState';
import { CommsVoice } from './commsVoice';
import { musicPlayer } from './music';
import { PortraitBox, type PortraitUrl } from './portraitBox';
import { keyTags } from './keyTags';
import { commsKey, commsMs } from './scene';
import { sound } from './sound';

type CommsCue = Extract<Cue, { kind: 'comms' }>;

export interface CommsHost {
  tickRate(): number;
  portraitUrl: PortraitUrl;
  /** The simulation tick now. */
  tick(): number;
  /** The player opened the history. */
  historyOpened(): void;
}

/** The modal box: portrait, name, text and any help. */
class CommsBox {
  readonly el: HTMLDivElement;
  private readonly portrait: PortraitBox;
  private readonly name: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private readonly help: HTMLDivElement;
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
    this.help = document.createElement('div');
    this.help.className = 'comms-help';
    body.append(this.name, this.text, this.help);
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
    this.help.textContent = cue.help ? keyTags(cue.help) : '';
    this.help.hidden = !cue.help;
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
  private readonly panel: CommsPanel;
  private readonly voice = new CommsVoice({
    play: (tag, onEnd) => sound.speak(tag, onEnd),
    canPlay: (tag) => sound.canSpeak(tag),
    load: (tag) => sound.loadLine(tag),
    duck: (on) => {
      musicPlayer()?.duck(on);
      sound.duck(on);
    },
  });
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
    dock: HTMLElement,
    private readonly api: CommsHost,
  ) {
    this.panel = new CommsPanel(dock, {
      tickRate: () => api.tickRate(),
      portraitUrl: api.portraitUrl,
      historyOpened: () => api.historyOpened(),
      replay: (tag) => this.voice.speak(tag),
      dismissed: () => this.voice.stop(),
    });
    this.modal = new CommsBox('comms-box comms-dialog', api.portraitUrl, () => {
      this.voice.stop();
      this.closed();
    });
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
    host.append(this.backdrop);
  }

  /** True while a modal message is up (a cutscene's Esc must not skip the scene then). */
  get modalOpen(): boolean {
    return this.modal.open;
  }

  cue(cue: CommsCue): void {
    const entry: CommsEntry = {
      id: cue.id,
      tick: this.api.tick(),
      kind: 'line',
      speaker: cue.speaker,
      text: cue.text,
      ...(cue.help && { help: cue.help }),
      ...(cue.portrait && { portrait: cue.portrait }),
      ...(cue.voice && { voice: cue.voice }),
    };
    // A line that lost its turn: the history only, with no sound, and whatever is being said carries on.
    if (cue.silent) return this.panel.note({ ...entry, cut: true });
    const ms = commsMs(cue.ticks, this.api.tickRate());
    this.voice.stop();
    this.modal.hide();
    if (cue.mode === 'modal') {
      this.panel.interrupt();
      this.panel.note(entry, true);
      this.backdrop.hidden = false;
      window.removeEventListener('keydown', this.onKey, true);
      window.addEventListener('keydown', this.onKey, true);
      this.modal.show(cue, ms);
      this.modal.el.setAttribute('tabindex', '-1');
      this.modal.el.focus({ preventScroll: true });
    } else {
      this.closed();
      this.panel.say(entry, ms);
    }
    this.voice.speak(cue.voice, (VOICE_PAUSE_TICKS * 1000) / this.api.tickRate());
  }

  /** The `commsLog` of a client that joins: history only, no sound. */
  log(entries: unknown): void {
    this.panel.restore(readCommsLog(entries));
  }

  /** A cutscene's line, kept in the history. */
  said(id: number, speaker: string, text: string): void {
    this.panel.note({ id, tick: this.api.tick(), kind: 'line', speaker, text }, true);
  }

  /** A hint, kept because its banner goes. */
  hinted(id: number, text: string): void {
    this.panel.note({ id, tick: this.api.tick(), kind: 'hint', speaker: '', text }, true);
  }

  toggleHistory(): void {
    if (!this.modal.open) this.panel.toggleHistory();
  }

  closeHistory(): void {
    this.panel.closeHistory();
  }

  addButton(actions: HTMLElement): void {
    this.panel.addButton(actions);
  }

  /** A new connection: whatever was on show is gone (the server sends the message on show again). */
  reset(): void {
    this.voice.stop();
    this.panel.reset();
    this.modal.hide();
    this.closed();
  }

  private closed(): void {
    this.backdrop.hidden = true;
    window.removeEventListener('keydown', this.onKey, true);
  }
}
