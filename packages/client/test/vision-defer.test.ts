import { describe, expect, it } from 'vitest';
import { Terrain } from '@wst/engine';
import { ClientState } from '../src/state';

/** A client with a map but nobody on it: enough to count when the sight is worked out. */
function client(): ClientState {
  const state = new ClientState();
  state.terrain = new Terrain(16, 16);
  state.fog = true;
  return state;
}

describe('sight worked out a frame after the tick', () => {
  it('waits for the second frame: the first one draws the tick', () => {
    const state = client();
    state.deferVision(true); // the snapshot on joining
    const joined = state.visionVersion;
    expect(joined).toBe(1);
    state.deferVision(false);
    state.visionFrame();
    expect(state.visionVersion).toBe(joined);
    state.visionFrame();
    expect(state.visionVersion).toBe(joined + 1);
    state.visionFrame();
    expect(state.visionVersion).toBe(joined + 1);
  });

  it('is not skipped when the next tick comes before any frame (a hidden tab)', () => {
    const state = client();
    state.deferVision(true);
    for (let tick = 0; tick < 3; tick++) {
      state.flushVision();
      state.deferVision(false);
    }
    state.flushVision();
    expect(state.visionVersion).toBe(4);
    state.visionFrame();
    state.flushVision();
    expect(state.visionVersion).toBe(4);
  });
});
