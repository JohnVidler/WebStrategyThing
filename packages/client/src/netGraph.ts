import './netGraph.css';
import { BANDS, grade, net, type Band, type NetStats } from './netStats';

/** One sample every 250 ms, 240 of them: the last minute. */
export const SAMPLE_MS = 250;
const SAMPLES = 240;

const IN = '#4ea1ff';
const OUT = '#f0b34a';
const TICK = '#5bd68a';
const VAR = '#ff6b5b';
const MISS = '#c792ea';

const fmtRate = (b: number): string => (b >= 1024 ? `${(b / 1024).toFixed(1)} kB/s` : `${Math.round(b)} B/s`);

/** A figure with its grade in words and colour (never colour alone). */
const graded = (text: string, v: number, band: Band): string => `<b>${text}</b> <i class="${grade(v, band)}">${grade(v, band)}</i>`;

/**
 * A line chart on a canvas: each series scaled to a shared maximum (never below `floor`), newest on the right. With a `band`, the
 * good range is shaded green and the fair one amber behind the lines, and the ideal is a dashed line.
 */
export function drawChart(canvas: HTMLCanvasElement, series: { data: ArrayLike<number>; count: number; colour: string }[], floor: number, band?: Band): void {
  const w = canvas.clientWidth || 220;
  const h = canvas.clientHeight || 34;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = '#2a313c';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  let max = floor;
  for (const s of series) for (let i = 0; i < s.count; i++) max = Math.max(max, s.data[i]);
  if (band) {
    const y = (v: number): number => h - 2 - (Math.min(v, max) / max) * (h - 4);
    const shade = ([low, high]: readonly [number, number], colour: string): void => {
      ctx.fillStyle = colour;
      ctx.fillRect(1, y(high), w - 2, y(low) - y(high));
    };
    shade(band.fair, 'rgb(240 179 74 / 0.10)');
    shade(band.good, 'rgb(91 214 138 / 0.16)');
    if (band.ideal > 0) {
      ctx.strokeStyle = 'rgb(214 221 230 / 0.35)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(1, y(band.ideal));
      ctx.lineTo(w - 1, y(band.ideal));
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  for (const s of series) {
    if (s.count < 2) continue;
    ctx.strokeStyle = s.colour;
    ctx.beginPath();
    for (let i = 0; i < s.count; i++) {
      const x = w - (s.count - 1 - i) * (w / (SAMPLES - 1));
      const y = h - 2 - (s.data[i] / max) * (h - 4);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

export class Ring {
  readonly data = new Float64Array(SAMPLES);
  count = 0;
  push(v: number): void {
    if (this.count < SAMPLES) this.data[this.count++] = v;
    else {
      this.data.copyWithin(0, 1);
      this.data[SAMPLES - 1] = v;
    }
  }
}

/** Puts a graph panel under the players panel when the page has one (a match), else in a stack fixed at the top right. */
export function mountGraphPanel(el: HTMLElement): void {
  const board = document.getElementById('scoreboard');
  if (document.getElementById('alerts-column') && board) {
    board.after(el);
    return;
  }
  let stack = document.getElementById('graph-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'graph-stack';
    document.body.append(stack);
  }
  stack.append(el);
}

/**
 * The graph panel: data rate in and out, tick gap (mean and longest), its jitter, and how far off units were drawn while a tick
 * was late; each against the bands of `BANDS`. It exists and samples
 * only while `net.graph` is true, so it costs nothing when hidden (no timer, no DOM).
 */
export function installNetGraph(stats: NetStats = net): void {
  let panel: HTMLElement | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const rin = new Ring();
  const rout = new Ring();
  const tick = new Ring();
  const worst = new Ring();
  const jitter = new Ring();
  const miss = new Ring();
  const missWorst = new Ring();
  let canvases: HTMLCanvasElement[] = [];
  let labels: HTMLElement[] = [];

  const render = (): void => {
    if (!panel) return;
    const t = stats.tickMs;
    rin.push(stats.rateIn);
    rout.push(stats.rateOut);
    tick.push(t.mean);
    worst.push(stats.takeWorstGap() || t.last);
    jitter.push(t.stddev);
    const p = stats.prediction;
    miss.push(p.mean);
    missWorst.push(p.worst);
    labels[0].innerHTML = `<span style="color:${IN}">in ${graded(fmtRate(stats.rateIn), stats.rateIn, BANDS.rateIn)}</span><span style="color:${OUT}">out <b>${fmtRate(stats.rateOut)}</b></span>`;
    labels[1].innerHTML = `<span>gap <b>${t.mean.toFixed(0)} ms</b> (${t.min.toFixed(0)}-${t.max.toFixed(0)})</span><span>${graded(`${stats.ticksPerSecond.toFixed(1)}/s`, stats.ticksPerSecond, BANDS.ticks)}</span>`;
    labels[2].innerHTML = `<span>jitter ${graded(`${t.stddev.toFixed(0)} ms`, t.stddev, BANDS.jitter)}</span><span>lost <b>${stats.missedTicks}</b> drops <b>${stats.drops}</b></span>`;
    labels[3].innerHTML = `<span>guess ${graded(`${p.guessed.toFixed(0)}%`, p.guessed, BANDS.guessed)}</span><span>off ${graded(`${p.mean.toFixed(2)}`, p.mean, BANDS.miss)} (${p.worst.toFixed(1)})</span>`;
    drawChart(canvases[0], [{ data: rin.data, count: rin.count, colour: IN }, { data: rout.data, count: rout.count, colour: OUT }], 1024, BANDS.rateIn);
    drawChart(canvases[1], [{ data: worst.data, count: worst.count, colour: VAR }, { data: tick.data, count: tick.count, colour: TICK }], 200, BANDS.gap);
    drawChart(canvases[2], [{ data: jitter.data, count: jitter.count, colour: VAR }], 30, BANDS.jitter);
    drawChart(canvases[3], [{ data: missWorst.data, count: missWorst.count, colour: VAR }, { data: miss.data, count: miss.count, colour: MISS }], 0.3, BANDS.miss);
  };

  const show = (): void => {
    if (panel) return;
    const el = (panel = document.createElement('div'));
    el.id = 'net-graph';
    el.className = 'graph-panel';
    el.setAttribute('aria-label', 'Network graphs');
    el.innerHTML = '<div class="net-row"></div><canvas></canvas>'.repeat(4);
    canvases = [...el.querySelectorAll('canvas')];
    labels = [...el.querySelectorAll<HTMLElement>('.net-row')];
    mountGraphPanel(el);
    render();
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
