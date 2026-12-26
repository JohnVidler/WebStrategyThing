import { playSound } from './sound';

/**
 * Places a pop-over beside its tab in the left pane: top edge level with the tab, or higher if it would run off the
 * bottom of the window (--tab-y then keeps the joint on the tab).
 */
export function placeBesideTab(menu: HTMLElement, tab: HTMLElement): void {
  const pane = document.getElementById('panel')!.getBoundingClientRect();
  const rect = tab.getBoundingClientRect();
  menu.style.left = `${pane.right - 1}px`;
  menu.style.maxHeight = `${Math.max(120, window.innerHeight - 16)}px`;
  const top = Math.max(0, Math.min(rect.top, window.innerHeight - menu.offsetHeight - 8));
  menu.style.top = `${top}px`;
  menu.style.setProperty('--tab-h', `${rect.height}px`);
  menu.style.setProperty('--tab-y', `${Math.max(0, rect.top - top)}px`);
  menu.classList.toggle('raised', rect.top - top > 1);
}

/** A button in the left pane that opens a pop-over beside it. Closes on Escape or a click anywhere else. */
export class PaneMenu {
  open = false;

  constructor(
    private readonly toggle: HTMLButtonElement,
    private readonly menu: HTMLElement,
  ) {
    toggle.onclick = () => {
      playSound(this.open ? 'build.menu_close' : 'build.menu_open');
      this.set(!this.open);
    };
    window.addEventListener('resize', () => this.position());
    document.getElementById('panel')!.addEventListener('scroll', () => this.position(), { passive: true });
    window.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key !== 'Escape' || !this.open) return;
        ev.stopImmediatePropagation(); // before the input handler, which would deselect
        playSound('build.menu_close');
        this.set(false);
      },
      true,
    );
    window.addEventListener(
      'pointerdown',
      (ev) => {
        const t = ev.target as Node | null;
        if (this.open && !menu.contains(t) && !toggle.contains(t)) this.set(false);
      },
      true,
    );
  }

  set(open: boolean): void {
    const opening = open && !this.open;
    this.open = open;
    this.toggle.classList.toggle('open', open);
    this.menu.hidden = !open;
    if (!open) {
      this.menu.classList.remove('opening');
      return;
    }
    this.position();
    // Slides out from under the pane; not with Reduce motion.
    if (opening && !document.documentElement.hasAttribute('data-reduce-motion')) {
      const menu = this.menu;
      menu.classList.remove('opening');
      void menu.offsetWidth; // restart the animation if it is still running
      menu.classList.add('opening');
      menu.addEventListener('animationend', () => menu.classList.remove('opening'), { once: true });
    }
  }

  /** Call when the pane's contents or the pop-over's may have changed. */
  position(): void {
    if (this.open) placeBesideTab(this.menu, this.toggle);
  }
}
