import { describe, expect, it } from 'vitest';
import type { ActiveCue, CueBody, SceneSnapshot } from '@wst/engine';
import { easeView, moveAt, smooth, zoomForSpan, type Move, type View } from '../src/sceneCamera';
import { markAlpha } from '../src/sceneMarks';
import { SceneModel, typedLength, type LiveSay, type SceneSink } from '../src/sceneModel';

/** A sink that writes down what it was asked to show. */
function sink() {
  const log: string[] = [];
  const s: SceneSink = {
    scene: (on, pausing) => log.push(`scene ${on} ${pausing}`),
    say: (line: LiveSay | null) => log.push(`say ${line ? `${line.speaker}:${line.revealed ? 'R' : ''}${line.dismissed ? 'D' : ''}` : 'none'}`),
    camera: (x, y, span, follow, ms) => log.push(`camera ${x},${y} ${span} ${follow} ${ms}`),
    fade: (level, ms) => log.push(`fade ${level} ${ms}`),
  };
  return { log, s };
}

const say: CueBody = { kind: 'say', speaker: 'Command', text: 'Welcome to the range, commander.' };
const cue = (id: number, ticks: number, body: CueBody, left = ticks): ActiveCue => ({ id, ticks, left, body });
const snap = (on: boolean, cues: ActiveCue[], pausing = true): SceneSnapshot => ({ on, pausing, cues });

describe('scene model', () => {
  it('shows a line when its cue arrives and ignores the same cue arriving again', () => {
    const { log, s } = sink();
    const m = new SceneModel(s, 100);
    m.cue(1, 50, say, 1000);
    m.cue(1, 50, say, 1010);
    expect(log).toEqual(['say Command:']);
    expect(m.say).toMatchObject({ id: 1, startMs: 1000, durationMs: 5000, revealed: false });
  });

  it('turns scene mode on and off from the snapshot, and clears the line and a fade with it', () => {
    const { log, s } = sink();
    const m = new SceneModel(s, 100);
    m.apply(snap(true, [cue(1, 50, say), cue(2, 10, { kind: 'fade', level: 100 })]), 0);
    expect(m.on).toBe(true);
    expect(m.pausing).toBe(true);
    expect(log).toEqual(['scene true true', 'say Command:', 'fade 100 0']);
    log.length = 0;
    m.apply(undefined, 100);
    expect(m.on).toBe(false);
    expect(m.say).toBeNull();
    expect(log).toEqual(['scene false false', 'say none', 'fade 0 400']);
  });

  it('a snapshot taken part-way through a line puts its start in the past, and a camera in the snapshot is a cut', () => {
    const { log, s } = sink();
    const m = new SceneModel(s, 100);
    m.apply(snap(true, [cue(3, 50, say, 20), cue(4, 30, { kind: 'camera', x: 10.5, y: 4.5, zoom: 24, follow: -1 }, 0)]), 10_000);
    expect(m.say!.startMs).toBe(10_000 - 30 * 100);
    expect(log).toContain('camera 10.5,4.5 24 -1 0');
  });

  it('a camera cue that arrives live eases over its ticks', () => {
    const { log, s } = sink();
    const m = new SceneModel(s, 100);
    m.cue(5, 20, { kind: 'camera', x: 3, y: 4, zoom: 0, follow: 7 }, 0);
    expect(log).toEqual(['camera 3,4 0 7 2000']);
  });

  it('keeps marks until their time is up and drops the ones a new snapshot no longer lists', () => {
    const { s } = sink();
    const m = new SceneModel(s, 100);
    m.cue(1, 50, { kind: 'ping', x: 5.5, y: 6.5 }, 0);
    m.cue(2, 30, { kind: 'highlight', x: 1, y: 2, w: 4, h: 3 }, 0);
    m.cue(3, 80, { kind: 'arrow', unit: 12 }, 0);
    expect(m.marks.map((k) => `${k.kind}:${k.unit}`)).toEqual(['ping:-1', 'highlight:-1', 'arrow:12']);
    m.expire(3500);
    expect(m.marks.map((k) => k.id)).toEqual([1, 3]);
    m.apply(snap(false, [cue(3, 80, { kind: 'arrow', unit: 12 }, 40)]), 3500);
    expect(m.marks.map((k) => k.id)).toEqual([3]);
  });

  it('a click shows the whole line, a second click puts the box away, and neither touches the line\'s time', () => {
    const { log, s } = sink();
    const m = new SceneModel(s, 100);
    expect(m.advance()).toBe(false);
    m.cue(1, 50, say, 0);
    const duration = m.say!.durationMs;
    expect(m.advance()).toBe(true);
    expect(m.say!.revealed).toBe(true);
    expect(m.advance()).toBe(true);
    expect(m.say!.dismissed).toBe(true);
    expect(m.advance()).toBe(false);
    expect(m.say!.durationMs).toBe(duration);
    expect(log.at(-1)).toBe('say Command:RD');
  });

  it('forgets a line once its time has gone, and a reset starts clean', () => {
    const { s } = sink();
    const m = new SceneModel(s, 100);
    m.cue(1, 50, say, 0);
    m.expire(5000);
    expect(m.say).not.toBeNull();
    m.expire(5700);
    expect(m.say).toBeNull();
    m.cue(2, 50, say, 6000);
    m.reset();
    expect(m.say).toBeNull();
    m.cue(2, 50, say, 7000);
    expect(m.say).not.toBeNull();
  });
});

describe('typed text', () => {
  const text = 'x'.repeat(100);
  it('types at a steady pace that finishes inside the line\'s time', () => {
    expect(typedLength(text, 0, 8000, false, false)).toBe(0);
    expect(typedLength(text, 500, 8000, false, false)).toBeGreaterThan(0);
    expect(typedLength(text, 500, 8000, false, false)).toBeLessThan(100);
    expect(typedLength(text, 0.7 * 8000, 8000, false, false)).toBe(100);
  });

  it('is whole at once after a click, with Reduce motion, or for a line with no time', () => {
    expect(typedLength(text, 0, 8000, true, false)).toBe(100);
    expect(typedLength(text, 0, 8000, false, true)).toBe(100);
    expect(typedLength(text, 0, 0, false, false)).toBe(100);
  });
});

describe('scene camera and marks', () => {
  const a: View = { x: 0, y: 0, zoom: 1 };
  const b: View = { x: 10, y: 20, zoom: 4 };
  it('eases from one view to another, slow in and slow out, and zooms in log space', () => {
    expect(smooth(0)).toBe(0);
    expect(smooth(1)).toBe(1);
    expect(smooth(0.5)).toBe(0.5);
    const out: View = { x: 0, y: 0, zoom: 0 };
    easeView(a, b, 0.5, out);
    expect(out).toEqual({ x: 5, y: 10, zoom: 2 });
    easeView(a, b, 2, out);
    expect(out).toEqual(b);
  });

  it('a move with no time is a cut', () => {
    const move: Move = { from: a, to: b, start: 1000, ms: 0 };
    const out: View = { x: 0, y: 0, zoom: 0 };
    expect(moveAt(move, 1000, out)).toBe(true);
    expect(out).toEqual(b);
    const slow: Move = { from: a, to: b, start: 1000, ms: 2000 };
    expect(moveAt(slow, 1500, out)).toBe(false);
    expect(moveAt(slow, 3000, out)).toBe(true);
  });

  it('turns a span of tiles into a zoom, kept in range, and keeps the zoom for a span of 0', () => {
    expect(zoomForSpan(0, 800, 10, 1, 8, 3)).toBe(3);
    expect(zoomForSpan(20, 800, 10, 1, 8, 3)).toBe(4);
    expect(zoomForSpan(2, 800, 10, 1, 8, 3)).toBe(8);
    expect(zoomForSpan(500, 800, 10, 1, 8, 3)).toBe(1);
  });

  it('fades a mark in quickly and out slowly, and not at all outside its life', () => {
    expect(markAlpha(-1, 5000)).toBe(0);
    expect(markAlpha(0, 5000)).toBe(0);
    expect(markAlpha(150, 5000)).toBe(1);
    expect(markAlpha(2500, 5000)).toBe(1);
    expect(markAlpha(4750, 5000)).toBeCloseTo(0.5);
    expect(markAlpha(5000, 5000)).toBe(0);
  });
});
