import { describe, expect, it } from 'vitest';
import { makeLayer } from '../src/menuBackground';

/** An element whose slides are recorded; the test says when one has run out. */
function fakeElement() {
  const slides: { playState: string; currentTime: number; onfinish: (() => void) | null; cancel(): void }[] = [];
  const el = {
    querySelectorAll: () => [],
    animate: () => {
      const slide = { playState: 'running', currentTime: 0, onfinish: null, cancel() {} };
      slides.push(slide);
      return slide;
    },
  };
  return { el: el as unknown as HTMLElement, slides };
}

describe('menu background layers', () => {
  it('carries on a slide that ran out while hidden', () => {
    let shown = true;
    const { el, slides } = fakeElement();
    const layer = makeLayer(el, 1000, () => shown);
    layer.go(10, 0, false);
    layer.carryOn();
    expect(slides).toHaveLength(1); // still sliding

    shown = false;
    slides[0].playState = 'finished';
    slides[0].currentTime = 32_000;
    slides[0].onfinish?.();
    expect(slides).toHaveLength(1);

    shown = true;
    layer.carryOn();
    expect(slides).toHaveLength(2);
  });

  it('stays still once stopped', () => {
    const { el, slides } = fakeElement();
    const layer = makeLayer(el, 1000, () => true);
    layer.go(10, 0, false);
    slides[0].playState = 'finished';
    layer.stop();
    layer.carryOn();
    expect(slides).toHaveLength(1);
  });
});
