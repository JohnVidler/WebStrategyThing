import { Construction, NEUTRAL, Position, RADAR_ENERGY_PER_TILE, RADAR_FADE_TICKS, TILE, Unit, type Terrain } from '@wst/engine';
import { playSound } from './sound';
import type { ClientState } from './state';

/*
 * The minimap at the top of the left pane: the whole map in a square box (the map keeps its own shape inside it), drawn
 * from what the player knows. Never-seen ground is nearly black and ground seen before is dimmed, as in the fog on the
 * main view. Every unit and building the client knows of is one dot in its owner's colour. Two overlays hint at reach:
 * Sight tints the ground in view now, and Radar shows where recent pulses swept (they fade as their contacts do), with a
 * dashed ring round each own radar at the furthest a pulse can reach. The white rectangle is the main view; click or drag
 * to move it. Nothing here animates, and nothing is redrawn while the pane is hidden.
 */

/** Where the map sits inside a box: its offset and size in box pixels, and pixels per tile. */
export interface MapFit {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly scale: number;
}

/** The largest copy of a `mapW` x `mapH` map that fits in the box, centred (the box has a fixed shape; the map keeps its own). */
export function fitMap(boxW: number, boxH: number, mapW: number, mapH: number): MapFit {
  const scale = Math.min(boxW / Math.max(1, mapW), boxH / Math.max(1, mapH));
  const w = mapW * scale;
  const h = mapH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h, scale };
}

/** The tile position under a box pixel, clamped to the map. */
export function boxToTile(fit: MapFit, mapW: number, mapH: number, px: number, py: number): { x: number; y: number } {
  return {
    x: Math.min(mapW, Math.max(0, (px - fit.x) / fit.scale)),
    y: Math.min(mapH, Math.max(0, (py - fit.y) / fit.scale)),
  };
}

/** How bright (0..1) a tile is shown, from its vision level: 2 in view now, 1 seen before, else never seen. */
export const fogBrightness = (level: number): number => (level === 2 ? 1 : level === 1 ? 0.5 : 0.07);

/** How far (tiles) a pulse from a radar that spends `maxEnergy` can reach. */
export const radarReach = (maxEnergy: number): number => maxEnergy / RADAR_ENERGY_PER_TILE;

/** Ground colour of a cell as [r, g, b]: open ground by height-less grey-green, rock lighter with its height, liquid blue (lava red-brown is not told apart here). */
export function groundRgb(t: Terrain, i: number, out: number[]): void {
  const depth = t.depth[i];
  if (depth > 0) {
    const k = Math.min(1, depth / 4);
    out[0] = 40 - 20 * k;
    out[1] = 110 - 50 * k;
    out[2] = 150 - 40 * k;
    return;
  }
  if (t.passable[i] === 0) {
    const h = Math.min(6, t.heights[i]);
    const v = 92 + h * 12;
    out[0] = v;
    out[1] = v - 4;
    out[2] = v - 10;
    return;
  }
  out[0] = 58;
  out[1] = 74;
  out[2] = 56;
}

const SIGHT_TINT = [90, 200, 255] as const;
const SIGHT_AMOUNT = 0.16;
const RADAR_COLOUR = '127,255,212';
const KEY_SIGHT = 'wst.minimap.sight';
const KEY_RADAR = 'wst.minimap.radar';
const FRAME_MS = 60;

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

const readFlag = (key: string): boolean => {
  try {
    return localStorage.getItem(key) !== '0';
  } catch {
    return true;
  }
};
const writeFlag = (key: string, on: boolean): void => {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    // Private mode: the choice just is not kept.
  }
};

interface Pulse {
  x: number;
  y: number;
  range: number;
  born: number;
}

export interface MinimapHost {
  /** The part of the map in the main view, in tiles. */
  viewTiles(out: { x0: number; y0: number; x1: number; y1: number }): void;
  /** Moves the main view to a tile position. */
  centreOn(x: number, y: number): void;
}

export class Minimap {
  readonly element: HTMLDivElement;
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  /** The ground and fog, one pixel per tile; rebuilt only when the map, the vision or an overlay choice changes. */
  private readonly base = document.createElement('canvas');
  private baseKey = '';
  private sight = readFlag(KEY_SIGHT);
  private radar = readFlag(KEY_RADAR);
  private readonly pulses: Pulse[] = [];
  private readonly view = { x0: 0, y0: 0, x1: 0, y1: 0 };
  private readonly rgb = [0, 0, 0];
  private last = -1e9;
  private dragging = false;
  private stopped = false;

  constructor(
    parent: HTMLElement,
    private readonly state: ClientState,
    private readonly host: MinimapHost,
    private readonly colourOf: (owner: number) => number,
  ) {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d canvas');
    this.ctx = ctx;
    this.element = document.createElement('div');
    this.element.id = 'minimap';
    this.element.setAttribute('aria-label', 'Minimap');
    this.canvas.title = 'The map as you know it. Click or drag to move the view.';
    const bar = document.createElement('div');
    bar.className = 'minimap-toggles';
    bar.append(this.toggle('Sight', 'Tint the ground you can see now', () => this.sight, (on) => ((this.sight = on), writeFlag(KEY_SIGHT, on))), this.toggle('Radar', 'Show where radar pulses swept, and how far your radars reach', () => this.radar, (on) => ((this.radar = on), writeFlag(KEY_RADAR, on))));
    this.element.append(this.canvas, bar);
    parent.prepend(this.element);
    this.canvas.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      playSound('ui.minimap_click');
      this.dragging = true;
      this.canvas.setPointerCapture(ev.pointerId);
      this.moveTo(ev);
      ev.preventDefault();
    });
    this.canvas.addEventListener('pointermove', (ev) => this.dragging && this.moveTo(ev));
    const end = () => (this.dragging = false);
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    requestAnimationFrame((t) => this.loop(t));
  }

  /** Stops drawing and removes the minimap. */
  destroy(): void {
    this.stopped = true;
    this.element.remove();
  }

  private toggle(label: string, title: string, get: () => boolean, set: (on: boolean) => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'minimap-toggle';
    b.dataset.sound = 'none';
    b.textContent = label;
    b.dataset.part = label.toLowerCase(); // `sight` and `radar`, for missions that point at or hear about them
    b.title = title;
    const show = () => b.setAttribute('aria-pressed', String(get()));
    show();
    b.addEventListener('click', () => {
      set(!get());
      show();
      this.baseKey = '';
      this.last = -1e9;
    });
    return b;
  }

  private moveTo(ev: PointerEvent): void {
    const { width, height } = this.state.terrain;
    const r = this.canvas.getBoundingClientRect();
    if (r.width === 0) return;
    const fit = fitMap(r.width, r.height, width, height);
    const t = boxToTile(fit, width, height, ev.clientX - r.left, ev.clientY - r.top);
    this.host.centreOn(t.x, t.y);
  }

  private loop(now: number): void {
    if (this.stopped) return;
    requestAnimationFrame((t) => this.loop(t));
    if (now - this.last < FRAME_MS || document.hidden || !this.canvas.offsetParent) return;
    this.last = now;
    if (this.state.inLobby || this.state.terrain.width <= 1) return;
    this.draw();
  }

  /** Records new radar pulses; the state keeps a pulse's ring for under a second, but its sweep matters as long as its contacts do. */
  private collectPulses(): void {
    const tick = this.state.tick;
    for (const r of this.state.radarRings) {
      if (!this.pulses.some((p) => p.born === r.born && p.x === r.x && p.y === r.y)) this.pulses.push({ x: r.x, y: r.y, range: r.range, born: r.born });
    }
    let kept = 0;
    for (const p of this.pulses) if (tick - p.born < RADAR_FADE_TICKS && tick >= p.born) this.pulses[kept++] = p;
    this.pulses.length = kept;
  }

  private rebuildBase(): void {
    const s = this.state;
    const t = s.terrain;
    const { width, height } = t;
    if (this.base.width !== width || this.base.height !== height) {
      this.base.width = width;
      this.base.height = height;
    }
    const bctx = this.base.getContext('2d');
    if (!bctx) return;
    const img = bctx.createImageData(width, height);
    const d = img.data;
    const rgb = this.rgb;
    const fogged = s.fog && s.vision.length === width * height;
    for (let i = 0; i < width * height; i++) {
      groundRgb(t, i, rgb);
      const level = fogged ? s.vision[i] : 2;
      const k = fogBrightness(level);
      let r = rgb[0] * k;
      let g = rgb[1] * k;
      let b = rgb[2] * k;
      if (this.sight && fogged && level === 2) {
        r += (SIGHT_TINT[0] - r) * SIGHT_AMOUNT;
        g += (SIGHT_TINT[1] - g) * SIGHT_AMOUNT;
        b += (SIGHT_TINT[2] - b) * SIGHT_AMOUNT;
      }
      d[i * 4] = r;
      d[i * 4 + 1] = g;
      d[i * 4 + 2] = b;
      d[i * 4 + 3] = 255;
    }
    bctx.putImageData(img, 0, 0);
  }

  private draw(): void {
    const s = this.state;
    const { width, height } = s.terrain;
    const cssW = this.canvas.clientWidth;
    const cssH = this.canvas.clientHeight;
    if (cssW === 0 || cssH === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(cssW * dpr);
    const ph = Math.round(cssH * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    const key = `${width}x${height}:${s.terrain.shape}:${s.seed}:${s.visionVersion}:${s.fog}:${this.sight}`;
    if (key !== this.baseKey) {
      this.baseKey = key;
      this.rebuildBase();
    }
    this.collectPulses();
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const fit = fitMap(cssW, cssH, width, height);
    ctx.fillStyle = '#05070b';
    ctx.fillRect(fit.x, fit.y, fit.w, fit.h);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.base, fit.x, fit.y, fit.w, fit.h);
    ctx.save();
    ctx.beginPath();
    ctx.rect(fit.x, fit.y, fit.w, fit.h);
    ctx.clip();
    const sc = fit.scale;
    const px = (tx: number) => fit.x + tx * sc;
    const py = (ty: number) => fit.y + ty * sc;
    if (this.radar) this.drawRadar(ctx, fit);
    this.drawDots(ctx, fit);
    ctx.restore();
    // The main view.
    this.host.viewTiles(this.view);
    const v = this.view;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeRect(px(v.x0) + 0.5 - 1, py(v.y0) + 0.5 - 1, (v.x1 - v.x0) * sc + 2, (v.y1 - v.y0) * sc + 2);
    ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(px(v.x0) + 0.5, py(v.y0) + 0.5, (v.x1 - v.x0) * sc, (v.y1 - v.y0) * sc);
  }

  private drawRadar(ctx: CanvasRenderingContext2D, fit: MapFit): void {
    const s = this.state;
    const sc = fit.scale;
    // Where pulses swept, fading as their contacts do.
    for (const p of this.pulses) {
      const fade = 1 - (s.tick - p.born) / RADAR_FADE_TICKS;
      if (fade <= 0) continue;
      ctx.fillStyle = `rgba(${RADAR_COLOUR},${(0.22 * fade).toFixed(3)})`;
      ctx.strokeStyle = `rgba(${RADAR_COLOUR},${(0.7 * fade).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(fit.x + (p.x / TILE) * sc, fit.y + (p.y / TILE) * sc, Math.max(1, (p.range / TILE) * sc), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // The furthest each own radar can reach.
    const unit = s.world.store(Unit);
    const pos = s.world.store(Position);
    ctx.strokeStyle = `rgba(${RADAR_COLOUR},0.45)`;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const e of unit.dense) {
      if (unit.f.owner[e] !== s.myId || !pos.has(e)) continue;
      const max = s.stats(e)?.radarMaxEnergy ?? 0;
      if (max <= 0) continue;
      ctx.beginPath();
      ctx.arc(fit.x + (pos.f.x[e] / TILE) * sc, fit.y + (pos.f.y[e] / TILE) * sc, Math.max(1, radarReach(max) * sc), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  private drawDots(ctx: CanvasRenderingContext2D, fit: MapFit): void {
    const s = this.state;
    const unit = s.world.store(Unit);
    const pos = s.world.store(Position);
    const sites = s.world.store(Construction);
    const sc = fit.scale;
    // Buildings first so a unit standing beside one is not hidden by it.
    for (let pass = 0; pass < 2; pass++) {
      for (const e of unit.dense) {
        if (!pos.has(e)) continue;
        const st = s.stats(e);
        const structure = st?.structure === true;
        if (structure !== (pass === 0)) continue;
        const owner = unit.f.owner[e];
        const x = fit.x + (pos.f.x[e] / TILE) * sc;
        const y = fit.y + (pos.f.y[e] / TILE) * sc;
        ctx.globalAlpha = sites.has(e) ? 0.55 : 1;
        ctx.fillStyle = owner === NEUTRAL ? '#8a8f98' : hex(this.colourOf(owner));
        const size = structure ? 3 : 2;
        ctx.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size);
      }
    }
    ctx.globalAlpha = 1;
    // Radar contacts: ghosts that fade, drawn as hollow dots.
    if (!this.radar) return;
    ctx.lineWidth = 1;
    for (const b of s.radarBlips) {
      const fade = 1 - (s.tick - b.born) / RADAR_FADE_TICKS;
      if (fade <= 0) continue;
      ctx.globalAlpha = Math.max(0.25, fade);
      ctx.strokeStyle = hex(this.colourOf(b.owner));
      const size = b.structure ? 4 : 3;
      ctx.strokeRect(Math.round(fit.x + (b.x / TILE) * sc - size / 2) + 0.5, Math.round(fit.y + (b.y / TILE) * sc - size / 2) + 0.5, size, size);
    }
    ctx.globalAlpha = 1;
  }
}
