/*
 * The cutscene on screen: letterbox bars, the dialogue box, the fade layer and the Skip button, and the camera cues
 * (handed to the renderer). It is told two things by the server, a scene on or off (`missionState`) and cues (`cue`),
 * and changes nothing in the game. While a scene is on the interface is hidden (`body.in-scene`), input is locked
 * (`ClientState.sceneOn`) and Esc skips it. See STYLE.md, "Cutscenes".
 *
 * Nothing here runs while there is no scene: no timers, no animation frames. A line of dialogue types itself out with
 * one animation frame loop that stops when the text is complete.
 */
import type { Cue } from '@wst/engine';
import { CommsView } from './commsView';
import { CueBanners } from './cueBanners';
import type { PortraitUrl } from './portraitBox';
import { cueMs, sceneOf, typedChars, type SceneInfo } from './scene';
import { reduceMotion } from './settings';

export interface SceneHost {
  /** Asks the server to skip the scene. */
  skip(): void;
  /** Camera control (the renderer): move to a tile position at a zoom (multiple of "whole map fits") over some milliseconds, and give the camera back. */
  camera(x: number, y: number, zoom: number, ms: number): void;
  releaseCamera(): void;
  /** Like `camera`, but keeps the unit with this entity index centred (`x`, `y`: where it was when the cue was made). */
  follow(unit: number, x: number, y: number, zoom: number, ms: number): void;
  /** Sets `ClientState.sceneOn`. */
  setLocked(on: boolean): void;
  tickRate(): number;
  /** The player picked a button of a choice prompt (sends the `choice` message). */
  choose(n: number): void;
  /** Where a comms portrait comes from (`portraitUrl`). */
  portraitUrl: PortraitUrl;
  /** The simulation tick now, for the Comms panel's mission times. */
  tick(): number;
  /** The player opened the Comms history. */
  historyOpened(): void;
}

export class SceneView {
  private readonly root: HTMLDivElement;
  private readonly fade: HTMLDivElement;
  private readonly box: HTMLDivElement;
  private readonly speaker: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private readonly skipButton: HTMLButtonElement;
  private readonly banners: CueBanners;
  private readonly comms: CommsView;
  private scene: SceneInfo | undefined;
  /** The line on show: when it appeared, how long it stays, what it says, how much is typed and the timers that go with it. */
  private line: { text: string; start: number; ms: number; typed: number; frame: number; close: number } | undefined;
  private readonly onKey = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Escape' || !this.scene || this.comms.modalOpen) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.skip();
  };

  constructor(
    host: HTMLElement,
    private readonly api: SceneHost,
  ) {
    this.root = document.createElement('div');
    this.root.id = 'scene';
    this.root.hidden = true;
    this.root.setAttribute('role', 'region');
    this.root.setAttribute('aria-label', 'Cutscene');
    const top = document.createElement('div');
    top.className = 'scene-bar top';
    const bottom = document.createElement('div');
    bottom.className = 'scene-bar bottom';
    this.fade = document.createElement('div');
    this.fade.className = 'scene-fade';
    this.box = document.createElement('div');
    this.box.className = 'scene-box';
    this.box.hidden = true;
    this.box.title = 'Click to show the whole line, then to close it';
    this.speaker = document.createElement('div');
    this.speaker.className = 'scene-speaker';
    this.text = document.createElement('div');
    this.text.className = 'scene-text';
    this.text.setAttribute('role', 'status');
    this.text.setAttribute('aria-live', 'polite');
    this.box.append(this.speaker, this.text);
    this.box.onclick = () => this.advance();
    this.skipButton = document.createElement('button');
    this.skipButton.type = 'button';
    this.skipButton.className = 'scene-skip';
    this.skipButton.textContent = 'Skip';
    this.skipButton.title = 'Skip this scene (Esc)';
    this.skipButton.onclick = () => this.skip();
    this.root.append(this.fade, top, bottom, this.box, this.skipButton);
    host.append(this.root);
    this.banners = new CueBanners(host, api);
    // The Comms panel sits along the bottom of the playfield.
    this.comms = new CommsView(host, document.getElementById('stage') ?? host, api);
  }

  /** A new connection: whatever was on show is gone (the server sends the scene and its cues again). */
  reset(): void {
    this.setScene(undefined);
    this.banners.reset();
    this.comms.reset();
  }

  /** The mission's messages so far (`commsLog`, on joining). */
  commsLog(entries: unknown): void {
    this.comms.log(entries);
  }

  /** The player's Comms key. Nothing during a scene (the panel's history is put away). */
  toggleComms(): void {
    if (!this.scene) this.comms.toggleHistory();
  }

  /** A "Messages" button for an end screen, when there is anything to read. */
  addMessagesButton(actions: HTMLElement): void {
    this.comms.addButton(actions);
  }

  /** The scene part of a `missionState` message. */
  update(msg: { scene?: string; skipping?: boolean }): void {
    this.setScene(sceneOf(msg));
  }

  private setScene(next: SceneInfo | undefined): void {
    const was = this.scene;
    this.scene = next;
    if (!next) {
      if (was) this.end();
      return;
    }
    if (!was) this.begin();
    // A skipped scene shows nothing more: no line, no fade.
    if (next.skipping) {
      this.closeLine();
      this.setFade(0, 0);
      this.skipButton.disabled = true;
    }
  }

  private begin(): void {
    this.root.hidden = false;
    this.root.classList.remove('leaving', 'lines-only');
    this.skipButton.disabled = false;
    this.api.setLocked(true);
    this.comms.closeHistory();
    document.body.classList.add('in-scene');
    window.addEventListener('keydown', this.onKey, true);
  }

  private end(): void {
    window.removeEventListener('keydown', this.onKey, true);
    this.closeLine(false);
    this.setFade(0, 0);
    this.api.releaseCamera();
    this.api.setLocked(false);
    document.body.classList.remove('in-scene');
    const root = this.root;
    if (reduceMotion()) {
      root.hidden = true;
      return;
    }
    root.classList.add('leaving');
    window.setTimeout(() => {
      if (root.classList.contains('leaving')) root.hidden = true;
    }, 450);
  }

  /** A cue arrived. A cue for a scene that is not on (a line from a running trigger) still shows its line; camera and fade need a scene. */
  cue(cue: Cue): void {
    const ms = cueMs(cue.ticks, this.api.tickRate());
    switch (cue.kind) {
      case 'say':
        this.comms.said(cue.id, cue.speaker, cue.text);
        this.say(cue.speaker, cue.text, ms);
        break;
      case 'camera':
        if (this.scene && !this.scene.skipping) this.api.camera(cue.x, cue.y, cue.zoom / 100, ms);
        break;
      case 'follow':
        if (this.scene && !this.scene.skipping) this.api.follow(cue.unit, cue.x, cue.y, cue.zoom / 100, ms);
        break;
      case 'fade':
        if (this.scene && !this.scene.skipping) this.setFade(cue.to, ms);
        break;
      case 'comms':
        this.comms.cue(cue);
        break;
      case 'hint':
        this.comms.hinted(cue.id, cue.text);
        this.banners.hint(cue.text, cue.ticks);
        break;
      case 'choice':
        this.banners.choice(cue.prompt, cue.options);
        break;
    }
  }

  private setFade(to: number, ms: number): void {
    const instant = ms <= 0 || reduceMotion();
    this.fade.style.transitionDuration = instant ? '0s' : `${ms}ms`;
    this.fade.style.opacity = String(to);
  }

  // --- dialogue -----------------------------------------------------------------------------

  private say(speaker: string, text: string, ms: number): void {
    // A line outside a scene shows too, but is not tied to the root: show the root without the bars.
    if (this.root.hidden) {
      this.root.hidden = false;
      this.root.classList.add('lines-only');
    }
    this.closeLine(false);
    this.speaker.textContent = speaker;
    this.box.hidden = false;
    const line = { text, start: performance.now(), ms, typed: 0, frame: 0, close: 0 };
    this.line = line;
    // The line stays up as long as the server waits (a line with no length stays until the next one).
    if (ms > 0) line.close = window.setTimeout(() => this.closeLine(), ms);
    this.type(line.start);
  }

  private type(now: number): void {
    const line = this.line;
    if (!line) return;
    line.frame = 0;
    const n = typedChars(line.text.length, now - line.start, line.ms, reduceMotion());
    if (n !== line.typed || this.text.textContent === '') {
      line.typed = n;
      this.text.textContent = line.text.slice(0, n);
    }
    if (n < line.text.length) line.frame = requestAnimationFrame((t) => this.type(t));
  }

  /** A click: first shows the whole line, then closes the box. The server's length for the line is not changed. */
  private advance(): void {
    const line = this.line;
    if (!line) return;
    if (line.typed < line.text.length) {
      line.typed = line.text.length;
      this.text.textContent = line.text;
      if (line.frame) cancelAnimationFrame(line.frame);
      line.frame = 0;
    } else this.closeLine();
  }

  private closeLine(tidy = true): void {
    const line = this.line;
    if (line) {
      if (line.frame) cancelAnimationFrame(line.frame);
      if (line.close) window.clearTimeout(line.close);
    }
    this.line = undefined;
    this.box.hidden = true;
    this.text.textContent = '';
    if (tidy && !this.scene) {
      this.root.hidden = true;
      this.root.classList.remove('lines-only');
    }
  }

  private skip(): void {
    if (!this.scene || this.scene.skipping) return;
    this.api.skip();
  }
}
