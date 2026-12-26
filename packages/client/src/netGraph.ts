import './netGraph.css';
import { net, type NetStats } from './netStats';

/** One sample every 250 ms, 240 of them: the last minute. */
export const SAMPLE_MS = 250;
const SAMPLES = 240;

const IN = '#4ea1ff';
const OUT = '#f0b34a';
const TICK = '#5bd68a';
const VAR = '#ff6b5b';

const fmtRate = (b: number): string => (b >= 1024 ? `${(b / 1024).toFixed(1)} kB/s` : `${Math.round(b)} B/s`);

/** A line chart on a canvas: each series scaled to a shared maximum (never below `floor`), newest on the right. */
export function drawChart(canvas: HTMLCanvasElement, series: { data: ArrayLike<number>; count: number; colour: string }[], floor: number): void {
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
 * The graph panel: data rate in and out, tick gap (mean) and its variance. It exists and samples
 * only while `net.graph` is true, so it costs nothing when hidden (no timer, no DOM).
 */
export function installNetGraph(stats: NetStats = net): void {
  let panel: HTMLElement | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const rin = new Ring();
  const rout = new Ring();
  const tick = new Ring();
  const variance = new Ring();
  let canvases: HTMLCanvasElement[] = [];
  let labels: HTMLElement[] = [];

  const render = (): void => {
    if (!panel) return;
    const t = stats.tickMs;
    rin.push(stats.rateIn);
    rout.push(stats.rateOut);
    tick.push(t.mean);
    variance.push(t.variance);
    labels[0].innerHTML = `<span style="color:${IN}">in <b>${fmtRate(stats.rateIn)}</b></span><span style="color:${OUT}">out <b>${fmtRate(stats.rateOut)}</b></span>`;
    labels[1].innerHTML = `<span>gap <b>${t.mean.toFixed(0)} ms</b> (${t.min.toFixed(0)}-${t.max.toFixed(0)})</span><span>${stats.ticksPerSecond.toFixed(1)}/s</span>`;
    labels[2].innerHTML = `<span>variance <b>${t.variance.toFixed(1)} ms²</b></span><span>lost <b>${stats.missedTicks}</b> drops <b>${stats.drops}</b></span>`;
    drawChart(canvases[0], [{ data: rin.data, count: rin.count, colour: IN }, { data: rout.data, count: rout.count, colour: OUT }], 1024);
    drawChart(canvases[1], [{ data: tick.data, count: tick.count, colour: TICK }], 120);
    drawChart(canvases[2], [{ data: variance.data, count: variance.count, colour: VAR }], 25);
  };

  const show = (): void => {
    if (panel) return;
    const el = (panel = document.createElement('div'));
    el.id = 'net-graph';
    el.className = 'graph-panel';
    el.setAttribute('aria-label', 'Network graphs');
    el.innerHTML = '<div class="net-row"></div><canvas></canvas><div class="net-row"></div><canvas></canvas><div class="net-row"></div><canvas></canvas>';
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
