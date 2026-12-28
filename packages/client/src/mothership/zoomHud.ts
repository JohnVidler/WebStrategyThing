/**
 * What a camera zoom looks like from the operator's seat: a frame of corner brackets with the magnification and range by it,
 * and the picture racking out of and into focus. Zooming in, the frame first marks the part about to fill the screen, then
 * grows with it; zooming out, it shrinks round what was filling it. Some zooms in start with a search (`search.ts`): a smaller
 * frame hops about, then opens up round what it settled on. Looks only: the caller moves the camera (`zoomAt`).
 * Styles are `.zoom-hud` in style.css. Do not use it under Reduce motion.
 */
import { SEARCH_FRAME } from './search';
import { ZOOM_LOCK_S, ZOOM_STEPS, ZOOM_STEP_S, ZOOM_TOTAL_S } from './flight';

/** The frame's share of the screen when it is as large as it gets. */
export const FULL = 0.88;
/** Range shown at zoom 1, km. */
const RANGE_KM = 3.2;
const BLUR_PX = 3;

export class ZoomHud {
  private readonly root = document.createElement('div');
  private readonly power: HTMLElement;
  private readonly range: HTMLElement;
  private readonly mark: HTMLElement;
  private readonly task: HTMLElement;
  private from = 1;
  private to = 1;
  private searched = false;
  private animations: Animation[] = [];

  /** `host` gets the frame; `picture` is what goes out of focus. */
  constructor(host: HTMLElement, private readonly picture: HTMLElement) {
    this.root.className = 'zoom-hud';
    this.root.hidden = true;
    this.root.setAttribute('aria-hidden', 'true');
    this.root.innerHTML = '<i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i><b class="zoom-hud-task"></b><b class="zoom-hud-power"></b><b class="zoom-hud-range"></b><span class="zoom-hud-scale"><u></u></span>';
    this.power = this.root.querySelector('.zoom-hud-power')!;
    this.range = this.root.querySelector('.zoom-hud-range')!;
    this.mark = this.root.querySelector('u')!;
    this.task = this.root.querySelector('.zoom-hud-task')!;
    host.append(this.root);
  }

  /** Starts a move between two zooms, after a search of `search` seconds; call `update` every frame until it is over. `racks`: the picture goes out of focus and back, which is costly to draw. */
  play(from: number, to: number, search = 0, racks = true): void {
    this.stop();
    this.searched = search > 0;
    this.from = from;
    this.to = to;
    this.root.hidden = false;
    const all = search + ZOOM_TOTAL_S;
    const at = (s: number): number => (search + s) / all;
    const total = { duration: all * 1000 };
    // The lens hunts: soft while each step runs, sharper at the stops, one last rack before it settles.
    const focus: Keyframe[] = [{ filter: 'blur(0px)', offset: 0 }, { filter: 'blur(0px)', offset: at(ZOOM_LOCK_S) }];
    for (let i = 0; i < ZOOM_STEPS; i++) {
      const start = ZOOM_LOCK_S + i * ZOOM_STEP_S;
      focus.push({ filter: `blur(${BLUR_PX}px)`, offset: at(start + ZOOM_STEP_S * 0.35) }, { filter: `blur(${i === ZOOM_STEPS - 1 ? BLUR_PX * 0.7 : 0.8}px)`, offset: at(start + ZOOM_STEP_S * 0.85) });
    }
    const end = ZOOM_LOCK_S + ZOOM_STEPS * ZOOM_STEP_S;
    focus.push({ filter: 'blur(0px)', offset: at(end + 0.18) }, { filter: 'blur(1.4px)', offset: at(end + 0.32) }, { filter: 'blur(0px)', offset: at(end + 0.48) }, { filter: 'blur(0px)', offset: 1 });
    this.animations = [
      ...(racks ? [this.picture.animate(focus, total)] : []),
      this.root.animate([{ opacity: 0, offset: 0 }, { opacity: 1, offset: 0.25 / all }, { opacity: 1, offset: at(end + 0.25) }, { opacity: 0, offset: 1 }], total),
    ];
    this.update(-search, from, 0, 0, '');
  }

  /** `t` is seconds since the frame locked on (negative while it searches), `zoom` where the camera is now, (x, y) the frame's middle in px from the screen's, `task` what it says it is doing. */
  update(t: number, zoom: number, x: number, y: number, task: string): void {
    const { from, to } = this;
    // Locking on: the frame closes in from a little further out.
    // After a search it is on the spot already, and opens up instead.
    const near = Math.max(0, Math.min(1, 1 - t / (ZOOM_LOCK_S * 0.6))) ** 2;
    const lock = this.searched ? 1 - (1 - SEARCH_FRAME) * near : 1 + 0.18 * near;
    const size = FULL * (to > from ? zoom / to : zoom / from) * lock;
    this.root.style.setProperty('--frame', Math.min(1.1, size).toFixed(4));
    this.root.style.setProperty('--frame-x', `${x.toFixed(1)}px`);
    this.root.style.setProperty('--frame-y', `${y.toFixed(1)}px`);
    this.task.hidden = !task;
    this.task.textContent = task;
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
