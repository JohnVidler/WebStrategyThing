/*
 * Two small things a mission can show outside a cutscene (see STYLE.md, "Mission hints and choices"): a hint banner
 * under the objectives panel (`hint` cue) and a choice prompt with buttons (`choice` cue, from the script's `ask`).
 * Both only show what the server's cues say. The banner has one timer while it is up and none otherwise; the prompt
 * has none. The pick is sent back with `choose` (the `choice` message). Reduce motion: no fade or slide.
 */
import { keyTags } from './keyTags';
import { choiceKey, hintMs } from './scene';
import { reduceMotion } from './settings';

export class CueBanners {
  private readonly hintBox: HTMLDivElement;
  private readonly prompt: HTMLDivElement;
  private readonly question: HTMLParagraphElement;
  private readonly buttons: HTMLDivElement;
  private hideTimer = 0;
  private count = 0;
  private readonly onKey = (ev: KeyboardEvent): void => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const n = choiceKey(ev.key, this.count);
    if (!n) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.pick(n);
  };

  constructor(
    host: HTMLElement,
    private readonly api: { choose(n: number): void; tickRate(): number },
  ) {
    this.hintBox = document.createElement('div');
    this.hintBox.id = 'hint-banner';
    this.hintBox.hidden = true;
    this.hintBox.setAttribute('role', 'status');
    this.hintBox.setAttribute('aria-live', 'polite');
    this.prompt = document.createElement('div');
    this.prompt.id = 'choice-prompt';
    this.prompt.hidden = true;
    this.prompt.setAttribute('role', 'dialog');
    this.prompt.setAttribute('aria-label', 'Mission choice');
    this.question = document.createElement('p');
    this.question.className = 'choice-question';
    this.buttons = document.createElement('div');
    this.buttons.className = 'choice-buttons';
    this.prompt.append(this.question, this.buttons);
    host.append(this.hintBox, this.prompt);
  }

  /** Shows a banner for `ticks` server ticks, under the objectives panel if there is one. A new hint replaces the old one. */
  hint(text: string, ticks: number): void {
    window.clearTimeout(this.hideTimer);
    this.hintBox.textContent = keyTags(text);
    this.hintBox.hidden = false;
    const panel = document.getElementById('objectives');
    const rect = panel && !panel.hidden ? panel.getBoundingClientRect() : undefined;
    this.hintBox.style.left = rect ? `${rect.left}px` : '8px';
    this.hintBox.style.top = rect ? `${rect.bottom + 6}px` : '8px';
    this.hintBox.classList.remove('shown');
    if (!reduceMotion()) void this.hintBox.offsetWidth;
    this.hintBox.classList.add('shown');
    this.hideTimer = window.setTimeout(() => this.clearHint(), hintMs(ticks, this.api.tickRate()));
  }

  /** Shows the prompt with its buttons (no options closes it). */
  choice(question: string, options: readonly string[]): void {
    this.buttons.replaceChildren();
    this.count = options.length;
    window.removeEventListener('keydown', this.onKey, true);
    if (options.length === 0) {
      this.prompt.hidden = true;
      return;
    }
    this.question.textContent = question;
    options.forEach((label, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `${i + 1}. ${label}`;
      b.onclick = () => this.pick(i + 1);
      this.buttons.append(b);
    });
    this.prompt.hidden = false;
    window.addEventListener('keydown', this.onKey, true);
    (this.buttons.firstElementChild as HTMLButtonElement | null)?.focus();
  }

  /** A new connection: whatever was on show is gone (the server sends an open prompt again). */
  reset(): void {
    this.clearHint();
    this.choice('', []);
  }

  private pick(n: number): void {
    this.choice('', []);
    this.api.choose(n);
  }

  private clearHint(): void {
    window.clearTimeout(this.hideTimer);
    this.hintBox.hidden = true;
    this.hintBox.classList.remove('shown');
  }
}
