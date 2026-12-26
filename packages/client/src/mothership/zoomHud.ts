/**
 * What a camera zoom looks like from the operator's seat: a frame of corner brackets with the magnification and range by it,
 * and the picture racking out of and into focus. Zooming in, the frame first marks the part about to fill the screen, then
 * grows with it; zooming out, it shrinks round what was filling it. Looks only: the caller moves the camera (`zoomAt`).
 * Styles are `.zoom-hud` in style.css. Do not use it under Reduce motion.
 */
import { ZOOM_LOCK_S, ZOOM_STEPS, ZOOM_STEP_S, ZOOM_TOTAL_S } from './flight';

/** The frame's share of the screen when it is as large as it gets. */
const FULL = 0.88;
/** Range shown at zoom 1, km. */
const RANGE_KM = 3.2;
const BLUR_PX = 3;

export class ZoomHud {
  private readonly root = document.createElement('div');
  private readonly power: HTMLElement;
  private readonly range: HTMLElement;
  private readonly mark: HTMLElement;
  private from = 1;
  private to = 1;
  private animations: Animation[] = [];

  /** `host` gets the frame; `picture` is what goes out of focus. */
  constructor(host: HTMLElement, private readonly picture: HTMLElement) {
    this.root.className = 'zoom-hud';
    this.root.hidden = true;
    this.root.setAttribute('aria-hidden', 'true');
    this.root.innerHTML = '<i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i><b class="zoom-hud-power"></b><b class="zoom-hud-range"></b><span class="zoom-hud-scale"><u></u></span>';
    this.power = this.root.querySelector('.zoom-hud-power')!;
    this.range = this.root.querySelector('.zoom-hud-range')!;
    this.mark = this.root.querySelector('u')!;
    host.append(this.root);
  }

  /** Starts a move between two zooms; call `update` every frame until it is over. */
  play(from: number, to: number): void {
    this.stop();
    this.from = from;
    this.to = to;
    this.root.hidden = false;
    const at = (s: number): number => s / ZOOM_TOTAL_S;
    const total = { duration: ZOOM_TOTAL_S * 1000 };
    // The lens hunts: soft while each step runs, sharper at the stops, one last rack before it settles.
    const focus: Keyframe[] = [{ filter: 'blur(0px)', offset: 0 }, { filter: 'blur(0px)', offset: at(ZOOM_LOCK_S) }];
    for (let i = 0; i < ZOOM_STEPS; i++) {
      const start = ZOOM_LOCK_S + i * ZOOM_STEP_S;
      focus.push({ filter: `blur(${BLUR_PX}px)`, offset: at(start + ZOOM_STEP_S * 0.35) }, { filter: `blur(${i === ZOOM_STEPS - 1 ? BLUR_PX * 0.7 : 0.8}px)`, offset: at(start + ZOOM_STEP_S * 0.85) });
    }
    const end = ZOOM_LOCK_S + ZOOM_STEPS * ZOOM_STEP_S;
    focus.push({ filter: 'blur(0px)', offset: at(end + 0.18) }, { filter: 'blur(1.4px)', offset: at(end + 0.32) }, { filter: 'blur(0px)', offset: at(end + 0.48) }, { filter: 'blur(0px)', offset: 1 });
    this.animations = [
      this.picture.animate(focus, total),
      this.root.animate([{ opacity: 0, offset: 0 }, { opacity: 1, offset: at(0.25) }, { opacity: 1, offset: at(end + 0.25) }, { opacity: 0, offset: 1 }], total),
    ];
    this.update(0, from);
  }

  /** `t` is seconds since `play`, `zoom` where the camera is now. */
  update(t: number, zoom: number): void {
    const { from, to } = this;
    // Locking on: the frame closes in from a little further out.
    const lock = 1 + 0.18 * Math.max(0, 1 - t / (ZOOM_LOCK_S * 0.6)) ** 2;
    const size = FULL * (to > from ? zoom / to : zoom / from) * lock;
    this.root.style.setProperty('--frame', Math.min(1.1, size).toFixed(4));
    this.power.textContent = `ZOOM \u00d7${(zoom * 10).toFixed(1)}`;
    this.range.textContent = `RANGE ${(RANGE_KM / zoom).toFixed(2)} KM`;
    // The scale runs from half to one and a half, evenly per doubling.
    this.mark.style.bottom = `${Math.max(0, Math.min(1, Math.log(zoom / 0.5) / Math.log(3))) * 100}%`;
  }

  /** Ends a move at once and clears the frame and the blur. */
  stop(): void {
    for (const a of this.animations) a.cancel();
    this.animations = [];
    this.root.hidden = true;
  }
}
