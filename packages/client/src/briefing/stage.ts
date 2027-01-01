/**
 * The briefing room's interface: screens, panels and the dialog box, laid over a room (`roomScene.ts`). Every part is an
 * ordinary element with a place on a 1920 x 1080 stage that is scaled to fit the window, so a storyline can move, add or
 * remove any of them as it plays. See STYLE.md, "Briefing rooms".
 */
import './briefing.css';
import { playBriefing, type BriefingPlayback } from '../briefingPlayer';
import { speakerColour } from '../commsState';
import { PortraitBox, type PortraitUrl } from '../portraitBox';
import { reduceMotion } from '../settings';
import { LAYOUTS, type Layout, type LayoutName, type Place } from './layouts';
import { RoomScene } from './roomScene';

const STAGE_W = 1920;
const STAGE_H = 1080;

const make = (className: string, ...children: (Node | string)[]): HTMLDivElement => {
  const el = document.createElement('div');
  el.className = className;
  el.append(...children);
  return el;
};
function put(el: HTMLElement, { x, y, w, h, yaw = 0, roll = 0, arm = false }: Place): void {
  for (const [name, value] of Object.entries({ x: `${x}px`, y: `${y}px`, w: `${w}px`, h: `${h}px`, yaw: `${yaw}deg`, roll: `${roll}deg` })) el.style.setProperty(`--${name}`, value);
  el.classList.toggle('hung', arm);
}

interface Screen {
  readonly el: HTMLElement;
  readonly picture: PortraitBox;
}

export class BriefingStage {
  readonly el: HTMLElement;
  /** Seconds the room has been shown; a review page may set it. */
  seconds = 0;
  speed = 1;
  /** The picture of the room. */
  readonly view = document.createElement('canvas');
  private readonly stage = make('brief-stage');
  private readonly name = make('comms-speaker');
  private readonly words = make('comms-text');
  private readonly dialog = make('part comms-box');
  private readonly screens = new Map<string, Screen>();
  private readonly panels = new Map<string, HTMLElement>();
  private readonly fit = new ResizeObserver(() => this.resize());
  private scene?: RoomScene;
  private talk?: BriefingPlayback;
  private frame = 0;
  private last = 0;
  private closed = false;
  readonly layout: Layout;

  constructor(layout: LayoutName, private readonly url: PortraitUrl = () => undefined) {
    this.layout = LAYOUTS[layout];
    this.view.className = 'brief-view';
    this.view.width = STAGE_W;
    this.view.height = STAGE_H;
    this.dialog.setAttribute('role', 'log');
    this.dialog.title = 'Click to skip the typing';
    this.dialog.onclick = () => this.skip();
    this.dialog.append(make('comms-body', this.name, this.words));
    put(this.dialog, this.layout.dialog);
    this.stage.append(this.dialog);
    this.el = make('brief-room', this.view, this.stage);
    this.el.dataset.room = this.layout.room;
    this.fit.observe(this.el);
  }

  /** Brings the room up. Without WebGL2, or if it fails, the interface stands on a plain dark ground. */
  async open(): Promise<void> {
    // As sharp as the screen, within reason. The ring's sunlight is worked out for every pixel, so it stays at its picture's own size.
    const sharp = Math.max(1, Math.min(1.5, (this.el.clientWidth * devicePixelRatio) / STAGE_W));
    if (this.layout.room === 'bay') [this.view.width, this.view.height] = [Math.round(STAGE_W * sharp), Math.round(STAGE_H * sharp)];
    try {
      this.scene = await RoomScene.open(this.view, this.layout.room);
    } catch (err) {
      console.warn('The briefing room could not be drawn:', err);
    }
    if (this.closed) return this.scene?.close();
    this.draw();
  }

  /** Keeps the room moving. A room with no windows, or with Reduce motion on, is drawn once. */
  play(): void {
    cancelAnimationFrame(this.frame);
    this.last = 0;
    const step = (now: number): void => {
      if (this.last) this.seconds += (Math.min(100, now - this.last) / 1000) * this.speed;
      this.last = now;
      this.draw();
      if (!reduceMotion() && this.layout.room !== 'command') this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }
  pause(): void {
    cancelAnimationFrame(this.frame);
  }
  draw(): void {
    this.scene?.draw(this.seconds, reduceMotion());
  }

  /** Adds a speaker's screen, or moves the one they have. An empty `label` leaves their name off it. `swing` brings a new one down from the ceiling. */
  screen(speaker: string, place: Place, { portrait, label = speaker, note = '', swing = false }: { portrait?: string; label?: string; note?: string; swing?: boolean } = {}): void {
    const held = this.screens.get(speaker);
    if (held) return put(held.el, place);
    const picture = new PortraitBox(this.url), small = document.createElement('small');
    small.textContent = note;
    const el = make('part cast', make('arm'), make('glass', picture.el, ...(label ? [make('tag', label, small)] : [])), make('frame'), make('speaking'));
    el.style.setProperty('--speaker', speakerColour(speaker));
    put(el, place);
    if (swing && !reduceMotion()) el.classList.add('swing');
    this.stage.append(el);
    this.screens.set(speaker, { el, picture });
    picture.show(portrait);
  }
  removeScreen(speaker: string): void {
    const held = this.screens.get(speaker);
    held?.picture.hide();
    held?.el.remove();
    this.screens.delete(speaker);
  }

  /** Adds a framed panel holding `content` (objectives, buttons, a map), or moves it. */
  panel(id: string, place: Place, ...content: Node[]): HTMLElement {
    let el = this.panels.get(id);
    if (!el) {
      this.panels.set(id, (el = make('part panel', make('arm'), make('glass'), make('frame'))));
      this.stage.append(el);
    }
    put(el, place);
    if (content.length) el.querySelector('.glass')!.replaceChildren(...content);
    return el;
  }
  /** Adds something that is neither a screen nor a panel; its own styles place it on the stage. */
  add(el: HTMLElement): void {
    this.stage.append(el);
  }
  moveDialog(place: Place): void {
    put(this.dialog, place);
  }

  /** Types a speech into the dialog box and rings the speaker's screen until the next one. An empty name is the narrator. */
  say(speaker: string, text: readonly string[], { instant, onDone }: { instant?: boolean; onDone?: () => void } = {}): void {
    this.talk?.stop();
    this.name.textContent = speaker;
    const colour = speaker ? speakerColour(speaker) : 'var(--accent)';
    this.name.style.color = colour;
    this.dialog.style.setProperty('--speaker', colour);
    this.ring(speaker);
    const body = this.words.parentElement!;
    this.talk = playBriefing(this.words, text, {
      plain: true, instant, onProgress: () => (body.scrollTop = body.scrollHeight),
      onDone: () => {
        this.screens.get(speaker)?.el.classList.remove('talking');
        onDone?.();
      },
    });
  }
  /** Types a whole briefing as it is written, its waits, sounds and `[say]` speakers included: each name stands over its words, and their screen is ringed while they come. */
  tell(story: readonly string[], speakers?: Readonly<Record<string, string>>): void {
    this.talk?.stop();
    this.name.textContent = '';
    this.dialog.style.setProperty('--speaker', 'var(--accent)');
    this.ring('');
    const body = this.words.parentElement!;
    this.talk = playBriefing(this.words, story, {
      speakers,
      onSpeaker: (name, el) => {
        if (el) el.style.color = speakerColour(name);
        this.dialog.style.setProperty('--speaker', name ? speakerColour(name) : 'var(--accent)');
        this.ring(name);
      },
      onProgress: () => (body.scrollTop = body.scrollHeight),
      onDone: () => this.screens.forEach(({ el }) => el.classList.remove('talking')),
    });
  }
  /** Shows the rest of the speech at once. */
  skip(): void {
    this.talk?.skip();
  }

  close(): void {
    this.closed = true;
    this.pause();
    this.talk?.stop();
    this.fit.disconnect();
    for (const name of [...this.screens.keys()]) this.removeScreen(name);
    this.scene?.close();
    this.el.remove();
  }

  private ring(speaker: string): void {
    for (const [name, { el }] of this.screens) {
      el.classList.toggle('on', name === speaker);
      el.classList.toggle('talking', name === speaker);
    }
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.el;
    this.stage.style.setProperty('--scale', String(Math.min(w / STAGE_W, h / STAGE_H)));
  }
}
