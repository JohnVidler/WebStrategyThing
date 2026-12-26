import { setChatterScene } from './radioChatter';
import { reduceMotion } from './settings';

/**
 * The cinematic frame over the map while the cargo pod delivers the HQ and the units unload: two bars top and bottom (they slide in unless Reduce
 * motion is on) and a caption saying what is happening. It catches every click, so nothing under it can be used; the keyboard
 * is held by the input handler (`ClientState.inputLocked`).
 */
let root: HTMLElement | null = null;

const captions = ['Pod inbound', 'HQ landed. Deploying units', 'Ready'];

/** Shows the frame with the first caption. */
export function showDropIntro(): void {
  if (!root) {
    root = document.createElement('div');
    root.id = 'drop-intro';
    root.innerHTML = '<div class="drop-bar top"></div><div class="drop-caption" role="status" aria-live="polite"></div><div class="drop-bar bottom"></div>';
    document.body.appendChild(root);
  }
  root.hidden = false;
  root.classList.remove('leaving');
  setDropCaption(0);
  setChatterScene('drop', true);
}

/** Picks the caption: 0 falling, 1 unloading. */
export function setDropCaption(stage: 0 | 1): void {
  const el = root?.querySelector('.drop-caption');
  if (el && el.textContent !== captions[stage]) el.textContent = captions[stage];
}

/** Takes the frame away (it slides out unless Reduce motion is on). */
export function hideDropIntro(): void {
  if (!root || root.hidden) return;
  const el = root;
  setChatterScene('drop', false);
  if (reduceMotion()) {
    el.hidden = true;
    return;
  }
  el.classList.add('leaving');
  window.setTimeout(() => {
    if (el.classList.contains('leaving')) el.hidden = true;
  }, 450);
}
