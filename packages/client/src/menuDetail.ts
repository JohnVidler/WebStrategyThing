/**
 * How much goes on behind the menus (Options > Graphics > Menu background):
 * - `full`: everything.
 * - `simple`: the same scene without its costliest touches: no blur behind the panels (they are more solid instead), no rolling
 *   band, no racking focus during a zoom, and the ship and patrols at 30 frames a second.
 * - `still`: a still picture, as under Reduce motion, and no blur behind the panels.
 *
 * Until the player picks one it is automatic: full, stepping down a level by itself while the menu runs slowly (`watchMenuSpeed`).
 * What it settled on is kept for a week, so a slow computer does not start each visit slowly, nor stay simple for ever after one bad day.
 */
import { onReduceMotionChange, reduceMotion } from './settings';

export type MenuDetail = 'full' | 'simple' | 'still';
export type MenuChoice = 'auto' | MenuDetail;

const LEVELS: readonly MenuDetail[] = ['full', 'simple', 'still'];
const CHOICE_KEY = 'wst-menu-background';
const AUTO_KEY = 'wst-menu-background-auto';
const CHANGED = 'wst-menu-background-changed';
const KEEP_AUTO_MS = 7 * 24 * 3600 * 1000;

/** Measure once the menu has been showing this long (it is still loading and fading up before), ms. */
const FIRST_MS = 6000;
/** Length of one measurement, and the gaps after a good one, after a slow one and after stepping down, ms. */
const SAMPLE_MS = 2500;
const GAP_MS = 15_000;
const AGAIN_MS = 1000;
const SETTLE_MS = 3000;
/** Slow is a middling frame longer than this, ms: under 25 frames a second. Browsers that hold a page to 30 to save power are not. */
const SLOW_FRAME_MS = 40;
/** This many slow measurements in a row, so one busy moment changes nothing. */
const STRIKES = 2;
const FEWEST_FRAMES = 8;

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not persisted; fine.
  }
};
const levelOf = (text: string | null | undefined): MenuDetail | undefined => LEVELS.find((l) => l === text);

/** What automatic settled on, from its stored form (level and time); full if there is none, or it is too old. */
export function storedAuto(text: string | null, now: number): MenuDetail {
  const [level, at] = (text ?? '').split(' ');
  const age = now - Number(at);
  return (age >= 0 && age < KEEP_AUTO_MS && levelOf(level)) || 'full';
}

let choice: MenuChoice | undefined;
let auto: MenuDetail | undefined;

/** What the player picked. */
export const menuChoice = (): MenuChoice => (choice ??= levelOf(read(CHOICE_KEY)) ?? 'auto');
const autoDetail = (): MenuDetail => (auto ??= storedAuto(read(AUTO_KEY), Date.now()));
/** What the menu shows now. Reduce motion is apart from this: see `menuStill`. */
export const menuDetail = (): MenuDetail => {
  const picked = menuChoice();
  return picked === 'auto' ? autoDetail() : picked;
};
/** Whether the scene behind the menus holds still, for either reason. */
export const menuStill = (): boolean => reduceMotion() || menuDetail() === 'still';

/** style.css keys off `data-menu-background` on <html>; it is absent at `full`. */
export function applyMenuDetail(): void {
  const level = menuDetail();
  if (level === 'full') document.documentElement.removeAttribute('data-menu-background');
  else document.documentElement.setAttribute('data-menu-background', level);
}
const changed = (): void => {
  applyMenuDetail();
  window.dispatchEvent(new Event(CHANGED));
};

/** The player picks a level. Picking automatic (again) starts it afresh from full. */
export function setMenuChoice(next: MenuChoice): void {
  choice = next;
  write(CHOICE_KEY, next);
  if (next === 'auto') {
    auto = 'full';
    write(AUTO_KEY, '');
  }
  changed();
}

/** Automatic goes down a level; does nothing at the last one, or when the player has picked. */
export function stepMenuDown(): void {
  if (menuChoice() !== 'auto') return;
  const next = LEVELS[LEVELS.indexOf(autoDetail()) + 1];
  if (!next) return;
  auto = next;
  write(AUTO_KEY, `${next} ${Date.now()}`);
  changed();
}

/** Calls `fn` when the level changes, or Reduce motion does. */
export function onMenuDetailChange(fn: () => void): void {
  window.addEventListener(CHANGED, fn);
  onReduceMotionChange(fn);
}

/** Whether these frame times (ms) are those of a menu that runs slowly. */
export function isSlow(frames: readonly number[]): boolean {
  if (frames.length < FEWEST_FRAMES) return false; // the browser was hardly drawing at all: that says nothing
  return [...frames].sort((a, b) => a - b)[frames.length >> 1] > SLOW_FRAME_MS;
}

/**
 * Measures now and then how fast the menu runs, and steps automatic down when it stays slow. Nothing runs while `host` or the tab
 * is hidden, when the player has picked a level, or once there is nothing left to take away. Returns `wake`, for when `host` was hidden or shown.
 */
export function watchMenuSpeed(host: HTMLElement): () => void {
  let timer: number | undefined;
  let frame: number | undefined;
  let strikes = 0;
  const running = (): boolean => !host.hidden && !document.hidden && menuChoice() === 'auto' && !menuStill();
  const later = (ms: number): void => {
    timer = window.setTimeout(measure, ms);
  };
  const measure = (): void => {
    timer = undefined;
    if (!running()) return; // wake() starts it again
    if (!document.hasFocus()) return later(GAP_MS); // the computer is busy with something else, or the browser saves its effort
    const frames: number[] = [];
    let began: number | undefined, last = 0;
    const next = (now: number): void => {
      frame = undefined;
      if (began === undefined) began = now;
      else frames.push(now - last);
      last = now;
      if (now - began < SAMPLE_MS) {
        frame = requestAnimationFrame(next);
        return;
      }
      strikes = isSlow(frames) ? strikes + 1 : 0;
      if (strikes < STRIKES) return later(strikes ? AGAIN_MS : GAP_MS);
      strikes = 0;
      later(SETTLE_MS);
      stepMenuDown(); // may stop the watch again, if it was the last step
    };
    frame = requestAnimationFrame(next);
  };
  const wake = (): void => {
    if (!running()) {
      window.clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
      timer = frame = undefined;
      strikes = 0;
    } else if (timer === undefined && frame === undefined) later(FIRST_MS);
  };
  document.addEventListener('visibilitychange', wake);
  onMenuDetailChange(wake);
  wake();
  return wake;
}
