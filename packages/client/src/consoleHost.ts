import { controls } from './controls';
import { exposeToConsole, initConsoleScope } from './consoleEval';
import { log, logLine } from './consoleLog';
import { GameConsole } from './gameConsole';

let installed = false;

/**
 * Puts the console on the page and listens for its (rebindable) key. Call once per page: the menu,
 * lobby, match, campaign screens, level editor and the docs page all share the one log, so each
 * starts with whatever the page has logged so far.
 */
export function installConsole(): void {
  if (installed) return;
  installed = true;
  initConsoleScope();
  exposeToConsole('log', log, 'debug logging: log.level = 0..3 (0 off), log.levels() explains them');
  exposeToConsole('controls', controls, 'the key and mouse bindings');
  exposeToConsole('game', { page: location.pathname + location.search }, 'the match (once you are in one); here just the page');
  const isToggle = (ev: KeyboardEvent): boolean => controls.find(`key:${ev.code}`, ev, ['console']) === 'console';
  const gameConsole = new GameConsole(document.body, isToggle);
  window.addEventListener('keydown', (ev) => {
    // Typing in any other text box never toggles it; the designer's own overlay is left alone too.
    const el = ev.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
    if (ev.repeat || document.querySelector('#designer-overlay:not([hidden])')) return;
    if (isToggle(ev)) {
      ev.preventDefault();
      gameConsole.toggle();
    }
  });
  logLine('info', 'Console ready. Game events and debug lines appear here.');
}
