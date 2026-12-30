import { backdropUrl } from './backdrops';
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
const ASSET_LOG_EVERY = 50;
/** The download rate is averaged over this long, and redrawn at most this often. */
const RATE_WINDOW_MS = 3000;
const RATE_REDRAW_MS = 250;
/** The graph shows this many redraws (about fifteen seconds), newest at the right. */
const GRAPH_POINTS = 60;
const GRAPH_W = 120;
const GRAPH_H = 24;

function formatRate(bytesPerSecond: number): string {
  return bytesPerSecond >= 1e6 ? `${(bytesPerSecond / 1e6).toFixed(1)} MB/s` : `${Math.round(bytesPerSecond / 1e3)} KB/s`;
}
const MAX_LINES = 6;
/** The blueprint comes up out of the black this slowly. It fades under Reduce motion too: nothing moves, and a sudden blue page is what the fade is there to avoid. */
const BACKDROP_FADE_MS = 1400;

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
  private readonly rate: HTMLElement;
  private readonly area: SVGPathElement;
  private readonly line: SVGPathElement;
  private readonly history: number[] = [];
  private readonly samples: { t: number; n: number }[] = [];
  private lastRateDraw = 0;
  private assetsDone = 0;
  private assetsTotal = 0;
  private shownAt = 0;
  private finished = false;

  constructor(private readonly root: HTMLElement) {
    // The progress tile is the same tile as the meters in the game's top bar: the whole box is the bar.
    root.innerHTML =
      '<div class="connecting-box"><h2>Connecting…</h2><p class="connecting-note">Getting the sounds and other assets ready. How long this takes depends on your connection speed. Once they are saved in your browser, later visits will be much quicker.</p><ul aria-live="polite"></ul>' +
      '<div class="env-tile connecting-tile" role="progressbar" aria-valuemin="0" aria-valuemax="100"><span class="env-icon" aria-hidden="true">ϟ</span>' +
      '<span class="env-value"></span><span class="env-label"></span><span class="env-bar"><i></i></span></div><svg class="connecting-spark" viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true"><path class="area"/><path class="line"/></svg><div class="connecting-rate" aria-hidden="true"></div></div>';
    this.title = root.querySelector('h2')!;
    this.list = root.querySelector('ul')!;
    this.value = root.querySelector('.env-value')!;
    this.label = root.querySelector('.env-label')!;
    this.fill = root.querySelector('.env-bar > i')!;
    this.rate = root.querySelector('.connecting-rate')!;
    this.area = root.querySelector('.connecting-spark .area')!;
    this.line = root.querySelector('.connecting-spark .line')!;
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
        ? `Loading ${this.assetsDone} of ${this.assetsTotal} assets`
        : this.stagesDone.size === 0
          ? 'Starting'
          : `Step ${this.stagesDone.size} of ${total}`;
    this.fill.style.width = `${pct}%`;
    this.root.querySelector('.connecting-tile')!.setAttribute('aria-valuenow', String(pct));
  }

  show(): void {
    this.shownAt = performance.now();
    setShown(this.root, true);
    void this.showBackdrop(backdropUrl());
  }

  /** Brings a blueprint up behind the box once all of it is here. The cover is black until then, and stays so if it never comes. */
  async showBackdrop(url: string): Promise<void> {
    const picture = new Image();
    picture.alt = '';
    picture.className = 'connecting-back';
    picture.fetchPriority = 'low'; // the game's own files come first
    picture.src = url;
    try {
      await picture.decode();
    } catch {
      return;
    }
    if (this.finished) return;
    const old = this.root.querySelector('.connecting-back');
    this.root.prepend(picture);
    await picture.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: BACKDROP_FADE_MS, easing: 'ease-in-out' }).finished.catch(() => undefined);
    old?.remove();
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

  /** `n` more bytes of assets arrived: the meter under the bar shows the rate over the last few seconds. */
  bytes(n: number): void {
    if (this.finished) return;
    const now = performance.now();
    this.samples.push({ t: now, n });
    while (this.samples.length > 1 && now - this.samples[0].t > RATE_WINDOW_MS) this.samples.shift();
    if (now - this.lastRateDraw < RATE_REDRAW_MS) return;
    this.lastRateDraw = now;
    let total = 0;
    for (const s of this.samples) total += s.n;
    const span = Math.max(500, now - this.samples[0].t); // never divide by a tiny span at the very start
    const rate = (total * 1000) / span;
    this.rate.textContent = `Download speed: ${formatRate(rate)}`;
    this.history.push(rate);
    if (this.history.length > GRAPH_POINTS) this.history.shift();
    this.drawGraph();
  }

  /** Redraws the rate graph: a line with the area under it, scaled so the fastest recent rate reaches the top. */
  private drawGraph(): void {
    const h = this.history;
    const top = Math.max(1, ...h) * 1.1;
    const x0 = GRAPH_W - ((h.length - 1) * GRAPH_W) / (GRAPH_POINTS - 1); // newest at the right edge
    let d = '';
    for (let i = 0; i < h.length; i++) {
      const x = x0 + (i * GRAPH_W) / (GRAPH_POINTS - 1);
      d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${(GRAPH_H - (h[i] / top) * GRAPH_H).toFixed(1)}`;
    }
    this.line.setAttribute('d', d);
    this.area.setAttribute('d', `${d}L${GRAPH_W} ${GRAPH_H}L${x0.toFixed(1)} ${GRAPH_H}Z`);
  }

  /** Download progress: `done` of `total` asset files have arrived. The log gets a tick line every 50 files and at the end, so it stays readable. */
  assets(done: number, total: number): void {
    if (this.finished) return;
    if (done > 0 && (done % ASSET_LOG_EVERY === 0 || done === total)) this.addLine(`Loaded ${done} of ${total} assets`, true);
    this.assetsDone = done;
    this.assetsTotal = total;
    this.showProgress();
  }

  /** The connection is up: fade away (after a short minimum so it never flashes). */
  done(text = 'Link established'): void {
    if (this.finished) return;
    this.finished = true;
    this.addLine(text, true);
    this.rate.textContent = '';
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
