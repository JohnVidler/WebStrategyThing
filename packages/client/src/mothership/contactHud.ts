/**
 * The camera noticing something small: the zoom's corner brackets (`.zoom-hud`) close in on a far-off patrol, follow it for
 * a few seconds with its name and range beside it, and let go. Looks only; the caller says where it is every frame.
 */
import { ZOOM_LOCK_S } from './flight';

/** Seconds it stays on its contact, all told. */
export const CONTACT_S = 8;
const FADE_S = 0.5;
/** Size of the brackets when they start to close in, px, and the least they close to. */
const WIDE = 300;
const TIGHT = 64;

export class ContactHud {
  private readonly root = document.createElement('div');
  private readonly name: HTMLElement;
  private readonly note: HTMLElement;

  constructor(host: HTMLElement) {
    this.root.className = 'zoom-hud contact-hud';
    this.root.hidden = true;
    this.root.setAttribute('aria-hidden', 'true');
    this.root.innerHTML = '<i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i><div class="contact-hud-label"><b></b><b></b></div>';
    [this.name, this.note] = this.root.querySelectorAll<HTMLElement>('b');
    host.append(this.root);
  }

  /** `t` seconds since it was noticed: brackets round (x, y), px from the screen's middle, that take in `half` px each way. Returns false once it has let go. */
  update(t: number, x: number, y: number, half: number, name: string, count: number, km: number): boolean {
    if (t >= CONTACT_S) {
      this.stop();
      return false;
    }
    const { style } = this.root;
    const p = Math.min(1, t / ZOOM_LOCK_S), open = (1 - p) ** 3;
    const size = Math.max(TIGHT, half * 2 + 22);
    this.root.hidden = false;
    style.setProperty('--contact', `${(size + (WIDE - size) * open).toFixed(1)}px`);
    style.setProperty('--frame-x', `${x.toFixed(1)}px`);
    style.setProperty('--frame-y', `${y.toFixed(1)}px`);
    style.opacity = String(Math.min(1, t / 0.25, (CONTACT_S - t) / FADE_S));
    this.root.classList.toggle('left', x > 0); // the label stays on the screen
    // The name is spelt out once it has locked on.
    const spelt = Math.max(0, Math.floor((t - ZOOM_LOCK_S) * 22));
    const title = `${name} WING`;
    this.name.textContent = p < 1 ? 'CONTACT' : title.slice(0, Math.max(1, spelt));
    this.note.hidden = spelt < title.length;
    this.note.textContent = `${count} SHIPS  RANGE ${km.toFixed(1)} KM`;
    return true;
  }

  stop(): void {
    this.root.hidden = true;
  }
}
