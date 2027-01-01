/*
 * The stand-in portrait: a CRT screen full of dark static, drawn procedurally (no image, no fetch). It shows wherever an NPC
 * has no portrait, the portrait is rejected, or the picture fails to load: the comms boxes, the briefing player and the editor
 * previews. One small canvas per portrait, redrawn about 12 times a second only while it is on a visible page; with Reduce motion
 * it is drawn once (scanlines, no flicker). See STYLE.md, "NPC comms and portraits".
 *
 * The pure parts (seeding, the frame plan, the pixels) are exported for tests; `CrtScreen` is the DOM part.
 */
import { flashingHeld, reduceMotion } from './settings';

export const CRT_W = 48;
export const CRT_H = 60;
/** About 12 frames a second. */
export const CRT_FRAME_MS = 83;

/** A small deterministic generator (mulberry32), so a frame is a function of its seed. */
export function noise(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The seed of a frame: the same screen id and frame number always give the same picture. */
export const frameSeed = (screen: number, frame: number): number => Math.imul(screen | 0, 0x9e3779b1) ^ Math.imul(frame + 1, 0x85ebca6b);

/** How many frames are drawn in total: Reduce motion draws one, still; otherwise it keeps going (undefined = no end). */
export const framePlan = (reduce: boolean): { still: boolean; fps: number } => (reduce ? { still: true, fps: 0 } : { still: false, fps: Math.round(1000 / CRT_FRAME_MS) });

/** A slight flicker of brightness, 0.88 to 1, changing every few frames. */
export const flicker = (frame: number): number => 0.88 + 0.12 * ((Math.sin(frame * 1.7) + Math.sin(frame * 0.37 + 1)) * 0.25 + 0.5);

/**
 * Fills `out` (RGBA, `w * h * 4`) with one frame: dark grey-green noise, every other row dimmed as scanlines, a vignette that darkens
 * the corners (a faint curved-glass look) and, when animated, a slow brighter band rolling down. `frame` 0 with `still` has no band.
 */
export function drawStatic(out: Uint8ClampedArray, w: number, h: number, seed: number, frame: number, still: boolean): void {
  const rnd = noise(seed);
  const flick = still ? 1 : flicker(frame);
  const bandRow = still ? -99 : (frame * 2) % (h + 12);
  for (let y = 0; y < h; y++) {
    const scan = y % 2 === 0 ? 1 : 0.55;
    const dy = (y / (h - 1)) * 2 - 1;
    const band = Math.max(0, 1 - Math.abs(y - bandRow) / 6) * 0.35;
    for (let x = 0; x < w; x++) {
      const dx = (x / (w - 1)) * 2 - 1;
      const vignette = 1 - 0.55 * (dx * dx * 0.9 + dy * dy * 0.7);
      const n = rnd();
      const v = (6 + n * n * 70) * scan * Math.max(0.15, vignette) * flick * (1 + band * 2);
      const i = (y * w + x) * 4;
      out[i] = v * 0.78;
      out[i + 1] = v;
      out[i + 2] = v * 0.9;
      out[i + 3] = 255;
    }
  }
}

let screens = 0;

/** A canvas showing the CRT static. `start` draws (and animates unless Reduce motion), `stop` ends the timer; it also stops itself when the canvas leaves the page or is hidden. */
export class CrtScreen {
  readonly el: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly image: ImageData | undefined;
  private readonly id = ++screens;
  private frame = 0;
  private timer = 0;

  constructor() {
    this.el = document.createElement('canvas');
    this.el.width = CRT_W;
    this.el.height = CRT_H;
    this.el.className = 'crt-static';
    this.el.setAttribute('aria-hidden', 'true');
    this.ctx = this.el.getContext('2d');
    this.image = this.ctx?.createImageData(CRT_W, CRT_H);
  }

  start(): void {
    this.stop();
    const plan = framePlan(reduceMotion());
    this.paint(plan.still || flashingHeld());
    if (!plan.still) this.timer = window.setInterval(() => this.tick(), CRT_FRAME_MS);
  }

  stop(): void {
    window.clearInterval(this.timer);
    this.timer = 0;
  }

  get running(): boolean {
    return this.timer !== 0;
  }

  private tick(): void {
    // Off the page or hidden: no timer at all (whoever shows it again calls `start`).
    if (!this.el.isConnected || this.el.offsetParent === null) return this.stop();
    if (!flashingHeld()) this.paint(false);
  }

  private paint(still: boolean): void {
    if (!this.ctx || !this.image) return;
    drawStatic(this.image.data, CRT_W, CRT_H, frameSeed(this.id, still ? 0 : this.frame), this.frame, still);
    this.frame++;
    this.ctx.putImageData(this.image, 0, 0);
  }
}
