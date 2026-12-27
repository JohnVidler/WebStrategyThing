import { controls } from './controls';
import { exposeToConsole, initConsoleScope } from './consoleEval';
import { log, logLine } from './consoleLog';
import { installFrameGraph } from './frameGraph';
import { graphics } from './frameStats';
import { GameConsole } from './gameConsole';
import { readSettings, writeSetting } from './consoleSettings';
import { installNetGraph } from './netGraph';
import { net } from './netStats';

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
  // Always there, in every build: the player's own connection figures (and `net.graph = true` for the panel).
  exposeToConsole('net', net, 'network figures (net.graph stays on until you set it false): bytesIn/Out, rateIn/Out, tickMs, jitter, prediction, drops, missedTicks, summary(), reset(); net.graph = true shows the graph');
  installNetGraph(net);
  exposeToConsole('graphics', graphics, 'frame figures (graphics.graph stays on until you set it false): fps, frameMs, jitter, slowFrames, stalls, summary(), reset(); graphics.graph = true shows the graphs');
  installFrameGraph(graphics);
  // Switches the player set stay set until they unset them: restored now, saved when changed (off / 0 forgets them).
  const saved = readSettings();
  log.level = saved.logLevel ?? 0;
  net.graph = saved.netGraph === true;
  graphics.graph = saved.frameGraph === true;
  log.onLevel((n) => writeSetting('logLevel', n || undefined));
  net.onGraph((on) => writeSetting('netGraph', on || undefined));
  graphics.onGraph((on) => writeSetting('frameGraph', on || undefined));
  exposeToConsole('log', log, 'debug logging: log.level = 0..3 (0 off; stays set until you change it), log.levels() explains them');
  exposeToConsole('controls', controls, 'the key and mouse bindings');
  exposeToConsole('game', { page: location.pathname + location.search }, 'the match (once you are in one); here just the page');
  const isToggle = (ev: KeyboardEvent): boolean => controls.find(`key:${ev.code}`, ev, ['console']) === 'console';
  const gameConsole = new GameConsole(document.body, isToggle);
  exposeToConsole('exit', () => gameConsole.setOpen(false), 'exit() shuts the console');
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
