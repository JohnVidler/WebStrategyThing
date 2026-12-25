import { setShown } from './transition';

/** The real stages between opening the page and the first map; the progress bar counts these off. */
export const STAGE = {
  music: 'Music library indexed',
  sound: 'Sound bank loaded',
  graphics: 'Graphics engine ready',
  link: 'Server link open',
  map: 'Map received',
} as const;
const STAGE_TEXTS: readonly string[] = Object.values(STAGE);

const MIN_SHOWN_MS = 600;
const MAX_LINES = 6;

/**
 * Full-screen "Connecting…" cover shown while the game's assets load and the server
 * connection comes up. Real steps (`step`) and the download count (`assets`) fill the bar until `done`.
 */
export class ConnectingScreen {
  private readonly list: HTMLElement;
  private readonly title: HTMLElement;
  private readonly value: HTMLElement;
  private readonly label: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly stagesDone = new Set<string>();
  private assetsDone = 0;
  private assetsTotal = 0;
  private shownAt = 0;
  private finished = false;

  constructor(private readonly root: HTMLElement) {
    // The progress tile is the same tile as the meters in the game's top bar: the whole box is the bar.
    root.innerHTML =
      '<div class="connecting-box"><h2>Connecting…</h2><ul aria-live="polite"></ul>' +
      '<div class="env-tile connecting-tile" role="progressbar" aria-valuemin="0" aria-valuemax="100"><span class="env-icon" aria-hidden="true">ϟ</span>' +
      '<span class="env-value"></span><span class="env-label"></span><span class="env-bar"><i></i></span></div></div>';
    this.title = root.querySelector('h2')!;
    this.list = root.querySelector('ul')!;
    this.value = root.querySelector('.env-value')!;
    this.label = root.querySelector('.env-label')!;
    this.fill = root.querySelector('.env-bar > i')!;
    this.showProgress();
  }

  /** The bar follows the stages that have really finished. */
  private showProgress(complete = false): void {
    const total = STAGE_TEXTS.length;
    // The sound stage is a download: it counts in proportion to the files that have arrived, not all at once when the list does.
    const downloading = !this.stagesDone.has(STAGE.sound) && this.assetsTotal > 0;
    const n = complete ? total : this.stagesDone.size + (downloading ? this.assetsDone / this.assetsTotal : 0);
    const pct = Math.min(100, Math.round((n / total) * 100));
    this.value.textContent = `${pct}%`;
    this.label.textContent = complete
      ? 'Ready'
      : downloading
        ? `Downloading ${this.assetsDone} of ${this.assetsTotal} assets`
        : this.stagesDone.size === 0
          ? 'Starting'
          : `Step ${this.stagesDone.size} of ${total}`;
    this.fill.style.width = `${pct}%`;
    this.root.querySelector('.connecting-tile')!.setAttribute('aria-valuenow', String(pct));
  }

  show(): void {
    this.shownAt = performance.now();
    setShown(this.root, true);
  }

  /** A real milestone: marked with a tick, so it stands out from the flavour text. */
  step(text: string): void {
    if (this.finished) return;
    this.addLine(text, true);
    if (STAGE_TEXTS.includes(text) && !this.stagesDone.has(text)) {
      this.stagesDone.add(text);
      this.showProgress();
    }
  }

  /** Download progress: `done` of `total` asset files have arrived. */
  assets(done: number, total: number): void {
    if (this.finished) return;
    this.assetsDone = done;
    this.assetsTotal = total;
    this.showProgress();
  }

  /** The connection is up: fade away (after a short minimum so it never flashes). */
  done(text = 'Link established'): void {
    if (this.finished) return;
    this.finished = true;
    this.addLine(text, true);
    this.showProgress(true);
    window.setTimeout(() => setShown(this.root, false), Math.max(250, MIN_SHOWN_MS - (performance.now() - this.shownAt)));
  }

  /** The server said no: stay up with the reason, and stop the made-up chatter. */
  fail(text: string): void {
    this.title.textContent = 'Connection failed';
    this.root.classList.add('failed');
    this.label.textContent = 'Failed';
    this.addLine(text, false);
  }

  /** Back to waiting after a failure or dropped link. */
  retrying(text: string): void {
    if (this.finished) return;
    this.addLine(text, false);
  }

  private addLine(text: string, real: boolean): void {
    const li = document.createElement('li');
    li.className = real ? 'real' : 'babble';
    li.textContent = real ? `✓ ${text}` : `${text}…`;
    this.list.append(li);
    while (this.list.children.length > MAX_LINES) this.list.firstElementChild!.remove();
  }
}
