/*
 * What the player is shown during a mission's cutscenes and cues, as plain data: no DOM, no Pixi. The server's `cue`
 * messages and the `scene` part of `missionState` go in; the dialogue line, the fade, the camera order, the map
 * overlays and "is a scene on" come out. The DOM (`scene.ts`) and the renderer (camera, overlays) read it.
 *
 * Presentation only: how long a line stays up is fixed in server ticks (the server waits that long whatever the player
 * does here), so clicking to read faster only changes what is drawn.
 */
import type { ActiveCue, CueBody, SceneSnapshot } from '@wst/engine';

/** A dialogue line on screen. `startMs` is when it began (a line replayed after a reload starts in the past). */
export interface LiveSay {
  readonly id: number;
  readonly speaker: string;
  readonly text: string;
  readonly startMs: number;
  readonly durationMs: number;
  /** The player clicked: the whole text shows at once. */
  revealed: boolean;
  /** The player clicked again once it was all there: the box is put away (the scene still waits out the line). */
  dismissed: boolean;
}

export type MarkKind = 'ping' | 'highlight' | 'arrow';

/** A map overlay: a ping on a spot, a region outlined, an arrow over a unit. Tiles; `unit` is an entity index. */
export interface LiveMark {
  readonly id: number;
  readonly kind: MarkKind;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly unit: number;
  readonly bornMs: number;
  readonly lifeMs: number;
}

/** What the model asks of the things that show it. Each is called only when something changed. */
export interface SceneSink {
  /** A scene began or ended, or changed between holding the world and not. */
  scene(on: boolean, pausing: boolean): void;
  /** The line on screen changed (null: none). The same object is passed again when only its text has been revealed. */
  say(line: LiveSay | null): void;
  /** Move the view to a point (`follow` an entity index, or -1) taking `ms` (0: cut); `span` is the tiles across the shorter screen side, 0 to keep the zoom. */
  camera(x: number, y: number, span: number, follow: number, ms: number): void;
  /** Fade to this much black (0 to 100) over `ms` (0: at once). */
  fade(level: number, ms: number): void;
}

/** How many cue ids are remembered, so a cue that arrives both in a snapshot and on its own is shown once. */
const SEEN_MAX = 64;

export class SceneModel {
  on = false;
  pausing = false;
  say: LiveSay | null = null;
  /** Map overlays still showing, oldest first. Read by the renderer each frame; changed only by cues. */
  readonly marks: LiveMark[] = [];
  /** Counts changes of anything above, so a reader can tell it has to look again. */
  version = 0;
  private fadeLevel = 0;
  private readonly seen: number[] = [];

  constructor(
    private readonly sink: SceneSink,
    /** Milliseconds per server tick. */
    private tickMs = 100,
  ) {}

  setTickRate(rate: number): void {
    if (rate > 0) this.tickMs = 1000 / rate;
  }

  /** The start of a connection: nothing from an earlier one carries over. */
  reset(): void {
    this.apply(undefined, 0);
    this.seen.length = 0;
  }

  private remember(id: number): boolean {
    if (this.seen.includes(id)) return false;
    this.seen.push(id);
    if (this.seen.length > SEEN_MAX) this.seen.shift();
    return true;
  }

  /** The scene part of a `missionState` (undefined: no scene and no overlays), taking the whole of the server's picture. */
  apply(snapshot: SceneSnapshot | undefined, nowMs: number): void {
    const on = snapshot?.on === true;
    const pausing = on && snapshot?.pausing === true;
    const cues = snapshot?.cues ?? [];
    if (on !== this.on || pausing !== this.pausing) {
      this.on = on;
      this.pausing = pausing;
      this.version++;
      this.sink.scene(on, pausing);
    }
    // What the server no longer shows goes; what it shows and this client has not seen yet comes in as if it had just arrived.
    if (this.say && !cues.some((c) => c.id === this.say!.id)) this.setSay(null);
    for (let i = this.marks.length - 1; i >= 0; i--) {
      if (!cues.some((c) => c.id === this.marks[i].id)) {
        this.marks.splice(i, 1);
        this.version++;
      }
    }
    if (!on && this.fadeLevel !== 0 && !cues.some((c) => c.body.kind === 'fade')) {
      this.fadeLevel = 0;
      this.sink.fade(0, 400);
    }
    for (const c of cues) this.show(c, c.left, nowMs, true);
  }

  /** One cue as it arrives. */
  cue(id: number, ticks: number, body: CueBody, nowMs: number): void {
    this.show({ id, ticks, left: ticks, body }, ticks, nowMs, false);
  }

  private show(c: ActiveCue, left: number, nowMs: number, replay: boolean): void {
    if (!this.remember(c.id)) return;
    const b = c.body;
    switch (b.kind) {
      case 'say': {
        const durationMs = c.ticks * this.tickMs;
        this.setSay({ id: c.id, speaker: b.speaker, text: b.text, startMs: nowMs - (c.ticks - left) * this.tickMs, durationMs, revealed: false, dismissed: false });
        break;
      }
      case 'camera':
        this.sink.camera(b.x, b.y, b.zoom, b.follow, replay ? 0 : c.ticks * this.tickMs);
        break;
      case 'fade':
        this.fadeLevel = b.level;
        this.sink.fade(b.level, replay ? 0 : c.ticks * this.tickMs);
        break;
      case 'ping':
      case 'highlight':
      case 'arrow': {
        const lifeMs = c.ticks * this.tickMs;
        this.marks.push({
          id: c.id,
          kind: b.kind,
          x: b.kind === 'arrow' ? 0 : b.x,
          y: b.kind === 'arrow' ? 0 : b.y,
          w: b.kind === 'highlight' ? b.w : 1,
          h: b.kind === 'highlight' ? b.h : 1,
          unit: b.kind === 'arrow' ? b.unit : -1,
          bornMs: nowMs - (c.ticks - left) * this.tickMs,
          lifeMs,
        });
        this.version++;
        break;
      }
    }
  }

  private setSay(line: LiveSay | null): void {
    this.say = line;
    this.version++;
    this.sink.say(line);
  }

  /** Drops overlays that have run their time (the renderer calls this about once a second, never per mark per frame). */
  expire(nowMs: number): void {
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      if (nowMs - m.bornMs >= m.lifeMs) {
        this.marks.splice(i, 1);
        this.version++;
      }
    }
    const s = this.say;
    if (s && nowMs - s.startMs >= s.durationMs + 600) this.setSay(null);
  }

  /**
   * The player clicked the dialogue. The first click shows the whole line; a click after that puts the box away. Neither
   * changes how long the scene waits for the line. Returns true if the click did something.
   */
  advance(): boolean {
    const s = this.say;
    if (!s || s.dismissed) return false;
    if (!s.revealed) s.revealed = true;
    else s.dismissed = true;
    this.version++;
    this.sink.say(s);
    return true;
  }
}

/**
 * How much of a line is drawn: typed out at a steady pace that always finishes within 70% of the line's time, whole at
 * once with Reduce motion or after a click. Only a display rule: the server's time for the line does not depend on it.
 */
export function typedLength(text: string, elapsedMs: number, durationMs: number, revealed: boolean, still: boolean): number {
  if (revealed || still || durationMs <= 0) return text.length;
  const rate = Math.max(40, text.length / (durationMs * 0.7 / 1000));
  return Math.max(0, Math.min(text.length, Math.floor((elapsedMs / 1000) * rate)));
}
