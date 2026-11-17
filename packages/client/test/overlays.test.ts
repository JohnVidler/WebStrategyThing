import { describe, expect, it, vi } from 'vitest';
import type { Cue } from '@wst/engine';
import { ARROW_BOB_PX, OVERLAY_MAX, arrowBob, highlightPulse, readOverlays } from '../src/overlays';
import { playCue } from '../src/cueEffects';

describe('overlays (client logic)', () => {
  it('reads the list, dropping malformed entries and capping it', () => {
    expect(readOverlays(undefined)).toEqual([]);
    const ok = { id: 1, x: 2, y: 3, w: 4, h: 5, unit: -1 };
    expect(readOverlays([ok, { ...ok, id: 'a' }, null, { ...ok, w: -1 }, { ...ok, x: NaN }])).toEqual([ok]);
    expect(readOverlays(Array.from({ length: 30 }, (_, i) => ({ ...ok, id: i }))).length).toBe(OVERLAY_MAX);
  });

  it('a cleared overlay vanishes because the next list lacks it', () => {
    const a = readOverlays([{ id: 1, x: 0, y: 0, w: 2, h: 2, unit: -1 }]);
    expect(a.length).toBe(1);
    expect(readOverlays(undefined).length).toBe(0);
  });

  it('pulses and bobs, and holds still with Reduce motion', () => {
    expect(highlightPulse(0, 1, true)).toBe(highlightPulse(99999, 1, true));
    expect(arrowBob(123, 1, true)).toBe(ARROW_BOB_PX / 2);
    for (let t = 0; t < 5000; t += 137) {
      expect(arrowBob(t, 2, false)).toBeGreaterThanOrEqual(0);
      expect(arrowBob(t, 2, false)).toBeLessThanOrEqual(ARROW_BOB_PX);
      expect(highlightPulse(t, 2, false)).toBeGreaterThan(0.3);
    }
  });
});

describe('effect, sound and music cues (client logic)', () => {
  const sinks = () => ({ explosions: [] as unknown[], sparks: [] as unknown[] });
  const make = () => {
    const s = sinks();
    const host = { sinks: () => s as never, now: () => 1000, playSound: vi.fn(), prefer: vi.fn() };
    return { s, host };
  };

  it('pushes blasts and sparks, plays only listed sounds, and hands music on', () => {
    const { s, host } = make();
    expect(playCue({ kind: 'effect', id: 1, ticks: 0, effect: 'explosion', x: 5, y: 5, size: 3 }, host)).toBe(true);
    expect(playCue({ kind: 'effect', id: 2, ticks: 0, effect: 'smoke', x: 5, y: 5, size: 3 }, host)).toBe(true);
    expect(s.explosions.length).toBe(2);
    playCue({ kind: 'effect', id: 3, ticks: 0, effect: 'sparks', x: 5, y: 5, size: 3 }, host);
    expect(s.sparks.length).toBeGreaterThan(0);
    playCue({ kind: 'sound', id: 4, ticks: 0, tag: 'mission.ping' }, host);
    playCue({ kind: 'sound', id: 5, ticks: 0, tag: 'ui.click' }, host);
    expect(host.playSound.mock.calls).toEqual([['mission.ping']]);
    playCue({ kind: 'music', id: 6, ticks: 0, track: 'calm' }, host);
    expect(host.prefer).toHaveBeenCalledWith('calm');
    expect(playCue({ kind: 'fade', id: 7, ticks: 1, to: 1 } as Cue, host)).toBe(false);
  });
});
