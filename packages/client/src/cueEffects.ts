/*
 * Mission effect, sound and music cues: what `effect(...)`, `sound(...)` and `music(...)` ask the client to show or
 * play. They change nothing in the game. Effects reuse the renderer's own blasts and sparks (the same lists the match
 * fills), so nothing new is built per frame; a cue is one push. Sound tags are checked against `CUE_SOUNDS` and a tag
 * with no sound in the manifest plays nothing.
 */
import { CUE_SOUNDS, type Cue } from '@wst/engine';
import { makeBlast } from './blasts';
import type { EffectSinks } from './devEffects';
import { burstSparks } from './sparks';

export interface CueEffectHost {
  /** The renderer's live effect lists (call again for each cue: the lists are replaced as effects expire). */
  sinks(): EffectSinks;
  /** Milliseconds on the renderer's clock. */
  now(): number;
  playSound(tag: string): void;
  /** Plays this music track id instead of the usual choice; an empty id gives the usual choice back. */
  prefer(track: string): void;
}

/** Shows or plays an effect, sound or music cue. Returns false for any other kind of cue (the caller handles it). */
export function playCue(cue: Cue, host: CueEffectHost): boolean {
  switch (cue.kind) {
    case 'effect': {
      const s = host.sinks();
      const now = host.now();
      const radius = Math.max(0.5, cue.size / 2);
      if (cue.effect === 'explosion') s.explosions.push(makeBlast('fire', cue.x, cue.y, radius, now, {}));
      else if (cue.effect === 'smoke') s.explosions.push(makeBlast('structure', cue.x, cue.y, radius, now, {}));
      else burstSparks(s.sparks, cue.x, cue.y, Math.min(24, 8 + Math.round(cue.size * 2)), now, { colour: 0xffb066, reach: [0.4, 1.1], ms: [300, 650], width: 2 });
      return true;
    }
    case 'sound':
      if ((CUE_SOUNDS as readonly string[]).includes(cue.tag)) host.playSound(cue.tag);
      return true;
    case 'music':
      host.prefer(cue.track);
      return true;
    default:
      return false;
  }
}
