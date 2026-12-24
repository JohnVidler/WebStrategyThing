import './console.css';
import { complete, evaluate } from './consoleEval';
import { gameLog, InputHistory, MAX_LINES, type LogEntry } from './consoleLog';

const pad = (n: number): string => String(n).padStart(2, '0');
const stamp = (ms: number): string => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

/**
 * The in-game console: a glass panel over the top of the map with the log (game events and debug
 * lines from `consoleLog.ts`) and a prompt for typed commands. The page's log keeps filling while it
 * is shut; the panel only draws (and only follows new lines) while it is open.
 */
export class GameConsole {
  private readonly root: HTMLElement;
  private readonly out: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly history = new InputHistory();
  private unsubscribe: (() => void) | undefined;
  private drawn = 0;

  constructor(host: HTMLElement, private readonly isToggleKey: (ev: KeyboardEvent) => boolean) {
    this.root = document.createElement('div');
    this.root.id = 'console';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Console');
    this.root.innerHTML =
      '<div class="console-head"><b>Console</b><span class="console-hint">Game events and debug log. Type JavaScript (try wst.help()). Tab completes names, Up and Down recall earlier lines.</span>' +
      '<button type="button" class="console-clear" title="Clear the log">Clear</button><button type="button" class="console-close" title="Close (` or Esc)" aria-label="Close console">×</button></div>' +
      '<div class="console-out" role="log" aria-live="off"></div>' +
      '<form class="console-form" autocomplete="off"><span class="console-prompt" aria-hidden="true">&gt;</span><input type="text" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Console command" placeholder="JavaScript, e.g. wst.help()"></form>';
    this.out = this.root.querySelector('.console-out')!;
    this.input = this.root.querySelector('input')!;
    this.root.querySelector('.console-clear')!.addEventListener('click', () => gameLog.clear());
    this.root.querySelector('.console-close')!.addEventListener('click', () => this.setOpen(false));
    this.root.querySelector('form')!.addEventListener('submit', (ev) => {
      ev.preventDefault();
      this.submit();
    });
    this.input.addEventListener('keydown', (ev) => this.key(ev));
    host.append(this.root);
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  toggle(): void {
    this.setOpen(!this.isOpen);
  }

  setOpen(on: boolean): void {
    if (on === this.isOpen) return;
    this.root.hidden = !on;
    if (on) {
      this.rebuild();
      this.unsubscribe = gameLog.subscribe((e) => (e ? this.append(e) : this.rebuild()));
      this.input.focus();
    } else {
      this.unsubscribe?.();
      this.unsubscribe = undefined;
      this.input.blur();
    }
  }

  private rebuild(): void {
    this.out.textContent = '';
    this.drawn = 0;
    for (const e of gameLog.entries) this.append(e, false);
    this.out.scrollTop = this.out.scrollHeight;
  }

  private append(e: LogEntry, follow = true): void {
    const stick = follow && this.out.scrollHeight - this.out.scrollTop - this.out.clientHeight < 24;
    const row = document.createElement('div');
    row.className = `console-line ${e.level}`;
    const t = document.createElement('span');
    t.className = 'console-time';
    t.textContent = stamp(e.time);
    const m = document.createElement('span');
    m.className = 'console-text';
    m.textContent = e.level === 'input' ? `> ${e.text}` : e.text;
    row.append(t, m);
    this.out.append(row);
    if (++this.drawn > MAX_LINES) {
      this.out.firstElementChild?.remove();
      this.drawn--;
    }
    if (stick) this.out.scrollTop = this.out.scrollHeight;
  }

  private submit(): void {
    const line = this.input.value.trim();
    this.input.value = '';
    if (!line) return;
    this.history.push(line);
    gameLog.add('input', line);
    evaluate(line, (text, level = 'info') => gameLog.add(level, text));
  }

  /** Keys typed in the prompt stay in the prompt: the game's own hotkeys never see them. */
  private key(ev: KeyboardEvent): void {
    ev.stopPropagation();
    if (ev.key === 'Escape' || this.isToggleKey(ev)) {
      ev.preventDefault();
      this.setOpen(false);
    } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      ev.preventDefault();
      const line = ev.key === 'ArrowUp' ? this.history.prev() : this.history.next();
      if (line !== undefined) this.input.value = line;
    } else if (ev.key === 'Tab') {
      ev.preventDefault();
      const r = complete(this.input.value);
      this.input.value = r.text;
      if (r.options.length > 1) gameLog.add('info', r.options.join('  '));
    }
  }
}
