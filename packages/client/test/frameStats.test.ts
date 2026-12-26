import { describe, expect, it } from 'vitest';
import { FrameStats, type FrameInterval } from '../src/frameStats';

const feed = (s: FrameStats, gaps: number[]): void => {
  let t = 0;
  s.frame(t);
  for (const g of gaps) s.frame((t += g));
};
const blank = (): FrameInterval => ({ frames: 0, fps: 0, mean: 0, worst: 0, jitter: 0 });

describe('frame statistics', () => {
  it('measures rate, frame time and jitter', () => {
    const s = new FrameStats();
    feed(s, [10, 30, 10, 50]);
    expect(s.frameMs).toMatchObject({ last: 50, mean: 25, min: 10, max: 50, samples: 4 });
    expect(s.fps).toBe(40);
    expect(s.jitter).toBeCloseTo((20 + 20 + 40) / 3);
    expect(s.slowFrames).toBe(1);
  });

  it('keeps only the latest samples, in order', () => {
    const s = new FrameStats();
    feed(s, [...Array<number>(50).fill(100), ...Array<number>(120).fill(16)]);
    expect(s.frameMs.max).toBe(16);
    expect(s.jitter).toBe(0);
  });

  it('gives each interval once', () => {
    const s = new FrameStats();
    feed(s, [20, 40]);
    expect(s.take(blank())).toEqual({ frames: 2, fps: 1000 / 30, mean: 30, worst: 40, jitter: 20 });
    expect(s.take(blank()).frames).toBe(0);
  });

  it('leaves out stalls and pauses, and resets', () => {
    const s = new FrameStats();
    s.frame(0);
    s.frame(5000);
    expect(s.stalls).toBe(1);
    s.pause();
    s.frame(5500);
    s.frame(5516);
    expect(s.frameMs).toMatchObject({ mean: 16, samples: 1 });
    s.reset();
    expect(s.summary()).toMatchObject({ fps: 0, frames: 0, stalls: 0 });
  });

  it('tells listeners when the graph switch changes', () => {
    const s = new FrameStats();
    const seen: boolean[] = [];
    s.onGraph((on) => seen.push(on));
    s.graph = true;
    s.graph = true;
    s.graph = false;
    expect(seen).toEqual([true, false]);
  });
});
