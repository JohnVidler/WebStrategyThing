/*
 * Fades the main menu to a ghost when the player leaves it alone, so the fleet behind it can be watched. The class goes
 * on <html> (the music player lives outside #lobby) and style.css does the look: slow out, immediate back.
 */
const IDLE_MS = 30_000;
const GHOST_CLASS = 'menu-ghost';

export interface MenuGhost {
  /** Ghosts after `ms` without input instead of the usual wait (the dev button). */
  ghostIn(ms: number): void;
  /** Brings the menu back and stops watching. */
  stop(): void;
}

/** `allowed` is asked when the wait ends: false (something covers the menu) just starts the wait again. */
export function watchMenuIdle(allowed: () => boolean): MenuGhost {
  const html = document.documentElement;
  let timer: number | undefined;
  let x = -1;
  let y = -1;
  const arm = (ms = IDLE_MS): void => {
    html.classList.remove(GHOST_CLASS);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (allowed()) html.classList.add(GHOST_CLASS);
      else arm();
    }, ms);
  };
  const woke = (): void => arm();
  const moved = (ev: MouseEvent): void => {
    if (ev.clientX === x && ev.clientY === y) return; // content moving under a still pointer is not the player moving it
    x = ev.clientX;
    y = ev.clientY;
    arm();
  };
  const INPUT = ['mousedown', 'keydown', 'wheel'] as const;
  window.addEventListener('mousemove', moved);
  for (const type of INPUT) window.addEventListener(type, woke, { passive: true });
  document.addEventListener('visibilitychange', woke); // time spent on another tab is not dwelling on the menu
  arm();
  return {
    ghostIn: arm,
    stop() {
      window.clearTimeout(timer);
      window.removeEventListener('mousemove', moved);
      for (const type of INPUT) window.removeEventListener(type, woke);
      document.removeEventListener('visibilitychange', woke);
      html.classList.remove(GHOST_CLASS);
    },
  };
}
