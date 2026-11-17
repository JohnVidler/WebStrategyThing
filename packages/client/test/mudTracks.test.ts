import { describe, expect, it } from 'vitest';
import { MudTracks, TRACK_CAP, TRACK_MIN_WET, TRACK_MS, TRACK_STEP } from '../src/mudTracks';

const sink = () => {
  const calls = { lines: 0, strokes: 0 };
  return { calls, g: { moveTo: () => 0, lineTo: () => void calls.lines++, stroke: () => void calls.strokes++ } };
};

describe('mud tracks', () => {
  it('lays nothing on dry ground and nothing for a vehicle that has not moved', () => {
    const t = new MudTracks();
    t.lay(1, 0, 0, 1, 90, 1000);
    t.lay(1, 1, 0, 1, TRACK_MIN_WET - 1, 1000);
    t.lay(1, 1 + TRACK_STEP / 2, 0, 1, 90, 1000);
    expect(t.alive).toBe(0);
  });

  it('lays a piece after each step in the rain, and draws it in a few strokes', () => {
    const t = new MudTracks();
    for (let k = 0; k < 20; k++) t.lay(3, k * 0.5, 2, 1, 90, 1000);
    expect(t.alive).toBe(19);
    const { g, calls } = sink();
    expect(t.draw(g, 1500, 90, 0, 0, 20, 800, 600)).toBe(19);
    expect(calls.lines).toBe(38);
    expect(calls.strokes).toBeLessThanOrEqual(4);
  });

  it('a teleport starts a new trail instead of a long streak', () => {
    const t = new MudTracks();
    t.lay(1, 0, 0, 1, 90, 1);
    t.lay(1, 30, 30, 1, 90, 1);
    expect(t.alive).toBe(0);
  });

  it('fades out sooner once the rain stops, and is gone after its time', () => {
    const t = new MudTracks();
    for (let k = 0; k < 6; k++) t.lay(1, k * 0.5, 0, 1, 90, 1000);
    const wetDraw = sink();
    const dryDraw = sink();
    expect(t.draw(wetDraw.g, 1000 + TRACK_MS * 0.4, 90, 0, 0, 10, 800, 600)).toBe(5);
    expect(t.draw(dryDraw.g, 1000 + TRACK_MS * 0.4, 0, 0, 0, 10, 800, 600)).toBe(0);
    expect(t.alive).toBe(0);
  });

  it('never holds more than its capacity', () => {
    const t = new MudTracks();
    for (let k = 0; k < TRACK_CAP * 3; k++) t.lay(1, k * 0.4, 0, 1, 90, 1000);
    expect(t.alive).toBeLessThanOrEqual(TRACK_CAP);
  });
});
