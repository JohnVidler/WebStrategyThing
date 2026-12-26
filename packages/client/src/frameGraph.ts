import { graphics, type FrameInterval, type FrameStats } from './frameStats';
import { drawChart, mountGraphPanel, Ring, SAMPLE_MS } from './netGraph';

const FPS = '#5bd68a';
const MEAN = '#4ea1ff';
const WORST = '#f0b34a';
const JITTER = '#ff6b5b';

/**
 * Feeds `stats` from `requestAnimationFrame` for as long as the page lives (a few sums per frame, so
 * `graphics.summary()` has figures whenever it is asked), and draws the graph panel: frame rate,
 * frame time (mean and longest) and jitter. The panel exists only while `graphics.graph` is true.
 */
export function installFrameGraph(stats: FrameStats = graphics): void {
  const tick = (now: number): void => {
    stats.frame(now);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  document.addEventListener('visibilitychange', () => stats.pause());

  let panel: HTMLElement | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const fps = new Ring();
  const mean = new Ring();
  const worst = new Ring();
  const jitter = new Ring();
  const now: FrameInterval = { frames: 0, fps: 0, mean: 0, worst: 0, jitter: 0 };
  let canvases: HTMLCanvasElement[] = [];
  let labels: HTMLElement[] = [];

  const render = (): void => {
    if (!panel) return;
    // No frames since the last sample (a hidden tab): leave the charts as they are.
    if (!stats.take(now).frames) return;
    fps.push(now.fps);
    mean.push(now.mean);
    worst.push(now.worst);
    jitter.push(now.jitter);
    labels[0].innerHTML = `<span style="color:${FPS}">fps <b>${now.fps.toFixed(0)}</b></span><span>slow <b>${stats.slowFrames}</b></span>`;
    labels[1].innerHTML = `<span style="color:${MEAN}">frame <b>${now.mean.toFixed(1)} ms</b></span><span style="color:${WORST}">worst <b>${now.worst.toFixed(1)} ms</b></span>`;
    labels[2].innerHTML = `<span style="color:${JITTER}">jitter <b>${now.jitter.toFixed(1)} ms</b></span>`;
    drawChart(canvases[0], [{ data: fps.data, count: fps.count, colour: FPS }], 60);
    drawChart(canvases[1], [{ data: worst.data, count: worst.count, colour: WORST }, { data: mean.data, count: mean.count, colour: MEAN }], 34);
    drawChart(canvases[2], [{ data: jitter.data, count: jitter.count, colour: JITTER }], 8);
  };

  const show = (): void => {
    if (panel) return;
    const el = (panel = document.createElement('div'));
    el.id = 'frame-graph';
    el.className = 'graph-panel';
    el.setAttribute('aria-label', 'Frame graphs');
    el.innerHTML = '<div class="net-row"></div><canvas></canvas><div class="net-row"></div><canvas></canvas><div class="net-row"></div><canvas></canvas>';
    canvases = [...el.querySelectorAll('canvas')];
    labels = [...el.querySelectorAll<HTMLElement>('.net-row')];
    mountGraphPanel(el);
    stats.take(now); // the first point covers only the time the panel has been open
    timer = setInterval(render, SAMPLE_MS);
  };

  const hide = (): void => {
    clearInterval(timer);
    timer = undefined;
    panel?.remove();
    panel = undefined;
  };

  stats.onGraph((on) => (on ? show() : hide()));
  if (stats.graph) show();
}
