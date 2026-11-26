/*
 * The player's view of a cutscene: letterbox bars with a Skip button (scene mode: the other panels fade out, input is
 * locked), the dialogue box with typed-out text, and the fade to black. The decisions (what is on screen, for how long)
 * are the model's (`sceneModel.ts`); the camera and map overlays are the renderer's. See STYLE.md, "Cutscenes and cues".
 *
 * Nothing here runs while there is nothing to show: the typing loop exists only while a line is being typed and not
 * under Reduce motion, and there are no timers otherwise.
 */
import { SceneModel, typedLength, type LiveSay, type SceneSink } from './sceneModel';
import { reduceMotion } from './settings';

export interface SceneViewActions {
  /** The player asked to skip the scene (Skip button or Esc). */
  skip(): void;
  /** Scene mode started or ended (the caller closes the Designer, drops selections and so on). */
  sceneChanged(on: boolean, pausing: boolean): void;
  /** Move the camera. */
  camera(x: number, y: number, span: number, follow: number, ms: number): void;
}

export class SceneView implements SceneSink {
  readonly model: SceneModel;
  private readonly root = document.createElement('div');
  private readonly sayBox = document.createElement('div');
  private readonly speaker = document.createElement('div');
  private readonly spoken = document.createElement('div');
  private readonly typed = document.createElement('span');
  private readonly full = document.createElement('span');
  private readonly more = document.createElement('div');
  private readonly fadeEl = document.createElement('div');
  private line: LiveSay | null = null;
  private shown = -1;
  private typing = 0;
  private hideTimer = 0;
  private skipAsked = false;

  constructor(
    private readonly actions: SceneViewActions,
    tickRate = 10,
  ) {
    this.model = new SceneModel(this, 1000 / tickRate);
    const { root, sayBox, speaker, spoken, typed, full, more, fadeEl } = this;
    root.id = 'scene';
    root.hidden = true;
    root.innerHTML = '<div class="scene-bar top"></div><div class="scene-bar bottom"></div>';
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'scene-skip';
    skip.dataset.sound = 'menu.back';
    skip.innerHTML = 'Skip <kbd>Esc</kbd>';
    skip.onclick = () => this.requestSkip();
    root.append(skip);
    sayBox.id = 'scene-say';
    sayBox.hidden = true;
    speaker.className = 'scene-speaker';
    spoken.className = 'scene-text';
    full.className = 'scene-sr';
    typed.setAttribute('aria-hidden', 'true');
    more.className = 'scene-more';
    more.setAttribute('aria-hidden', 'true');
    spoken.append(full, typed);
    sayBox.append(speaker, spoken, more);
    sayBox.setAttribute('role', 'status');
    sayBox.onclick = () => {
      this.model.advance();
    };
    fadeEl.id = 'scene-fade';
    document.body.append(root, sayBox, fadeEl);
    window.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !this.model.on) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.requestSkip();
    }, true);
  }

  private requestSkip(): void {
    if (this.skipAsked || !this.model.on) return;
    this.skipAsked = true;
    this.root.classList.add('skipping');
    this.actions.skip();
  }

  // --- SceneSink --------------------------------------------------------------------------

  scene(on: boolean, pausing: boolean): void {
    const root = this.root;
    window.clearTimeout(this.hideTimer);
    document.body.classList.toggle('scene-on', on);
    if (on) {
      this.skipAsked = false;
      root.classList.remove('skipping');
      root.hidden = false;
      if (reduceMotion()) root.classList.add('on');
      else requestAnimationFrame(() => root.classList.add('on'));
    } else {
      root.classList.remove('on');
      if (reduceMotion()) root.hidden = true;
      else this.hideTimer = window.setTimeout(() => (root.hidden = !this.model.on), 500);
    }
    this.actions.sceneChanged(on, pausing);
  }

  say(line: LiveSay | null): void {
    this.line = line;
    if (!line || line.dismissed) {
      this.sayBox.hidden = true;
      this.stopTyping();
      return;
    }
    this.sayBox.hidden = false;
    if (this.shown < 0 || this.speaker.textContent !== line.speaker) this.speaker.textContent = line.speaker;
    this.full.textContent = line.text;
    this.shown = -1;
    this.paint(performance.now());
  }

  camera(x: number, y: number, span: number, follow: number, ms: number): void {
    this.actions.camera(x, y, span, follow, ms);
  }

  fade(level: number, ms: number): void {
    const still = reduceMotion();
    this.fadeEl.style.transitionDuration = still ? '0s' : `${Math.max(0, ms)}ms`;
    this.fadeEl.style.opacity = String(Math.max(0, Math.min(1, level / 100)));
  }

  // --- typing -----------------------------------------------------------------------------

  /** Draws as much of the line as the time allows, and keeps typing only while there is more to show and motion is allowed. */
  private paint(now: number): void {
    const line = this.line;
    if (!line) return;
    const n = typedLength(line.text, now - line.startMs, line.durationMs, line.revealed, reduceMotion());
    if (n !== this.shown) {
      this.shown = n;
      this.typed.textContent = line.text.slice(0, n);
    }
    const done = n >= line.text.length;
    this.more.textContent = done ? 'click to put away' : 'click to read on';
    if (!done && !this.typing) this.typing = requestAnimationFrame(this.frame);
    else if (done) this.stopTyping();
  }

  private readonly frame = (now: number): void => {
    this.typing = 0;
    this.paint(performance.now() || now);
  };

  private stopTyping(): void {
    if (this.typing) cancelAnimationFrame(this.typing);
    this.typing = 0;
  }
}
